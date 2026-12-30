import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  Buildings,
  Calculator,
  CheckSquareOffset,
  FileText,
} from "@phosphor-icons/react/dist/ssr";
import {
  DashboardActivityFeed,
  type ActivityFeedEntry,
} from "@/components/modules/dashboard/activity-feed";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import { readStore } from "@/lib/store";

export const metadata: Metadata = {
  title: "Dashboard | E-Procurement Calpadia",
};

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const session = await getCurrentSession();
  let data;
  try {
    data = await readStore();
  } catch {
    // Retry sekali bila koneksi pooler Supabase baru cold-start / sibuk
    await new Promise((r) => setTimeout(r, 350));
    data = await readStore();
  }

  const roles = session?.roles ?? [];
  const isSuperAdmin = roles.includes("SUPER_ADMIN");
  const canFinanceApprove = session ? hasAnyRole(session, ["SUPER_ADMIN", "FINANCE_HEAD"]) : false;
  const canGeneralApprove = session ? hasAnyRole(session, ["SUPER_ADMIN", "APPROVER"]) : false;
  const canApprovals = canFinanceApprove || canGeneralApprove;
  const canBudgeting = session
    ? hasAnyRole(session, ["SUPER_ADMIN", "FINANCE_TEAM", "FINANCE_HEAD", "REQUESTOR"])
    : false;
  const canCatalog = session
    ? hasAnyRole(session, ["SUPER_ADMIN", "EPROC_TEAM", "HPS_QS"])
    : false;
  const canPr = session
    ? hasAnyRole(session, ["SUPER_ADMIN", "REQUESTOR", "APPROVER", "EPROC_TEAM"])
    : false;
  const canHps = session
    ? hasAnyRole(session, ["SUPER_ADMIN", "EPROC_TEAM", "HPS_QS", "APPROVER"])
    : false;
  const canVendors = session
    ? hasAnyRole(session, ["SUPER_ADMIN", "EPROC_TEAM"])
    : false;
  const canProcurementFinalize = session
    ? hasAnyRole(session, ["SUPER_ADMIN", "PROCUREMENT_OFFICER"])
    : false;

  const waitingVendors = data.vendorRegistrations.filter(
    (r) => r.status === "WAITING_VERIFICATION",
  );
  const revisionVendors = data.vendorRegistrations.filter(
    (r) => r.status === "NEED_REVISION",
  );
  const lockedUsers = data.users.filter((u) => u.status === "LOCKED");
  const activeVendorsCount = data.vendors.filter((v) => v.status === "ACTIVE").length;

  const pendingCcBatches = data.costCenterBatches.filter(
    (b) => b.status === "PENDING_APPROVAL",
  ).length;
  const pendingCcEdits =
    pendingCcBatches +
    data.costCenterChangeRequests.filter((r) => r.status === "PENDING_APPROVAL").length;
  const pendingBudgetImports = data.budgetImportBatches.filter(
    (b) => b.status === "PENDING_APPROVAL",
  ).length;
  const pendingBudgetReallocations = (data.budgetReallocations ?? []).filter(
    (r) => r.status === "PENDING_APPROVAL",
  ).length;
  const pendingPrInternal = data.purchaseRequisitions.filter(
    (p) => p.status === "WAIT_INTERNAL_APPR",
  ).length;
  const pendingPrMatrix = data.purchaseRequisitions.filter(
    (p) => p.status === "WAIT_MATRIX_APPR",
  ).length;
  const pendingHpsApproval = data.hpsDocuments.filter(
    (h) => h.status === "WAIT_APPROVAL",
  ).length;
  const totalPendingApprovals =
    (canFinanceApprove ? pendingCcEdits + pendingBudgetImports + pendingBudgetReallocations : 0) +
    (canGeneralApprove ? pendingPrInternal + pendingPrMatrix + pendingHpsApproval : 0);

  const waitingEprocPr = data.purchaseRequisitions.filter(
    (p) => p.status === "WAIT_EPROC_REV",
  ).length;
  const approvedPrs = data.purchaseRequisitions.filter(
    (p) => p.status === "APPROVED",
  ).length;
  const lockedHpsCount = data.hpsDocuments.filter((h) => h.isPermanentlyLocked).length;
  const activeHpsDrafts = data.hpsDocuments.filter(
    (h) => h.status === "ASSIGNED" || h.status === "DRAFT" || h.status === "REVISION",
  ).length;
  const pendingPoFinalization = (data.procurementPackages ?? []).filter(
    (p) => p.status === "FINALISASI_DOKUMEN" || p.status === "REVISI_DOKUMEN",
  ).length;

  const activeBudgetHolds = data.budgetPlans.filter(
    (p) => p.status === "HOLD_BUDGET_SUBMITTED",
  ).length;

  // Saring histori perubahan bisnis (hilangkan log teknis LOGIN/LOGOUT) sesuai kewenangan role aktif
  const IGNORED_AUTH_ACTIONS = new Set([
    "LOGIN_SUCCESS",
    "LOGIN_FAILED",
    "LOGOUT",
    "PASSWORD_RESET_REQUEST",
  ]);
  const allowedModules = new Set<string>();
  if (isSuperAdmin) {
    for (const m of ["BUDGETING", "APPROVAL", "PR", "HPS", "CATALOG", "VENDOR", "ADMIN_CRUD", "ADMIN"]) {
      allowedModules.add(m);
    }
  } else {
    if (canBudgeting) allowedModules.add("BUDGETING");
    if (canApprovals || roles.includes("FINANCE_TEAM") || roles.includes("REQUESTOR")) {
      allowedModules.add("APPROVAL");
    }
    if (canPr) allowedModules.add("PR");
    if (canHps) allowedModules.add("HPS");
    if (canCatalog) allowedModules.add("CATALOG");
    if (canVendors) allowedModules.add("VENDOR");
  }

  const activityEntries: ActivityFeedEntry[] = data.auditLogs
    .filter((entry) => {
      if (IGNORED_AUTH_ACTIONS.has(entry.action)) return false;
      if (!isSuperAdmin && !allowedModules.has(entry.module)) return false;
      if (
        !canHps &&
        (entry.module === "HPS" ||
          entry.entityType === "HPS_DOCUMENT" ||
          entry.action.includes("HPS"))
      ) {
        return false;
      }
      return true;
    })
    .slice(0, 50)
    .map((entry) => ({
      id: entry.id,
      module: entry.module,
      action: entry.action,
      entityType: entry.entityType,
      notes: entry.notes,
      actorUsername: entry.actorUsername,
      eventTimestamp: entry.eventTimestamp,
    }));

  return (
    <div className="w-full space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
        <div>
          <span className="page-eyebrow mb-2">Workspace Internal</span>
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-[26px]">
            Dashboard Operasional
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Selamat datang kembali,{" "}
            <span className="font-semibold text-ink">{session?.fullName ?? "Pengguna"}</span>.
            Berikut ringkasan antrean yang memerlukan tindak lanjut hari ini.
          </p>
        </div>
        <div className="inline-flex items-center gap-2 rounded-full border border-border bg-panel px-3 py-1.5 text-xs font-medium text-ink-secondary shadow-2xs">
          <span className="h-2 w-2 rounded-full bg-success" aria-hidden="true" />
          <span>Sistem Aktif · {roles.length} role</span>
        </div>
      </div>

      {/* Clickable Action Strip Berbasis Role & Data Riil */}
      <section aria-label="Ringkasan tindak lanjut cepat" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {canProcurementFinalize && (
          <Link
            href="/procurement"
            className="surface-card group flex flex-col justify-between p-5 transition-all duration-150 hover:-translate-y-0.5 hover:border-brand/40"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-ink-secondary">Finalisasi RKS, KAK &amp; Matriks</span>
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-[9px] bg-brand-subtle text-brand">
                <FileText size={17} weight="duotone" aria-hidden="true" />
              </span>
            </div>
            <div className="mt-4 flex items-baseline justify-between">
              <span className="font-mono text-3xl font-bold tracking-tight text-ink tabular-nums-strict">
                {pendingPoFinalization}
              </span>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-brand">
                Buka Pengadaan
                <ArrowRight size={13} className="transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden="true" />
              </span>
            </div>
          </Link>
        )}

        {canApprovals && (
          <Link
            href="/approvals"
            className="surface-card group flex flex-col justify-between p-5 transition-all duration-150 hover:-translate-y-0.5 hover:border-brand/40"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-ink-secondary">Menunggu Approval</span>
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-[9px] bg-brand-subtle text-brand">
                <CheckSquareOffset size={17} weight="duotone" aria-hidden="true" />
              </span>
            </div>
            <div className="mt-4 flex items-baseline justify-between">
              <span className="font-mono text-3xl font-bold tracking-tight text-ink tabular-nums-strict">
                {totalPendingApprovals}
              </span>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-brand">
                Tinjau
                <ArrowRight size={13} className="transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden="true" />
              </span>
            </div>
          </Link>
        )}

        {canPr && (
          <Link
            href="/pr"
            className="surface-card group flex flex-col justify-between p-5 transition-all duration-150 hover:-translate-y-0.5 hover:border-warning/40"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-ink-secondary">PR Review E-Proc</span>
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-[9px] bg-warning-bg text-warning">
                <FileText size={17} weight="duotone" aria-hidden="true" />
              </span>
            </div>
            <div className="mt-4 flex items-baseline justify-between">
              <span className="font-mono text-3xl font-bold tracking-tight text-ink tabular-nums-strict">
                {waitingEprocPr}
              </span>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-brand">
                Buka PR
                <ArrowRight size={13} className="transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden="true" />
              </span>
            </div>
          </Link>
        )}

        {canHps && (
          <Link
            href="/hps"
            className="surface-card group flex flex-col justify-between p-5 transition-all duration-150 hover:-translate-y-0.5 hover:border-success/40"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-ink-secondary">HPS Dalam Penyusunan</span>
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-[9px] bg-success-bg text-success">
                <Calculator size={17} weight="duotone" aria-hidden="true" />
              </span>
            </div>
            <div className="mt-4 flex items-baseline justify-between">
              <span className="font-mono text-3xl font-bold tracking-tight text-ink tabular-nums-strict">
                {activeHpsDrafts}
              </span>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-brand">
                Buka HPS
                <ArrowRight size={13} className="transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden="true" />
              </span>
            </div>
          </Link>
        )}

        {canVendors && (
          <Link
            href="/vendors"
            className="surface-card group flex flex-col justify-between p-5 transition-all duration-150 hover:-translate-y-0.5 hover:border-accent/40"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-ink-secondary">Verifikasi Vendor</span>
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-[9px] bg-warning-bg text-accent">
                <Buildings size={17} weight="duotone" aria-hidden="true" />
              </span>
            </div>
            <div className="mt-4 flex items-baseline justify-between">
              <span className="font-mono text-3xl font-bold tracking-tight text-ink tabular-nums-strict">
                {waitingVendors.length}
              </span>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-brand">
                Validasi
                <ArrowRight size={13} className="transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden="true" />
              </span>
            </div>
          </Link>
        )}

        {canBudgeting && !canVendors && (
          <Link
            href="/budgeting"
            className="surface-card group flex flex-col justify-between p-5 transition-all duration-150 hover:-translate-y-0.5 hover:border-brand/40"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-ink-secondary">Budget Hold Aktif</span>
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-[9px] bg-brand-subtle text-brand">
                <Calculator size={17} weight="duotone" aria-hidden="true" />
              </span>
            </div>
            <div className="mt-4 flex items-baseline justify-between">
              <span className="font-mono text-3xl font-bold tracking-tight text-ink tabular-nums-strict">
                {activeBudgetHolds}
              </span>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-brand">
                Buka Budgeting
                <ArrowRight size={13} className="transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden="true" />
              </span>
            </div>
          </Link>
        )}
      </section>

      {/* Riwayat Perubahan & Aktivitas Bisnis Terbaru (disaring per role, tanpa noise login/logout) */}
      <DashboardActivityFeed
        entries={activityEntries}
        currentUsername={session?.username ?? ""}
        isSuperAdmin={isSuperAdmin}
      />
    </div>
  );
}
