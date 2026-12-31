import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getScopedAdhocAllocationsByPriority } from "@/lib/domain/budgeting-rules";
import { applyOrUpdateBudgetHoldOnPrSubmit } from "@/lib/domain/budget-settlement";
import { evaluatePrBudgetAgainstHold } from "@/lib/domain/pr-hps-rules";
import { formatIDR } from "@/lib/format";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import { saveUploadedFile } from "@/lib/storage";
import {
  appendAuditLog,
  getParamInt,
  mutateStore,
  queueEmailOutbox,
  readStore,
  type PrAttachmentRecord,
  type PrItemRecord,
} from "@/lib/store";

export const dynamic = "force-dynamic";

const ALLOWED_ROLES = [
  "REQUESTOR",
  "APPROVER",
  "EPROC_TEAM",
  "SUPER_ADMIN",
] as const;

export async function GET() {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, [...ALLOWED_ROLES])) {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Khusus pengguna internal modul PR." },
      { status: 403 },
    );
  }

  const data = await readStore();
  const orgMap = new Map(data.organizationUnits.map((o) => [o.id, o]));
  const ccMap = new Map(data.costCenters.map((c) => [c.id, c]));
  const allocMap = new Map(data.budgetAllocations.map((a) => [a.id, a]));
  const planMap = new Map(data.budgetPlans.map((p) => [p.id, p]));
  const hpsByPr = new Map(data.hpsDocuments.map((h) => [h.prId, h]));

  // Rencana Belanja yang sudah terikat ke PR non-REJECTED tidak boleh dipilih lagi (1 Rencana Belanja = 1 PR)
  const usedPlanIds = new Set(
    data.purchaseRequisitions
      .filter((pr) => pr.status !== "REJECTED")
      .map((pr) => pr.budgetPlanId),
  );

  const activeCostCenters = data.costCenters
    .filter((c) => c.approvalStatus === "ACTIVE" && c.isActive)
    .map((c) => ({
      id: c.id,
      code: c.code,
      name: c.name,
      ownName: c.ownName,
      levelType: c.levelType,
      parentCostCenterId: c.parentCostCenterId,
      unitName: c.unitName,
      subUnitName: c.subUnitName,
      subSubUnitName: c.subSubUnitName,
    }));

  const findDivisionForCc = (ccId: string) => {
    let cur = ccMap.get(ccId);
    const seen = new Set<string>();
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      if (cur.levelType === "UNIT" || !cur.parentCostCenterId) return cur;
      cur = ccMap.get(cur.parentCostCenterId);
    }
    return cur ?? null;
  };

  const eligibleBudgetPlans = data.budgetPlans
    .filter((p) => p.status === "HOLD_BUDGET_SUBMITTED" && !usedPlanIds.has(p.id))
    .map((p) => {
      const cc = ccMap.get(p.costCenterId);
      const divCc = cc ? findDivisionForCc(cc.id) : null;
      const alloc = allocMap.get(p.budgetAllocationId);
      const rawRemainingBudget = alloc
        ? Math.max(0, alloc.allocatedAmount - alloc.realizedAmount - alloc.heldAmount)
        : 0;
      // Jika Budget On Hold sudah aktif sejak Simpan di /budgeting, tampilkan total plafon yang telah dikunci untuk Rencana Belanja ini
      const reservedForPlan =
        p.holdActivated !== false
          ? (p.regularHoldAmount ?? 0) + (p.adhocHoldAmount ?? 0)
          : rawRemainingBudget + (p.plannedAdhocAmount ?? 0);
      const remainingBudget =
        reservedForPlan > 0 ? reservedForPlan : (p.initialHoldAmount ?? p.estimatedAmount);
      return {
        ...p,
        budgetName: p.budgetName || alloc?.budgetName || p.title,
        costCenterCode: cc?.code ?? "-",
        costCenterName: cc?.name ?? "-",
        remainingBudget,
        defaultOrgUnitId: cc?.subSubUnitId ?? cc?.subUnitId ?? cc?.unitId ?? "",
        defaultDivisionId: cc?.id ?? divCc?.id ?? "",
        defaultDivisionLabel: cc
          ? `${cc.code} — ${cc.name}`
          : divCc
            ? `${divCc.code} — ${divCc.name}`
            : "-",
        defaultDepartmentId: cc && cc.levelType !== "UNIT" ? cc.id : "",
      };
    });

  const isRequestorOnly = !hasAnyRole(session, ["SUPER_ADMIN", "EPROC_TEAM", "APPROVER"]);

  const purchaseRequisitions = data.purchaseRequisitions
    .filter((pr) => (!isRequestorOnly ? true : pr.createdBy === session.id))
    .map((pr) => {
    const plan = planMap.get(pr.budgetPlanId);
    const alloc = plan ? allocMap.get(plan.budgetAllocationId) : null;
    const remainingBudget = alloc
      ? alloc.allocatedAmount - alloc.realizedAmount - alloc.heldAmount
      : 0;
    const cc = ccMap.get(pr.costCenterId);
    const divCc = cc ? findDivisionForCc(cc.id) : null;
    const org = orgMap.get(pr.orgUnitId);
    const linkedHps = hpsByPr.get(pr.id);
    const realTimeAdhocRemaining = cc
      ? getScopedAdhocAllocationsByPriority({
          costCenters: data.costCenters,
          budgetAllocations: data.budgetAllocations,
          targetCc: cc,
          fiscalYear: plan?.plannedYear ?? new Date().getFullYear(),
        }).totalRemaining
      : 0;
    return {
      ...pr,
      divisionCostCenterId: cc?.id ?? pr.divisionCostCenterId ?? divCc?.id ?? null,
      divisionName: cc
        ? `${cc.code} — ${cc.name}`
        : (pr.divisionName ?? (divCc ? `${divCc.code} — ${divCc.name}` : null)),
      budgetPlanCode: plan?.planCode ?? "-",
      budgetPlanTitle: plan?.title ?? "-",
      budgetName: plan?.budgetName || alloc?.budgetName || plan?.title || "-",
      budgetModalAmount: plan?.initialHoldAmount ?? plan?.estimatedAmount ?? 0,
      budgetHoldAmount: plan?.estimatedAmount ?? 0,
      plannedAdhocAmount: plan?.plannedAdhocAmount ?? 0,
      prRegularHoldAmount: plan?.regularHoldAmount ?? 0,
      prAdhocHoldAmount: plan?.adhocHoldAmount ?? 0,
      remainingBudget: Math.max(0, remainingBudget),
      realTimeAdhocRemaining,
      budgetPlanStatus: plan?.status ?? "-",
      costCenterCode: cc?.code ?? "-",
      costCenterName: cc?.name ?? "-",
      orgUnitLabel: org ? `${org.code} - ${org.name}` : "-",
      linkedHpsStatus: isRequestorOnly ? null : (linkedHps?.status ?? null),
      linkedHpsNumber: isRequestorOnly ? null : (linkedHps?.hpsNumber ?? null),
    };
  });

  const activeCatalogItems = data.catalogItems
    .filter((i) => i.isActive)
    .map((i) => ({
      id: i.id,
      itemCode: i.itemCode,
      name: i.name,
      itemKind: i.itemKind,
      category: i.category,
      uom: i.uom,
      currentUnitPrice: i.currentUnitPrice,
      specification: i.specification,
    }));

  const maxUploadMb = Math.min(5, getParamInt(data, "max_upload_mb", 5));
  const currentUser = data.users.find((u) => u.id === session.id);
  const userOrg =
    (currentUser?.orgUnitId ? orgMap.get(currentUser.orgUnitId) : null) ??
    data.organizationUnits.find((o) => o.isActive) ??
    null;
  const currentUserOrgUnit = userOrg
    ? {
        id: userOrg.id,
        code: userOrg.code,
        name: userOrg.name,
        label: `${userOrg.code} - ${userOrg.name}`,
      }
    : null;

  return NextResponse.json({
    ok: true,
    purchaseRequisitions,
    eligibleBudgetPlans,
    organizationUnits: data.organizationUnits.filter((o) => o.isActive),
    costCenterHierarchy: activeCostCenters,
    currentUserOrgUnit,
    currentUserFullName: session.fullName,
    currentUserUsername: session.username,
    activeCatalogItems,
    maxUploadMb,
    userRoles: session.roles,
  });
}

