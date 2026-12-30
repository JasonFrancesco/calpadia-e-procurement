import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  computeCostCenterAdhocRemaining,
  computeRemainingBudget,
  isAdhocAllocation,
  isAdhocBudgetName,
  isCostCenterUsableForBudget,
  isEligibleReallocationSource,
} from "@/lib/domain/budgeting-rules";
import { formatIDR } from "@/lib/format";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import {
  appendAuditLog,
  getBudgetUid,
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
  targetBudgetType: z.enum(["CAPEX", "OPEX", "ADHOC"]).optional().default("OPEX"),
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
        error: parsed.error.issues[0]?.message ?? "Isian pengajuan realokasi anggaran belum valid.",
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

    // Hitung reservasi dana dari pengajuan realokasi lain yang masih PENDING_APPROVAL pada tahun fiskal yang sama
    const pendingOutByAllocId = new Map<string, number>();
    const pendingOutByAdhocCcId = new Map<string, number>();
    for (const r of data.budgetReallocations ?? []) {
      if (r.status !== "PENDING_APPROVAL" || r.fiscalYear !== input.fiscalYear) continue;
      for (const s of r.sources) {
        pendingOutByAllocId.set(
          s.sourceAllocationId,
          (pendingOutByAllocId.get(s.sourceAllocationId) ?? 0) + s.amount,
        );
        if (s.sourceBudgetType === "ADHOC") {
          pendingOutByAdhocCcId.set(
            s.sourceCostCenterId,
            (pendingOutByAdhocCcId.get(s.sourceCostCenterId) ?? 0) + s.amount,
          );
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
        const rawAdhocRemaining = adhocAllocs.reduce(
          (sum, a) => sum + Math.max(0, computeRemainingBudget(a)),
          0,
        );
        const pendingAdhocOut = pendingOutByAdhocCcId.get(srcCc.id) ?? 0;
        const totalAdhocRemaining = Math.max(0, rawAdhocRemaining - pendingAdhocOut);
        if (totalAdhocRemaining <= 0 || adhocAllocs.length === 0) {
          return {
            status: 400 as const,
            body: {
              ok: false,
              error:
                pendingAdhocOut > 0
                  ? `Sumber #${i + 1} (${srcCc.code} — ${srcCc.name}): Seluruh Sisa Ad-hoc (${formatIDR(pendingAdhocOut)}) sedang diajukan pada realokasi lain yang menunggu approval.`
                  : `Sumber #${i + 1} (${srcCc.code} — ${srcCc.name}): Tidak memiliki Sisa Ad-hoc pada tahun ${input.fiscalYear}.`,
            },
          };
        }
        if (s.amount > totalAdhocRemaining) {
          return {
            status: 400 as const,
            body: {
              ok: false,
              error: `Sumber #${i + 1} (${srcCc.code} — ${srcCc.name}): Nominal pemotongan (${formatIDR(s.amount)}) melebihi Sisa Ad-hoc tersedia (${formatIDR(totalAdhocRemaining)}${pendingAdhocOut > 0 ? `, sudah terpakai ${formatIDR(pendingAdhocOut)} di pengajuan realokasi pending` : ""}).`,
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

      const rawRemaining = computeRemainingBudget(alloc);
      const pendingReserved = pendingOutByAllocId.get(alloc.id) ?? 0;
      const remaining = Math.max(0, rawRemaining - pendingReserved);
      if (remaining <= 0) {
        return {
          status: 400 as const,
          body: {
            ok: false,
            error:
              pendingReserved > 0
                ? `Sumber #${i + 1} (${alloc.budgetName}): Seluruh sisa dana (${formatIDR(pendingReserved)}) sedang diajukan pada pengajuan realokasi lain yang menunggu approval Finance Head.`
                : `Sumber #${i + 1} (${alloc.budgetName}): Tidak memiliki Sisa Tersedia pada tahun ${input.fiscalYear}.`,
          },
        };
      }
      if (s.amount > remaining) {
        return {
          status: 400 as const,
          body: {
            ok: false,
            error: `Sumber #${i + 1} (${alloc.budgetName}): Nominal pemotongan (${formatIDR(s.amount)}) melebihi Sisa Tersedia (${formatIDR(remaining)}${pendingReserved > 0 ? `, karena ${formatIDR(pendingReserved)} sedang direservasi pengajuan realokasi pending` : ""}). Dana yang sedang di-hold, direalokasi pending, atau terealisasi tidak dapat dipindahkan.`,
          },
        };
      }

      resolvedSources.push({
        sourceAllocationId: alloc.id,
        sourceCostCenterId: alloc.costCenterId,
        sourceCostCenterCode: srcCc.code,
        sourceCostCenterName: srcCc.name,
        sourceBudgetName: isAdhocAllocation(alloc)
          ? alloc.costCenterId === targetCc.id
            ? "Ad-hoc Sendiri (Prioritas)"
            : "Ad-hoc 1 Lingkup"
          : alloc.budgetName,
        sourceBudgetType: isAdhocAllocation(alloc) ? "ADHOC" : alloc.budgetType,
        amount: s.amount,
      });
    }

    const isBudgetMode = input.reallocationType === "BUDGET";

    // Deteksi apakah tujuan adalah kantong Ad-hoc milik Cost Center tujuan
    const targetAllocCandidate = input.targetAllocationId
      ? data.budgetAllocations.find(
          (a) =>
            a.id === input.targetAllocationId &&
            a.costCenterId === targetCc.id &&
            a.fiscalYear === input.fiscalYear,
        )
      : null;
    const isTargetAdhoc =
      input.targetBudgetType === "ADHOC" ||
      Boolean(targetAllocCandidate && isAdhocAllocation(targetAllocCandidate));

    // Cegah sumber == tujuan Ad-hoc pada Cost Center yang sama
    if (
      isTargetAdhoc &&
      resolvedSources.some(
        (x) => x.sourceCostCenterId === targetCc.id && x.sourceBudgetType === "ADHOC",
      )
    ) {
      return {
        status: 400 as const,
        body: {
          ok: false,
          error: `Ad-hoc milik ${targetCc.code} tidak dapat menjadi sumber sekaligus tujuan realokasi.`,
        },
      };
    }

    // Helper sisa Ad-hoc tersedia pada sebuah CC (sudah dikurangi reservasi realokasi pending)
    const getAvailableAdhocForCc = (ccId: string): number => {
      const raw = computeCostCenterAdhocRemaining(
        data.budgetAllocations,
        ccId,
        input.fiscalYear,
      );
      const pending = pendingOutByAdhocCcId.get(ccId) ?? 0;
      return Math.max(0, raw - pending);
    };

    // Validasi Prioritas #1: Ad-hoc milik CC Tujuan sendiri wajib dihabiskan dulu sebelum memotong sumber lain
    // (dikecualikan jika tujuan realokasi itu sendiri adalah menambah Ad-hoc CC Tujuan)
    if (!isTargetAdhoc) {
      const ownAdhocRemaining = getAvailableAdhocForCc(targetCc.id);
      const ownAdhocTaken = resolvedSources
        .filter((x) => x.sourceCostCenterId === targetCc.id && x.sourceBudgetType === "ADHOC")
        .reduce((sum, x) => sum + x.amount, 0);
      const usesNonOwnAdhocSource = resolvedSources.some(
        (x) => !(x.sourceCostCenterId === targetCc.id && x.sourceBudgetType === "ADHOC"),
      );

      if (usesNonOwnAdhocSource && ownAdhocRemaining > 0 && ownAdhocTaken < ownAdhocRemaining) {
        return {
          status: 400 as const,
          body: {
            ok: false,
            error: `Prioritas #1 (Ad-hoc Sendiri): ${targetCc.code} (${targetCc.ownName}) masih memiliki Sisa Ad-hoc sendiri sebesar ${formatIDR(ownAdhocRemaining)}. Wajib mengambil habis Ad-hoc sendiri terlebih dahulu sebelum memotong sumber anggaran lain.`,
          },
        };
      }
    }

    // Validasi Prioritas #2: Jika memotong CapEx/OpEx suatu CC sumber, Ad-hoc milik CC sumber tersebut wajib dihabiskan dulu
    // (jika tujuan = Ad-hoc targetCc sendiri, izinkan memotong CapEx/OpEx milik targetCc tanpa memotong Ad-hoc targetCc)
    const regularSourceCcIds = Array.from(
      new Set(
        resolvedSources
          .filter((x) => x.sourceBudgetType !== "ADHOC")
          .map((x) => x.sourceCostCenterId),
      ),
    );
    for (const srcCcId of regularSourceCcIds) {
      if (isTargetAdhoc && srcCcId === targetCc.id) continue;
      const srcAdhocRemaining = getAvailableAdhocForCc(srcCcId);
      if (srcAdhocRemaining <= 0) continue;
      const srcAdhocTaken = resolvedSources
        .filter((x) => x.sourceCostCenterId === srcCcId && x.sourceBudgetType === "ADHOC")
        .reduce((sum, x) => sum + x.amount, 0);
      if (srcAdhocTaken < srcAdhocRemaining) {
        const srcCcRec = data.costCenters.find((c) => c.id === srcCcId);
        return {
          status: 400 as const,
          body: {
            ok: false,
            error: `Prioritas Ad-hoc Sumber: ${srcCcRec?.code ?? srcCcId} (${srcCcRec?.ownName ?? "-"}) masih memiliki Sisa Ad-hoc sebesar ${formatIDR(srcAdhocRemaining)}. Wajib mengambil habis Ad-hoc ${srcCcRec?.code ?? "CC sumber"} terlebih dahulu sebelum memotong mata anggaran CapEx/OpEx miliknya.`,
          },
        };
      }
    }

    // Validasi Mata Anggaran tujuan
    let resolvedTargetAllocId: string | null = null;
    let resolvedTargetBudgetType: "CAPEX" | "OPEX" | "ADHOC" = isTargetAdhoc
      ? "ADHOC"
      : input.targetBudgetType === "CAPEX"
        ? "CAPEX"
        : "OPEX";
    let resolvedTargetBudgetName = isTargetAdhoc
      ? "Ad-hoc"
      : input.targetBudgetName.trim() ||
        `Realokasi ${isBudgetMode ? "Anggaran" : "Pagu"} — ${targetCc.ownName}`;
    let resolvedTargetQuarter: "Q1" | "Q2" | "Q3" | "Q4" = input.targetQuarter;

    if (isTargetAdhoc) {
      const existingAdhocTarget =
        (targetAllocCandidate && isAdhocAllocation(targetAllocCandidate)
          ? targetAllocCandidate
          : null) ??
        data.budgetAllocations.find(
          (a) =>
            a.costCenterId === targetCc.id &&
            a.fiscalYear === input.fiscalYear &&
            isAdhocAllocation(a),
        ) ??
        null;
      resolvedTargetAllocId = existingAdhocTarget?.id ?? null;
      resolvedTargetBudgetType = "ADHOC";
      resolvedTargetBudgetName = "Ad-hoc";
      resolvedTargetQuarter = "Q1";
    } else if (input.targetAllocationId) {
      const tAlloc = targetAllocCandidate && !isAdhocAllocation(targetAllocCandidate)
        ? targetAllocCandidate
        : null;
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
      const trimmedNewName = input.targetBudgetName.trim();
      if (trimmedNewName.length < 2) {
        return {
          status: 400 as const,
          body: {
            ok: false,
            error: "Pilih Mata Anggaran tujuan yang sudah ada atau isi Nama Anggaran baru (min. 2 karakter).",
          },
        };
      }
      if (isAdhocBudgetName(trimmedNewName)) {
        return {
          status: 400 as const,
          body: {
            ok: false,
            error:
              'Nama Anggaran baru CapEx/OpEx tidak boleh menggunakan kata "Ad-hoc".',
          },
        };
      }
      const existingSameTarget = data.budgetAllocations.find(
        (a) =>
          a.costCenterId === targetCc.id &&
          a.fiscalYear === input.fiscalYear &&
          !isAdhocAllocation(a) &&
          a.budgetType === input.targetBudgetType &&
          (a.implementationQuarter ?? "Q1") === input.targetQuarter &&
          a.budgetName.trim().toLowerCase() === trimmedNewName.toLowerCase(),
      );
      if (existingSameTarget) {
        return {
          status: 409 as const,
          body: {
            ok: false,
            error: `Mata anggaran "${trimmedNewName}" (${input.targetBudgetType} · ${input.targetQuarter}) sudah ada pada Cost Center ${targetCc.code}. Gunakan fitur Realokasi Anggaran untuk menambah dananya.`,
          },
        };
      }
      const pendingSameTarget = (data.budgetReallocations ?? []).find(
        (r) =>
          r.status === "PENDING_APPROVAL" &&
          r.reallocationType === "BUDGET" &&
          !r.targetAllocationId &&
          r.targetCostCenterId === targetCc.id &&
          r.fiscalYear === input.fiscalYear &&
          r.targetBudgetType === input.targetBudgetType &&
          r.targetQuarter === input.targetQuarter &&
          r.targetBudgetName.trim().toLowerCase() === trimmedNewName.toLowerCase(),
      );
      if (pendingSameTarget) {
        return {
          status: 409 as const,
          body: {
            ok: false,
            error: `Pengajuan mata anggaran baru "${trimmedNewName}" (${input.targetBudgetType} · ${input.targetQuarter}) sudah menunggu approval (${pendingSameTarget.reallocationCode}).`,
          },
        };
      }
    }

    const totalAmount = resolvedSources.reduce((sum, s) => sum + s.amount, 0);
    const codePrefix = isBudgetMode ? "REAL-ANG" : "REAL";
    const seqPattern = new RegExp(`^${codePrefix}-${input.fiscalYear}-(\\d+)$`);
    let maxSeq = 0;
    for (const r of data.budgetReallocations ?? []) {
      const m = seqPattern.exec(r.reallocationCode);
      if (m) {
        const n = Number(m[1]);
        if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
      }
    }
    const reallocationCode = `${codePrefix}-${input.fiscalYear}-${String(maxSeq + 1).padStart(4, "0")}`;
    const reallocLabel = isBudgetMode ? "Realokasi Anggaran" : "Realokasi Pagu";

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
        subject: `[E-Procurement Calpadia] Menunggu Approval ${reallocLabel} ${reallocationCode}`,
        bodyText: `${session.fullName} mengajukan ${reallocLabel.toLowerCase()} ${reallocationCode} sebesar ${formatIDR(totalAmount)} dari ${resolvedSources.length} sumber ke ${targetCc.code} (${resolvedTargetBudgetName} · ${resolvedTargetBudgetType} ${resolvedTargetQuarter}). Total Anggaran Perusahaan tetap. Silakan review di List Approval.`,
        actionUrl: "/approvals",
        meta: { entityType: "BUDGET_REALLOCATION", reallocationId: record.id },
      });
    }

    const actorLabel = `${session.fullName} (@${session.username})`;
    const sourceUidsText = resolvedSources
      .map((s) => {
        const a = data.budgetAllocations.find((x) => x.id === s.sourceAllocationId);
        return `UID ${getBudgetUid(a)} (${s.sourceCostCenterCode} · ${s.sourceBudgetName}: -${formatIDR(s.amount)})`;
      })
      .join(" + ");
    const targetAllocRec = resolvedTargetAllocId
      ? data.budgetAllocations.find((x) => x.id === resolvedTargetAllocId)
      : null;
    const targetText = targetAllocRec
      ? `UID ${getBudgetUid(targetAllocRec)} (${targetCc.code} · ${resolvedTargetBudgetName})`
      : `${targetCc.code} · "${resolvedTargetBudgetName}" [Anggaran Baru]`;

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
        submittedBy: actorLabel,
        totalAmount,
        sourceCount: resolvedSources.length,
        targetCostCenterCode: targetCc.code,
        targetBudgetName: resolvedTargetBudgetName,
        targetUid: targetAllocRec ? getBudgetUid(targetAllocRec) : null,
      },
      notes: `${actorLabel} mengajukan ${reallocLabel} ${reallocationCode} sebesar ${formatIDR(totalAmount)}: dari ${sourceUidsText} → ${targetText} (menunggu approval Finance Head; Total Pagu Perusahaan tetap).`,
    });

    return {
      status: 201 as const,
      body: {
        ok: true,
        data: record,
        message: `Pengajuan ${reallocLabel} ${reallocationCode} (${formatIDR(totalAmount)} · Total Perusahaan tetap) berhasil dikirim ke List Approval Finance Head.`,
      },
    };
  });

  return NextResponse.json(outcome.body, { status: outcome.status });
}
