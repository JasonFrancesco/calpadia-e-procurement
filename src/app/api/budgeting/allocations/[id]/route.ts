import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { isAdhocAllocation } from "@/lib/domain/budgeting-rules";
import { formatIDR } from "@/lib/format";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import { appendAuditLog, mutateStore } from "@/lib/store";

const updateAllocationSchema = z.object({
  budgetType: z.enum(["CAPEX", "OPEX", "ADHOC"]),
  budgetName: z.string().trim().max(200),
  implementationQuarter: z.enum(["Q1", "Q2", "Q3", "Q4"]).nullable(),
  allocatedAmount: z.coerce.number().min(0, "Mata Anggaran tidak boleh negatif."),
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

  const parsed = updateAllocationSchema.safeParse(await request.json().catch(() => null));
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

    const currentlyAdhoc = isAdhocAllocation(alloc);
    if (currentlyAdhoc && input.budgetType !== "ADHOC") {
      return {
        status: 400 as const,
        body: { ok: false, error: "Tipe anggaran Ad-hoc tidak dapat diubah menjadi CapEx/OpEx." },
      };
    }
    if (!currentlyAdhoc && input.budgetType === "ADHOC") {
      return {
        status: 400 as const,
        body: { ok: false, error: "Tipe anggaran CapEx/OpEx tidak dapat diubah menjadi Ad-hoc." },
      };
    }

    const minUsed = alloc.realizedAmount + alloc.heldAmount;
    if (input.allocatedAmount < minUsed) {
      return {
        status: 400 as const,
        body: {
          ok: false,
          error: `Mata Anggaran tidak boleh lebih kecil dari total yang sudah terpakai & di-hold (${formatIDR(minUsed)}).`,
        },
      };
    }

    const hasActivePlans = data.budgetPlans.some(
      (p) =>
        ACTIVE_PLAN_STATUSES.has(p.status) &&
        (p.budgetAllocationId === alloc.id || p.adhocAllocationId === alloc.id),
    );

    if (!currentlyAdhoc) {
      if (input.budgetName.trim().length < 2) {
        return {
          status: 400 as const,
          body: { ok: false, error: "Nama Anggaran wajib diisi (minimal 2 karakter)." },
        };
      }
      if (!input.implementationQuarter) {
        return {
          status: 400 as const,
          body: { ok: false, error: "Kuartal wajib dipilih (Q1–Q4) untuk tipe CapEx/OpEx." },
        };
      }
      if (input.allocatedAmount <= 0) {
        return {
          status: 400 as const,
          body: { ok: false, error: "Mata Anggaran wajib lebih dari 0 untuk tipe CapEx/OpEx." },
        };
      }
      if (input.budgetType !== alloc.budgetType && (hasActivePlans || minUsed > 0)) {
        return {
          status: 400 as const,
          body: {
            ok: false,
            error:
              "Tipe anggaran tidak dapat diubah karena pos ini sudah memiliki Budget Hold atau PR aktif.",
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
    }

    const now = new Date().toISOString();
    const oldValues = {
      budgetType: alloc.budgetType,
      budgetName: alloc.budgetName,
      implementationQuarter: alloc.implementationQuarter,
      allocatedAmount: alloc.allocatedAmount,
    };

    const nextName = currentlyAdhoc ? "" : input.budgetName.trim();
    const nextQuarter = currentlyAdhoc ? null : input.implementationQuarter;
    const nextType = currentlyAdhoc ? "ADHOC" : input.budgetType;
    const amountDelta = input.allocatedAmount - alloc.allocatedAmount;

    alloc.budgetType = nextType;
    alloc.budgetName = nextName;
    alloc.implementationQuarter = nextQuarter;
    alloc.allocatedAmount = input.allocatedAmount;
    alloc.annualAmount = input.allocatedAmount;
    alloc.updatedAt = now;

    if (!currentlyAdhoc && oldValues.budgetName !== nextName) {
      for (const plan of data.budgetPlans) {
        if (plan.budgetAllocationId === alloc.id) {
          plan.budgetName = nextName;
        }
      }
    }

    const cc = data.costCenters.find((c) => c.id === alloc.costCenterId);
    const ccCode = cc?.code ?? "-";
    const remainingAfter = Math.max(
      0,
      alloc.allocatedAmount - alloc.realizedAmount - alloc.heldAmount,
    );

    if (amountDelta !== 0) {
      data.budgetLedgerHistories.unshift({
        id: crypto.randomUUID(),
        budgetAllocationId: alloc.id,
        budgetPlanId: null,
        costCenterCode: ccCode,
        budgetType: alloc.budgetType,
        movementType: "ALLOCATE",
        amountDelta,
        balanceAfter: remainingAfter,
        notes: currentlyAdhoc
          ? `Edit Anggaran Ad-hoc ${ccCode} [${alloc.fiscalYear}]: ${formatIDR(oldValues.allocatedAmount)} → ${formatIDR(alloc.allocatedAmount)}`
          : `Edit Mata Anggaran [${alloc.budgetName} · ${alloc.implementationQuarter} ${alloc.fiscalYear}]: ${formatIDR(oldValues.allocatedAmount)} → ${formatIDR(alloc.allocatedAmount)}`,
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
      action: "UPDATE_BUDGET_ALLOCATION",
      entityType: "BUDGET_ALLOCATION",
      entityId: alloc.id,
      oldValues,
      newValues: {
        budgetType: alloc.budgetType,
        budgetName: alloc.budgetName,
        implementationQuarter: alloc.implementationQuarter,
        allocatedAmount: alloc.allocatedAmount,
      },
      notes: currentlyAdhoc
        ? `Memperbarui dana Ad-hoc ${ccCode} (${alloc.fiscalYear}) menjadi ${formatIDR(alloc.allocatedAmount)}.`
        : `Memperbarui mata anggaran ${ccCode} · ${alloc.budgetType} "${alloc.budgetName}" (${alloc.implementationQuarter} ${alloc.fiscalYear}) menjadi ${formatIDR(alloc.allocatedAmount)}.`,
    });

    return {
      status: 200 as const,
      body: {
        ok: true,
        message: "Mata anggaran berhasil diperbarui.",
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
    const isAdhoc = isAdhocAllocation(removed);

    data.budgetLedgerHistories.unshift({
      id: crypto.randomUUID(),
      budgetAllocationId: removed.id,
      budgetPlanId: null,
      costCenterCode: ccCode,
      budgetType: removed.budgetType,
      movementType: "RELEASE_CANCEL",
      amountDelta: -removed.allocatedAmount,
      balanceAfter: 0,
      notes: isAdhoc
        ? `Hapus Anggaran Ad-hoc ${ccCode} [${removed.fiscalYear}] (${formatIDR(removed.allocatedAmount)})`
        : `Hapus Mata Anggaran [${removed.budgetName} · ${removed.implementationQuarter ?? "Q1"} ${removed.fiscalYear}] (${formatIDR(removed.allocatedAmount)})`,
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
      notes: isAdhoc
        ? `Menghapus mata anggaran Ad-hoc ${ccCode} (${removed.fiscalYear}) senilai ${formatIDR(removed.allocatedAmount)}.`
        : `Menghapus mata anggaran ${ccCode} · ${removed.budgetType} "${removed.budgetName}" (${removed.implementationQuarter ?? "Q1"} ${removed.fiscalYear}) senilai ${formatIDR(removed.allocatedAmount)}.`,
    });

    return {
      status: 200 as const,
      body: {
        ok: true,
        message: isAdhoc
          ? `Mata anggaran Ad-hoc (${ccCode}) berhasil dihapus.`
          : `Mata anggaran "${removed.budgetName}" berhasil dihapus.`,
      },
    };
  });

  return NextResponse.json(outcome.body, { status: outcome.status });
}
