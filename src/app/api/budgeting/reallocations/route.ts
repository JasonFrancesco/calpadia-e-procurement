import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  computeCostCenterAdhocRemaining,
  computeRemainingBudget,
  isAdhocAllocation,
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
  reallocationType: z.enum(["PAGU", "BUDGET"]).optional().default("PAGU"),
  fiscalYear: z.coerce.number().int().min(2020).max(2100),
  sources: z.array(sourceSchema).min(1, "Minimal 1 sumber wajib dipilih.").max(50),
  targetCostCenterId: z.string().min(1, "Cost Center tujuan wajib dipilih."),
  targetAllocationId: z.string().trim().optional().nullable(),
  targetBudgetType: z.enum(["CAPEX", "OPEX"]).optional().default("OPEX"),
  targetBudgetName: z.string().trim().max(160).optional().default(""),
  targetQuarter: z.enum(["Q1", "Q2", "Q3", "Q4"]).optional().default("Q1"),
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

    // Agregasi nominal bila user membagi sumber yang sama pada lebih dari 1 baris (selama akumulasi <= sisa tersedia)
    const mergedSources: typeof input.sources = [];
    const ccIdxMap = new Map<string, number>();
    const allocIdxMap = new Map<string, number>();
    for (const s of input.sources) {
      if (s.sourceCostCenterId) {
        const existingIdx = ccIdxMap.get(s.sourceCostCenterId);
        if (existingIdx !== undefined) {
          mergedSources[existingIdx] = {
            ...mergedSources[existingIdx],
            amount: mergedSources[existingIdx].amount + s.amount,
          };
        } else {
          ccIdxMap.set(s.sourceCostCenterId, mergedSources.length);
          mergedSources.push({ ...s });
        }
      } else if (s.sourceAllocationId) {
        const existingIdx = allocIdxMap.get(s.sourceAllocationId);
        if (existingIdx !== undefined) {
          mergedSources[existingIdx] = {
            ...mergedSources[existingIdx],
            amount: mergedSources[existingIdx].amount + s.amount,
          };
        } else {
          allocIdxMap.set(s.sourceAllocationId, mergedSources.length);
          mergedSources.push({ ...s });
        }
      }
    }

    const resolvedSources: BudgetReallocationSourceItem[] = [];

    for (let i = 0; i < mergedSources.length; i++) {
      const s = mergedSources[i];

      if (s.sourceCostCenterId) {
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
        if (!isEligibleReallocationSource(srcCc, targetCc)) {
          return {
            status: 400 as const,
            body: {
              ok: false,
              error: `Sumber #${i + 1} (${srcCc.code} — ${srcCc.name}): Tidak berada dalam satu lingkup Unit dengan Cost Center tujuan (${targetCc.unitName}).`,
            },
          };
        }

        const adhocAllocs = data.budgetAllocations
          .filter(
            (a) =>
              a.costCenterId === srcCc.id &&
              a.fiscalYear === input.fiscalYear &&
              isAdhocAllocation(a),
          )
          .sort((a, b) => computeRemainingBudget(b) - computeRemainingBudget(a));
        const totalAdhocRemaining = adhocAllocs.reduce(
          (sum, a) => sum + Math.max(0, computeRemainingBudget(a)),
          0,
        );
        if (totalAdhocRemaining <= 0 || adhocAllocs.length === 0) {
          return {
            status: 400 as const,
            body: {
              ok: false,
              error: `Sumber #${i + 1} (${srcCc.code} — ${srcCc.name}): Tidak memiliki Sisa Ad-hoc pada tahun ${input.fiscalYear}.`,
            },
          };
        }
        if (s.amount > totalAdhocRemaining) {
          return {
            status: 400 as const,
            body: {
              ok: false,
              error: `Sumber #${i + 1} (${srcCc.code} — ${srcCc.name}): Nominal pemotongan (${formatIDR(s.amount)}) melebihi Sisa Ad-hoc tersedia (${formatIDR(totalAdhocRemaining)}).`,
            },
          };
        }

        const primaryAdhoc = adhocAllocs[0];
        resolvedSources.push({
          sourceAllocationId: primaryAdhoc.id,
          sourceCostCenterId: srcCc.id,
          sourceCostCenterCode: srcCc.code,
          sourceCostCenterName: srcCc.name,
          sourceBudgetName:
            srcCc.id === targetCc.id ? "Ad-hoc Sendiri (Prioritas)" : "Ad-hoc 1 Lingkup",
          sourceBudgetType: "ADHOC",
          amount: s.amount,
        });
        continue;
      }

      // Realokasi Anggaran (CapEx/OpEx) atau fallback sourceAllocationId
      const allocId = s.sourceAllocationId!;

      const alloc = data.budgetAllocations.find(
        (a) => a.id === allocId && a.fiscalYear === input.fiscalYear,
      );
      if (!alloc) {
        return {
          status: 404 as const,
          body: {
            ok: false,
            error: `Sumber #${i + 1}: Mata anggaran sumber untuk tahun ${input.fiscalYear} tidak ditemukan.`,
          },
        };
      }

      if (input.reallocationType === "BUDGET" && isAdhocAllocation(alloc)) {
        return {
          status: 400 as const,
          body: {
            ok: false,
            error: `Sumber #${i + 1}: Realokasi Anggaran hanya boleh mengambil dari mata anggaran CapEx atau OpEx (bukan Ad-hoc).`,
          },
        };
      }

      if (input.targetAllocationId && alloc.id === input.targetAllocationId) {
        return {
          status: 400 as const,
          body: {
            ok: false,
            error: `Sumber #${i + 1} (${alloc.budgetName}): Mata anggaran sumber tidak boleh sama dengan mata anggaran tujuan.`,
          },
        };
      }

      const srcCc = data.costCenters.find((c) => c.id === alloc.costCenterId);
      if (!srcCc || !isEligibleReallocationSource(srcCc, targetCc)) {
        return {
          status: 400 as const,
          body: {
            ok: false,
            error: `Sumber #${i + 1} (${srcCc?.code ?? "-"} — ${alloc.budgetName}): Mata anggaran sumber harus berada dalam 1 lingkup Unit/Divisi dengan Cost Center tujuan (${targetCc.unitName}).`,
          },
        };
      }

      const remaining = computeRemainingBudget(alloc);
      if (remaining <= 0) {
        return {
          status: 400 as const,
          body: {
            ok: false,
            error: `Sumber #${i + 1} (${alloc.budgetName}): Tidak memiliki Sisa Tersedia pada tahun ${input.fiscalYear}.`,
          },
        };
      }
      if (s.amount > remaining) {
        return {
          status: 400 as const,
          body: {
            ok: false,
            error: `Sumber #${i + 1} (${alloc.budgetName}): Nominal pemotongan (${formatIDR(s.amount)}) melebihi Sisa Tersedia (${formatIDR(remaining)}). Dana yang sedang di-hold atau terealisasi tidak dapat dipindahkan.`,
          },
        };
      }

      resolvedSources.push({
        sourceAllocationId: alloc.id,
        sourceCostCenterId: alloc.costCenterId,
        sourceCostCenterCode: srcCc.code,
        sourceCostCenterName: srcCc.name,
        sourceBudgetName: alloc.budgetName,
        sourceBudgetType: alloc.budgetType,
        amount: s.amount,
      });
    }

    const isBudgetMode = input.reallocationType === "BUDGET";

    // Validasi Prioritas #1 khusus Realokasi Pagu (Ad-hoc)
    if (!isBudgetMode) {
      const ownAdhocRemaining = computeCostCenterAdhocRemaining(
        data.budgetAllocations,
        targetCc.id,
        input.fiscalYear,
      );
      const ownAdhocTaken = resolvedSources
        .filter((x) => x.sourceCostCenterId === targetCc.id)
        .reduce((sum, x) => sum + x.amount, 0);
      const usesOtherCcAdhoc = resolvedSources.some((x) => x.sourceCostCenterId !== targetCc.id);

      if (usesOtherCcAdhoc && ownAdhocRemaining > 0 && ownAdhocTaken < ownAdhocRemaining) {
        return {
          status: 400 as const,
          body: {
            ok: false,
            error: `Prioritas Ad-hoc Sendiri: ${targetCc.code} (${targetCc.ownName}) masih memiliki Sisa Ad-hoc sendiri sebesar ${formatIDR(ownAdhocRemaining)}. Wajib mengambil habis Ad-hoc sendiri terlebih dahulu sebelum mengambil dari Ad-hoc Cost Center lain dalam satu lingkup.`,
          },
        };
      }
    }

    // Validasi Mata Anggaran tujuan
    let resolvedTargetAllocId: string | null = null;
    let resolvedTargetBudgetType: "CAPEX" | "OPEX" = input.targetBudgetType;
    let resolvedTargetBudgetName =
      input.targetBudgetName.trim() || `Realokasi ${isBudgetMode ? "Anggaran" : "Pagu"} — ${targetCc.ownName}`;
    let resolvedTargetQuarter: "Q1" | "Q2" | "Q3" | "Q4" = input.targetQuarter;

    if (input.targetAllocationId) {
      const tAlloc = data.budgetAllocations.find(
        (a) =>
          a.id === input.targetAllocationId &&
          a.costCenterId === targetCc.id &&
          a.fiscalYear === input.fiscalYear &&
          !isAdhocAllocation(a),
      );
      if (!tAlloc) {
        return {
          status: 400 as const,
          body: {
            ok: false,
            error: "Mata Anggaran tujuan tidak ditemukan pada Cost Center dan Tahun Fiskal tersebut.",
          },
        };
      }
      resolvedTargetAllocId = tAlloc.id;
      resolvedTargetBudgetType = tAlloc.budgetType === "CAPEX" ? "CAPEX" : "OPEX";
      resolvedTargetBudgetName = tAlloc.budgetName;
      resolvedTargetQuarter = tAlloc.implementationQuarter ?? "Q1";
    } else if (isBudgetMode) {
      if (input.targetBudgetName.trim().length < 2) {
        return {
          status: 400 as const,
          body: {
            ok: false,
            error: "Pilih Mata Anggaran tujuan yang sudah ada atau isi Nama Anggaran baru (min. 2 karakter).",
          },
        };
      }
    }

    const totalAmount = resolvedSources.reduce((sum, s) => sum + s.amount, 0);
    const codePrefix = isBudgetMode ? "REAL-ANG" : "REAL";
    const reallocationCode = `${codePrefix}-${input.fiscalYear}-${String(
      (data.budgetReallocations?.length ?? 0) + 1,
    ).padStart(4, "0")}`;

    const record: BudgetReallocationRecord = {
      id: crypto.randomUUID(),
      reallocationCode,
      reallocationType: input.reallocationType,
      fiscalYear: input.fiscalYear,
      sources: resolvedSources,
      targetCostCenterId: targetCc.id,
      targetCostCenterCode: targetCc.code,
      targetCostCenterName: targetCc.name,
      targetAllocationId: resolvedTargetAllocId,
      targetBudgetType: resolvedTargetBudgetType,
      targetBudgetName: resolvedTargetBudgetName,
      targetQuarter: resolvedTargetQuarter,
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
