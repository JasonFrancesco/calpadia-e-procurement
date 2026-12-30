import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { isVendorSelectionDone } from "@/lib/domain/procurement";
import { formatIDR } from "@/lib/format";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import { appendAuditLog, mutateStore, queueEmailOutbox } from "@/lib/store";

const assignSchema = z.object({
  prId: z.string().min(1, "PR wajib dipilih."),
  assignedQsUserId: z.string().min(1, "Penyusun HPS (QS) wajib dipilih."),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format batas waktu wajib YYYY-MM-DD."),
  assignmentNotes: z.string().trim().max(1000).optional(),
});

export async function POST(request: Request) {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["EPROC_TEAM", "SUPER_ADMIN"])) {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Penugasan Penyusun HPS khusus Tim E-Proc atau Super Admin." },
      { status: 403 },
    );
  }

  const parsed = assignSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? "Payload penugasan HPS tidak valid." },
      { status: 400 },
    );
  }

  const { prId, assignedQsUserId, dueDate, assignmentNotes = "" } = parsed.data;
  const todayStr = new Date().toISOString().slice(0, 10);
  if (dueDate < todayStr) {
    return NextResponse.json(
      { ok: false, error: "Batas waktu penyusunan HPS harus hari ini atau tanggal mendatang." },
      { status: 400 },
    );
  }

  const ipAddress =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";

  const result = await mutateStore((data) => {
    const now = new Date().toISOString();
    const pr = data.purchaseRequisitions.find((p) => p.id === prId);
    if (!pr) {
      return { status: 404 as const, body: { ok: false, error: "PR tidak ditemukan." } };
    }
    if (pr.status !== "APPROVED") {
      return {
        status: 400 as const,
        body: { ok: false, error: "Hanya PR berstatus APPROVED yang dapat ditugaskan penyusunan HPS." },
      };
    }
    if (pr.procurementMethod === "OPEN") {
      const pkg = data.procurementPackages.find((p) => p.prId === pr.id);
      if (!isVendorSelectionDone(pkg)) {
        return {
          status: 403 as const,
          body: {
            ok: false,
            error:
              "PR dengan metode Pengadaan Terbuka wajib menyelesaikan Seleksi Vendor / Prakualifikasi di Modul Pengadaan terlebih dahulu sebelum penyusunan HPS.",
          },
        };
      }
    }

    const existing = data.hpsDocuments.find((h) => h.prId === pr.id);
    if (existing) {
      return {
        status: 409 as const,
        body: { ok: false, error: "PR ini sudah memiliki penugasan penyusunan HPS." },
      };
    }

    const qsUser = data.users.find(
      (u) => u.id === assignedQsUserId && u.status === "ACTIVE" && u.roles.includes("HPS_QS"),
    );
    if (!qsUser) {
      return {
        status: 400 as const,
        body: { ok: false, error: "Pengguna QS yang dipilih tidak aktif atau tidak memiliki role Penyusun HPS." },
      };
    }

    const hps = {
      id: crypto.randomUUID(),
      prId: pr.id,
      hpsNumber: null,
      assignedQsUserId: qsUser.id,
      assignedQsName: qsUser.fullName,
      assignedByEprocId: session.id,
      assignedByEprocName: session.fullName,
      dueDate,
      assignmentNotes,
      sourceTemplateId: null,
      currentVersion: 1,
      totalHpsAmount: 0,
      status: "ASSIGNED" as const,
      items: [],
      approvalSteps: [],
      versions: [],
      lastRejectNotes: null,
      lastRejectedByName: null,
      stampApproverName: null,
      stampApprovedAt: null,
      isPermanentlyLocked: false,
      createdAt: now,
      updatedAt: now,
    };

    data.hpsDocuments.unshift(hps);

    queueEmailOutbox(data, {
      to: qsUser.email,
      subject: `[E-Procurement Calpadia] Penugasan Penyusunan HPS untuk ${pr.prNumber}`,
      bodyText: `Anda ditugaskan oleh ${session.fullName} untuk menyusun HPS atas PR ${pr.prNumber} (${pr.title}, Estimasi Budget Hold: ${formatIDR(pr.estimatedAmount)}). Batas waktu: ${dueDate}.${assignmentNotes ? ` Catatan: ${assignmentNotes}` : ""}`,
      actionUrl: "/hps",
    });

    appendAuditLog(data, {
      actorUserId: session.id,
      actorUsername: session.username,
      actorRole: session.roles.join(","),
      ipAddress,
      module: "HPS",
      action: "ASSIGN_HPS_QS",
      entityType: "HPS_DOCUMENT",
      entityId: hps.id,
      newValues: {
        prId: pr.id,
        prNumber: pr.prNumber,
        assignedQsUserId: qsUser.id,
        dueDate,
      },
      notes: `Menugaskan ${qsUser.fullName} sebagai Penyusun HPS untuk PR ${pr.prNumber} (batas: ${dueDate}).`,
    });

    return {
      status: 201 as const,
      body: {
        ok: true,
        hps,
        message: `Penyusunan HPS untuk ${pr.prNumber} berhasil ditugaskan kepada ${qsUser.fullName}.`,
      },
    };
  });

  return NextResponse.json(result.body, { status: result.status });
}
