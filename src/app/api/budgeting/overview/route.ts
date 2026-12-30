import { NextResponse } from "next/server";
import {
  generateNextCostCenterCode,
  hasPendingAncestorEdit,
  hasPendingDeactivationForCostCenter,
  hasPendingDescendantEdit,
  hasPendingEditBatch,
  isCostCenterUsableForBudget,
} from "@/lib/domain/budgeting-rules";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import { readStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getCurrentSession();
  if (
    !session ||
    !hasAnyRole(session, ["SUPER_ADMIN", "FINANCE_TEAM", "FINANCE_HEAD", "REQUESTOR"])
  ) {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Khusus Tim Finance, Finance Head, Requestor, atau Super Admin." },
      { status: 403 },
    );
  }

  const data = await readStore();
  // Cost Center berstatus REJECTED tidak lagi ditampilkan di Master Cost Center maupun Import Anggaran (hanya tersimpan di Audit Trail)
  const visibleCostCenters = data.costCenters.filter(
    (cc) => cc.approvalStatus !== "REJECTED",
  );
  const pendingEditIds = visibleCostCenters
    .filter((cc) => hasPendingEditBatch(data.costCenterBatches, cc.id))
    .map((cc) => cc.id);
  const pendingAncestorEditIds = visibleCostCenters
    .filter((cc) =>
      hasPendingAncestorEdit(
        { costCenters: visibleCostCenters, costCenterBatches: data.costCenterBatches },
        cc.id,
      ),
    )
    .map((cc) => cc.id);
  const pendingDescendantEditIds = visibleCostCenters
    .filter((cc) =>
      hasPendingDescendantEdit(
        { costCenters: visibleCostCenters, costCenterBatches: data.costCenterBatches },
        cc.id,
      ),
    )
    .map((cc) => cc.id);
  const pendingDeactivationIds = visibleCostCenters
    .filter((cc) =>
      hasPendingDeactivationForCostCenter(
        { costCenters: visibleCostCenters, costCenterBatches: data.costCenterBatches },
        cc.id,
      ),
    )
    .map((cc) => cc.id);
  const usableCostCenterIds = visibleCostCenters
    .filter((cc) =>
      isCostCenterUsableForBudget(
        { costCenters: visibleCostCenters, costCenterBatches: data.costCenterBatches },
        cc,
      ),
    )
    .map((cc) => cc.id);

  const nextCostCenterCode = generateNextCostCenterCode(
    data.costCenters.map((c) => c.code),
  );

  return NextResponse.json(
    {
      ok: true,
      userRoles: session.roles,
      organizationUnits: data.organizationUnits,
      costCenters: visibleCostCenters,
      companyBudgetCeilings: data.companyBudgetCeilings ?? {},
      costCenterBatches: data.costCenterBatches,
      costCenterChangeRequests: data.costCenterChangeRequests,
      budgetImportBatches: data.budgetImportBatches,
      budgetReallocations: data.budgetReallocations ?? [],
      budgetAllocations: data.budgetAllocations,
      budgetPlans: data.budgetPlans,
      budgetLedgerHistories: data.budgetLedgerHistories.slice(0, 100),
      meta: {
        nextCostCenterCode,
        pendingEditIds,
        pendingAncestorEditIds,
        pendingDescendantEditIds,
        pendingDeactivationIds,
        usableCostCenterIds,
      },
    },
    {
      headers: {
        "Cache-Control": "no-store, private",
      },
    },
  );
}
