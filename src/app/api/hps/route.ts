import { NextResponse } from "next/server";
import { isVendorSelectionDone } from "@/lib/domain/procurement";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import { readStore } from "@/lib/store";

export const dynamic = "force-dynamic";

const ALLOWED_ROLES = [
  "EPROC_TEAM",
  "HPS_QS",
  "APPROVER",
  "SUPER_ADMIN",
] as const;

export async function GET() {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, [...ALLOWED_ROLES])) {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Khusus pengguna internal Repository HPS." },
      { status: 403 },
    );
  }

  const data = await readStore();
  const ccMap = new Map(data.costCenters.map((c) => [c.id, c]));
  const orgMap = new Map(data.organizationUnits.map((o) => [o.id, o]));
  const planMap = new Map(data.budgetPlans.map((p) => [p.id, p]));
  const hpsByPr = new Map(data.hpsDocuments.map((h) => [h.prId, h]));
  const prMap = new Map(data.purchaseRequisitions.map((p) => [p.id, p]));
  const catalogById = new Map(data.catalogItems.map((i) => [i.id, i]));

  const isQsOnly =
    session.roles.includes("HPS_QS") &&
    !hasAnyRole(session, ["SUPER_ADMIN", "EPROC_TEAM", "APPROVER"]);

  const approvedPrs = data.purchaseRequisitions
    .filter((pr) => {
      if (pr.status !== "APPROVED") return false;
      const hps = hpsByPr.get(pr.id);
      // PR Pengadaan Terbuka (OPEN) wajib menyelesaikan Seleksi Vendor / Prakualifikasi di Modul Pengadaan dulu
      if (pr.procurementMethod === "OPEN" && !hps) {
        const pkg = data.procurementPackages.find((p) => p.prId === pr.id);
        if (!isVendorSelectionDone(pkg)) return false;
      }
      if (!isQsOnly) return true;
      return Boolean(hps && hps.assignedQsUserId === session.id);
    })
    .map((pr) => {
      const hps = hpsByPr.get(pr.id) ?? null;
      const cc = ccMap.get(pr.costCenterId);
      const org = orgMap.get(pr.orgUnitId);
      const plan = planMap.get(pr.budgetPlanId);
      return {
        id: pr.id,
        prNumber: pr.prNumber,
        title: pr.title,
        budgetType: pr.budgetType,
        estimatedAmount: pr.estimatedAmount,
        budgetHoldAmount: plan?.estimatedAmount ?? pr.estimatedAmount,
        procurementMethod: pr.procurementMethod,
        costCenterLabel: cc ? `${cc.code} - ${cc.name}` : "-",
        orgUnitLabel: org ? `${org.code} - ${org.name}` : "-",
        approvedAt: pr.approvedAt,
        createdByName: pr.createdByName,
        hpsId: hps?.id ?? null,
        hpsNumber: hps?.hpsNumber ?? null,
        hpsStatus: hps?.status ?? "UNASSIGNED",
        assignedQsName: hps?.assignedQsName ?? null,
        hpsDueDate: hps?.dueDate ?? null,
        totalHpsAmount: hps?.totalHpsAmount ?? null,
        isPermanentlyLocked: hps?.isPermanentlyLocked ?? false,
      };
    });

  const hpsDocuments = data.hpsDocuments.map((h) => {
    const pr = prMap.get(h.prId);
    const cc = pr ? ccMap.get(pr.costCenterId) : null;
    const org = pr ? orgMap.get(pr.orgUnitId) : null;
    const plan = pr ? planMap.get(pr.budgetPlanId) : null;
    const prItems = (pr?.items ?? []).map((item) => {
      const cat = item.catalogItemId ? catalogById.get(item.catalogItemId) : null;
      return {
        id: item.id,
        source: item.source,
        catalogItemId: item.catalogItemId,
        itemCode: item.itemCode,
        itemName: item.itemName,
        uom: item.uom,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        subtotal: item.subtotal,
        specificationNote: item.specificationNote,
        isCatalogActive: item.source === "CATALOG" ? Boolean(cat && cat.isActive) : null,
      };
    });
    return {
      ...h,
      prNumber: pr?.prNumber ?? "-",
      prTitle: pr?.title ?? "-",
      prCreatedByName: pr?.createdByName ?? "-",
      prDivisionName: pr?.divisionName ?? (cc ? `${cc.code} - ${cc.name}` : "-"),
      prDeliveryLocation: pr?.deliveryLocation ?? "",
      prEstimatedAmount: pr?.estimatedAmount ?? 0,
      prBudgetHoldAmount: plan?.estimatedAmount ?? pr?.estimatedAmount ?? 0,
      prBudgetType: pr?.budgetType ?? "OPEX",
      prProcurementMethod: pr?.procurementMethod ?? null,
      prSpecification: pr?.userRequirement.specification ?? "",
      prUserRequirement: {
        itemSource: pr?.userRequirement.itemSource ?? null,
        itemName: pr?.userRequirement.itemName ?? "",
        specification: pr?.userRequirement.specification ?? "",
        volumeDescription: pr?.userRequirement.volumeDescription ?? "",
        neededDate: pr?.userRequirement.neededDate ?? pr?.userRequirement.needStartDate ?? "",
        needStartDate: pr?.userRequirement.needStartDate ?? "",
        needEndDate: pr?.userRequirement.needEndDate ?? "",
        businessJustification: pr?.userRequirement.businessJustification ?? "",
      },
      prItems,
      prAttachments: pr?.attachments ?? [],
      costCenterLabel: cc ? `${cc.code} - ${cc.name}` : "-",
      orgUnitLabel: org ? `${org.code} - ${org.name}` : "-",
    };
  });

  const qsUsers = data.users
    .filter((u) => u.status === "ACTIVE" && u.roles.includes("HPS_QS"))
    .map((u) => ({
      id: u.id,
      username: u.username,
      fullName: u.fullName,
      email: u.email,
    }));

  const activeCatalogItems = data.catalogItems
    .filter((i) => i.isActive)
    .map((i) => {
      const latest = i.priceVersions[0];
      return {
        id: i.id,
        itemCode: i.itemCode,
        name: i.name,
        itemKind: i.itemKind,
        category: i.category,
        uom: i.uom,
        currentPriceVersion: i.currentPriceVersion,
        materialCost: latest?.materialCost ?? i.currentUnitPrice,
        serviceCost: latest?.serviceCost ?? 0,
        marginCost: latest?.marginCost ?? 0,
        taxCost: latest?.taxCost ?? 0,
        unitPrice: latest?.unitPrice ?? i.currentUnitPrice,
        analysisFileId: latest?.analysisFile.id ?? "",
        analysisFileName: latest?.analysisFile.originalName ?? "-",
      };
    });

  const hpsTemplates = data.hpsTemplates.map((tpl) => {
    const enrichedItems = tpl.items.map((it) => {
      const cat = catalogById.get(it.catalogItemId);
      return {
        ...it,
        isCatalogActive: Boolean(cat && cat.isActive),
      };
    });
    return {
      ...tpl,
      hasInactiveItems: enrichedItems.some((it) => !it.isCatalogActive),
      items: enrichedItems,
    };
  });

  return NextResponse.json({
    ok: true,
    approvedPrs,
    hpsDocuments,
    hpsTemplates,
    qsUsers,
    activeCatalogItems,
    userRoles: session.roles,
    currentUserId: session.id,
  });
}
