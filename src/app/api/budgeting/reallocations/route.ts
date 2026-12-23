import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  computeCostCenterAvailablePagu,
  computeRemainingBudget,
  isCostCenterUsableForBudget,
  isEligibleReallocationSource,
} from "@/lib/domain/budgeting-rules";
import { formatIDR } from "@/lib/format";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import {
  appendAuditLog,
  mutateStore,
  queueEmailOutbox,
  type BudgetReallocationRecord,
  type BudgetReallocationSourceItem,
} from "@/lib/store";

const sourceSchema = z
  .object({
    sourceCostCenterId: z.string().min(1).optional(),
    sourceAllocationId: z.string().min(1).optional(),
    amount: z.coerce.number().positive("Nominal pemotongan sumber harus lebih dari 0."),
  })
  .refine((v) => Boolean(v.sourceCostCenterId || v.sourceAllocationId), {
    message: "Cost Center sumber wajib dipilih.",
  });

const createReallocationSchema = z.object({
  fiscalYear: z.coerce.number().int().min(2020).max(2100),
  sources: z.array(sourceSchema).min(1, "Minimal 1 Cost Center sumber wajib dipilih.").max(50),
  targetCostCenterId: z.string().min(1, "Cost Center tujuan wajib dipilih."),
  targetBudgetType: z.enum(["CAPEX", "OPEX"]),
  targetBudgetName: z.string().trim().max(160).optional().default(""),
  targetQuarter: z.enum(["Q1", "Q2", "Q3", "Q4"]),
  notes: z.string().trim().max(1000).optional().default(""),
});

