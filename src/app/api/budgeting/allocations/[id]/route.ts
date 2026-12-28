import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { isAdhocAllocation } from "@/lib/domain/budgeting-rules";
import { formatIDR } from "@/lib/format";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import { appendAuditLog, mutateStore } from "@/lib/store";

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

    appendAuditLog(data, {
      actorUserId: session.id,
      actorUsername: session.username,
      actorRole: session.roles.join(","),
      ipAddress,
      module: "BUDGETING",
      action: "UPDATE_BUDGET_ALLOCATION",
      entityType: "BUDGET_ALLOCATION",
      entityId: alloc.id,
      oldValues,
      newValues: {
        budgetType: alloc.budgetType,
        budgetName: alloc.budgetName,
        implementationQuarter: alloc.implementationQuarter,
      },
      notes: `Memperbarui rincian mata anggaran ${ccCode} · ${alloc.budgetType} "${alloc.budgetName}" (${alloc.implementationQuarter} ${alloc.fiscalYear}); nominal tetap ${formatIDR(alloc.allocatedAmount)}.`,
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
    const cc = data.costCenters.find((c) => c.id === removed.costCenterId);
    const ccCode = cc?.code ?? "-";
    const now = new Date().toISOString();

    data.budgetLedgerHistories.unshift({
      id: crypto.randomUUID(),
      budgetAllocationId: removed.id,
      budgetPlanId: null,
      costCenterCode: ccCode,
      budgetType: removed.budgetType,
      movementType: "RELEASE_CANCEL",
      amountDelta: -removed.allocatedAmount,
      balanceAfter: 0,
      notes: `Hapus Mata Anggaran [${removed.budgetName} · ${removed.implementationQuarter ?? "Q1"} ${removed.fiscalYear}] (${formatIDR(removed.allocatedAmount)})`,
      actorUsername: session.username,
      createdAt: now,
    });

    appendAuditLog(data, {
      actorUserId: session.id,
      actorUsername: session.username,
      actorRole: session.roles.join(","),
      ipAddress,
      module: "BUDGETING",
      action: "DELETE_BUDGET_ALLOCATION",
      entityType: "BUDGET_ALLOCATION",
      entityId: removed.id,
      oldValues: {
        costCenterCode: ccCode,
        fiscalYear: removed.fiscalYear,
        budgetType: removed.budgetType,
        budgetName: removed.budgetName,
        implementationQuarter: removed.implementationQuarter,
        allocatedAmount: removed.allocatedAmount,
      },
      notes: `Menghapus mata anggaran ${ccCode} · ${removed.budgetType} "${removed.budgetName}" (${removed.implementationQuarter ?? "Q1"} ${removed.fiscalYear}) senilai ${formatIDR(removed.allocatedAmount)}.`,
    });

    return {
      status: 200 as const,
      body: {
        ok: true,
        message: `Mata anggaran "${removed.budgetName}" berhasil dihapus.`,
      },
    };
  });

  return NextResponse.json(outcome.body, { status: outcome.status });
}
