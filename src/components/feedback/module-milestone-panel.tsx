import Link from "next/link";

interface ModuleMilestonePanelProps {
  screenCode: string;
  frCode: string;
  title: string;
  milestone: string;
  summary: string;
  keyRules: string[];
}

export function ModuleMilestonePanel({
  screenCode,
  frCode,
  title,
  milestone,
  summary,
  keyRules,
}: ModuleMilestonePanelProps) {
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
        <div>
          <p className="font-mono text-xs text-brand">
            {frCode} / {screenCode}
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">{title}</h1>
          <p className="mt-1 text-sm text-ink-secondary">{summary}</p>
        </div>
        <span className="inline-flex items-center rounded-[4px] border border-warning/40 bg-warning-bg px-2.5 py-1 text-xs font-semibold text-warning">
          {milestone}
        </span>
      </div>

      <section className="rounded-[6px] border border-border bg-panel p-5">
        <h2 className="text-sm font-semibold text-ink">
          Status Implementasi Saat Ini (Empty State Jujur)
        </h2>
        <p className="mt-1.5 text-sm text-ink-secondary">
          Skema database PostgreSQL dan rute modul ini sudah disiapkan pada Milestone 0.
          Interaksi CRUD dan alur persetujuan modul ini akan diaktifkan pada {milestone} setelah PostgreSQL dijalankan.
        </p>

        <div className="ledger-rule mt-5 py-4">
          <h3 className="text-xs font-semibold text-ink-muted">
            Aturan FSD yang Akan Ditegakkan di Layar Ini
          </h3>
          <ul className="mt-2.5 list-disc space-y-1.5 pl-5 text-sm text-ink-secondary">
            {keyRules.map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
        </div>

        <div className="mt-5 flex flex-wrap gap-3">
          <Link
            href="/dashboard"
            className="inline-flex h-10 items-center rounded-[6px] border border-border-strong bg-panel px-4 text-sm font-medium text-ink transition-colors duration-150 hover:bg-subtle"
          >
            Kembali ke Dashboard
          </Link>
          <Link
            href="/login"
            className="inline-flex h-10 items-center rounded-[6px] bg-brand px-4 text-sm font-semibold text-brand-fg transition-colors duration-150 hover:bg-brand-hover"
          >
            Uji Halaman Login (SCR-01)
          </Link>
        </div>
      </section>
    </div>
  );
}
