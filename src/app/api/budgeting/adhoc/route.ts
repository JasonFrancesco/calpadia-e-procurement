import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  computeRemainingBudget,
  isAdhocAllocation,
  isCostCenterUsableForBudget,
} from "@/lib/domain/budgeting-rules";
import { formatIDR } from "@/lib/format";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import {
  appendAuditLog,
  mutateStore,
  queueEmailOutbox,
  type BudgetImportItemRecord,
} from "@/lib/store";

const createAdhocSchema = z.object({
  fiscalYear: z.coerce.number().int().min(2020).max(2100),
  costCenterId: z.string().min(1, "Cost Center wajib dipilih."),
  amount: z.coerce.number().positive("Nominal anggaran Ad-hoc wajib lebih dari 0."),
});

export async function POST(request: Request) {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["FINANCE_TEAM", "SUPER_ADMIN"])) {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Khusus Tim Finance atau Super Admin." },
      { status: 403 },
    );
  }

  const parsed = createAdhocSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Isian form Anggaran Ad-hoc belum valid.",
      },
      { status: 400 },
    );
  }

  const { fiscalYear, costCenterId, amount } = parsed.data;
  const ipAddress =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";

  const outcome = await mutateStore((data) => {
    const cc = data.costCenters.find((c) => c.id === costCenterId);
    if (
      !cc ||
      !isCostCenterUsableForBudget(
        { costCenters: data.costCenters, costCenterBatches: data.costCenterBatches },
        cc,
      )
    ) {
      return {
        status: 400 as const,
        body: {
          ok: false,
          error: "Cost Center tidak ditemukan, belum Aktif, atau sedang diusulkan Nonaktif.",
        },
      };
    }

    // Aturan 1: Ad-hoc hanya boleh dibuat di level UNIT
    if (cc.levelType !== "UNIT") {
      return {
        status: 400 as const,
        body: {
          ok: false,
          error: `Anggaran Ad-hoc hanya dapat dibuat pada Cost Center level Unit (${cc.code} adalah level ${cc.levelType === "SUB_UNIT" ? "Sub-unit" : "Sub sub-unit"}). Dana Ad-hoc Unit nantinya dapat dipakai bersama oleh seluruh Sub-unit & Sub sub-unit di bawahnya.`,
        },
      };
    }

    // Aturan 2: 1 Unit hanya memiliki 1 Ad-hoc per Tahun Fiskal
    const existingAdhoc = data.budgetAllocations.find(
      (a) => a.costCenterId === cc.id && a.fiscalYear === fiscalYear && isAdhocAllocation(a),
    );
    if (existingAdhoc) {
      return {
        status: 409 as const,
        body: {
          ok: false,
          error: `Unit ${cc.code} (${cc.name}) sudah memiliki anggaran Ad-hoc untuk tahun ${fiscalYear}. Setiap Unit hanya boleh memiliki 1 Ad-hoc.`,
        },
      };
    }

    const pendingAdhoc = data.budgetImportBatches.find(
      (b) =>
        b.status === "PENDING_APPROVAL" &&
        b.fiscalYear === fiscalYear &&
        b.items.some((it) => it.costCenterId === cc.id && isAdhocAllocation(it)),
    );
    if (pendingAdhoc) {
      return {
        status: 409 as const,
        body: {
          ok: false,
          error: `Unit ${cc.code} (${cc.name}) sudah memiliki pengajuan anggaran Ad-hoc tahun ${fiscalYear} yang sedang menunggu approval Finance Head.`,
        },
      };
    }

    // Aturan 3: Budget Checking — Nominal Ad-hoc tidak boleh melebihi Sisa Pagu Sendiri Unit
    const unitOwnRegularRemaining = data.budgetAllocations
      .filter(
        (a) =>
          a.costCenterId === cc.id &&
          a.fiscalYear === fiscalYear &&
          !isAdhocAllocation(a),
      )
      .reduce((sum, a) => sum + Math.max(0, computeRemainingBudget(a)), 0);

    if (unitOwnRegularRemaining <= 0) {
      return {
        status: 400 as const,
        body: {
          ok: false,
          error: `Budget Checking gagal: Unit ${cc.code} (${cc.name}) belum memiliki Sisa Pagu Sendiri pada tahun ${fiscalYear}. Silakan alokasikan/realokasikan pagu ke level Unit terlebih dahulu.`,
        },
      };
    }
    if (amount > unitOwnRegularRemaining) {
      return {
        status: 400 as const,
        body: {
          ok: false,
          error: `Budget Checking gagal: Nominal Ad-hoc (${formatIDR(amount)}) melebihi Sisa Pagu Sendiri Unit ${cc.code} (${formatIDR(unitOwnRegularRemaining)}). Total pagu Unit tidak boleh terlampaui.`,
        },
      };
    }

    const item: BudgetImportItemRecord = {
      costCenterId: cc.id,
      costCenterCode: cc.code,
      costCenterName: cc.name,
      budgetName: "",
      budgetType: "ADHOC",
      implementationQuarter: null,
      annualBudget: amount,
      allocatedBudget: amount,
    };

    const record = {
      id: crypto.randomUUID(),
      fiscalYear,
      fileName: `anggaran-adhoc-${cc.code}-${fiscalYear}.form`,
      totalRows: 1,
      totalAnnualAmount: amount,
      totalAllocatedAmount: amount,
      items: [item],
      status: "PENDING_APPROVAL" as const,
      uploadedBy: session.id,
      uploadedByName: session.fullName,
      approvedBy: null,
      approvedByName: null,
      rejectReason: null,
      createdAt: new Date().toISOString(),
      decidedAt: null,
    };
    data.budgetImportBatches.unshift(record);

    const financeHeads = data.users.filter(
      (u) => u.status === "ACTIVE" && u.roles.includes("FINANCE_HEAD"),
    );
    for (const fh of financeHeads) {
      queueEmailOutbox(data, {
        to: fh.email,
        subject: `[E-Procurement Calpadia] Menunggu Approval Anggaran Ad-hoc ${cc.code} (${fiscalYear})`,
        bodyText: `${session.fullName} mengajukan Anggaran Ad-hoc untuk Cost Center ${cc.code} (${cc.name}) tahun ${fiscalYear} sebesar ${formatIDR(amount)}. Silakan review di List Approval.`,
        actionUrl: "/approvals",
        meta: { entityType: "BUDGET_IMPORT", batchId: record.id },
      });
    }

    appendAuditLog(data, {
      actorUserId: session.id,
      actorUsername: session.username,
      actorRole: session.roles.join(","),
      ipAddress,
      module: "BUDGETING",
      action: "SUBMIT_ADHOC_BUDGET",
      entityType: "BUDGET_IMPORT_BATCH",
      entityId: record.id,
      newValues: { fiscalYear, costCenterCode: cc.code, amount },
      notes: `Mengajukan Anggaran Ad-hoc untuk ${cc.code} (${cc.name}) tahun ${fiscalYear} sebesar ${formatIDR(amount)} ke Finance Head.`,
    });

    return {
      status: 201 as const,
      body: {
        ok: true,
        data: record,
        message: `Anggaran Ad-hoc untuk ${cc.code} (${formatIDR(amount)}) berhasil dikirim ke List Approval Finance Head.`,
      },
    };
  });

  return NextResponse.json(outcome.body, { status: outcome.status });
}
