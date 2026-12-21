import { NextResponse } from "next/server";
import {
  generateNextCostCenterCode,
  hasPendingAncestorEdit,
  hasPendingDeactivationForCostCenter,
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
  const pendingEditIds = data.costCenters
    .filter((cc) => hasPendingEditBatch(data.costCenterBatches, cc.id))
    .map((cc) => cc.id);
  const pendingAncestorEditIds = data.costCenters
    .filter((cc) =>
      hasPendingAncestorEdit(
        { costCenters: data.costCenters, costCenterBatches: data.costCenterBatches },
        cc.id,
      ),
    )
    .map((cc) => cc.id);
  const pendingDeactivationIds = data.costCenters
    .filter((cc) =>
      hasPendingDeactivationForCostCenter(
        { costCenters: data.costCenters, costCenterBatches: data.costCenterBatches },
        cc.id,
      ),
    )
    .map((cc) => cc.id);
  const usableCostCenterIds = data.costCenters
    .filter((cc) =>
      isCostCenterUsableForBudget(
        { costCenters: data.costCenters, costCenterBatches: data.costCenterBatches },
        cc,
      ),
    )
    .map((cc) => cc.id);

  const nextCostCenterCode = generateNextCostCenterCode(
    data.costCenters.map((c) => c.code),
  );

  return NextResponse.json({
    ok: true,
    userRoles: session.roles,
    organizationUnits: data.organizationUnits,
    costCenters: data.costCenters,
    costCenterBatches: data.costCenterBatches,
    costCenterChangeRequests: data.costCenterChangeRequests,
    budgetImportBatches: data.budgetImportBatches,
    budgetAllocations: data.budgetAllocations,
    budgetPlans: data.budgetPlans,
    budgetLedgerHistories: data.budgetLedgerHistories.slice(0, 100),
    meta: {
      nextCostCenterCode,
      pendingEditIds,
      pendingAncestorEditIds,
      pendingDeactivationIds,
      usableCostCenterIds,
    },
  });
}
