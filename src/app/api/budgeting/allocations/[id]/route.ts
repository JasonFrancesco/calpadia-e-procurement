import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  computeRemainingBudget,
  isAdhocAllocation,
  isAdhocBudgetName,
} from "@/lib/domain/budgeting-rules";
import { formatIDR } from "@/lib/format";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import {
  appendAuditLog,
  generateNextBudgetUid,
  getBudgetUid,
  mutateStore,
} from "@/lib/store";

const updateAllocationSchema = z.object({
  budgetType: z.enum(["CAPEX", "OPEX"]),
  budgetName: z
    .string()
    .trim()
    .min(2, "Nama Anggaran wajib diisi (minimal 2 karakter).")
    .max(200, "Nama Anggaran maksimal 200 karakter."),
  implementationQuarter: z.enum(["Q1", "Q2", "Q3", "Q4"]),
});

const ACTIVE_PLAN_STATUSES = new Set([
  "HOLD_BUDGET_SUBMITTED",
  "USED_IN_PR",
  "PR_APPROVED",
]);

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["FINANCE_TEAM", "SUPER_ADMIN"])) {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Khusus Tim Finance atau Super Admin." },
      { status: 403 },
    );
  }

  const rawBody = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const parsed = updateAllocationSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Data perubahan mata anggaran tidak valid.",
      },
      { status: 400 },
    );
  }

  const { id } = await context.params;
  const input = parsed.data;
  const ipAddress =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";

  const outcome = await mutateStore((data) => {
    const alloc = data.budgetAllocations.find((a) => a.id === id);
    if (!alloc) {
      return {
        status: 404 as const,
        body: { ok: false, error: "Mata anggaran tidak ditemukan." },
      };
    }

    if (isAdhocAllocation(alloc)) {
      return {
        status: 400 as const,
        body: { ok: false, error: "Mata anggaran Ad-hoc tidak dapat diedit." },
      };
    }

    if (isAdhocBudgetName(input.budgetName)) {
      return {
        status: 400 as const,
        body: {
          ok: false,
          error:
            'Nama Anggaran CapEx/OpEx tidak boleh menggunakan kata "Ad-hoc". Gunakan tipe anggaran Adhoc untuk dana Ad-hoc.',
        },
      };
    }

    const pendingImportBatch = data.budgetImportBatches.find(
      (b) => b.status === "PENDING_APPROVAL" && b.fiscalYear === alloc.fiscalYear,
    );
    if (pendingImportBatch) {
      return {
        status: 409 as const,
        body: {
          ok: false,
          error: `Tidak dapat mengedit mata anggaran karena masih ada pengajuan Import/Update Data Anggaran tahun ${alloc.fiscalYear} (${pendingImportBatch.fileName}) yang menunggu approval Finance Head.`,
        },
      };
    }

    if (
      rawBody &&
      "allocatedAmount" in rawBody &&
      rawBody.allocatedAmount !== undefined &&
      Number(rawBody.allocatedAmount) !== alloc.allocatedAmount
    ) {
      return {
        status: 400 as const,
        body: {
          ok: false,
          error:
            "Nominal Mata Anggaran tidak dapat diedit. Gunakan fitur Realokasi Anggaran atau Update Data Anggaran.",
        },
      };
    }

    const pendingRealloc = (data.budgetReallocations ?? []).find(
      (r) =>
        r.status === "PENDING_APPROVAL" &&
        (r.targetAllocationId === alloc.id ||
          r.sources.some((s) => s.sourceAllocationId === alloc.id)),
    );
    if (pendingRealloc) {
      return {
        status: 409 as const,
        body: {
          ok: false,
          error: `Mata anggaran ini sedang terlibat dalam pengajuan realokasi ${pendingRealloc.reallocationCode} yang menunggu approval Finance Head.`,
        },
      };
    }

    const minUsed = alloc.realizedAmount + alloc.heldAmount;
    const hasActivePlans = data.budgetPlans.some(
      (p) =>
        ACTIVE_PLAN_STATUSES.has(p.status) &&
        (p.budgetAllocationId === alloc.id || p.adhocAllocationId === alloc.id),
    );

    if (input.budgetType !== alloc.budgetType && (hasActivePlans || minUsed > 0)) {
      return {
        status: 400 as const,
        body: {
          ok: false,
          error:
            "Tipe anggaran tidak dapat diubah karena mata anggaran ini sudah memiliki Budget Hold atau PR aktif.",
        },
      };
    }

    const dup = data.budgetAllocations.find(
      (other) =>
        other.id !== alloc.id &&
        other.costCenterId === alloc.costCenterId &&
        other.fiscalYear === alloc.fiscalYear &&
        other.budgetType === input.budgetType &&
        (other.implementationQuarter ?? "Q1") === input.implementationQuarter &&
        other.budgetName.trim().toLowerCase() === input.budgetName.trim().toLowerCase(),
    );
    if (dup) {
      return {
        status: 409 as const,
        body: {
          ok: false,
          error: `Mata anggaran "${input.budgetName.trim()}" (${input.budgetType} · ${input.implementationQuarter}) sudah ada pada Cost Center dan tahun ini.`,
        },
      };
    }

    const now = new Date().toISOString();
    const oldValues = {
      budgetType: alloc.budgetType,
      budgetName: alloc.budgetName,
      implementationQuarter: alloc.implementationQuarter,
    };

    const nextName = input.budgetName.trim();
    alloc.budgetType = input.budgetType;
    alloc.budgetName = nextName;
    alloc.implementationQuarter = input.implementationQuarter;
    alloc.updatedAt = now;

    if (oldValues.budgetName !== nextName) {
      for (const plan of data.budgetPlans) {
        if (plan.budgetAllocationId === alloc.id) {
          plan.budgetName = nextName;
        }
      }
    }

    const cc = data.costCenters.find((c) => c.id === alloc.costCenterId);
    const ccCode = cc?.code ?? "-";
    const allocUid = getBudgetUid(alloc);
    const actorLabel = `${session.fullName} (@${session.username})`;
    const diffs: string[] = [];
    if (oldValues.budgetType !== alloc.budgetType) {
      diffs.push(`Tipe ${oldValues.budgetType} → ${alloc.budgetType}`);
    }
    if (oldValues.budgetName !== alloc.budgetName) {
      diffs.push(`Nama "${oldValues.budgetName}" → "${alloc.budgetName}"`);
    }
    if (oldValues.implementationQuarter !== alloc.implementationQuarter) {
      diffs.push(
        `Kuartal ${oldValues.implementationQuarter ?? "-"} → ${alloc.implementationQuarter ?? "-"}`,
      );
    }
    const diffSummary =
      diffs.length > 0 ? diffs.join(", ") : "tidak ada perubahan atribut";

    appendAuditLog(data, {
      actorUserId: session.id,
      actorUsername: session.username,
      actorRole: session.roles.join(","),
      ipAddress,
      module: "BUDGETING",
      action: "UPDATE_BUDGET_ALLOCATION",
      entityType: "BUDGET_ALLOCATION",
      entityId: allocUid,
      oldValues: { uid: allocUid, ...oldValues, allocatedAmount: alloc.allocatedAmount },
      newValues: {
        uid: allocUid,
        budgetType: alloc.budgetType,
        budgetName: alloc.budgetName,
        implementationQuarter: alloc.implementationQuarter,
        allocatedAmount: alloc.allocatedAmount,
      },
      notes: `${actorLabel} mengubah UID ${allocUid} (${ccCode}): ${diffSummary}; Nilai Mata Anggaran tetap ${formatIDR(alloc.allocatedAmount)}.`,
    });

    return {
      status: 200 as const,
      body: {
        ok: true,
        message: "Rincian mata anggaran berhasil diperbarui.",
        data: alloc,
      },
    };
  });

  return NextResponse.json(outcome.body, { status: outcome.status });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["FINANCE_TEAM", "SUPER_ADMIN"])) {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Khusus Tim Finance atau Super Admin." },
      { status: 403 },
    );
  }

  const { id } = await context.params;
  const ipAddress =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";

  const outcome = await mutateStore((data) => {
    const idx = data.budgetAllocations.findIndex((a) => a.id === id);
    if (idx === -1) {
      return {
        status: 404 as const,
        body: { ok: false, error: "Mata anggaran tidak ditemukan." },
      };
    }

    const alloc = data.budgetAllocations[idx];
    if (isAdhocAllocation(alloc)) {
      return {
        status: 400 as const,
        body: { ok: false, error: "Mata anggaran Ad-hoc tidak dapat dihapus." },
      };
    }

    const pendingImportBatch = data.budgetImportBatches.find(
      (b) => b.status === "PENDING_APPROVAL" && b.fiscalYear === alloc.fiscalYear,
    );
    if (pendingImportBatch) {
      return {
        status: 409 as const,
        body: {
          ok: false,
          error: `Tidak dapat menghapus mata anggaran karena masih ada pengajuan Import/Update Data Anggaran tahun ${alloc.fiscalYear} (${pendingImportBatch.fileName}) yang menunggu approval Finance Head.`,
        },
      };
    }

    if (alloc.realizedAmount > 0 || alloc.heldAmount > 0) {
      return {
        status: 409 as const,
        body: {
          ok: false,
          error:
            "Mata anggaran tidak dapat dihapus karena sudah memiliki Budget Hold aktif atau realisasi PR.",
        },
      };
    }

    const activePlan = data.budgetPlans.find(
      (p) =>
        ACTIVE_PLAN_STATUSES.has(p.status) &&
        (p.budgetAllocationId === alloc.id || p.adhocAllocationId === alloc.id),
    );
    if (activePlan) {
      return {
        status: 409 as const,
        body: {
          ok: false,
          error: `Mata anggaran masih terikat dengan rencana belanja aktif (${activePlan.planCode}).`,
        },
      };
    }

    const pendingRealloc = (data.budgetReallocations ?? []).find(
      (r) =>
        r.status === "PENDING_APPROVAL" &&
        (r.targetAllocationId === alloc.id ||
          r.sources.some((s) => s.sourceAllocationId === alloc.id)),
    );
    if (pendingRealloc) {
      return {
        status: 409 as const,
        body: {
          ok: false,
          error: `Mata anggaran sedang terlibat dalam pengajuan realokasi ${pendingRealloc.reallocationCode} yang menunggu approval Finance Head.`,
        },
      };
    }

    const [removed] = data.budgetAllocations.splice(idx, 1);
    const removedUid = getBudgetUid(removed);
    const cc = data.costCenters.find((c) => c.id === removed.costCenterId);
    const ccCode = cc?.code ?? "-";
    const now = new Date().toISOString();
    const actorLabel = `${session.fullName} (@${session.username})`;
    let adhocUidUsed: string | null = null;
    let adhocBefore = 0;
    let adhocAfter = 0;

    if (removed.allocatedAmount > 0) {
      // Pindahkan dana mata anggaran yang dihapus ke kantong Ad-hoc Cost Center yang sama (Total Pagu tetap)
      let adhocAlloc = data.budgetAllocations.find(
        (a) =>
          a.costCenterId === removed.costCenterId &&
          a.fiscalYear === removed.fiscalYear &&
          isAdhocAllocation(a),
      );
      if (!adhocAlloc) {
        adhocAlloc = {
          id: crypto.randomUUID(),
          uid: generateNextBudgetUid(data.budgetAllocations, removed.fiscalYear),
          costCenterId: removed.costCenterId,
          fiscalYear: removed.fiscalYear,
          budgetName: "Ad-hoc",
          budgetType: "ADHOC",
          implementationQuarter: null,
          annualAmount: 0,
          allocatedAmount: 0,
          realizedAmount: 0,
          heldAmount: 0,
          updatedAt: now,
        };
        data.budgetAllocations.push(adhocAlloc);
      }

      adhocBefore = adhocAlloc.allocatedAmount;
      adhocAlloc.budgetName = "Ad-hoc";
      adhocAlloc.budgetType = "ADHOC";
      adhocAlloc.implementationQuarter = null;
      adhocAlloc.annualAmount += removed.allocatedAmount;
      adhocAlloc.allocatedAmount += removed.allocatedAmount;
      adhocAlloc.updatedAt = now;
      adhocAfter = adhocAlloc.allocatedAmount;
      adhocUidUsed = getBudgetUid(adhocAlloc);

      data.budgetLedgerHistories.unshift({
        id: crypto.randomUUID(),
        budgetAllocationId: removed.id,
        budgetPlanId: null,
        costCenterCode: ccCode,
        budgetType: removed.budgetType,
        movementType: "REALLOCATE_OUT",
        amountDelta: -removed.allocatedAmount,
        balanceAfter: 0,
        notes: `Hapus UID ${removedUid} [${removed.budgetName} · ${removed.implementationQuarter ?? "Q1"} ${removed.fiscalYear}] — Nilai Mata Anggaran dipindahkan ke Ad-hoc UID ${adhocUidUsed} (${ccCode})`,
        actorUsername: session.username,
        createdAt: now,
      });

      data.budgetLedgerHistories.unshift({
        id: crypto.randomUUID(),
        budgetAllocationId: adhocAlloc.id,
        budgetPlanId: null,
        costCenterCode: ccCode,
        budgetType: "ADHOC",
        movementType: "REALLOCATE_IN",
        amountDelta: removed.allocatedAmount,
        balanceAfter: computeRemainingBudget(adhocAlloc),
        notes: `Dana masuk ke Ad-hoc UID ${adhocUidUsed} (${ccCode}) dari penghapusan UID ${removedUid} [${removed.budgetName}]: ${formatIDR(adhocBefore)} → ${formatIDR(adhocAfter)} (+${formatIDR(removed.allocatedAmount)})`,
        actorUsername: session.username,
        createdAt: now,
      });
    } else {
      data.budgetLedgerHistories.unshift({
        id: crypto.randomUUID(),
        budgetAllocationId: removed.id,
        budgetPlanId: null,
        costCenterCode: ccCode,
        budgetType: removed.budgetType,
        movementType: "RELEASE_CANCEL",
        amountDelta: 0,
        balanceAfter: 0,
        notes: `Hapus UID ${removedUid} [${removed.budgetName} · ${removed.implementationQuarter ?? "Q1"} ${removed.fiscalYear}] (Rp 0)`,
        actorUsername: session.username,
        createdAt: now,
      });
    }

    appendAuditLog(data, {
      actorUserId: session.id,
      actorUsername: session.username,
      actorRole: session.roles.join(","),
      ipAddress,
      module: "BUDGETING",
      action: "DELETE_BUDGET_ALLOCATION",
      entityType: "BUDGET_ALLOCATION",
      entityId: removedUid,
      oldValues: {
        uid: removedUid,
        costCenterCode: ccCode,
        fiscalYear: removed.fiscalYear,
        budgetType: removed.budgetType,
        budgetName: removed.budgetName,
        implementationQuarter: removed.implementationQuarter,
        allocatedAmount: removed.allocatedAmount,
      },
      newValues: {
        transferredToAdhocUid: adhocUidUsed,
        transferredToAdhocAmount: removed.allocatedAmount,
        adhocBefore,
        adhocAfter,
      },
      notes:
        removed.allocatedAmount > 0 && adhocUidUsed
          ? `${actorLabel} menghapus UID ${removedUid} (${ccCode} · ${removed.budgetType} "${removed.budgetName}", ${removed.implementationQuarter ?? "Q1"} ${removed.fiscalYear}); Nilai Mata Anggaran ${formatIDR(removed.allocatedAmount)} ditransfer ke Ad-hoc UID ${adhocUidUsed} (${formatIDR(adhocBefore)} → ${formatIDR(adhocAfter)}). Total Pagu Perusahaan tetap.`
          : `${actorLabel} menghapus UID ${removedUid} (${ccCode} · ${removed.budgetType} "${removed.budgetName}", ${removed.implementationQuarter ?? "Q1"} ${removed.fiscalYear}).`,
    });

    return {
      status: 200 as const,
      body: {
        ok: true,
        message:
          removed.allocatedAmount > 0
            ? `Mata anggaran "${removed.budgetName}" berhasil dihapus dan dananya (${formatIDR(removed.allocatedAmount)}) otomatis dipindahkan ke Ad-hoc ${ccCode}.`
            : `Mata anggaran "${removed.budgetName}" berhasil dihapus.`,
      },
    };
  });

  return NextResponse.json(outcome.body, { status: outcome.status });
}
