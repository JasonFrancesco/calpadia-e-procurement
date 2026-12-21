"use client";

import { Check, Clock, WarningCircle, X } from "@phosphor-icons/react";
import { formatIDR } from "@/lib/format";

interface BudgetUtilizationMeterProps {
  label: string;
  limitAmount: number;
  baseUsedAmount?: number;
  heldAmount?: number;
  incomingAmount?: number;
  baseLabel?: string;
  heldLabel?: string;
  incomingLabel?: string;
  limitLabel?: string;
}

/**
 * Live Budget Utilization & Impact Meter (pola Ramp / P2P).
 * Memvisualisasikan porsi penggunaan terhadap pagu anggaran secara real-time.
 */
export function BudgetUtilizationMeter({
  label,
  limitAmount,
  baseUsedAmount = 0,
  heldAmount = 0,
  incomingAmount = 0,
  baseLabel = "Realisasi",
  heldLabel = "Budget Hold",
  incomingLabel = "Pengajuan Baru",
  limitLabel = "Alokasi",
}: BudgetUtilizationMeterProps) {
  const safeLimit = Math.max(0, limitAmount);
  const totalCommitted = baseUsedAmount + heldAmount + incomingAmount;
  const pctRaw = safeLimit > 0 ? (totalCommitted / safeLimit) * 100 : totalCommitted > 0 ? 100 : 0;
  const pctDisplay = Math.min(999, Math.round(pctRaw * 10) / 10);
  const isExceeded = safeLimit > 0 ? totalCommitted > safeLimit : totalCommitted > 0;
  const isNearLimit = !isExceeded && pctRaw >= 80;

  const basePct = safeLimit > 0 ? Math.min(100, (baseUsedAmount / safeLimit) * 100) : 0;
  const heldPct =
    safeLimit > 0 ? Math.min(100 - basePct, (heldAmount / safeLimit) * 100) : 0;
  const incomingPct =
    safeLimit > 0
      ? Math.min(100 - basePct - heldPct, (incomingAmount / safeLimit) * 100)
      : incomingAmount > 0
        ? 100
        : 0;

  const badgeClass = isExceeded
    ? "bg-danger-bg text-danger"
    : isNearLimit
      ? "bg-warning-bg text-warning"
      : "bg-success-bg text-success";

  return (
    <div className="space-y-2.5 rounded-[6px] border border-border bg-subtle/70 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-ink">{label}</span>
        <div className="flex items-center gap-2">
          <span className="font-mono text-ink-secondary tabular-nums-strict">
            {formatIDR(totalCommitted)} / {formatIDR(safeLimit)}
          </span>
          <span
            className={`inline-flex rounded-[4px] px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums-strict ${badgeClass}`}
          >
            {pctDisplay}%
          </span>
        </div>
      </div>

      {/* Stacked Progress Track */}
      <div
        role="progressbar"
        aria-label={label}
        aria-valuenow={Math.min(100, Math.round(pctRaw))}
        aria-valuemin={0}
        aria-valuemax={100}
        className="flex h-2.5 w-full overflow-hidden rounded-full bg-border"
      >
        {basePct > 0 && (
          <div
            style={{ width: `${basePct}%` }}
            className="h-full bg-ink-secondary transition-[width,background-color] duration-300 ease-out"
          />
        )}
        {heldPct > 0 && (
          <div
            style={{ width: `${heldPct}%` }}
            className="h-full bg-warning transition-[width,background-color] duration-300 ease-out"
          />
        )}
        {incomingPct > 0 && (
          <div
            style={{ width: `${incomingPct}%` }}
            className={`h-full transition-[width,background-color] duration-300 ease-out ${isExceeded ? "bg-danger" : "bg-brand"}`}
          />
        )}
      </div>

      {/* Compact Legend */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] text-ink-secondary">
        <div className="flex flex-wrap items-center gap-3">
          {baseUsedAmount > 0 && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-ink-secondary" aria-hidden="true" />
              {baseLabel}: <strong className="font-mono text-ink">{formatIDR(baseUsedAmount)}</strong>
            </span>
          )}
          {heldAmount > 0 && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-warning" aria-hidden="true" />
              {heldLabel}: <strong className="font-mono text-ink">{formatIDR(heldAmount)}</strong>
            </span>
          )}
          {incomingAmount > 0 && (
            <span className="inline-flex items-center gap-1.5">
              <span
                className={`h-2 w-2 rounded-full ${isExceeded ? "bg-danger" : "bg-brand"}`}
                aria-hidden="true"
              />
              {incomingLabel}:{" "}
              <strong className={`font-mono ${isExceeded ? "text-danger" : "text-brand"}`}>
                {formatIDR(incomingAmount)}
              </strong>
            </span>
          )}
        </div>
        <span className="font-mono text-ink-muted">
          {isExceeded
            ? `Melebihi ${limitLabel}: ${formatIDR(totalCommitted - safeLimit)}`
            : `Sisa ${limitLabel}: ${formatIDR(Math.max(0, safeLimit - totalCommitted))}`}
        </span>
      </div>
    </div>
  );
}

