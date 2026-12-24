import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  Buildings,
  Calculator,
  CheckSquareOffset,
  FileText,
} from "@phosphor-icons/react/dist/ssr";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import { getParamInt, readStore } from "@/lib/store";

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
    ? hasAnyRole(session, ["SUPER_ADMIN", "EPROC_TEAM", "HPS_QS", "APPROVER", "REQUESTOR"])
    : false;
  const canVendors = session
    ? hasAnyRole(session, ["SUPER_ADMIN", "EPROC_TEAM"])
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

  const activeBudgetHolds = data.budgetPlans.filter(
    (p) => p.status === "HOLD_BUDGET_SUBMITTED",
  ).length;
  const activeCatalogItems = data.catalogItems.filter((i) => i.isActive).length;

  const failedLimit = getParamInt(data, "failed_login_limit", 5);
  const tempDays = getParamInt(data, "vendor_temp_cred_days", 7);

  const recentAudit = data.auditLogs.slice(0, 8);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="border-b border-border pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">
          Dashboard Operasional
        </h1>
        <p className="mt-1 text-sm text-ink-secondary">
          Selamat datang,{" "}
          <span className="font-semibold text-ink">{session?.fullName ?? "Pengguna"}</span>.
          Ringkasan antrean yang memerlukan tindak lanjut hari ini.
        </p>
      </div>

      {/* Clickable Action Strip Berbasis Role & Data Riil */}
      <section aria-label="Ringkasan tindak lanjut cepat" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {canApprovals && (
          <Link
            href="/approvals"
            className="surface-card group flex flex-col justify-between border-l-[3px] border-l-brand p-4 transition-colors duration-150 hover:bg-subtle/60"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-ink-secondary">
              <span>Menunggu Approval</span>
              <CheckSquareOffset size={17} className="text-brand" aria-hidden="true" />
            </div>
            <div className="mt-3 flex items-baseline justify-between">
              <span className="font-mono text-2xl font-semibold text-ink tabular-nums-strict">
                {totalPendingApprovals}
              </span>
              <span className="inline-flex items-center gap-1 text-xs font-medium text-brand group-hover:underline">
                Tinjau <ArrowRight size={13} aria-hidden="true" />
              </span>
            </div>
          </Link>
        )}

        {canPr && (
          <Link
            href="/pr"
            className="surface-card group flex flex-col justify-between border-l-[3px] border-l-warning p-4 transition-colors duration-150 hover:bg-subtle/60"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-ink-secondary">
              <span>PR Review E-Proc</span>
              <FileText size={17} className="text-warning" aria-hidden="true" />
            </div>
            <div className="mt-3 flex items-baseline justify-between">
              <span className="font-mono text-2xl font-semibold text-ink tabular-nums-strict">
                {waitingEprocPr}
              </span>
              <span className="inline-flex items-center gap-1 text-xs font-medium text-brand group-hover:underline">
                Buka PR <ArrowRight size={13} aria-hidden="true" />
              </span>
            </div>
          </Link>
        )}

        {canHps && (
          <Link
            href="/hps"
            className="surface-card group flex flex-col justify-between border-l-[3px] border-l-success p-4 transition-colors duration-150 hover:bg-subtle/60"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-ink-secondary">
              <span>HPS Dalam Penyusunan</span>
              <Calculator size={17} className="text-success" aria-hidden="true" />
            </div>
            <div className="mt-3 flex items-baseline justify-between">
              <span className="font-mono text-2xl font-semibold text-ink tabular-nums-strict">
                {activeHpsDrafts}
              </span>
              <span className="inline-flex items-center gap-1 text-xs font-medium text-brand group-hover:underline">
                Buka HPS <ArrowRight size={13} aria-hidden="true" />
              </span>
            </div>
          </Link>
        )}

        {canVendors && (
          <Link
            href="/vendors"
            className="surface-card group flex flex-col justify-between border-l-[3px] border-l-accent p-4 transition-colors duration-150 hover:bg-subtle/60"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-ink-secondary">
              <span>Verifikasi Vendor</span>
              <Buildings size={17} className="text-accent" aria-hidden="true" />
            </div>
            <div className="mt-3 flex items-baseline justify-between">
              <span className="font-mono text-2xl font-semibold text-ink tabular-nums-strict">
                {waitingVendors.length}
              </span>
              <span className="inline-flex items-center gap-1 text-xs font-medium text-brand group-hover:underline">
                Validasi <ArrowRight size={13} aria-hidden="true" />
              </span>
            </div>
          </Link>
        )}

        {canBudgeting && !canVendors && (
          <Link
            href="/budgeting"
            className="surface-card group flex flex-col justify-between border-l-[3px] border-l-brand p-4 transition-colors duration-150 hover:bg-subtle/60"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-ink-secondary">
              <span>Budget Hold Aktif</span>
              <Calculator size={17} className="text-brand" aria-hidden="true" />
            </div>
            <div className="mt-3 flex items-baseline justify-between">
              <span className="font-mono text-2xl font-semibold text-ink tabular-nums-strict">
                {activeBudgetHolds}
              </span>
              <span className="inline-flex items-center gap-1 text-xs font-medium text-brand group-hover:underline">
                Buka Budgeting <ArrowRight size={13} aria-hidden="true" />
              </span>
            </div>
          </Link>
        )}
      </section>

      {/* Antrean Keputusan Nyata (disaring sesuai role aktif) */}
      <section className="surface-card overflow-hidden">
        <div className="border-b border-border px-5 py-3.5">
          <h2 className="text-base font-semibold text-ink">Antrean Operasional Aktif</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-subtle text-xs font-semibold text-ink-secondary">
                <th className="px-5 py-3">Modul</th>
                <th className="px-5 py-3">Status Antrean</th>
                <th className="px-5 py-3 text-right">Jumlah</th>
                <th className="px-5 py-3 text-right">Tindakan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {canApprovals && (
                <tr className="hover:bg-subtle/60">
                  <td className="px-5 py-3.5 font-medium text-ink">
                    List Approval Terpusat
                  </td>
                  <td className="px-5 py-3.5 text-xs text-ink-secondary">
                    {canFinanceApprove && canGeneralApprove
                      ? `${pendingCcEdits} Cost Center, ${pendingBudgetImports} Anggaran, ${pendingBudgetReallocations} Realokasi, ${pendingPrInternal} PR Internal, ${pendingPrMatrix} PR Matrix, ${pendingHpsApproval} HPS menunggu`
                      : canFinanceApprove
                        ? `${pendingCcEdits} Cost Center, ${pendingBudgetImports} Import Anggaran, ${pendingBudgetReallocations} Realokasi menunggu`
                        : `${pendingPrInternal} PR Internal, ${pendingPrMatrix} PR Matrix, ${pendingHpsApproval} HPS menunggu`}
                  </td>
                  <td className="px-5 py-3.5 text-right font-mono font-semibold text-ink tabular-nums-strict">
                    {totalPendingApprovals}
                  </td>
                  <td className="px-5 py-3.5 text-right whitespace-nowrap">
                    <Link href="/approvals" className="text-xs font-semibold text-brand hover:underline">
                      Buka List Approval
                    </Link>
                  </td>
                </tr>
              )}

              {canPr && (
                <tr className="hover:bg-subtle/60">
                  <td className="px-5 py-3.5 font-medium text-ink">
                    Purchase Requisition &amp; Review E-Proc
                  </td>
                  <td className="px-5 py-3.5 text-xs text-ink-secondary">
                    {waitingEprocPr} PR menunggu Review Tim E-Proc ({data.purchaseRequisitions.length}{" "}
                    total PR, {approvedPrs} disetujui siap HPS)
                  </td>
                  <td className="px-5 py-3.5 text-right font-mono font-semibold text-ink tabular-nums-strict">
                    {waitingEprocPr}
                  </td>
                  <td className="px-5 py-3.5 text-right whitespace-nowrap">
                    <Link href="/pr" className="text-xs font-semibold text-brand hover:underline">
                      Buka Modul PR
                    </Link>
                  </td>
                </tr>
              )}

              {canHps && (
                <tr className="hover:bg-subtle/60">
                  <td className="px-5 py-3.5 font-medium text-ink">
                    Repository HPS &amp; Template
                  </td>
                  <td className="px-5 py-3.5 text-xs text-ink-secondary">
                    {activeHpsDrafts} HPS dalam penyusunan QS ({lockedHpsCount} HPS terkunci permanen,{" "}
                    {data.hpsTemplates.length} template)
                  </td>
                  <td className="px-5 py-3.5 text-right font-mono font-semibold text-ink tabular-nums-strict">
                    {activeHpsDrafts}
                  </td>
                  <td className="px-5 py-3.5 text-right whitespace-nowrap">
                    <Link href="/hps" className="text-xs font-semibold text-brand hover:underline">
                      Buka Repository HPS
                    </Link>
                  </td>
                </tr>
              )}

              {canBudgeting && (
                <tr className="hover:bg-subtle/60">
                  <td className="px-5 py-3.5 font-medium text-ink">
                    Budgeting &amp; Budget Hold
                  </td>
                  <td className="px-5 py-3.5 text-xs text-ink-secondary">
                    {data.costCenters.length} Master Cost Center terdaftar ({activeBudgetHolds}{" "}
                    pengajuan Budget Hold siap dipakai PR)
                  </td>
                  <td className="px-5 py-3.5 text-right font-mono font-semibold text-ink tabular-nums-strict">
                    {activeBudgetHolds}
                  </td>
                  <td className="px-5 py-3.5 text-right whitespace-nowrap">
                    <Link href="/budgeting" className="text-xs font-semibold text-brand hover:underline">
                      Buka Budgeting
                    </Link>
                  </td>
                </tr>
              )}

              {canCatalog && (
                <tr className="hover:bg-subtle/60">
                  <td className="px-5 py-3.5 font-medium text-ink">
                    Repository Katalog Aktif
                  </td>
                  <td className="px-5 py-3.5 text-xs text-ink-secondary">
                    Total {data.catalogItems.length} item katalog ({activeCatalogItems} item berstatus
                    Aktif)
                  </td>
                  <td className="px-5 py-3.5 text-right font-mono font-semibold text-ink tabular-nums-strict">
                    {activeCatalogItems}
                  </td>
                  <td className="px-5 py-3.5 text-right whitespace-nowrap">
                    <Link href="/catalog" className="text-xs font-semibold text-brand hover:underline">
                      Buka Katalog
                    </Link>
                  </td>
                </tr>
              )}

              {canVendors && (
                <tr className="hover:bg-subtle/60">
                  <td className="px-5 py-3.5 font-medium text-ink">
                    Validasi Registrasi Vendor
                  </td>
                  <td className="px-5 py-3.5 text-xs text-ink-secondary">
                    Menunggu Verifikasi Tim E-Proc ({revisionVendors.length} menunggu revisi vendor,{" "}
                    {activeVendorsCount} aktif)
                  </td>
                  <td className="px-5 py-3.5 text-right font-mono font-semibold text-ink tabular-nums-strict">
                    {waitingVendors.length}
                  </td>
                  <td className="px-5 py-3.5 text-right whitespace-nowrap">
                    <Link href="/vendors" className="text-xs font-semibold text-brand hover:underline">
                      Buka Validasi Vendor
                    </Link>
                  </td>
                </tr>
              )}

              {isSuperAdmin && (
                <tr className="hover:bg-subtle/60">
                  <td className="px-5 py-3.5 font-medium text-ink">
                    Akun Pengguna Terkunci
                  </td>
                  <td className="px-5 py-3.5 text-xs text-ink-secondary">
                    Akun yang melampaui batas {failedLimit}x gagal login ({data.emailOutbox.length}{" "}
                    email di outbox, {tempDays} hari masa berlaku token)
                  </td>
                  <td className="px-5 py-3.5 text-right font-mono font-semibold text-ink tabular-nums-strict">
                    {lockedUsers.length}
                  </td>
                  <td className="px-5 py-3.5 text-right whitespace-nowrap">
                    <Link href="/admin" className="text-xs font-semibold text-brand hover:underline">
                      Kelola User &amp; Outbox
                    </Link>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Aktivitas Audit Trail Terbaru */}
      <section className="surface-card p-5">
        <div className="flex items-center justify-between border-b border-border pb-3">
          <h2 className="text-sm font-semibold text-ink">Aktivitas Audit Trail Terbaru</h2>
          {isSuperAdmin && (
            <Link href="/admin" className="text-xs font-semibold text-brand hover:underline">
              Lihat Semua &amp; Export CSV
            </Link>
          )}
        </div>
        {recentAudit.length === 0 ? (
          <p className="py-6 text-xs text-ink-secondary">Belum ada aktivitas tercatat.</p>
        ) : (
          <ul className="mt-3 divide-y divide-border text-xs">
            {recentAudit.map((entry) => (
              <li
                key={entry.id}
                className="flex flex-wrap items-baseline justify-between gap-2 py-2.5"
              >
                <div>
                  <span className="font-mono font-semibold text-brand">{entry.action}</span>
                  <span className="ml-2 text-ink">{entry.notes}</span>
                </div>
                <span className="font-mono text-[11px] text-ink-muted">
                  {entry.actorUsername} / {entry.eventTimestamp.slice(0, 19).replace("T", " ")}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
