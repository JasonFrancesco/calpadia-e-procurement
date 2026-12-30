"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  CheckCircle,
  DownloadSimple,
  EnvelopeSimple,
  LockOpen,
  Plus,
  WarningCircle,
} from "@phosphor-icons/react";
import { formatDateTimeID, formatIDR } from "@/lib/format";
import { NominalInput } from "@/components/ui/nominal-input";
import type { UserRoleCode } from "@/types/common";

interface OrgUnit {
  id: string;
  parentId: string | null;
  code: string;
  name: string;
  levelType: "UNIT" | "SUB_UNIT" | "SUB_SUB_UNIT";
  isActive: boolean;
}

interface AdminUser {
  id: string;
  username: string;
  email: string;
  fullName: string;
  accountType: "INTERNAL" | "VENDOR";
  roles: UserRoleCode[];
  orgUnitId: string | null;
  jobLevel: string;
  status: "PENDING_ACTIVATION" | "ACTIVE" | "LOCKED" | "INACTIVE";
  failedLoginCount: number;
  lastLoginAt: string | null;
}

interface MatrixRule {
  id: string;
  name: string;
  entityType: "PR_MATRIX" | "HPS";
  matrixMode: "DYNAMIC" | "FIXED";
  minAmount: number | null;
  maxAmount: number | null;
  levels: { levelOrder: number; approverRoleCode: string; requiredJobLevel: string }[];
  isActive: boolean;
}

interface SysParam {
  paramKey: string;
  paramValue: string;
  dataType: string;
  description: string;
  updatedAt: string;
}

interface AuditEntry {
  id: string;
  eventTimestamp: string;
  actorUsername: string;
  actorRole: string;
  ipAddress: string;
  module: string;
  action: string;
  entityType: string;
  notes: string;
}

interface OutboxItem {
  id: string;
  to: string;
  subject: string;
  bodyText: string;
  actionUrl?: string;
  meta?: Record<string, string>;
  status?: "SENT_LOCAL_OUTBOX" | "QUEUED_SMTP" | "SENT_SMTP" | "FAILED_SMTP";
  deliveryError?: string;
  sentAt?: string;
  createdAt: string;
}

interface OverviewPayload {
  organizationUnits: OrgUnit[];
  users: AdminUser[];
  approvalMatrixRules: MatrixRule[];
  systemParameters: SysParam[];
  auditLogs: AuditEntry[];
  emailOutbox: OutboxItem[];
}

type AdminTab = "org" | "users" | "matrix" | "params" | "audit" | "outbox";

const INTERNAL_ROLE_OPTIONS: { code: Exclude<UserRoleCode, "VENDOR">; label: string }[] = [
  { code: "SUPER_ADMIN", label: "Super Admin" },
  { code: "FINANCE_TEAM", label: "Tim Finance" },
  { code: "FINANCE_HEAD", label: "Finance Head" },
  { code: "REQUESTOR", label: "User (Requestor)" },
  { code: "APPROVER", label: "User (Approver)" },
  { code: "EPROC_TEAM", label: "Tim E-Proc" },
  { code: "PROCUREMENT_OFFICER", label: "Procurement Officer (PO)" },
  { code: "HPS_QS", label: "Penyusun HPS (QS)" },
];

