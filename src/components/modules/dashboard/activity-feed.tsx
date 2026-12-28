"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  CheckCircle,
  ClockCounterClockwise,
  MagnifyingGlass,
  PaperPlaneTilt,
  PencilSimple,
  Trash,
  WarningCircle,
} from "@phosphor-icons/react";
import { formatDateTimeID } from "@/lib/format";

export interface ActivityFeedEntry {
  id: string;
  module: string;
  action: string;
  entityType: string;
  notes: string;
  actorUsername: string;
  eventTimestamp: string;
}

const MODULE_LABELS: Record<string, { label: string; href: string }> = {
  BUDGETING: { label: "Budgeting", href: "/budgeting" },
  APPROVAL: { label: "Approval", href: "/approvals" },
  PR: { label: "Purchase Req", href: "/pr" },
  HPS: { label: "HPS", href: "/hps" },
  CATALOG: { label: "Katalog", href: "/catalog" },
  VENDOR: { label: "Vendor", href: "/vendors" },
  ADMIN_CRUD: { label: "Admin", href: "/admin" },
  ADMIN: { label: "Admin", href: "/admin" },
};

function formatActionLabel(action: string): string {
  const map: Record<string, string> = {
    SUBMIT_COST_CENTER_FORM_BATCH: "Pengajuan Cost Center",
    SUBMIT_COST_CENTER_IMPORT_BATCH: "Import Cost Center",
    SUBMIT_COST_CENTER_EDIT_BATCH: "Edit Cost Center",
    SUBMIT_BUDGET_IMPORT: "Import Data Anggaran",
    SUBMIT_MANUAL_BUDGET: "Input Anggaran Manual",
    SUBMIT_BUDGET_REALLOCATION: "Pengajuan Realokasi",
    DELETE_BUDGET_REALLOCATION_HISTORY: "Hapus Riwayat Realokasi",
    CREATE_BUDGET_PLAN: "Budget Hold Diajukan",
    CANCEL_BUDGET_PLAN: "Budget Hold Dibatalkan",
    APPROVE_COST_CENTER_BATCH: "Cost Center Disetujui",
    REJECT_COST_CENTER_BATCH: "Cost Center Ditolak",
    APPROVE_BUDGET_IMPORT: "Anggaran Diaktifkan",
    REJECT_BUDGET_IMPORT: "Import Anggaran Ditolak",
    APPROVE_BUDGET_REALLOCATION: "Realokasi Disetujui",
    REJECT_BUDGET_REALLOCATION: "Realokasi Ditolak",
    CREATE_PR_DRAFT: "Draft PR Dibuat",
    SUBMIT_PR: "PR Diajukan",
    APPROVE_PR_INTERNAL: "PR Disetujui Internal",
    APPROVE_PR_EPROC: "PR Lolos Review E-Proc",
    REVISION_PR: "PR Diminta Revisi",
    APPROVE_PR_MATRIX: "PR Disetujui Matrix",
    REJECT_PR: "PR Ditolak",
    ASSIGN_HPS: "Penugasan HPS",
    SUBMIT_HPS: "HPS Diajukan",
    APPROVE_HPS: "HPS Disetujui & Dikunci",
    REJECT_HPS: "HPS Ditolak",
  };
  if (map[action]) return map[action];
  return action
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function getTone(action: string): {
  pillClass: string;
  iconBgClass: string;
  kind: "approve" | "danger" | "warning" | "edit" | "submit";
} {
  if (action.includes("APPROVE")) {
    return {
      pillClass: "bg-success-bg text-success",
      iconBgClass: "bg-success-bg text-success",
      kind: "approve",
    };
  }
  if (action.includes("REJECT") || action.includes("DELETE") || action.includes("CANCEL")) {
    return {
      pillClass: "bg-danger-bg text-danger",
      iconBgClass: "bg-danger-bg text-danger",
      kind: "danger",
    };
  }
  if (action.includes("REVISION")) {
    return {
      pillClass: "bg-warning-bg text-warning",
      iconBgClass: "bg-warning-bg text-warning",
      kind: "warning",
    };
  }
  if (action.includes("EDIT") || action.includes("UPDATE") || action.includes("REALLOC")) {
    return {
      pillClass: "bg-brand-subtle text-brand",
      iconBgClass: "bg-brand-subtle text-brand",
      kind: "edit",
    };
  }
  return {
    pillClass: "bg-brand-subtle text-brand",
    iconBgClass: "bg-brand-subtle text-brand",
    kind: "submit",
  };
}

export function DashboardActivityFeed({
  entries,
  currentUsername,
  isSuperAdmin,
}: {
  entries: ActivityFeedEntry[];
  currentUsername: string;
  isSuperAdmin: boolean;
}) {
  const [moduleFilter, setModuleFilter] = useState<string>("ALL");
  const [onlyMine, setOnlyMine] = useState(false);
  const [query, setQuery] = useState("");

  const availableModules = useMemo(() => {
    const set = new Set(entries.map((e) => e.module));
    return Array.from(set);
  }, [entries]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((e) => {
      if (moduleFilter !== "ALL" && e.module !== moduleFilter) return false;
      if (onlyMine && e.actorUsername !== currentUsername) return false;
      if (q) {
        const hay = `${e.action} ${formatActionLabel(e.action)} ${e.notes} ${e.actorUsername} ${e.module}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [entries, moduleFilter, onlyMine, query, currentUsername]);

  return (
    <section className="surface-card overflow-hidden">
      <div className="space-y-3 border-b border-border bg-subtle/50 px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-[9px] bg-brand-subtle text-brand">
              <ClockCounterClockwise size={17} weight="duotone" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-base font-semibold text-ink">
                Riwayat Perubahan &amp; Aktivitas Terbaru
              </h2>
              <p className="text-xs text-ink-secondary">
                Menampilkan pembaruan transaksi, persetujuan, dan perubahan data terbaru sesuai kewenangan Anda.
              </p>
            </div>
          </div>
          {isSuperAdmin && (
            <Link
              href="/admin"
              className="text-xs font-semibold text-brand hover:underline"
            >
              Lihat Audit Trail Lengkap &amp; Export Excel (.xlsx) →
            </Link>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setModuleFilter("ALL")}
              className={`h-7 rounded-[7px] border px-2.5 text-xs font-semibold transition-colors ${
                moduleFilter === "ALL"
                  ? "border-brand bg-brand-subtle text-brand"
                  : "border-border bg-panel text-ink-secondary hover:bg-subtle"
              }`}
            >
              Semua ({entries.length})
            </button>
            {availableModules.map((mod) => {
              const info = MODULE_LABELS[mod] ?? { label: mod, href: "/dashboard" };
              const count = entries.filter((e) => e.module === mod).length;
              return (
                <button
                  key={mod}
                  type="button"
                  onClick={() => setModuleFilter(mod)}
                  className={`h-7 rounded-[7px] border px-2.5 text-xs font-semibold transition-colors ${
                    moduleFilter === mod
                      ? "border-brand bg-brand-subtle text-brand"
                      : "border-border bg-panel text-ink-secondary hover:bg-subtle"
                  }`}
                >
                  {info.label} ({count})
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setOnlyMine((v) => !v)}
              className={`h-7 rounded-[7px] border px-2.5 text-xs font-semibold transition-colors ${
                onlyMine
                  ? "border-brand bg-brand text-brand-fg"
                  : "border-border bg-panel text-ink-secondary hover:bg-subtle"
              }`}
            >
              Aktivitas Saya
            </button>
          </div>

          <div className="relative w-full sm:w-64">
            <MagnifyingGlass
              size={14}
              className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-ink-muted"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari kode, pelaku, atau catatan..."
              className="h-8 w-full rounded-[8px] border border-border-strong bg-panel pr-3 pl-8 text-xs text-ink placeholder:text-ink-muted"
            />
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="px-6 py-10 text-center text-xs text-ink-secondary">
          Belum ada riwayat perubahan yang sesuai dengan filter saat ini.
        </div>
      ) : (
        <ul className="divide-y divide-border">
          {filtered.map((entry) => {
            const tone = getTone(entry.action);
            const modInfo = MODULE_LABELS[entry.module] ?? {
              label: entry.module,
              href: "/dashboard",
            };
            return (
              <li
                key={entry.id}
                className="flex flex-wrap items-start justify-between gap-3 px-5 py-3.5 transition-colors hover:bg-subtle/45"
              >
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <span
                    className={`mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] ${tone.iconBgClass}`}
                  >
                    {tone.kind === "approve" ? (
                      <CheckCircle size={16} weight="duotone" aria-hidden="true" />
                    ) : tone.kind === "danger" ? (
                      entry.action.includes("DELETE") ? (
                        <Trash size={15} weight="duotone" aria-hidden="true" />
                      ) : (
                        <WarningCircle size={16} weight="duotone" aria-hidden="true" />
                      )
                    ) : tone.kind === "warning" ? (
                      <WarningCircle size={16} weight="duotone" aria-hidden="true" />
                    ) : tone.kind === "edit" ? (
                      <PencilSimple size={15} weight="duotone" aria-hidden="true" />
                    ) : (
                      <PaperPlaneTilt size={15} weight="duotone" aria-hidden="true" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex rounded-[5px] px-2 py-0.5 text-[11px] font-semibold ${tone.pillClass}`}
                      >
                        {formatActionLabel(entry.action)}
                      </span>
                      <Link
                        href={modInfo.href}
                        className="inline-flex rounded-[5px] border border-border bg-subtle px-1.5 py-0.5 text-[10px] font-semibold text-ink-secondary hover:border-brand hover:text-brand"
                      >
                        {modInfo.label}
                      </Link>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-ink">
                      {entry.notes}
                    </p>
                  </div>
                </div>
                <div className="shrink-0 text-right text-[11px] text-ink-muted">
                  <p className="font-mono font-semibold text-ink-secondary">
                    @{entry.actorUsername}
                  </p>
                  <p className="mt-0.5 font-mono">
                    {formatDateTimeID(entry.eventTimestamp)}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
