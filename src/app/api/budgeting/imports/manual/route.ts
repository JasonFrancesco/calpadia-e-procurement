import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  isCostCenterUsableForBudget,
  validateBudgetItemsAgainstPagu,
} from "@/lib/domain/budgeting-rules";
import { formatIDR } from "@/lib/format";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import {
  appendAuditLog,
  mutateStore,
  queueEmailOutbox,
  type BudgetImportItemRecord,
} from "@/lib/store";

const manualRowSchema = z
  .object({
    costCenterId: z.string().min(1, "Cost Center wajib dipilih."),
    budgetType: z.enum(["CAPEX", "OPEX", "ADHOC"]),
    budgetName: z.string().trim().max(160).optional().default(""),
    implementationQuarter: z.enum(["Q1", "Q2", "Q3", "Q4"]).nullable().optional().default(null),
    amount: z.coerce.number().min(0, "Mata Anggaran tidak boleh negatif.").optional().default(0),
    adhocAmount: z.coerce.number().min(0, "Nominal Ad-hoc minimal 0.").optional().default(0),
  })
  .superRefine((row, ctx) => {
    if (row.budgetType !== "ADHOC") {
      if (row.budgetName.trim().length < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["budgetName"],
          message: "Nama Anggaran minimal 2 karakter untuk CapEx/OpEx.",
        });
      }
      if (!row.implementationQuarter) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["implementationQuarter"],
          message: "Kuartal wajib dipilih (Q1–Q4) untuk CapEx/OpEx.",
        });
      }
      if (row.amount <= 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["amount"],
          message: "Mata Anggaran wajib lebih dari 0 untuk CapEx/OpEx.",
        });
      }
    }
  });

const manualBudgetSchema = z.object({
  fiscalYear: z.coerce.number().int().min(2020).max(2100),
  items: z.array(manualRowSchema).min(1, "Minimal 1 baris anggaran wajib diisi.").max(200),
});

export async function POST(request: Request) {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["FINANCE_TEAM", "SUPER_ADMIN"])) {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Khusus Tim Finance atau Super Admin." },
      { status: 403 },
    );
  }

  const parsed = manualBudgetSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Isian form input anggaran manual belum valid.",
      },
      { status: 400 },
    );
  }

  const { fiscalYear, items: rawItems } = parsed.data;
  const ipAddress =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";

  const outcome = await mutateStore((data) => {
    const resolvedItems: BudgetImportItemRecord[] = [];
    for (let idx = 0; idx < rawItems.length; idx++) {
      const row = rawItems[idx];
      const cc = data.costCenters.find((c) => c.id === row.costCenterId);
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
            error: `Baris #${idx + 1}: Cost Center yang dipilih tidak ditemukan, belum Aktif, atau sedang diusulkan Nonaktif.`,
          },
        };
      }

      const isAdhoc = row.budgetType === "ADHOC";
      resolvedItems.push({
        costCenterId: cc.id,
        costCenterCode: cc.code,
        costCenterName: cc.name,
        budgetName: isAdhoc ? "" : row.budgetName.trim(),
        budgetType: row.budgetType,
        implementationQuarter: isAdhoc ? null : row.implementationQuarter!,
        itemName: isAdhoc ? "Adhoc" : row.budgetName.trim(),
        annualBudget: row.amount,
        allocatedBudget: row.amount,
        adhocAmount: isAdhoc ? 0 : (row.adhocAmount ?? 0),
      });
    }

    const paguViolations = validateBudgetItemsAgainstPagu({
      fiscalYear,
      costCenters: data.costCenters,
      existingAllocations: data.budgetAllocations,
      incomingItems: resolvedItems.map((it) => ({
        costCenterId: it.costCenterId,
        budgetType: it.budgetType,
        budgetName: it.budgetName ?? it.itemName ?? "",
        implementationQuarter: it.implementationQuarter ?? null,
        allocatedBudget: it.allocatedBudget,
      })),
    });

    if (paguViolations.length > 0) {
      const first = paguViolations[0];
      return {
        status: 400 as const,
        body: {
          ok: false,
          error: `HARD BLOCK: Total Mata Anggaran untuk ${first.costCenterCode} (${first.costCenterName}) menjadi ${formatIDR(first.projectedTotal)}, melebihi Pagu Cost Center sebesar ${formatIDR(first.paguAmount)} (kelebihan ${formatIDR(first.excessAmount)}).`,
        },
      };
    }

    const totalAllocatedAmount = resolvedItems.reduce(
      (s, i) => s + i.allocatedBudget + (i.adhocAmount ?? 0),
      0,
    );
    const record = {
      id: crypto.randomUUID(),
      fiscalYear,
      fileName: `input-manual-anggaran-${fiscalYear}.form`,
      totalRows: resolvedItems.length,
      totalAnnualAmount: totalAllocatedAmount,
      totalAllocatedAmount,
      items: resolvedItems,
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
        subject: `[E-Procurement Calpadia] Menunggu Approval Input Anggaran Manual Tahun ${fiscalYear}`,
        bodyText: `${session.fullName} mengajukan input anggaran manual tahun ${fiscalYear} (${resolvedItems.length} baris, total alokasi ${formatIDR(totalAllocatedAmount)}). Silakan review di List Approval.`,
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
      action: "SUBMIT_MANUAL_BUDGET",
      entityType: "BUDGET_IMPORT_BATCH",
      entityId: record.id,
      newValues: { fiscalYear, totalRows: resolvedItems.length, totalAllocatedAmount },
      notes: `Mengajukan input anggaran manual tahun ${fiscalYear} (${resolvedItems.length} baris) untuk approval Finance Head.`,
    });

    return {
      status: 201 as const,
      body: {
        ok: true,
        data: record,
        message: `Input Anggaran Manual (${resolvedItems.length} baris · ${formatIDR(totalAllocatedAmount)}) berhasil dikirim ke List Approval Finance Head.`,
      },
    };
  });

  return NextResponse.json(outcome.body, { status: outcome.status });
}