export function AdminConsole() {
  const [activeTab, setActiveTab] = useState<AdminTab>("org");
  const [data, setData] = useState<OverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Form states: Org Unit (SCR-08)
  const [orgCode, setOrgCode] = useState("");
  const [orgName, setOrgName] = useState("");
  const [orgLevel, setOrgLevel] = useState<"UNIT" | "SUB_UNIT" | "SUB_SUB_UNIT">("UNIT");
  const [orgParentId, setOrgParentId] = useState("");

  // Form states: User (SCR-09)
  const [newUsername, setNewUsername] = useState("");
  const [newFullName, setNewFullName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRoles, setNewRoles] = useState<Exclude<UserRoleCode, "VENDOR">[]>(["REQUESTOR"]);
  const [newOrgUnitId, setNewOrgUnitId] = useState("");
  const [newJobLevel, setNewJobLevel] = useState("STAFF");

  // Form states: Approval Matrix (SCR-10)
  const [matName, setMatName] = useState("");
  const [matEntity, setMatEntity] = useState<"PR_MATRIX" | "HPS">("PR_MATRIX");
  const [matMin, setMatMin] = useState("0");
  const [matMax, setMatMax] = useState("");
  const [matLevels, setMatLevels] = useState("2");

  // Form states: Parameters (SCR-11)
  const [paramDraft, setParamDraft] = useState<Record<string, string>>({});

  // Audit filter (SCR-26)
  const [auditSearch, setAuditSearch] = useState("");
  const [auditModule, setAuditModule] = useState("ALL");
  const [resendingId, setResendingId] = useState<string | null>(null);

  const handleResendSmtp = async (mailId: string) => {
    setNotice(null);
    setResendingId(mailId);
    try {
      const res = await fetch("/api/admin/outbox/resend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: mailId }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string; message?: string };
      if (!res.ok || !json.ok) {
        setNotice({ type: "err", text: json.error ?? "Gagal mengirim email via SMTP." });
        return;
      }
      setNotice({ type: "ok", text: json.message ?? "Email terkirim via SMTP." });
      await loadOverview();
    } finally {
      setResendingId(null);
    }
  };

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch("/api/admin/overview", { cache: "no-store" });
      const json = (await res.json()) as { ok: boolean; error?: string } & Partial<OverviewPayload>;
      if (!res.ok || !json.ok) {
        setLoadError(json.error ?? "Gagal memuat data Administrasi Sistem.");
        return;
      }
      const payload: OverviewPayload = {
        organizationUnits: json.organizationUnits ?? [],
        users: json.users ?? [],
        approvalMatrixRules: json.approvalMatrixRules ?? [],
        systemParameters: json.systemParameters ?? [],
        auditLogs: json.auditLogs ?? [],
        emailOutbox: json.emailOutbox ?? [],
      };
      setData(payload);
      if (!newOrgUnitId && payload.organizationUnits[0]) {
        setNewOrgUnitId(payload.organizationUnits[0].id);
      }
      const map: Record<string, string> = {};
      for (const p of payload.systemParameters) map[p.paramKey] = p.paramValue;
      setParamDraft(map);
    } catch {
      setLoadError("Tidak dapat terhubung ke server untuk memuat data Administrasi.");
    } finally {
      setLoading(false);
    }
  }, [newOrgUnitId]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleCreateOrg = async (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const res = await fetch("/api/admin/organization", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: orgCode,
        name: orgName,
        levelType: orgLevel,
        parentId: orgLevel === "UNIT" ? null : orgParentId || null,
      }),
    });
    const json = (await res.json()) as { ok: boolean; error?: string };
    if (!json.ok) {
      setNotice({ type: "err", text: json.error ?? "Gagal menambahkan unit organisasi." });
      return;
    }
    setOrgCode("");
    setOrgName("");
    setOrgParentId("");
    setNotice({ type: "ok", text: "Unit organisasi baru berhasil ditambahkan." });
    await loadOverview();
  };

  const handleToggleOrg = async (unit: OrgUnit) => {
    setNotice(null);
    const res = await fetch("/api/admin/organization", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: unit.id, isActive: !unit.isActive }),
    });
    const json = (await res.json()) as { ok: boolean; error?: string };
    if (!json.ok) {
      setNotice({ type: "err", text: json.error ?? "Gagal memperbarui status." });
      return;
    }
    setNotice({ type: "ok", text: `Status ${unit.code} berhasil diperbarui.` });
    await loadOverview();
  };

  const handleEditOrgName = async (unit: OrgUnit) => {
    const nextName = window.prompt(`Ubah nama organisasi untuk ${unit.code}:`, unit.name);
    if (!nextName || nextName.trim() === unit.name) return;
    setNotice(null);
    const res = await fetch("/api/admin/organization", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: unit.id, name: nextName.trim() }),
    });
    const json = (await res.json()) as { ok: boolean; error?: string };
    if (!res.ok || !json.ok) {
      setNotice({ type: "err", text: json.error ?? "Gagal mengubah nama organisasi." });
      return;
    }
    setNotice({ type: "ok", text: `Nama organisasi ${unit.code} berhasil diperbarui.` });
    await loadOverview();
  };

  const handleDeleteOrg = async (unit: OrgUnit) => {
    if (!window.confirm(`Hapus organisasi "${unit.code} - ${unit.name}"?`)) return;
    setNotice(null);
    const res = await fetch("/api/admin/organization", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: unit.id }),
    });
    const json = (await res.json()) as { ok: boolean; error?: string; message?: string };
    if (!res.ok || !json.ok) {
      setNotice({ type: "err", text: json.error ?? "Gagal menghapus organisasi." });
      return;
    }
    setNotice({ type: "ok", text: json.message ?? `Organisasi ${unit.code} berhasil dihapus.` });
    await loadOverview();
  };

  const handleEditUser = async (user: AdminUser) => {
    const nextName = window.prompt(`Ubah Nama Lengkap untuk @${user.username}:`, user.fullName);
    if (nextName === null) return;
    const nextEmail = window.prompt(`Ubah Email untuk @${user.username}:`, user.email);
    if (nextEmail === null) return;
    const nextJob = window.prompt(
      `Ubah Level Jabatan (STAFF / MANAGER / HEAD / VP / DIRECTOR) untuk @${user.username}:`,
      user.jobLevel,
    );
    if (nextJob === null) return;
    const nextRolesStr = window.prompt(
      `Ubah Role RBAC (pisahkan koma: SUPER_ADMIN, FINANCE_TEAM, FINANCE_HEAD, REQUESTOR, APPROVER, EPROC_TEAM, PROCUREMENT_OFFICER, HPS_QS):`,
      user.roles.join(","),
    );
    if (nextRolesStr === null) return;

    const roles = nextRolesStr
      .split(",")
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);

    setNotice(null);
    const res = await fetch("/api/admin/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: user.id,
        action: "UPDATE_PROFILE",
        fullName: nextName.trim() || user.fullName,
        email: nextEmail.trim() || user.email,
        jobLevel: nextJob.trim().toUpperCase() || user.jobLevel,
        roles: roles.length > 0 ? roles : user.roles,
      }),
    });
    const json = (await res.json()) as { ok: boolean; error?: string; message?: string };
    if (!res.ok || !json.ok) {
      setNotice({ type: "err", text: json.error ?? "Gagal memperbarui data user." });
      return;
    }
    setNotice({ type: "ok", text: json.message ?? `Data user @${user.username} diperbarui.` });
    await loadOverview();
  };

  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const res = await fetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: newUsername,
        fullName: newFullName,
        email: newEmail,
        password: newPassword,
        roles: newRoles,
        orgUnitId: newOrgUnitId,
        jobLevel: newJobLevel,
      }),
    });
    const json = (await res.json()) as { ok: boolean; error?: string };
    if (!json.ok) {
      setNotice({ type: "err", text: json.error ?? "Gagal menambahkan user." });
      return;
    }
    setNewUsername("");
    setNewFullName("");
    setNewEmail("");
    setNewPassword("");
    setNotice({ type: "ok", text: "User internal baru berhasil dibuat." });
    await loadOverview();
  };

  const handleUserAction = async (id: string, action: "UNLOCK" | "TOGGLE_STATUS") => {
    setNotice(null);
    const res = await fetch("/api/admin/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, action }),
    });
    const json = (await res.json()) as { ok: boolean; error?: string };
    if (!json.ok) {
      setNotice({ type: "err", text: json.error ?? "Aksi user gagal." });
      return;
    }
    setNotice({
      type: "ok",
      text: action === "UNLOCK" ? "Akun berhasil dibuka kuncinya." : "Status akun diperbarui.",
    });
    await loadOverview();
  };

  const handleDeleteUser = async (user: AdminUser) => {
    const confirmed = window.confirm(
      `Hapus akun "${user.username}" (${user.fullName})?${
        user.accountType === "VENDOR"
          ? " Data profil dan registrasi vendor terkait juga akan dibersihkan."
          : ""
      }`,
    );
    if (!confirmed) return;

    setNotice(null);
    const res = await fetch("/api/admin/users", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: user.id }),
    });
    const json = (await res.json()) as { ok: boolean; error?: string; message?: string };
    if (!res.ok || !json.ok) {
      setNotice({ type: "err", text: json.error ?? "Gagal menghapus user." });
      return;
    }
    setNotice({ type: "ok", text: json.message ?? `User ${user.username} berhasil dihapus.` });
    await loadOverview();
  };

  const handleCreateMatrix = async (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const res = await fetch("/api/admin/matrix", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: matName,
        entityType: matEntity,
        minAmount: matEntity === "PR_MATRIX" ? Number(matMin || 0) : null,
        maxAmount: matEntity === "PR_MATRIX" && matMax.trim() ? Number(matMax) : null,
        levelsCount: Number(matLevels),
      }),
    });
    const json = (await res.json()) as { ok: boolean; error?: string };
    if (!json.ok) {
      setNotice({ type: "err", text: json.error ?? "Gagal menambah aturan matrix." });
      return;
    }
    setMatName("");
    setMatMax("");
    setNotice({ type: "ok", text: "Aturan Approval Matrix baru tersimpan." });
    await loadOverview();
  };

  const handleToggleMatrix = async (rule: MatrixRule) => {
    const res = await fetch("/api/admin/matrix", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: rule.id, isActive: !rule.isActive }),
    });
    if (res.ok) await loadOverview();
  };

  const handleEditMatrix = async (rule: MatrixRule) => {
    const nextName = window.prompt("Ubah Nama Aturan Matrix:", rule.name);
    if (!nextName) return;
    const nextLevels = window.prompt("Jumlah Jenjang Approval (1-4):", String(rule.levels.length));
    if (!nextLevels) return;

    let minAmount: number | null | undefined = rule.minAmount;
    let maxAmount: number | null | undefined = rule.maxAmount;
    if (rule.entityType === "PR_MATRIX") {
      const nextMin = window.prompt("Nominal Minimum (Rp):", String(rule.minAmount ?? 0));
      if (nextMin === null) return;
      const nextMax = window.prompt("Nominal Maksimum (Rp, kosongkan jika tak terbatas):", rule.maxAmount ? String(rule.maxAmount) : "");
      if (nextMax === null) return;
      minAmount = Number(nextMin || 0);
      maxAmount = nextMax.trim() ? Number(nextMax) : null;
    }

    setNotice(null);
    const res = await fetch("/api/admin/matrix", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: rule.id,
        name: nextName.trim(),
        levelsCount: Number(nextLevels),
        minAmount,
        maxAmount,
      }),
    });
    const json = (await res.json()) as { ok: boolean; error?: string; message?: string };
    if (!res.ok || !json.ok) {
      setNotice({ type: "err", text: json.error ?? "Gagal memperbarui aturan matrix." });
      return;
    }
    setNotice({ type: "ok", text: json.message ?? "Aturan matrix diperbarui." });
    await loadOverview();
  };

  const handleDeleteMatrix = async (rule: MatrixRule) => {
    if (!window.confirm(`Hapus aturan Approval Matrix "${rule.name}"?`)) return;
    setNotice(null);
    const res = await fetch("/api/admin/matrix", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: rule.id }),
    });
    const json = (await res.json()) as { ok: boolean; error?: string; message?: string };
    if (!res.ok || !json.ok) {
      setNotice({ type: "err", text: json.error ?? "Gagal menghapus aturan matrix." });
      return;
    }
    setNotice({ type: "ok", text: json.message ?? `Aturan matrix "${rule.name}" berhasil dihapus.` });
    await loadOverview();
  };

  const handleSaveParams = async (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const res = await fetch("/api/admin/parameters", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(paramDraft),
    });
    const json = (await res.json()) as { ok: boolean; error?: string; message?: string };
    if (!json.ok) {
      setNotice({ type: "err", text: json.error ?? "Gagal menyimpan parameter." });
      return;
    }
    setNotice({ type: "ok", text: json.message ?? "Parameter sistem diperbarui." });
    await loadOverview();
  };

  if (loading) {
    return (
      <div className="w-full space-y-4">
        <p className="text-sm text-ink-secondary">Memuat data Administrasi Sistem...</p>
      </div>
    );
  }

  if (loadError || !data) {
    return (
      <div className="mx-auto max-w-4xl rounded-[6px] border border-danger/40 bg-danger-bg p-5 text-sm text-danger">
        <p className="font-semibold">Gagal Memuat Administrasi Sistem</p>
        <p className="mt-1">{loadError ?? "Data tidak tersedia."}</p>
        <button
          type="button"
          onClick={() => void loadOverview()}
          className="mt-3 rounded-[6px] border border-danger px-3 py-1.5 text-xs font-semibold"
        >
          Coba Muat Ulang
        </button>
      </div>
    );
  }

  const orgById = new Map(data.organizationUnits.map((o) => [o.id, o]));
  const eligibleParents = data.organizationUnits.filter((o) =>
    orgLevel === "SUB_UNIT" ? o.levelType === "UNIT" : o.levelType === "SUB_UNIT",
  );

  const filteredLogs = data.auditLogs.filter((log) => {
    const matchMod = auditModule === "ALL" || log.module === auditModule;
    const q = auditSearch.trim().toLowerCase();
    const matchQ =
      !q ||
      log.actorUsername.toLowerCase().includes(q) ||
      log.action.toLowerCase().includes(q) ||
      log.notes.toLowerCase().includes(q);
    return matchMod && matchQ;
  });

  const uniqueModules = Array.from(new Set(data.auditLogs.map((l) => l.module)));

  const tabs: { id: AdminTab; label: string }[] = [
    { id: "org", label: "Organisasi" },
    { id: "users", label: "User & RBAC" },
    { id: "matrix", label: "Approval Matrix" },
    { id: "params", label: "Parameter Sistem" },
    { id: "audit", label: "Audit Trail" },
    { id: "outbox", label: `Outbox Email (${data.emailOutbox.length})` },
  ];

  return (
    <div className="w-full space-y-6">
      <div className="border-b border-border pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">
          Administrasi Sistem &amp; Audit Trail
        </h1>
        <p className="mt-1 text-sm text-ink-secondary">
          Kelola struktur Unit / Sub-Unit / Sub-Sub Unit, akun internal, aturan approval, parameter batas 5 MB, dan log audit.
        </p>
      </div>

      {notice && (
        <div
          role={notice.type === "err" ? "alert" : "status"}
          className={
            notice.type === "err"
              ? "flex items-center gap-2 rounded-[6px] border border-danger/40 bg-danger-bg px-4 py-3 text-sm text-danger"
              : "flex items-center gap-2 rounded-[6px] border border-success/40 bg-success-bg px-4 py-3 text-sm text-success"
          }
        >
          {notice.type === "err" ? (
            <WarningCircle size={18} weight="fill" aria-hidden="true" />
          ) : (
            <CheckCircle size={18} weight="fill" aria-hidden="true" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {/* Tab Bar */}
      <div role="tablist" aria-label="Menu Administrasi Sistem" className="tab-strip">
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className="tab-btn"
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: ORGANISASI (SCR-08) */}
      {activeTab === "org" && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section className="surface-card overflow-hidden lg:col-span-7">
            <div className="border-b border-border px-5 py-3.5">
              <h2 className="text-sm font-semibold text-ink">
                Master Struktur Organisasi (Unit / Sub-Unit / Sub-Sub Unit)
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[540px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border bg-subtle text-xs font-semibold text-ink-secondary">
                    <th className="px-4 py-2.5">Kode</th>
                    <th className="px-4 py-2.5">Nama</th>
                    <th className="px-4 py-2.5">Level</th>
                    <th className="px-4 py-2.5">Induk</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.organizationUnits.map((unit) => (
                    <tr key={unit.id}>
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-ink">{unit.code}</td>
                      <td className="px-4 py-3 text-ink">{unit.name}</td>
                      <td className="px-4 py-3 font-mono text-xs text-ink-secondary">{unit.levelType}</td>
                      <td className="px-4 py-3 text-xs text-ink-secondary">
                        {unit.parentId ? orgById.get(unit.parentId)?.code ?? "-" : "-"}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={
                            unit.isActive
                              ? "inline-flex rounded-[4px] bg-success-bg px-2 py-0.5 text-xs font-semibold text-success"
                              : "inline-flex rounded-[4px] bg-danger-bg px-2 py-0.5 text-xs font-semibold text-danger"
                          }
                        >
                          {unit.isActive ? "Aktif" : "Nonaktif"}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => void handleEditOrgName(unit)}
                            className="text-xs font-semibold text-ink hover:underline"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleOrg(unit)}
                            className="text-xs font-semibold text-brand hover:underline"
                          >
                            {unit.isActive ? "Nonaktifkan" : "Aktifkan"}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteOrg(unit)}
                            className="text-xs font-semibold text-danger hover:underline"
                          >
                            Hapus
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="surface-card h-fit border-t-[3px] border-t-brand p-5 lg:col-span-5">
            <h2 className="border-b border-border pb-2.5 text-sm font-semibold text-ink">
              Tambah Unit Organisasi
            </h2>
            <form onSubmit={handleCreateOrg} className="mt-4 space-y-4">
              <div>
                <label htmlFor="org-level" className="mb-1 block text-xs font-semibold text-ink">
                  Level Organisasi
                </label>
                <select
                  id="org-level"
                  value={orgLevel}
                  onChange={(e) => {
                    setOrgLevel(e.target.value as "UNIT" | "SUB_UNIT" | "SUB_SUB_UNIT");
                    setOrgParentId("");
                  }}
                  className="h-10 w-full rounded-[4px] border border-border-strong bg-panel px-3 text-sm text-ink"
                >
                  <option value="UNIT">Unit</option>
                  <option value="SUB_UNIT">Sub-Unit</option>
                  <option value="SUB_SUB_UNIT">Sub-Sub Unit</option>
                </select>
              </div>

              {orgLevel !== "UNIT" && (
                <div>
                  <label htmlFor="org-parent" className="mb-1 block text-xs font-semibold text-ink">
                    Induk ({orgLevel === "SUB_UNIT" ? "Unit" : "Sub-Unit"})
                  </label>
                  <select
                    id="org-parent"
                    value={orgParentId}
                    onChange={(e) => setOrgParentId(e.target.value)}
                    required
                    className="h-10 w-full rounded-[4px] border border-border-strong bg-panel px-3 text-sm text-ink"
                  >
                    <option value="">Pilih induk organisasi</option>
                    {eligibleParents.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code} - {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label htmlFor="org-code" className="mb-1 block text-xs font-semibold text-ink">
                  Kode Organisasi
                </label>
                <input
                  id="org-code"
                  type="text"
                  required
                  value={orgCode}
                  onChange={(e) => setOrgCode(e.target.value.toUpperCase())}
                  placeholder="Contoh: SUB-FIN"
                  className="h-10 w-full rounded-[4px] border border-border-strong bg-panel px-3 font-mono text-sm text-ink placeholder:font-sans placeholder:text-ink-muted"
                />
              </div>

              <div>
                <label htmlFor="org-name" className="mb-1 block text-xs font-semibold text-ink">
                  Nama Organisasi
                </label>
                <input
                  id="org-name"
                  type="text"
                  required
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  placeholder="Contoh: Divisi Keuangan"
                  className="h-10 w-full rounded-[4px] border border-border-strong bg-panel px-3 text-sm text-ink placeholder:text-ink-muted"
                />
              </div>

              <button
                type="submit"
                className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-[6px] bg-brand px-4 text-sm font-semibold text-brand-fg hover:bg-brand-hover"
              >
                <Plus size={16} aria-hidden="true" />
                <span>Simpan Organisasi</span>
              </button>
            </form>
          </section>
        </div>
      )}

      {/* TAB 2: USER & RBAC (SCR-09) */}
      {activeTab === "users" && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section className="surface-card overflow-hidden lg:col-span-7">
            <div className="border-b border-border px-5 py-3.5">
              <h2 className="text-sm font-semibold text-ink">Daftar Akun Pengguna &amp; Role</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[660px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border bg-subtle text-xs font-semibold text-ink-secondary">
                    <th className="px-4 py-2.5">Username</th>
                    <th className="px-4 py-2.5">Nama &amp; Email</th>
                    <th className="px-4 py-2.5">Role</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.users.map((u) => (
                    <tr key={u.id}>
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-ink">
                        {u.username}
                        <span className="mt-0.5 block font-sans text-[11px] font-normal text-ink-muted">
                          {u.accountType}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-ink">{u.fullName}</p>
                        <p className="text-xs text-ink-muted">{u.email}</p>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-ink-secondary">
                        {u.roles.join(", ")}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={
                            u.status === "ACTIVE"
                              ? "inline-flex rounded-[4px] bg-success-bg px-2 py-0.5 text-xs font-semibold text-success"
                              : u.status === "LOCKED"
                                ? "inline-flex rounded-[4px] bg-danger-bg px-2 py-0.5 text-xs font-semibold text-danger"
                                : "inline-flex rounded-[4px] bg-warning-bg px-2 py-0.5 text-xs font-semibold text-warning"
                          }
                        >
                          {u.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => void handleEditUser(u)}
                            className="text-xs font-semibold text-ink hover:underline"
                          >
                            Edit
                          </button>
                          {u.status === "LOCKED" ? (
                            <button
                              type="button"
                              onClick={() => void handleUserAction(u.id, "UNLOCK")}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-brand hover:underline"
                            >
                              <LockOpen size={14} aria-hidden="true" />
                              <span>Buka Kunci</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void handleUserAction(u.id, "TOGGLE_STATUS")}
                              className="text-xs font-semibold text-brand hover:underline"
                            >
                              {u.status === "ACTIVE" ? "Nonaktifkan" : "Aktifkan"}
                            </button>
                          )}
                          {u.username !== "superadmin" && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteUser(u)}
                              className="text-xs font-semibold text-danger hover:underline"
                            >
                              Hapus
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="surface-card h-fit border-t-[3px] border-t-brand p-5 lg:col-span-5">
            <h2 className="border-b border-border pb-2.5 text-sm font-semibold text-ink">
              Tambah User Internal
            </h2>
            <form onSubmit={handleCreateUser} className="mt-4 space-y-3.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="u-username" className="field-label">Username</label>
                  <input
                    id="u-username"
                    type="text"
                    required
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                    placeholder="Contoh: finance.staff"
                    className="field-control-sm placeholder:text-ink-muted"
                  />
                </div>
                <div>
                  <label htmlFor="u-fullname" className="field-label">Nama Lengkap</label>
                  <input
                    id="u-fullname"
                    type="text"
                    required
                    value={newFullName}
                    onChange={(e) => setNewFullName(e.target.value)}
                    placeholder="Nama lengkap user"
                    className="field-control-sm placeholder:text-ink-muted"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="u-email" className="field-label">Email Kantor</label>
                  <input
                    id="u-email"
                    type="email"
                    required
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder="nama@perusahaan.co.id"
                    className="field-control-sm placeholder:text-ink-muted"
                  />
                </div>
                <div>
                  <label htmlFor="u-pass" className="field-label">Password Awal</label>
                  <input
                    id="u-pass"
                    type="password"
                    required
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Min 8 karakter kuat"
                    className="field-control-sm placeholder:text-ink-muted"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="u-org" className="field-label">Unit Organisasi</label>
                  <select
                    id="u-org"
                    value={newOrgUnitId}
                    onChange={(e) => setNewOrgUnitId(e.target.value)}
                    className="field-control-sm"
                  >
                    {data.organizationUnits.map((o) => (
                      <option key={o.id} value={o.id}>{o.code}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="u-job" className="field-label">Level Jabatan</label>
                  <select
                    id="u-job"
                    value={newJobLevel}
                    onChange={(e) => setNewJobLevel(e.target.value)}
                    className="field-control-sm"
                  >
                    <option value="STAFF">STAFF</option>
                    <option value="MANAGER">MANAGER</option>
                    <option value="HEAD">HEAD</option>
                    <option value="VP">VP</option>
                    <option value="DIRECTOR">DIRECTOR</option>
                  </select>
                </div>
              </div>
              <fieldset>
                <legend className="field-label">Role Akses (RBAC)</legend>
                <div className="grid grid-cols-2 gap-2">
                  {INTERNAL_ROLE_OPTIONS.map((opt) => {
                    const checked = newRoles.includes(opt.code);
                    return (
                      <label
                        key={opt.code}
                        className={
                          checked
                            ? "flex items-center gap-2 rounded-[5px] border border-brand bg-brand-subtle px-2.5 py-1.5 text-xs font-semibold text-brand"
                            : "flex items-center gap-2 rounded-[5px] border border-border bg-subtle px-2.5 py-1.5 text-xs text-ink-secondary hover:border-border-strong"
                        }
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setNewRoles((prev) => [...prev, opt.code]);
                            } else {
                              setNewRoles((prev) => prev.filter((r) => r !== opt.code));
                            }
                          }}
                        />
                        <span className="truncate">{opt.label}</span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
              <button
                type="submit"
                className="btn-primary h-10 w-full px-4 text-sm"
              >
                Simpan User Internal
              </button>
            </form>
          </section>
        </div>
      )}

      {/* TAB 3: APPROVAL MATRIX (SCR-10) */}
      {activeTab === "matrix" && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section className="rounded-[6px] border border-border bg-panel lg:col-span-8">
            <div className="border-b border-border px-5 py-3.5">
              <h2 className="text-sm font-semibold text-ink">
                Konfigurasi Approval Matrix (PR Dynamic &amp; HPS Fixed)
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border bg-subtle text-xs font-semibold text-ink-secondary">
                    <th className="px-4 py-2.5">Nama Aturan</th>
                    <th className="px-4 py-2.5">Tipe</th>
                    <th className="px-4 py-2.5">Rentang Nominal</th>
                    <th className="px-4 py-2.5">Jenjang</th>
                    <th className="px-4 py-2.5 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.approvalMatrixRules.map((r) => (
                    <tr key={r.id}>
                      <td className="px-4 py-3 font-medium text-ink">{r.name}</td>
                      <td className="px-4 py-3 font-mono text-xs text-brand">
                        {r.entityType} ({r.matrixMode})
                      </td>
                      <td className="px-4 py-3 tabular-nums-strict text-xs text-ink-secondary">
                        {r.entityType === "HPS"
                          ? "Tetap (tidak bergantung nominal)"
                          : `${formatIDR(r.minAmount ?? 0)} s/d ${r.maxAmount ? formatIDR(r.maxAmount) : "Tak terbatas"}`}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-ink">
                        {r.levels.map((l) => `L${l.levelOrder}:${l.requiredJobLevel}`).join(" -> ")}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => void handleToggleMatrix(r)}
                            className={
                              r.isActive
                                ? "rounded-[4px] bg-success-bg px-2 py-0.5 text-xs font-semibold text-success"
                                : "rounded-[4px] bg-subtle px-2 py-0.5 text-xs font-semibold text-ink-muted"
                            }
                          >
                            {r.isActive ? "Aktif" : "Nonaktif"}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleEditMatrix(r)}
                            className="text-xs font-semibold text-brand hover:underline"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteMatrix(r)}
                            className="text-xs font-semibold text-danger hover:underline"
                          >
                            Hapus
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="rounded-[6px] border border-border bg-panel p-5 lg:col-span-4">
            <h2 className="text-sm font-semibold text-ink">Tambah Aturan Matrix</h2>
            <form onSubmit={handleCreateMatrix} className="mt-4 space-y-3">
              <div>
                <label htmlFor="mat-type" className="mb-1 block text-xs font-semibold text-ink">Tipe Dokumen</label>
                <select
                  id="mat-type"
                  value={matEntity}
                  onChange={(e) => setMatEntity(e.target.value as "PR_MATRIX" | "HPS")}
                  className="h-9 w-full rounded-[4px] border border-border-strong bg-panel px-3 text-sm text-ink"
                >
                  <option value="PR_MATRIX">PR Matrix (Dynamic Nominal)</option>
                  <option value="HPS">HPS (Fixed Jenjang Tetap)</option>
                </select>
              </div>
              <div>
                <label htmlFor="mat-name" className="mb-1 block text-xs font-semibold text-ink">Nama Aturan</label>
                <input
                  id="mat-name"
                  type="text"
                  required
                  value={matName}
                  onChange={(e) => setMatName(e.target.value)}
                  placeholder="Contoh: PR Tier 3 (> Rp 250 Juta)"
                  className="h-9 w-full rounded-[4px] border border-border-strong bg-panel px-3 text-sm text-ink placeholder:text-ink-muted"
                />
              </div>
              {matEntity === "PR_MATRIX" && (
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="mat-min" className="mb-1 block text-xs font-semibold text-ink">Min (Rp)</label>
                    <NominalInput
                      id="mat-min"
                      value={matMin}
                      onValueChange={(v) => setMatMin(v)}
                      className="h-9 w-full rounded-[4px] border border-border-strong bg-panel px-3 font-mono text-xs text-ink"
                    />
                  </div>
                  <div>
                    <label htmlFor="mat-max" className="mb-1 block text-xs font-semibold text-ink">Max (Rp, opsional)</label>
                    <NominalInput
                      id="mat-max"
                      value={matMax}
                      onValueChange={(v) => setMatMax(v)}
                      placeholder="Kosong = tak terbatas"
                      className="h-9 w-full rounded-[4px] border border-border-strong bg-panel px-3 font-mono text-xs text-ink placeholder:font-sans"
                    />
                  </div>
                </div>
              )}
              <div>
                <label htmlFor="mat-lv" className="mb-1 block text-xs font-semibold text-ink">Jumlah Jenjang Approver</label>
                <select
                  id="mat-lv"
                  value={matLevels}
                  onChange={(e) => setMatLevels(e.target.value)}
                  className="h-9 w-full rounded-[4px] border border-border-strong bg-panel px-3 text-sm text-ink"
                >
                  <option value="1">1 Level (Approver 1)</option>
                  <option value="2">2 Level (Approver 1-2)</option>
                  <option value="3">3 Level (Approver 1-3)</option>
                </select>
              </div>
              <button
                type="submit"
                className="h-10 w-full rounded-[6px] bg-brand px-4 text-sm font-semibold text-brand-fg hover:bg-brand-hover"
              >
                Simpan Aturan Matrix
              </button>
            </form>
          </section>
        </div>
      )}

      {/* TAB 4: PARAMETER SISTEM (SCR-11) */}
      {activeTab === "params" && (
        <section className="max-w-3xl rounded-[6px] border border-border bg-panel p-6">
          <h2 className="text-base font-semibold text-ink">Konfigurasi Parameter Sistem</h2>
          <p className="mt-1 text-xs text-ink-secondary">
            Batas upload file dibatasi maksimal 5 MB per file sesuai kebijakan aplikasi.
          </p>
          <form onSubmit={handleSaveParams} className="mt-5 space-y-4">
            {data.systemParameters.map((p) => (
              <div key={p.paramKey} className="grid grid-cols-1 gap-2 border-b border-border pb-4 sm:grid-cols-12 sm:items-center">
                <div className="sm:col-span-7">
                  <label htmlFor={`param-${p.paramKey}`} className="block font-mono text-xs font-semibold text-ink">
                    {p.paramKey}
                  </label>
                  <p className="mt-0.5 text-xs text-ink-secondary">{p.description}</p>
                </div>
                <div className="sm:col-span-5">
                  <input
                    id={`param-${p.paramKey}`}
                    type={p.dataType === "INT" ? "number" : "text"}
                    min={p.paramKey === "max_upload_mb" ? 1 : undefined}
                    max={p.paramKey === "max_upload_mb" ? 5 : undefined}
                    value={paramDraft[p.paramKey] ?? ""}
                    onChange={(e) =>
                      setParamDraft((prev) => ({ ...prev, [p.paramKey]: e.target.value }))
                    }
                    className="h-9 w-full rounded-[4px] border border-border-strong bg-panel px-3 font-mono text-sm text-ink"
                  />
                </div>
              </div>
            ))}
            <button
              type="submit"
              className="h-10 rounded-[6px] bg-brand px-5 text-sm font-semibold text-brand-fg hover:bg-brand-hover"
            >
              Simpan Perubahan Parameter
            </button>
          </form>
        </section>
      )}

      {/* TAB 5: AUDIT TRAIL GLOBAL (SCR-26) */}
      {activeTab === "audit" && (
        <section className="rounded-[6px] border border-border bg-panel">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <input
                type="search"
                aria-label="Cari audit trail"
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                placeholder="Cari username, aksi, atau catatan..."
                className="h-9 w-64 rounded-[4px] border border-border-strong bg-panel px-3 text-xs text-ink placeholder:text-ink-muted"
              />
              <select
                aria-label="Filter modul audit"
                value={auditModule}
                onChange={(e) => setAuditModule(e.target.value)}
                className="h-9 rounded-[4px] border border-border-strong bg-panel px-3 text-xs text-ink"
              >
                <option value="ALL">Semua Modul</option>
                {uniqueModules.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </div>
            <a
              href="/api/admin/audit-logs/export"
              className="inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-border-strong bg-panel px-3 text-xs font-semibold text-ink hover:bg-subtle"
            >
              <DownloadSimple size={16} aria-hidden="true" />
              <span>Export Excel (.xlsx)</span>
            </a>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border bg-subtle font-semibold text-ink-secondary">
                  <th className="px-4 py-2.5">Timestamp (ISO-8601)</th>
                  <th className="px-4 py-2.5">User</th>
                  <th className="px-4 py-2.5">IP</th>
                  <th className="px-4 py-2.5">Modul / Aksi</th>
                  <th className="px-4 py-2.5">Catatan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-ink-secondary">
                      Tidak ada log audit yang cocok dengan filter pencarian Anda.
                    </td>
                  </tr>
                ) : (
                  filteredLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="px-4 py-2.5 font-mono text-ink-secondary whitespace-nowrap">
                        {log.eventTimestamp}
                      </td>
                      <td className="px-4 py-2.5 font-mono font-medium text-ink">
                        {log.actorUsername}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-ink-muted">{log.ipAddress}</td>
                      <td className="px-4 py-2.5 font-mono text-brand whitespace-nowrap">
                        {log.module} / {log.action}
                      </td>
                      <td className="px-4 py-2.5 text-ink-secondary">{log.notes}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 6: OUTBOX EMAIL & SMTP */}
      {activeTab === "outbox" && (
        <section className="surface-card p-5">
          <div className="border-b border-border pb-3">
            <h2 className="text-sm font-semibold text-ink">
              Outbox Email &amp; Status Pengiriman SMTP
            </h2>
            <p className="mt-1 text-xs text-ink-secondary">
              Jika SMTP aktif di .env.local, setiap email otomatis dikirim ke inbox penerima sungguhan. Anda juga dapat mengirim ulang email yang belum terkirim.
            </p>
          </div>
          {data.emailOutbox.length === 0 ? (
            <p className="py-8 text-center text-sm text-ink-secondary">
              Belum ada email keluar. Coba kirim registrasi vendor baru atau permintaan lupa password untuk melihat pesan di sini.
            </p>
          ) : (
            <ul className="mt-4 divide-y divide-border">
              {data.emailOutbox.map((mail) => (
                <li key={mail.id} className="py-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <EnvelopeSimple size={16} className="text-brand" aria-hidden="true" />
                      <span className="text-sm font-semibold text-ink">{mail.subject}</span>
                      <span
                        className={
                          mail.status === "SENT_SMTP"
                            ? "rounded-[4px] bg-success-bg px-2 py-0.5 text-[11px] font-semibold text-success"
                            : mail.status === "FAILED_SMTP"
                              ? "rounded-[4px] bg-danger-bg px-2 py-0.5 text-[11px] font-semibold text-danger"
                              : mail.status === "QUEUED_SMTP"
                                ? "rounded-[4px] bg-warning-bg px-2 py-0.5 text-[11px] font-semibold text-warning"
                                : "rounded-[4px] bg-subtle px-2 py-0.5 text-[11px] font-semibold text-ink-secondary"
                        }
                      >
                        {mail.status === "SENT_SMTP"
                          ? "Terkirim SMTP"
                          : mail.status === "FAILED_SMTP"
                            ? "Gagal SMTP"
                            : mail.status === "QUEUED_SMTP"
                              ? "Mengirim SMTP..."
                              : "Outbox Lokal"}
                      </span>
                    </div>
                    <span className="font-mono text-xs text-ink-muted">
                      {formatDateTimeID(mail.createdAt)}
                    </span>
                  </div>
                  <p className="mt-1 font-mono text-xs text-ink-secondary">Kepada: {mail.to}</p>
                  {mail.deliveryError && (
                    <p className="mt-1.5 rounded-[5px] border border-danger/40 bg-danger-bg px-3 py-1.5 text-xs text-danger">
                      Error SMTP: {mail.deliveryError}
                    </p>
                  )}
                  <p className="mt-2 whitespace-pre-line rounded-[6px] border border-border bg-subtle p-3 text-xs text-ink">
                    {mail.bodyText}
                  </p>
                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    {mail.actionUrl && (
                      <Link
                        href={mail.actionUrl}
                        className="btn-primary h-8 px-3 text-xs"
                      >
                        Buka Tautan Email
                      </Link>
                    )}
                    <button
                      type="button"
                      disabled={resendingId === mail.id}
                      onClick={() => void handleResendSmtp(mail.id)}
                      className="btn-secondary h-8 px-3 text-xs disabled:opacity-50"
                    >
                      {resendingId === mail.id ? "Mengirim..." : "Kirim via SMTP"}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