export async function POST(request: Request) {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["FINANCE_TEAM", "SUPER_ADMIN"])) {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Khusus Tim Finance atau Super Admin." },
      { status: 403 },
    );
  }

  const parsed = createReallocationSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Isian pengajuan realokasi pagu belum valid.",
      },
      { status: 400 },
    );
  }

  const input = parsed.data;
  const ipAddress =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";

  const outcome = await mutateStore((data) => {
    const targetCc = data.costCenters.find((c) => c.id === input.targetCostCenterId);
    if (
      !targetCc ||
      !isCostCenterUsableForBudget(
        { costCenters: data.costCenters, costCenterBatches: data.costCenterBatches },
        targetCc,
      )
    ) {
      return {
        status: 400 as const,
        body: {
          ok: false,
          error: "Cost Center tujuan tidak ditemukan, belum Aktif, atau sedang diusulkan Nonaktif.",
        },
      };
    }

    const seenSourceCcIds = new Set<string>();
    const seenSourceAllocIds = new Set<string>();
    const resolvedSources: BudgetReallocationSourceItem[] = [];

    for (let i = 0; i < input.sources.length; i++) {
      const s = input.sources[i];

      if (s.sourceCostCenterId) {
        if (seenSourceCcIds.has(s.sourceCostCenterId)) {
          return {
            status: 400 as const,
            body: {
              ok: false,
              error: `Sumber #${i + 1}: Cost Center sumber yang sama tidak boleh dipilih lebih dari sekali.`,
            },
          };
        }
        seenSourceCcIds.add(s.sourceCostCenterId);

        const srcCc = data.costCenters.find((c) => c.id === s.sourceCostCenterId);
        if (!srcCc) {
          return {
            status: 404 as const,
            body: {
              ok: false,
              error: `Sumber #${i + 1}: Cost Center sumber tidak ditemukan.`,
            },
          };
        }
        if (srcCc.id === targetCc.id) {
          return {
            status: 400 as const,
            body: {
              ok: false,
              error: `Sumber #${i + 1} (${srcCc.code}): Cost Center sumber tidak boleh sama dengan Cost Center tujuan.`,
            },
          };
        }
        if (!isEligibleReallocationSource(srcCc, targetCc)) {
          const ruleHint =
            targetCc.levelType === "UNIT"
              ? "Untuk tujuan Unit, sumber hanya boleh dari Unit lain (setingkat) atau Sub-unit di bawah Unit tersebut."
              : targetCc.levelType === "SUB_UNIT"
                ? "Untuk tujuan Sub-unit, sumber hanya boleh dari Sub-unit lain dalam 1 Unit, Unit induknya (1 tingkat di atas), atau Sub sub-unit di bawahnya (1 tingkat di bawah)."
                : "Untuk tujuan Sub sub-unit, sumber hanya boleh dari Sub sub-unit lain dalam 1 lingkup atau Sub-unit induknya (1 tingkat di atas).";
          return {
            status: 400 as const,
            body: {
              ok: false,
              error: `Sumber #${i + 1} (${srcCc.code} — ${srcCc.name}): Tidak memenuhi aturan lingkup realokasi. ${ruleHint}`,
            },
          };
        }

        const ccAllocsWithRemaining = data.budgetAllocations
          .filter((a) => a.costCenterId === srcCc.id && a.fiscalYear === input.fiscalYear)
          .map((a) => ({ alloc: a, remaining: computeRemainingBudget(a) }))
          .filter((item) => item.remaining > 0)
          .sort((a, b) => b.remaining - a.remaining);

        const totalAllocRemaining = ccAllocsWithRemaining.reduce((sum, item) => sum + item.remaining, 0);
        const totalCcRemaining = computeCostCenterAvailablePagu({
          costCenter: srcCc,
          allocations: data.budgetAllocations,
          fiscalYear: input.fiscalYear,
        });
        if (totalCcRemaining <= 0) {
          return {
            status: 400 as const,
            body: {
              ok: false,
              error: `Sumber #${i + 1} (${srcCc.code} — ${srcCc.name}): Tidak memiliki Sisa Pagu Tersedia pada tahun ${input.fiscalYear}.`,
            },
          };
        }
        if (s.amount > totalCcRemaining) {
          return {
            status: 400 as const,
            body: {
              ok: false,
              error: `Sumber #${i + 1} (${srcCc.code} — ${srcCc.name}): Nominal pemotongan (${formatIDR(s.amount)}) melebihi Sisa Pagu Tersedia Cost Center (${formatIDR(totalCcRemaining)}). Dana yang sedang di-hold atau terealisasi tidak dapat dipindahkan.`,
            },
          };
        }

        // Ambil dulu dari Pagu yang belum dirinci ke pos (jika ada), sisanya dari alokasi pos yang tersedia
        const unallocatedPagu = Math.max(0, totalCcRemaining - totalAllocRemaining);
        let remainingToCut = s.amount;
        if (unallocatedPagu > 0 && remainingToCut > 0) {
          const cutFromPagu = Math.min(unallocatedPagu, remainingToCut);
          resolvedSources.push({
            sourceAllocationId: "PAGU_UNALLOCATED",
            sourceCostCenterId: srcCc.id,
            sourceCostCenterCode: srcCc.code,
            sourceCostCenterName: srcCc.name,
            sourceBudgetName: "Pagu Cost Center",
            sourceBudgetType: input.targetBudgetType,
            amount: cutFromPagu,
          });
          remainingToCut -= cutFromPagu;
        }
        for (const { alloc, remaining } of ccAllocsWithRemaining) {
          if (remainingToCut <= 0) break;
          const cut = Math.min(remaining, remainingToCut);
          resolvedSources.push({
            sourceAllocationId: alloc.id,
            sourceCostCenterId: srcCc.id,
            sourceCostCenterCode: srcCc.code,
            sourceCostCenterName: srcCc.name,
            sourceBudgetName: alloc.budgetName,
            sourceBudgetType: alloc.budgetType,
            amount: cut,
          });
          remainingToCut -= cut;
        }
        continue;
      }

      // Fallback backward-compatible jika sourceAllocationId dikirim
      const allocId = s.sourceAllocationId!;
      if (seenSourceAllocIds.has(allocId)) {
        return {
          status: 400 as const,
          body: {
            ok: false,
            error: `Sumber #${i + 1}: Sumber anggaran yang sama tidak boleh dipilih lebih dari sekali.`,
          },
        };
      }
      seenSourceAllocIds.add(allocId);

      const alloc = data.budgetAllocations.find(
        (a) => a.id === allocId && a.fiscalYear === input.fiscalYear,
      );
      if (!alloc) {
        return {
          status: 404 as const,
          body: {
            ok: false,
            error: `Sumber #${i + 1}: Anggaran sumber untuk tahun ${input.fiscalYear} tidak ditemukan.`,
          },
        };
      }

      const remaining = computeRemainingBudget(alloc);
      if (s.amount > remaining) {
        return {
          status: 400 as const,
          body: {
            ok: false,
            error: `Sumber #${i + 1} (${alloc.budgetName}): Nominal pemotongan (${formatIDR(s.amount)}) melebihi Sisa Tersedia (${formatIDR(remaining)}). Dana yang sedang di-hold atau terealisasi tidak dapat dipindahkan.`,
          },
        };
      }

      const srcCc = data.costCenters.find((c) => c.id === alloc.costCenterId);
      resolvedSources.push({
        sourceAllocationId: alloc.id,
        sourceCostCenterId: alloc.costCenterId,
        sourceCostCenterCode: srcCc?.code ?? "-",
        sourceCostCenterName: srcCc?.name ?? "-",
        sourceBudgetName: alloc.budgetName,
        sourceBudgetType: alloc.budgetType,
        amount: s.amount,
      });
    }

    const totalAmount = resolvedSources.reduce((sum, s) => sum + s.amount, 0);
    const resolvedTargetBudgetName =
      input.targetBudgetName.trim() || `Realokasi ${input.targetBudgetType} — ${targetCc.ownName}`;
    const reallocationCode = `REAL-${input.fiscalYear}-${String(
      (data.budgetReallocations?.length ?? 0) + 1,
    ).padStart(4, "0")}`;

    const record: BudgetReallocationRecord = {
      id: crypto.randomUUID(),
      reallocationCode,
      fiscalYear: input.fiscalYear,
      sources: resolvedSources,
      targetCostCenterId: targetCc.id,
      targetCostCenterCode: targetCc.code,
      targetCostCenterName: targetCc.name,
      targetBudgetType: input.targetBudgetType,
      targetBudgetName: resolvedTargetBudgetName,
      targetQuarter: input.targetQuarter,
      totalAmount,
      notes: input.notes,
      status: "PENDING_APPROVAL",
      submittedBy: session.id,
      submittedByName: session.fullName,
      decidedBy: null,
      decidedByName: null,
      decisionNotes: null,
      createdAt: new Date().toISOString(),
      decidedAt: null,
    };

    data.budgetReallocations = data.budgetReallocations ?? [];
    data.budgetReallocations.unshift(record);

    const financeHeads = data.users.filter(
      (u) => u.status === "ACTIVE" && u.roles.includes("FINANCE_HEAD"),
    );
    for (const fh of financeHeads) {
      queueEmailOutbox(data, {
        to: fh.email,
        subject: `[E-Procurement Calpadia] Menunggu Approval Realokasi Pagu ${reallocationCode}`,
        bodyText: `${session.fullName} mengajukan realokasi pagu ${reallocationCode} sebesar ${formatIDR(totalAmount)} dari ${resolvedSources.length} sumber ke ${targetCc.code} (${resolvedTargetBudgetName} · ${input.targetBudgetType} ${input.targetQuarter}). Total Anggaran Perusahaan tetap. Silakan review di List Approval.`,
        actionUrl: "/approvals",
        meta: { entityType: "BUDGET_REALLOCATION", reallocationId: record.id },
      });
    }

    appendAuditLog(data, {
      actorUserId: session.id,
      actorUsername: session.username,
      actorRole: session.roles.join(","),
      ipAddress,
      module: "BUDGETING",
      action: "SUBMIT_BUDGET_REALLOCATION",
      entityType: "BUDGET_REALLOCATION",
      entityId: record.id,
      newValues: {
        reallocationCode,
        totalAmount,
        sourceCount: resolvedSources.length,
        targetCostCenterCode: targetCc.code,
        targetBudgetName: resolvedTargetBudgetName,
      },
      notes: `Mengajukan realokasi pagu ${reallocationCode} sebesar ${formatIDR(totalAmount)} ke ${targetCc.code} (${resolvedTargetBudgetName}) — Total Perusahaan tetap.`,
    });

    return {
      status: 201 as const,
      body: {
        ok: true,
        data: record,
        message: `Pengajuan Realokasi Pagu ${reallocationCode} (${formatIDR(totalAmount)} · Total Perusahaan tetap) berhasil dikirim ke List Approval Finance Head.`,
      },
    };
  });

  return NextResponse.json(outcome.body, { status: outcome.status });
}