interface RawPrItemInput {
  source?: string;
  catalogItemId?: string | null;
  itemCode?: string;
  itemName?: string;
  uom?: string;
  quantity?: number;
  unitPrice?: number;
  specificationNote?: string;
}

export async function POST(request: Request) {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["REQUESTOR", "SUPER_ADMIN"])) {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Khusus User Requestor atau Super Admin." },
      { status: 403 },
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Format payload harus multipart/form-data." },
      { status: 400 },
    );
  }

  const action = String(formData.get("action") ?? "draft").trim();
  if (action !== "draft" && action !== "submit") {
    return NextResponse.json(
      { ok: false, error: "Aksi tidak dikenali. Gunakan draft atau submit." },
      { status: 400 },
    );
  }

  const prId = String(formData.get("prId") ?? "").trim() || null;
  const budgetPlanId = String(formData.get("budgetPlanId") ?? "").trim();
  const orgUnitId = String(formData.get("orgUnitId") ?? "").trim();
  const title = String(formData.get("title") ?? "").trim();
  const deliveryLocation = String(formData.get("deliveryLocation") ?? "").trim();
  const rawItemSource = String(formData.get("itemSource") ?? "").trim().toUpperCase();
  const itemName = String(formData.get("itemName") ?? "").trim();
  const specification = String(formData.get("specification") ?? "").trim();
  const volumeDescription = String(formData.get("volumeDescription") ?? "").trim();
  const neededDate = String(formData.get("neededDate") ?? "").trim();
  const needStartDate = String(formData.get("needStartDate") ?? "").trim();
  const needEndDate = String(formData.get("needEndDate") ?? "").trim();
  const businessJustification = String(formData.get("businessJustification") ?? "").trim();
  const itemsJson = String(formData.get("itemsJson") ?? "[]");
  const manualEstimateRaw = Number(formData.get("estimatedAmount") ?? 0);

  let parsedItems: PrItemRecord[] = [];
  let rawItemCount = 0;
  try {
    const rawArr = JSON.parse(itemsJson) as RawPrItemInput[];
    if (Array.isArray(rawArr)) {
      rawItemCount = rawArr.length;
      parsedItems = rawArr.map((r) => {
        const qty = Math.max(0, Number(r.quantity) || 0);
        const isCat = r.source === "CATALOG";
        const price = Math.max(0, Number(r.unitPrice) || 0);
        return {
          id: crypto.randomUUID(),
          source: isCat ? "CATALOG" : "NON_CATALOG",
          catalogItemId: isCat && r.catalogItemId ? String(r.catalogItemId) : null,
          itemCode: isCat
            ? String(r.itemCode ?? "").trim() || "CAT"
            : "NON-CAT",
          itemName: String(r.itemName ?? "").trim(),
          uom: String(r.uom ?? "Unit").trim() || "Unit",
          quantity: qty,
          unitPrice: price,
          subtotal: Math.round(qty * price),
          specificationNote: String(r.specificationNote ?? "").trim(),
        };
      });
    }
  } catch {
    return NextResponse.json(
      { ok: false, error: "Format daftar item PR tidak valid." },
      { status: 400 },
    );
  }

  const allItemsSum = parsedItems.reduce((acc, it) => acc + it.subtotal, 0);
  const estimatedAmount =
    allItemsSum > 0 ? allItemsSum : Math.round(Number(manualEstimateRaw) || 0);

  // Simpan file lampiran (jika ada yang diunggah) dengan batas parameter max 5 MB
  const snapshotStore = await readStore();
  const maxUploadMb = Math.min(5, getParamInt(snapshotStore, "max_upload_mb", 5));
  const maxBytes = maxUploadMb * 1024 * 1024;

  const uploadedAttachments: PrAttachmentRecord[] = [];
  const fileFields: { field: string; docType: PrAttachmentRecord["docType"] }[] = [
    { field: "kakDraftFile", docType: "KAK_DRAFT" },
    { field: "justificationFile", docType: "JUSTIFICATION" },
    { field: "supportingFile", docType: "SUPPORTING" },
  ];

  for (const ff of fileFields) {
    const entries = formData
      .getAll(ff.field)
      .filter((e): e is File => e instanceof File && e.size > 0);
    for (const entry of entries) {
      try {
        const meta = await saveUploadedFile(entry, maxBytes);
        uploadedAttachments.push({
          ...meta,
          docType: ff.docType,
        });
      } catch (err) {
        return NextResponse.json(
          {
            ok: false,
            error: err instanceof Error ? err.message : `Gagal mengunggah ${ff.field}.`,
          },
          { status: 400 },
        );
      }
    }
  }

  const ipAddress =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";

  const result = await mutateStore((data) => {
    const now = new Date().toISOString();

    const existingPr = prId
      ? data.purchaseRequisitions.find((p) => p.id === prId) ?? null
      : null;

    if (prId && !existingPr) {
      return {
        status: 404 as const,
        body: { ok: false, error: "Dokumen PR tidak ditemukan." },
      };
    }

    if (
      existingPr &&
      existingPr.status !== "DRAFT" &&
      existingPr.status !== "NEED_REVISION"
    ) {
      return {
        status: 409 as const,
        body: {
          ok: false,
          error: `PR berstatus ${existingPr.status} tidak dapat diubah. Hanya DRAFT atau NEED_REVISION yang dapat diedit.`,
        },
      };
    }

    const effectivePlanId = existingPr ? existingPr.budgetPlanId : budgetPlanId;
    const plan = data.budgetPlans.find((p) => p.id === effectivePlanId);
    if (!plan) {
      return {
        status: 404 as const,
        body: { ok: false, error: "Rencana Belanja tidak ditemukan." },
      };
    }

    if (plan.status === "CANCELLED" || plan.status === "RELEASED") {
      return {
        status: 409 as const,
        body: {
          ok: false,
          error:
            "Budget Hold pada Rencana Belanja ini sudah dibatalkan atau dilepaskan. Ajukan Budget Hold baru terlebih dahulu.",
        },
      };
    }

    if (!existingPr) {
      if (plan.status !== "HOLD_BUDGET_SUBMITTED") {
        return {
          status: 400 as const,
          body: {
            ok: false,
            error: "Rencana Belanja harus berstatus Dalam Pembuatan Rencana Belanja (Budget Hold aktif).",
          },
        };
      }
      const alreadyLinked = data.purchaseRequisitions.some(
        (pr) => pr.budgetPlanId === plan.id && pr.status !== "REJECTED",
      );
      if (alreadyLinked) {
        return {
          status: 409 as const,
          body: {
            ok: false,
            error: "Aturan 1:1 dilanggar: Rencana Belanja ini sudah terikat pada dokumen PR lain.",
          },
        };
      }
    }

    const submitterUser = data.users.find((u) => u.id === session.id);
    const effectiveOrgUnitId =
      submitterUser?.orgUnitId ||
      orgUnitId ||
      existingPr?.orgUnitId ||
      data.costCenters.find((c) => c.id === plan.costCenterId)?.subSubUnitId ||
      data.organizationUnits[0]?.id ||
      "";

    if (!effectiveOrgUnitId || !data.organizationUnits.some((o) => o.id === effectiveOrgUnitId)) {
      return {
        status: 400 as const,
        body: { ok: false, error: "Unit / Sub-Unit / Sub-Sub Unit pemohon wajib valid." },
      };
    }

    const effectiveTitle = title || existingPr?.title || plan.title;
    if (effectiveTitle.length < 3) {
      return {
        status: 400 as const,
        body: { ok: false, error: "Judul PR minimal 3 karakter." },
      };
    }

    // Tipe PR dan Divisi selalu otomatis mengikuti Budget Hold & Cost Center yang dicomot
    const effectiveBudgetType: "CAPEX" | "OPEX" = plan.budgetType;

    const ccLookup = new Map(data.costCenters.map((c) => [c.id, c]));
    const planCc = ccLookup.get(plan.costCenterId);
    let divisionCc = planCc;
    const seenCc = new Set<string>();
    while (divisionCc && !seenCc.has(divisionCc.id)) {
      seenCc.add(divisionCc.id);
      if (divisionCc.levelType === "UNIT" || !divisionCc.parentCostCenterId) break;
      divisionCc = ccLookup.get(divisionCc.parentCostCenterId);
    }
    const resolvedDivisionId = planCc?.id ?? divisionCc?.id ?? null;
    const resolvedDivisionName = planCc
      ? `${planCc.code} — ${planCc.name}`
      : divisionCc
        ? `${divisionCc.code} — ${divisionCc.name}`
        : null;

    const nonEmptyItems = parsedItems.filter(
      (it) =>
        it.itemName.length > 0 ||
        it.specificationNote.length > 0 ||
        Boolean(it.catalogItemId) ||
        it.quantity > 0,
    );
    const itemsToValidate = parsedItems.length > 0 ? parsedItems : nonEmptyItems;

    const effectiveItemSource: "CATALOG" | "NON_CATALOG" =
      itemsToValidate.length > 0
        ? itemsToValidate.every((it) => it.source === "CATALOG")
          ? "CATALOG"
          : itemsToValidate.some((it) => it.source === "CATALOG")
            ? "CATALOG"
            : "NON_CATALOG"
        : rawItemSource === "CATALOG"
          ? "CATALOG"
          : "NON_CATALOG";

    const effectiveItemName =
      itemsToValidate.length === 1
        ? itemsToValidate[0].itemName || itemName
        : itemsToValidate.length > 1
          ? `${itemsToValidate[0].itemName || "Item #1"} (+${itemsToValidate.length - 1} item lainnya)`
          : itemName;

    const effectiveSpecification =
      itemsToValidate.length === 1
        ? itemsToValidate[0].specificationNote || specification
        : itemsToValidate.length > 1
          ? itemsToValidate
              .map(
                (it, idx) =>
                  `${idx + 1}. ${it.itemName || `Item #${idx + 1}`}: ${it.specificationNote || "-"}`,
              )
              .join("\n")
          : specification;

    const effectiveVolumeDescription =
      itemsToValidate.length === 1
        ? itemsToValidate[0].quantity > 0
          ? `${itemsToValidate[0].quantity} ${itemsToValidate[0].uom}`
          : volumeDescription
        : itemsToValidate.length > 1
          ? `${itemsToValidate.length} item (${itemsToValidate
              .map((it) => `${it.quantity} ${it.uom}`)
              .join(", ")})`
          : volumeDescription;

    // Gabungkan lampiran eksisting (replace tipe yang sama jika upload baru)
    const mergedAttachments: PrAttachmentRecord[] = [
      ...(existingPr?.attachments ?? []).filter(
        (old) => !uploadedAttachments.some((u) => u.docType === old.docType),
      ),
      ...uploadedAttachments,
    ];

    const planModalCeiling = plan.initialHoldAmount ?? plan.estimatedAmount;
    const budgetCheck = evaluatePrBudgetAgainstHold(
      estimatedAmount,
      planModalCeiling,
    );

    if (action === "submit") {
      if (businessJustification.length < 10) {
        return {
          status: 400 as const,
          body: { ok: false, error: "Latar Belakang / Justifikasi Bisnis wajib diisi minimal 10 karakter." },
        };
      }
      const effectiveStart = needStartDate || neededDate;
      if (!effectiveStart) {
        return {
          status: 400 as const,
          body: { ok: false, error: "Tanggal Ekspektasi Pengadaan Dimulai wajib diisi." },
        };
      }
      if (!needEndDate) {
        return {
          status: 400 as const,
          body: { ok: false, error: "Tanggal Ekspektasi Penunjukan Pemenang Selesai wajib diisi." },
        };
      }
      if (needEndDate < effectiveStart) {
        return {
          status: 400 as const,
          body: {
            ok: false,
            error:
              "Tanggal Ekspektasi Penunjukan Pemenang Selesai tidak boleh sebelum Tanggal Ekspektasi Pengadaan Dimulai.",
          },
        };
      }
      if (rawItemCount === 0 && itemsToValidate.length === 0) {
        return {
          status: 400 as const,
          body: { ok: false, error: "Minimal 1 item barang/jasa wajib diisi pada User Requirement." },
        };
      }
      for (let idx = 0; idx < itemsToValidate.length; idx++) {
        const it = itemsToValidate[idx];
        const prefix = itemsToValidate.length > 1 ? `Item #${idx + 1}: ` : "";
        if (it.source === "CATALOG" && !it.catalogItemId) {
          return {
            status: 400 as const,
            body: {
              ok: false,
              error: `${prefix}Item Katalog wajib dipilih dari Repository Katalog.`,
            },
          };
        }
        if (it.itemName.length < 2) {
          return {
            status: 400 as const,
            body: {
              ok: false,
              error: `${prefix}Nama Barang / Jasa wajib diisi (minimal 2 karakter).`,
            },
          };
        }
        if (it.specificationNote.length < 3) {
          return {
            status: 400 as const,
            body: {
              ok: false,
              error: `${prefix}Spesifikasi wajib diisi minimal 3 karakter.`,
            },
          };
        }
        if (!Number.isFinite(it.quantity) || it.quantity <= 0) {
          return {
            status: 400 as const,
            body: {
              ok: false,
              error: `${prefix}Quantity wajib diisi dan harus lebih dari 0.`,
            },
          };
        }
        if (!it.uom) {
          return {
            status: 400 as const,
            body: {
              ok: false,
              error: `${prefix}Satuan wajib dipilih.`,
            },
          };
        }
        if (!Number.isFinite(it.unitPrice) || it.unitPrice <= 0) {
          return {
            status: 400 as const,
            body: {
              ok: false,
              error: `${prefix}Estimasi Harga Satuan wajib diisi dan harus lebih dari Rp 0.`,
            },
          };
        }
      }
      if (deliveryLocation.length < 3) {
        return {
          status: 400 as const,
          body: {
            ok: false,
            error: "Lokasi Pengiriman / Pelaksanaan wajib diisi (minimal 3 karakter).",
          },
        };
      }
      if (estimatedAmount <= 0) {
        return {
          status: 400 as const,
          body: { ok: false, error: "Total estimasi biaya PR harus lebih besar dari Rp 0." },
        };
      }
      if (budgetCheck.exceedsHold) {
        return {
          status: 400 as const,
          body: {
            ok: false,
            error: `HARD BLOCK ANGGARAN: Total estimasi PR (${formatIDR(estimatedAmount)}) melebihi modal Sisa Anggaran Rencana Belanja (${formatIDR(planModalCeiling)}). Kurangi nilai estimasi atau ajukan penyesuaian anggaran.`,
          },
        };
      }
    }

    const isResubmit = existingPr?.status === "NEED_REVISION";
    const year = new Date().getFullYear();

    let prNumber = existingPr?.prNumber ?? null;
    if (action === "submit" && !prNumber) {
      const seq = String(
        data.purchaseRequisitions.filter((p) => p.prNumber !== null).length + 1,
      ).padStart(4, "0");
      prNumber = `PR-${year}-${seq}`;
    }

    // Aktifkan / perbarui Budget Hold real-time tepat saat Submit PR (reguler dulu, sisanya Ad-hoc)
    let submitHoldSummary: { heldRegular: number; heldAdhoc: number } | null = null;
    if (action === "submit") {
      const holdRes = applyOrUpdateBudgetHoldOnPrSubmit({
        data,
        plan,
        prEstimatedAmount: estimatedAmount,
        prNumber: prNumber!,
        actorUsername: session.username,
        now,
      });
      if (!holdRes.ok) {
        return {
          status: holdRes.status,
          body: { ok: false, error: holdRes.error },
        };
      }
      submitHoldSummary = {
        heldRegular: holdRes.heldRegular,
        heldAdhoc: holdRes.heldAdhoc,
      };
    }

    const nextVersion = existingPr
      ? isResubmit && action === "submit"
        ? existingPr.currentVersion + 1
        : existingPr.currentVersion
      : 1;

    const nextStatus =
      action === "submit"
        ? ("WAIT_INTERNAL_APPR" as const)
        : existingPr?.status === "NEED_REVISION"
          ? ("NEED_REVISION" as const)
          : ("DRAFT" as const);

    if (existingPr) {
      existingPr.orgUnitId = effectiveOrgUnitId;
      existingPr.divisionCostCenterId = resolvedDivisionId;
      existingPr.divisionName = resolvedDivisionName;
      existingPr.departmentCostCenterId = null;
      existingPr.departmentName = null;
      existingPr.budgetType = effectiveBudgetType;
      existingPr.title = effectiveTitle;
      existingPr.deliveryLocation = deliveryLocation;
      existingPr.estimatedAmount = estimatedAmount;
      existingPr.prNumber = prNumber;
      existingPr.currentVersion = nextVersion;
      existingPr.status = nextStatus;
      existingPr.userRequirement = {
        itemSource: effectiveItemSource,
        itemName: effectiveItemName,
        specification: effectiveSpecification,
        volumeDescription: effectiveVolumeDescription,
        neededDate: neededDate || needStartDate,
        needStartDate: needStartDate || neededDate,
        needEndDate: needEndDate || needStartDate || neededDate,
        businessJustification,
      };
      existingPr.items = itemsToValidate;
      existingPr.attachments = mergedAttachments;
      existingPr.updatedAt = now;

      if (action === "submit") {
        existingPr.submittedAt = now;
        existingPr.lastRevisionNote = null;
        existingPr.lastRevisionByName = null;
        existingPr.approvalSteps = [];
        existingPr.revisionHistory.unshift({
          versionNo: nextVersion,
          title: effectiveTitle,
          estimatedAmount,
          specification: effectiveSpecification,
          submittedAt: now,
          notes: isResubmit
            ? `Re-submit PR versi v${nextVersion} setelah revisi.`
            : `Submit perdana PR versi v${nextVersion}.`,
        });
      }
    } else {
      data.purchaseRequisitions.unshift({
        id: crypto.randomUUID(),
        prNumber,
        budgetPlanId: plan.id,
        costCenterId: plan.costCenterId,
        orgUnitId: effectiveOrgUnitId,
        divisionCostCenterId: resolvedDivisionId,
        divisionName: resolvedDivisionName,
        departmentCostCenterId: null,
        departmentName: null,
        title: effectiveTitle,
        deliveryLocation,
        budgetType: effectiveBudgetType,
        estimatedAmount,
        procurementMethod: null,
        currentVersion: nextVersion,
        status: nextStatus,
        userRequirement: {
          itemSource: effectiveItemSource,
          itemName: effectiveItemName,
          specification: effectiveSpecification,
          volumeDescription: effectiveVolumeDescription,
          neededDate: neededDate || needStartDate,
          needStartDate: needStartDate || neededDate,
          needEndDate: needEndDate || needStartDate || neededDate,
          businessJustification,
        },
        items: itemsToValidate,
        attachments: mergedAttachments,
        internalApprovedBy: null,
        internalApprovedByName: null,
        internalApprovedAt: null,
        internalNotes: null,
        eprocReviewedBy: null,
        eprocReviewedByName: null,
        eprocReviewedAt: null,
        eprocReviewNotes: null,
        eprocChecklist: null,
        approvalSteps: [],
        lastRevisionNote: null,
        lastRevisionByName: null,
        revisionHistory:
          action === "submit"
            ? [
                {
                  versionNo: 1,
                  title: effectiveTitle,
                  estimatedAmount,
                  specification: effectiveSpecification,
                  submittedAt: now,
                  notes: "Submit perdana PR versi v1.",
                },
              ]
            : [],
        createdBy: session.id,
        createdByName: session.fullName,
        submittedAt: action === "submit" ? now : null,
        approvedAt: null,
        createdAt: now,
        updatedAt: now,
      });
    }

    const savedPr = existingPr ?? data.purchaseRequisitions[0];

    if (action === "submit") {
      if (plan.status === "HOLD_BUDGET_SUBMITTED") {
        plan.status = "USED_IN_PR";
        plan.updatedAt = now;
      }

      const approvers = data.users.filter(
        (u) => u.status === "ACTIVE" && u.roles.includes("APPROVER"),
      );
      for (const appr of approvers) {
        queueEmailOutbox(data, {
          to: appr.email,
          subject: `[E-Procurement Calpadia] Approval Internal PR ${savedPr.prNumber} (v${savedPr.currentVersion})`,
          bodyText: `${session.fullName} mengajukan PR ${savedPr.prNumber} (${savedPr.title}) senilai ${formatIDR(savedPr.estimatedAmount)} untuk Approval Internal Rancangan PR.`,
          actionUrl: "/approvals",
        });
      }

      appendAuditLog(data, {
        actorUserId: session.id,
        actorUsername: session.username,
        actorRole: session.roles.join(","),
        ipAddress,
        module: "PR",
        action: isResubmit ? "RESUBMIT_PR" : "SUBMIT_PR",
        entityType: "PURCHASE_REQUISITION",
        entityId: savedPr.id,
        newValues: {
          prNumber: savedPr.prNumber,
          version: savedPr.currentVersion,
          estimatedAmount: savedPr.estimatedAmount,
          budgetPlanId: plan.id,
          heldRegular: submitHoldSummary?.heldRegular ?? 0,
          heldAdhoc: submitHoldSummary?.heldAdhoc ?? 0,
          status: "WAIT_INTERNAL_APPR",
        },
        notes: `${session.fullName} (@${session.username}) ${isResubmit ? "mengajukan ulang" : "mengajukan"} PR ${savedPr.prNumber} v${savedPr.currentVersion} (${formatIDR(savedPr.estimatedAmount)}) ke Approval Internal — saldo dikurangi real-time (Mata Anggaran ${formatIDR(submitHoldSummary?.heldRegular ?? 0)}${(submitHoldSummary?.heldAdhoc ?? 0) > 0 ? ` + Ad-hoc ${formatIDR(submitHoldSummary!.heldAdhoc)}` : ""}).`,
      });

      return {
        status: 201 as const,
        body: {
          ok: true,
          pr: savedPr,
          budgetWarning: null,
          message: `PR ${savedPr.prNumber} (v${savedPr.currentVersion}) berhasil dikirim ke Approval Internal Rancangan PR.`,
        },
      };
    }

    appendAuditLog(data, {
      actorUserId: session.id,
      actorUsername: session.username,
      actorRole: session.roles.join(","),
      ipAddress,
      module: "PR",
      action: "SAVE_DRAFT_PR",
      entityType: "PURCHASE_REQUISITION",
      entityId: savedPr.id,
      newValues: {
        title: savedPr.title,
        estimatedAmount: savedPr.estimatedAmount,
        exceedsHold: budgetCheck.exceedsHold,
      },
      notes: `Menyimpan draft PR "${savedPr.title}" (${formatIDR(savedPr.estimatedAmount)}).`,
    });

    return {
      status: 200 as const,
      body: {
        ok: true,
        pr: savedPr,
        budgetWarning: budgetCheck.warningMessage,
        message: budgetCheck.exceedsHold
          ? "Draft PR tersimpan dengan peringatan: nilai estimasi melebihi Budget Hold."
          : "Draft UR & PR berhasil disimpan.",
      },
    };
  });

  return NextResponse.json(result.body, { status: result.status });
}
