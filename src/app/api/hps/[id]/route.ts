import { NextResponse } from "next/server";
import { z } from "zod";
import {
  buildFixedHpsApprovalSteps,
  buildHpsItemSnapshotFromCatalog,
} from "@/lib/domain/pr-hps-rules";
import { formatIDR } from "@/lib/format";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import { appendAuditLog, mutateStore, queueEmailOutbox } from "@/lib/store";

const saveHpsSchema = z.object({
  mode: z.enum(["draft", "submit"]),
  sourceTemplateId: z.string().nullable().optional(),
  items: z.array(
    z.object({
      catalogItemId: z.string().min(1),
      quantity: z.number().min(0, "Kuantitas item tidak boleh negatif."),
    }),
  ),
});

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["HPS_QS", "SUPER_ADMIN"])) {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Penyusunan HPS khusus Penyusun HPS (QS) atau Super Admin." },
      { status: 403 },
    );
  }

  const parsed = saveHpsSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? "Payload HPS tidak valid." },
      { status: 400 },
    );
  }

  const { mode, sourceTemplateId = null, items: requestedItems } = parsed.data;
  const { id } = await context.params;
  const ipAddress =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";

  const result = await mutateStore((data) => {
    const now = new Date().toISOString();
    const hps = data.hpsDocuments.find((h) => h.id === id);
    if (!hps) {
      return { status: 404 as const, body: { ok: false, error: "Dokumen HPS tidak ditemukan." } };
    }
    if (hps.isPermanentlyLocked || hps.status === "APPROVED_LOCKED") {
      return {
        status: 409 as const,
        body: {
          ok: false,
          error: "DOKUMEN TERKUNCI PERMANEN: HPS yang sudah disetujui bersifat permanen read-only dan tidak dapat diubah lagi.",
        },
      };
    }
    if (hps.status === "WAIT_APPROVAL") {
      return {
        status: 409 as const,
        body: { ok: false, error: "HPS sedang dalam proses approval dan tidak dapat diedit." },
      };
    }

    const pr = data.purchaseRequisitions.find((p) => p.id === hps.prId);
    if (!pr) {
      return { status: 404 as const, body: { ok: false, error: "PR terkait HPS tidak ditemukan." } };
    }

    // Validasi ketat: seluruh item WAJIB berasal dari Repository Katalog (harga ditarik dari server, bukan input manual)
    const catalogMap = new Map(data.catalogItems.map((c) => [c.id, c]));
    const builtItems = [];
    for (const reqItem of requestedItems) {
      const cat = catalogMap.get(reqItem.catalogItemId);
      if (!cat) {
        return {
          status: 400 as const,
          body: {
            ok: false,
            error: "Item tidak ditemukan di Repository Katalog. Input item atau harga manual dilarang pada modul HPS.",
          },
        };
      }
      builtItems.push(buildHpsItemSnapshotFromCatalog(cat, reqItem.quantity));
    }

    const totalHpsAmount = builtItems.reduce((sum, it) => sum + it.subtotalAmount, 0);
    const hasInactiveItems = builtItems.some((it) => it.flaggedInactive);
    const isResubmit = hps.status === "REVISION";

    if (mode === "submit") {
      const rowErrors: { index: number; itemCode: string; message: string }[] = [];
      builtItems.forEach((it, idx) => {
        if (it.quantity <= 0) {
          rowErrors.push({
            index: idx,
            itemCode: it.catalogItemCode,
            message: "Kuantitas item harus lebih dari 0.",
          });
        }
        if (it.flaggedInactive) {
          rowErrors.push({
            index: idx,
            itemCode: it.catalogItemCode,
            message: "Item katalog berstatus Nonaktif dan harus dihapus sebelum Submit HPS.",
          });
        }
      });

      const budgetExceeded = totalHpsAmount > pr.estimatedAmount;
      const noItems = builtItems.length === 0;

      if (noItems || rowErrors.length > 0 || budgetExceeded) {
        // FSD Step 18a: Submit diblokir, namun draft tetap tersimpan agar isian QS tidak hilang
        hps.sourceTemplateId = sourceTemplateId;
        hps.items = builtItems;
        hps.totalHpsAmount = totalHpsAmount;
        hps.status = isResubmit ? "REVISION" : "DRAFT";
        hps.updatedAt = now;

        const errorMsg = noItems
          ? "Minimal 1 item dari Repository Katalog Aktif wajib ditambahkan sebelum Submit HPS. Draft tetap tersimpan."
          : rowErrors.length > 0
            ? `Ditemukan ${rowErrors.length} kesalahan pada baris item HPS. Perbaiki atau hapus baris bermasalah sebelum Submit (draft tetap tersimpan).`
            : `HARD BLOCK HPS: Total HPS (${formatIDR(totalHpsAmount)}) melebihi Estimasi PR / Budget Hold (${formatIDR(pr.estimatedAmount)}). Submit diblokir dan draft tetap tersimpan.`;

        return {
          status: 400 as const,
          body: {
            ok: false,
            error: errorMsg,
            rowErrors,
            draftSaved: true,
          },
        };
      }
    }

    const nextVersion =
      mode === "submit" && isResubmit ? hps.currentVersion + 1 : hps.currentVersion;

    hps.sourceTemplateId = sourceTemplateId;
    hps.items = builtItems;
    hps.totalHpsAmount = totalHpsAmount;
    hps.currentVersion = nextVersion;
    hps.updatedAt = now;

    if (mode === "submit") {
      hps.status = "WAIT_APPROVAL";
      hps.lastRejectNotes = null;
      hps.lastRejectedByName = null;
      // Aturan FR-07: setiap submit / resubmit setelah reject selalu mulai ulang dari Approval Level 1 (Fixed Matrix)
      hps.approvalSteps = buildFixedHpsApprovalSteps(data.approvalMatrixRules);
      hps.versions.unshift({
        versionNo: nextVersion,
        totalHpsAmount,
        itemCount: builtItems.length,
        submittedAt: now,
        rejectNotes: null,
        rejectedByName: null,
      });

      const firstLevel = hps.approvalSteps[0]?.requiredJobLevel?.toUpperCase() ?? "MANAGER";
      const matchedApprovers = data.users.filter(
        (u) =>
          u.status === "ACTIVE" &&
          u.roles.includes("APPROVER") &&
          u.jobLevel.toUpperCase() === firstLevel,
      );
      const approvers =
        matchedApprovers.length > 0
          ? matchedApprovers
          : data.users.filter(
              (u) => u.status === "ACTIVE" && u.roles.includes("APPROVER"),
            );
      for (const appr of approvers) {
        queueEmailOutbox(data, {
          to: appr.email,
          subject: `[E-Procurement Calpadia] Approval HPS ${pr.prNumber} (v${nextVersion})`,
          bodyText: `${session.fullName} mengajukan HPS versi v${nextVersion} untuk PR ${pr.prNumber} (${pr.title}) senilai ${formatIDR(totalHpsAmount)} (Estimasi PR: ${formatIDR(pr.estimatedAmount)}). Menunggu persetujuan jenjang tetap mulai Level 1.`,
          actionUrl: "/approvals",
        });
      }

      appendAuditLog(data, {
        actorUserId: session.id,
        actorUsername: session.username,
        actorRole: session.roles.join(","),
        ipAddress,
        module: "HPS",
        action: isResubmit ? "RESUBMIT_HPS" : "SUBMIT_HPS",
        entityType: "HPS_DOCUMENT",
        entityId: hps.id,
        newValues: {
          prNumber: pr.prNumber,
          versionNo: nextVersion,
          totalHpsAmount,
          itemCount: builtItems.length,
        },
        notes: `${isResubmit ? "Mengajukan ulang" : "Mengajukan"} HPS v${nextVersion} untuk PR ${pr.prNumber} senilai ${formatIDR(totalHpsAmount)} (mulai dari Approval Level 1).`,
      });

      return {
        status: 200 as const,
        body: {
          ok: true,
          hps,
          message: `HPS v${nextVersion} untuk ${pr.prNumber} berhasil dikirim ke Approval HPS (mulai Level 1).`,
        },
      };
    }

    hps.status = isResubmit ? "REVISION" : "DRAFT";

    appendAuditLog(data, {
      actorUserId: session.id,
      actorUsername: session.username,
      actorRole: session.roles.join(","),
      ipAddress,
      module: "HPS",
      action: "SAVE_DRAFT_HPS",
      entityType: "HPS_DOCUMENT",
      entityId: hps.id,
      newValues: {
        prNumber: pr.prNumber,
        totalHpsAmount,
        itemCount: builtItems.length,
      },
      notes: `Menyimpan draft HPS untuk PR ${pr.prNumber} (${builtItems.length} item, ${formatIDR(totalHpsAmount)}).`,
    });

    return {
      status: 200 as const,
      body: {
        ok: true,
        hps,
        warning:
          totalHpsAmount > pr.estimatedAmount
            ? `Peringatan: Total HPS (${formatIDR(totalHpsAmount)}) melebihi Estimasi PR (${formatIDR(pr.estimatedAmount)}).`
            : hasInactiveItems
              ? "Peringatan: Terdapat item katalog berstatus Nonaktif yang harus dihapus sebelum Submit."
              : null,
        message: "Draft HPS berhasil disimpan.",
      },
    };
  });

  return NextResponse.json(result.body, { status: result.status });
}