type PrLifecycleStatus =
  | "DRAFT"
  | "WAIT_INTERNAL_APPR"
  | "WAIT_EPROC_REV"
  | "WAIT_MATRIX_APPR"
  | "NEED_REVISION"
  | "APPROVED"
  | "REJECTED";

interface PrWorkflowStepperProps {
  status: PrLifecycleStatus;
  procurementMethod?: "OPEN" | "CLOSED" | string | null;
}

const PR_STAGES = [
  { key: "SUBMIT", label: "Submit PR" },
  { key: "INTERNAL", label: "Approval Internal" },
  { key: "EPROC", label: "Review E-Proc" },
  { key: "MATRIX", label: "Approval Matrix" },
  { key: "APPROVED", label: "Disetujui" },
] as const;

/**
 * Visual Horizontal Progress Tracker (pola Zip).
 * Menampilkan posisi tahap persetujuan PR secara ringkas dan jelas.
 */
export function PrWorkflowStepper({ status, procurementMethod }: PrWorkflowStepperProps) {
  const activeIdx =
    status === "DRAFT"
      ? 0
      : status === "WAIT_INTERNAL_APPR"
        ? 1
        : status === "WAIT_EPROC_REV"
          ? 2
          : status === "WAIT_MATRIX_APPR"
            ? 3
            : status === "APPROVED"
              ? 5
              : status === "NEED_REVISION"
                ? 1
                : 1;

  return (
    <div className="rounded-[6px] border border-border bg-subtle/70 px-4 py-3">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-semibold tracking-wide text-ink-secondary uppercase">
          Alur Persetujuan PR
        </span>
        {procurementMethod && (
          <span className="rounded-[4px] bg-brand-subtle px-2 py-0.5 font-mono text-[11px] font-semibold text-brand">
            Metode: {procurementMethod === "OPEN" ? "Terbuka" : "Tertutup"}
          </span>
        )}
      </div>

      <ol className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {PR_STAGES.map((stage, idx) => {
          const isDone = status === "APPROVED" || idx < activeIdx;
          const isCurrent =
            status !== "APPROVED" &&
            status !== "REJECTED" &&
            status !== "NEED_REVISION" &&
            idx === activeIdx;
          const isRevision = status === "NEED_REVISION" && idx === 0;
          const isRejected = status === "REJECTED" && idx === activeIdx;

          return (
            <li
              key={stage.key}
              className={`flex items-center gap-2 rounded-[5px] border px-2.5 py-2 text-xs ${
                isDone
                  ? "border-success/40 bg-success-bg/70 text-success"
                  : isCurrent
                    ? "border-brand bg-brand-subtle text-brand"
                    : isRevision
                      ? "border-warning/50 bg-warning-bg text-warning"
                      : isRejected
                        ? "border-danger/50 bg-danger-bg text-danger"
                        : "border-border bg-panel text-ink-muted"
              }`}
            >
              <span
                className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                  isDone
                    ? "bg-success text-white"
                    : isCurrent
                      ? "bg-brand text-brand-fg"
                      : isRevision
                        ? "bg-warning text-white"
                        : isRejected
                          ? "bg-danger text-white"
                          : "bg-subtle text-ink-muted"
                }`}
              >
                {isDone ? (
                  <Check size={12} weight="bold" aria-hidden="true" />
                ) : isCurrent ? (
                  <Clock size={12} weight="bold" aria-hidden="true" />
                ) : isRevision ? (
                  <WarningCircle size={12} weight="bold" aria-hidden="true" />
                ) : isRejected ? (
                  <X size={12} weight="bold" aria-hidden="true" />
                ) : (
                  idx + 1
                )}
              </span>
              <span className="truncate font-medium">{stage.label}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
