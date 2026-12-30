"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  CheckCircle,
  CurrencyCircleDollar,
  DownloadSimple,
  Plus,
  Power,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import { formatDateTimeID, formatIDR } from "@/lib/format";
import { NominalInput } from "@/components/ui/nominal-input";

interface PriceVersion {
  id: string;
  versionNo: number;
  materialCost: number;
  serviceCost: number;
  marginCost: number;
  taxCost: number;
  unitPrice: number;
  previousUnitPrice: number | null;
  diffPercentage: number | null;
  changeReason: string;
  analysisFile: { id: string; originalName: string; sizeBytes: number };
  createdByUsername: string;
  createdAt: string;
}

interface StatusHistory {
  id: string;
  oldIsActive: boolean;
  newIsActive: boolean;
  reason: string;
  changedByUsername: string;
  changedAt: string;
}

interface CatalogItem {
  id: string;
  itemCode: string;
  name: string;
  itemKind: "GOODS" | "SERVICE";
  category: string;
  uom: string;
  specification: string;
  currentPriceVersion: number;
  currentUnitPrice: number;
  isActive: boolean;
  priceVersions: PriceVersion[];
  statusHistories: StatusHistory[];
}

const INAPROC_CATEGORY_GROUPS: { group: string; items: readonly string[] }[] = [
  {
    group: "Elektronik, TI & Produk Digital (INAPROC)",
    items: [
      "IT & Infrastruktur",
      "Perangkat Keras (Hardware)",
      "Perangkat Lunak & Lisensi",
      "Peralatan Elektronik",
      "Komputer, Laptop & Perangkat Jaringan",
      "Produk Digital & Layanan Cloud",
      "Telekomunikasi & Perangkat Komunikasi",
    ],
  },
  {
    group: "Kantor, Furnitur & Rumah Tangga (INAPROC)",
    items: [
      "Perlengkapan & ATK Kantor",
      "Peralatan & Perlengkapan Kantor",
      "Furnitur & Interior",
      "Peralatan Dapur & Rumah Tangga",
      "Peralatan Kebersihan & Sanitasi",
      "Perkakas & Peralatan Bengkel",
    ],
  },
  {
    group: "Konstruksi, Infrastruktur & Energi (INAPROC)",
    items: [
      "Jasa Konstruksi & Renovasi",
      "Material & Bahan Bangunan Konstruksi",
      "Alat Berat, Pesawat Angkat & Angkut",
      "Peralatan Kelistrikan & Energi",
      "Pemeliharaan & Perbaikan",
    ],
  },
  {
    group: "Kendaraan, Transportasi & Logistik (INAPROC)",
    items: [
      "Kendaraan & Transportasi",
      "Jasa Sewa Alat Transportasi",
      "Jasa Sewa Peralatan Elektronik & Konstruksi",
      "Jasa Pengiriman, Kurir & Logistik",
      "Akomodasi, Perjalanan Dinas & Event (MICE)",
    ],
  },
  {
    group: "Kesehatan, Pendidikan & Sektor Khusus (INAPROC)",
    items: [
      "Kesehatan, Alat Kesehatan & Laboratorium",
      "Obat & Farmasi",
      "Peralatan Pendidikan & Pelatihan",
      "Peralatan Olahraga & Rekreasi",
      "Pertanian, Peternakan & Perikanan",
      "Peralatan Keamanan & Keselamatan Kerja (K3)",
    ],
  },
  {
    group: "Konsumsi, Pakaian & Promosi (INAPROC)",
    items: [
      "Makanan, Minuman & Katering",
      "Pakaian, Seragam & Aksesoris",
      "Percetakan, Publikasi & Souvenir / Hadiah",
      "Perawatan Tubuh & Kesehatan Diri",
    ],
  },
  {
    group: "Jasa Layanan & Operasional (INAPROC)",
    items: [
      "Jasa Konsultasi & Profesional",
      "Jasa Layanan & Alih Daya (Outsourcing)",
      "Jasa Keamanan & Kebersihan Gedung",
      "Jasa Pelatihan & Sertifikasi",
      "Jasa Asuransi & Keuangan",
      "Jasa Kreatif, Desain & Multimedia",
      "Operasional & Umum",
    ],
  },
];

const CATALOG_UOM_OPTIONS = [
  "Unit",
  "Pcs",
  "Set",
  "Paket",
  "Box",
  "Rim",
  "Meter",
  "Kg",
  "Liter",
  "Lisensi",
  "Bulan",
  "Tahun",
  "Orang/Bulan (OB)",
  "Orang/Hari (OH)",
  "Lump Sum (Ls)",
] as const;

export function CatalogConsole() {
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const [q, setQ] = useState("");
  const [kind, setKind] = useState("ALL");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Modal Tambah Item (SCR-18)
  const [addOpen, setAddOpen] = useState(false);
  const [nextItemCode, setNextItemCode] = useState("CAT-0001");
  const [newName, setNewName] = useState("");
  const [newKind, setNewKind] = useState<"GOODS" | "SERVICE">("GOODS");
  const [newCat, setNewCat] = useState("IT & Infrastruktur");
  const [newUom, setNewUom] = useState("Unit");
  const [newSpec, setNewSpec] = useState("");
  const [newMat, setNewMat] = useState("0");
  const [newSvc, setNewSvc] = useState("0");
  const [newMargin, setNewMargin] = useState("0");
  const [newTax, setNewTax] = useState("0");
  const [newFile, setNewFile] = useState<File | null>(null);
  const [addError, setAddError] = useState<string | null>(null);
  const [addFieldErrors, setAddFieldErrors] = useState<Record<string, string[]>>({});
  const [savingNew, setSavingNew] = useState(false);

  // Modal Ubah Harga (SCR-19)
  const [priceModalOpen, setPriceModalOpen] = useState(false);
  const [pMat, setPMat] = useState("0");
  const [pSvc, setPSvc] = useState("0");
  const [pMargin, setPMargin] = useState("0");
  const [pTax, setPTax] = useState("0");
  const [pReason, setPReason] = useState("");
  const [pFile, setPFile] = useState<File | null>(null);
  const [priceError, setPriceError] = useState<string | null>(null);
  const [priceFieldErrors, setPriceFieldErrors] = useState<Record<string, string[]>>({});
  const [savingPrice, setSavingPrice] = useState(false);

  // Modal Aktif/Nonaktif (SCR-19)
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [statusReason, setStatusReason] = useState("");
  const [statusError, setStatusError] = useState<string | null>(null);
  const [savingStatus, setSavingStatus] = useState(false);
  const [userRoles, setUserRoles] = useState<string[]>([]);

  const isSuperAdmin = userRoles.includes("SUPER_ADMIN");
  const isEprocTeam = userRoles.includes("EPROC_TEAM") || isSuperAdmin;

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        q,
        kind,
        category: categoryFilter,
        status: statusFilter,
        page: String(page),
        pageSize: "10",
      });
      const res = await fetch(`/api/catalog?${params.toString()}`, { cache: "no-store" });
      const json = (await res.json()) as {
        ok: boolean;
        error?: string;
        userRoles?: string[];
        items?: CatalogItem[];
        total?: number;
        totalPages?: number;
        categories?: string[];
        nextItemCode?: string;
      };
      if (!res.ok || !json.ok) {
        setError(json.error ?? "Gagal memuat Repository Katalog.");
        return;
      }
      setUserRoles(json.userRoles ?? []);
      setItems(json.items ?? []);
      setTotal(json.total ?? 0);
      setTotalPages(json.totalPages ?? 1);
      setCategories(json.categories ?? []);
      if (json.nextItemCode) setNextItemCode(json.nextItemCode);
    } catch {
      setError("Tidak dapat terhubung ke server.");
    } finally {
      setLoading(false);
    }
  }, [q, kind, categoryFilter, statusFilter, page]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setAddOpen(false);
        setPriceModalOpen(false);
        setStatusModalOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const selected = items.find((i) => i.id === selectedId) ?? null;

  const autoNewUnitPrice =
    Number(newMat || 0) +
    Number(newSvc || 0) +
    Number(newMargin || 0) +
    Number(newTax || 0);

  const autoUpdatedPrice =
    Number(pMat || 0) +
    Number(pSvc || 0) +
    Number(pMargin || 0) +
    Number(pTax || 0);

  const handleAddItem = async (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setAddError(null);
    setAddFieldErrors({});
    setSavingNew(true);
    try {
      const fd = new FormData();
      fd.set("name", newName);
      fd.set("itemKind", newKind);
      fd.set("category", newCat);
      fd.set("uom", newUom);
      fd.set("specification", newSpec);
      fd.set("materialCost", newMat);
      fd.set("serviceCost", newSvc);
      fd.set("marginCost", newMargin);
      fd.set("taxCost", newTax);
      if (newFile) fd.set("analysisFile", newFile);

      const res = await fetch("/api/catalog", { method: "POST", body: fd });
      const json = (await res.json()) as {
        ok: boolean;
        error?: string;
        fieldErrors?: Record<string, string[]>;
        message?: string;
        data?: CatalogItem;
      };
      if (!json.ok) {
        setAddError(json.error ?? "Gagal menambah item katalog.");
        setAddFieldErrors(json.fieldErrors ?? {});
        return;
      }
      setAddOpen(false);
      setAddError(null);
      setAddFieldErrors({});
      setNewName("");
      setNewSpec("");
      setNewMat("0");
      setNewSvc("0");
      setNewMargin("0");
      setNewTax("0");
      setNewFile(null);
      setNotice({ type: "ok", text: json.message ?? "Item berhasil ditambahkan." });
      if (json.data) setSelectedId(json.data.id);
      await loadCatalog();
    } finally {
      setSavingNew(false);
    }
  };

  const openPriceModal = (item: CatalogItem) => {
    const latest = item.priceVersions[0];
    setPMat(String(latest?.materialCost ?? 0));
    setPSvc(String(latest?.serviceCost ?? 0));
    setPMargin(String(latest?.marginCost ?? 0));
    setPTax(String(latest?.taxCost ?? 0));
    setPReason("");
    setPFile(null);
    setPriceError(null);
    setPriceFieldErrors({});
    setPriceModalOpen(true);
  };

  const handleUpdatePrice = async (e: FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setNotice(null);
    setPriceError(null);
    setPriceFieldErrors({});
    setSavingPrice(true);
    try {
      const fd = new FormData();
      fd.set("materialCost", pMat);
      fd.set("serviceCost", pSvc);
      fd.set("marginCost", pMargin);
      fd.set("taxCost", pTax);
      fd.set("changeReason", pReason);
      if (pFile) fd.set("analysisFile", pFile);

      const res = await fetch(`/api/catalog/${selected.id}/price`, {
        method: "POST",
        body: fd,
      });
      const json = (await res.json()) as {
        ok: boolean;
        error?: string;
        fieldErrors?: Record<string, string[]>;
        message?: string;
      };
      if (!json.ok) {
        setPriceError(json.error ?? "Gagal memperbarui harga.");
        setPriceFieldErrors(json.fieldErrors ?? {});
        return;
      }
      setPriceModalOpen(false);
      setPriceError(null);
      setPriceFieldErrors({});
      setNotice({ type: "ok", text: json.message ?? "Versi harga baru tersimpan." });
      await loadCatalog();
    } finally {
      setSavingPrice(false);
    }
  };

  const handleToggleStatus = async (e: FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setNotice(null);
    setStatusError(null);
    setSavingStatus(true);
    try {
      const res = await fetch(`/api/catalog/${selected.id}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetIsActive: !selected.isActive,
          reason: statusReason,
        }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string; message?: string };
      if (!json.ok) {
        setStatusError(json.error ?? "Gagal mengubah status item.");
        return;
      }
      setStatusModalOpen(false);
      setStatusReason("");
      setStatusError(null);
      setNotice({ type: "ok", text: json.message ?? "Status item diperbarui." });
      await loadCatalog();
    } finally {
      setSavingStatus(false);
    }
  };

  return (
    <div className="w-full space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">
            Repository Katalog
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Master barang dan jasa dengan komponen biaya, lampiran analisa harga pasar (maks. 5 MB), dan riwayat versi harga permanen. Tidak ada fungsi hapus item.
          </p>
        </div>
        {isEprocTeam && (
          <button
            type="button"
            onClick={() => {
              setAddError(null);
              setAddFieldErrors({});
              setAddOpen(true);
            }}
            className="btn-primary h-10 px-4 text-sm"
          >
            <Plus size={16} aria-hidden="true" />
            <span>Tambah Item</span>
          </button>
        )}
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

      {/* Filter & Search Bar Berlabel (SCR-17) */}
      <div className="surface-card grid grid-cols-1 gap-3 p-4 sm:grid-cols-12">
        <div className="sm:col-span-5">
          <label htmlFor="cat-q" className="field-label">Pencarian Item</label>
          <input
            id="cat-q"
            type="search"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder="Cari kode atau nama item..."
            className="field-control-sm placeholder:text-ink-muted"
          />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="cat-kind" className="field-label">Jenis</label>
          <select
            id="cat-kind"
            value={kind}
            onChange={(e) => {
              setKind(e.target.value);
              setPage(1);
            }}
            className="field-control-sm"
          >
            <option value="ALL">Semua</option>
            <option value="GOODS">Barang</option>
            <option value="SERVICE">Jasa</option>
          </select>
        </div>
        <div className="sm:col-span-3">
          <label htmlFor="cat-category" className="field-label">Kategori</label>
          <select
            id="cat-category"
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setPage(1);
            }}
            className="field-control-sm"
          >
            <option value="ALL">Semua Kategori</option>
            {categories.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="cat-status" className="field-label">Status</label>
          <select
            id="cat-status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="field-control-sm"
          >
            <option value="ALL">Semua</option>
            <option value="ACTIVE">Aktif</option>
            <option value="INACTIVE">Nonaktif</option>
          </select>
        </div>
      </div>

      {/* Daftar Item (SCR-17) */}
      <section className="rounded-[6px] border border-border bg-panel">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-subtle text-xs font-semibold text-ink-secondary">
                <th className="px-4 py-2.5">Kode</th>
                <th className="px-4 py-2.5">Nama</th>
                <th className="px-4 py-2.5">Jenis</th>
                <th className="px-4 py-2.5">Kategori</th>
                <th className="px-4 py-2.5">UoM</th>
                <th className="px-4 py-2.5 text-right">Harga Satuan Aktif</th>
                <th className="px-4 py-2.5">Versi</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-sm text-ink-secondary">
                    Memuat daftar item katalog...
                  </td>
                </tr>
              ) : error ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-sm text-danger">
                    {error}
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-sm text-ink-secondary">
                    Item tidak ditemukan.
                  </td>
                </tr>
              ) : (
                items.map((item) => (
                  <tr
                    key={item.id}
                    className={selectedId === item.id ? "bg-brand-subtle/60" : "hover:bg-subtle/60"}
                  >
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-brand whitespace-nowrap">
                      {item.itemCode}
                    </td>
                    <td className="px-4 py-3 font-medium text-ink">{item.name}</td>
                    <td className="px-4 py-3 text-xs text-ink-secondary whitespace-nowrap">
                      {item.itemKind === "GOODS" ? "Barang" : "Jasa"}
                    </td>
                    <td className="px-4 py-3 text-xs text-ink-secondary">{item.category}</td>
                    <td className="px-4 py-3 text-xs text-ink-secondary whitespace-nowrap">
                      {item.uom}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-ink tabular-nums-strict whitespace-nowrap">
                      {formatIDR(item.currentUnitPrice)}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-ink-secondary whitespace-nowrap">
                      v{item.currentPriceVersion}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={
                          item.isActive
                            ? "inline-flex rounded-[4px] bg-success-bg px-2 py-0.5 text-xs font-semibold text-success"
                            : "inline-flex rounded-[4px] bg-danger-bg px-2 py-0.5 text-xs font-semibold text-danger"
                        }
                      >
                        {item.isActive ? "Aktif" : "Nonaktif"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setSelectedId(item.id)}
                        className="text-xs font-semibold text-brand hover:underline"
                      >
                        Detail
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between border-t border-border px-4 py-3 text-xs text-ink-secondary">
          <span>
            Total {total} item (Halaman {page} dari {totalPages})
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded-[4px] border border-border-strong px-2.5 py-1 hover:bg-subtle disabled:opacity-40"
            >
              Sebelumnya
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="rounded-[4px] border border-border-strong px-2.5 py-1 hover:bg-subtle disabled:opacity-40"
            >
              Berikutnya
            </button>
          </div>
        </div>
      </section>

      {/* Detail Item Katalog & Riwayat Versi Harga (SCR-19) */}
      {selected && (
        <section className="space-y-6 rounded-[6px] border border-border bg-panel p-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-mono text-xs font-semibold text-brand">
                  {selected.itemCode} | Versi Berlaku v{selected.currentPriceVersion}
                </p>
                <span
                  className={
                    selected.isActive
                      ? "inline-flex rounded-[4px] bg-success-bg px-2 py-0.5 text-[11px] font-semibold text-success"
                      : "inline-flex rounded-[4px] bg-danger-bg px-2 py-0.5 text-[11px] font-semibold text-danger"
                  }
                >
                  {selected.isActive ? "Aktif" : "Nonaktif"}
                </span>
              </div>
              <h2 className="mt-1 text-xl font-semibold text-ink">{selected.name}</h2>
              <p className="mt-1 text-xs text-ink-secondary">
                Jenis: <strong className="text-ink">{selected.itemKind === "GOODS" ? "Barang" : "Jasa"}</strong> ·
                Kategori: <strong className="text-ink">{selected.category}</strong> ·
                UoM: <strong className="text-ink">{selected.uom}</strong>
              </p>
              <p className="mt-1 text-xs text-ink-secondary">{selected.specification}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {isEprocTeam && selected.isActive && (
                <button
                  type="button"
                  onClick={() => openPriceModal(selected)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-[6px] bg-brand px-3.5 text-xs font-semibold text-brand-fg hover:bg-brand-hover"
                >
                  <CurrencyCircleDollar size={16} aria-hidden="true" />
                  <span>Ubah Harga</span>
                </button>
              )}
              {isEprocTeam && (
                <button
                  type="button"
                  onClick={() => {
                    setStatusReason("");
                    setStatusError(null);
                    setStatusModalOpen(true);
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-border-strong bg-panel px-3.5 text-xs font-semibold text-ink hover:bg-subtle"
                >
                  <Power size={15} aria-hidden="true" />
                  <span>{selected.isActive ? "Nonaktifkan" : "Aktifkan"}</span>
                </button>
              )}
            </div>
          </div>

          {/* Komponen Biaya Aktif & Lampiran Analisa Harga Pasar Versi Berlaku (FSD Step 6) */}
          {selected.priceVersions[0] && (
            <div className="space-y-3">
              <div className="ledger-rule grid grid-cols-2 gap-4 py-3 text-xs sm:grid-cols-5">
                <div>
                  <p className="text-ink-muted">Material</p>
                  <p className="mt-0.5 font-mono font-semibold text-ink">
                    {formatIDR(selected.priceVersions[0].materialCost)}
                  </p>
                </div>
                <div>
                  <p className="text-ink-muted">Jasa</p>
                  <p className="mt-0.5 font-mono font-semibold text-ink">
                    {formatIDR(selected.priceVersions[0].serviceCost)}
                  </p>
                </div>
                <div>
                  <p className="text-ink-muted">Margin</p>
                  <p className="mt-0.5 font-mono font-semibold text-ink">
                    {formatIDR(selected.priceVersions[0].marginCost)}
                  </p>
                </div>
                <div>
                  <p className="text-ink-muted">Pajak</p>
                  <p className="mt-0.5 font-mono font-semibold text-ink">
                    {formatIDR(selected.priceVersions[0].taxCost)}
                  </p>
                </div>
                <div>
                  <p className="text-ink-muted">Harga Satuan Aktif</p>
                  <p className="mt-0.5 font-mono text-sm font-semibold text-brand">
                    {formatIDR(selected.currentUnitPrice)}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-border bg-subtle/50 px-3.5 py-2.5 text-xs">
                <div>
                  <span className="font-semibold text-ink">
                    Lampiran Analisa Harga Pasar (Versi Berlaku v{selected.priceVersions[0].versionNo}):
                  </span>{" "}
                  <span className="font-mono text-ink-secondary">
                    {selected.priceVersions[0].analysisFile.originalName}
                  </span>
                </div>
                <a
                  href={`/api/files/${selected.priceVersions[0].analysisFile.id}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-brand hover:underline"
                >
                  <DownloadSimple size={14} aria-hidden="true" />
                  <span>Unduh Lampiran</span>
                </a>
              </div>
            </div>
          )}

          {/* Riwayat Perubahan Harga Immutable */}
          <div>
            <h3 className="text-sm font-semibold text-ink">
              Riwayat Perubahan Harga (Immutable Versioning)
            </h3>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-border bg-subtle font-semibold text-ink-secondary">
                    <th className="px-3 py-2">Versi</th>
                    <th className="px-3 py-2 text-right">Harga Lama</th>
                    <th className="px-3 py-2 text-right">Harga Baru</th>
                    <th className="px-3 py-2 text-right">Selisih</th>
                    <th className="px-3 py-2">Tanggal &amp; User</th>
                    <th className="px-3 py-2">Alasan</th>
                    <th className="px-3 py-2 text-right">Analisa Pasar</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {selected.priceVersions.map((pv) => (
                    <tr key={pv.id}>
                      <td className="px-3 py-2.5 font-mono font-semibold text-brand">v{pv.versionNo}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums-strict text-ink-secondary">
                        {pv.previousUnitPrice !== null ? formatIDR(pv.previousUnitPrice) : "-"}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums-strict text-ink">
                        {formatIDR(pv.unitPrice)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums-strict">
                        {pv.diffPercentage !== null
                          ? `${pv.diffPercentage > 0 ? "+" : ""}${pv.diffPercentage}%`
                          : "-"}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-ink-secondary">
                        <div>{formatDateTimeID(pv.createdAt)}</div>
                        <div>@{pv.createdByUsername}</div>
                      </td>
                      <td className="px-3 py-2.5 text-ink">{pv.changeReason}</td>
                      <td className="px-3 py-2.5 text-right">
                        <a
                          href={`/api/files/${pv.analysisFile.id}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-semibold text-brand hover:underline"
                        >
                          <DownloadSimple size={14} aria-hidden="true" />
                          <span>Unduh</span>
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {selected.statusHistories.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-ink">Riwayat Perubahan Status</h3>
              <ul className="mt-2 divide-y divide-border text-xs">
                {selected.statusHistories.map((sh) => (
                  <li key={sh.id} className="flex flex-wrap justify-between gap-2 py-2">
                    <span>
                      <span className="font-semibold text-ink">
                        {sh.oldIsActive ? "Aktif" : "Nonaktif"} -&gt;{" "}
                        {sh.newIsActive ? "Aktif" : "Nonaktif"}
                      </span>{" "}
                      oleh @{sh.changedByUsername}: {sh.reason}
                    </span>
                    <span className="font-mono text-ink-muted">{formatDateTimeID(sh.changedAt)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {/* MODAL TAMBAH ITEM BARU (SCR-18) */}
      {addOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Tambah Item Katalog Baru"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-[8px] border border-border bg-panel p-6 shadow-lg">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h2 className="text-base font-semibold text-ink">Tambah Item Katalog Baru</h2>
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                aria-label="Tutup modal tambah item"
                className="rounded-[4px] p-1 text-ink-secondary hover:bg-subtle"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <form onSubmit={handleAddItem} className="mt-4 space-y-4">
              {addError && (
                <div role="alert" className="rounded-[6px] border border-danger/40 bg-danger-bg p-3 text-xs text-danger">
                  <p className="font-semibold">{addError}</p>
                  {Object.keys(addFieldErrors).length > 0 && (
                    <ul className="mt-1.5 list-disc space-y-0.5 pl-4">
                      {Object.entries(addFieldErrors).flatMap(([field, msgs]) =>
                        (msgs ?? []).map((msg, i) => (
                          <li key={`${field}-${i}`}>{msg}</li>
                        )),
                      )}
                    </ul>
                  )}
                </div>
              )}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="ci-code" className="mb-1 block text-xs font-semibold text-ink-secondary">
                    Kode Item (Otomatis)
                  </label>
                  <input
                    id="ci-code"
                    type="text"
                    readOnly
                    value={nextItemCode}
                    className="h-9 w-full rounded-[4px] border border-border bg-subtle px-3 font-mono text-xs text-ink-secondary"
                  />
                </div>
                <div>
                  <label htmlFor="ci-kind" className="mb-1 block text-xs font-semibold text-ink">Jenis</label>
                  <select id="ci-kind" value={newKind} onChange={(e) => setNewKind(e.target.value as "GOODS" | "SERVICE")} className="h-9 w-full rounded-[4px] border border-border-strong bg-panel px-3 text-xs text-ink">
                    <option value="GOODS">Barang</option>
                    <option value="SERVICE">Jasa</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="ci-name" className="mb-1 block text-xs font-semibold text-ink">Nama Item</label>
                  <input id="ci-name" type="text" required value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Nama barang atau jasa" className="h-9 w-full rounded-[4px] border border-border-strong bg-panel px-3 text-sm text-ink" />
                </div>
                <div>
                  <label htmlFor="ci-cat" className="mb-1 block text-xs font-semibold text-ink">
                    Kategori <span className="font-normal text-ink-muted">(Standar INAPROC)</span>
                  </label>
                  <select
                    id="ci-cat"
                    required
                    value={newCat}
                    onChange={(e) => setNewCat(e.target.value)}
                    className="h-9 w-full rounded-[4px] border border-border-strong bg-panel px-3 text-xs text-ink"
                  >
                    {INAPROC_CATEGORY_GROUPS.map((grp) => (
                      <optgroup key={grp.group} label={grp.group}>
                        {grp.items.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="ci-uom" className="mb-1 block text-xs font-semibold text-ink">Satuan (UoM)</label>
                  <select
                    id="ci-uom"
                    required
                    value={newUom}
                    onChange={(e) => setNewUom(e.target.value)}
                    className="h-9 w-full rounded-[4px] border border-border-strong bg-panel px-3 text-xs text-ink"
                  >
                    {CATALOG_UOM_OPTIONS.map((uom) => (
                      <option key={uom} value={uom}>
                        {uom}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="ci-spec" className="mb-1 block text-xs font-semibold text-ink">Spesifikasi (cek duplikasi Nama + Spesifikasi)</label>
                  <textarea id="ci-spec" rows={2} required value={newSpec} onChange={(e) => setNewSpec(e.target.value)} className="w-full rounded-[4px] border border-border-strong bg-panel p-2.5 text-xs text-ink" />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <label htmlFor="ci-mat" className="mb-1 block text-xs font-semibold text-ink">Material (Rp)</label>
                  <NominalInput id="ci-mat" value={newMat} onValueChange={(v) => setNewMat(v)} className="h-9 w-full rounded-[4px] border border-border-strong bg-panel px-2.5 font-mono text-xs text-ink" />
                </div>
                <div>
                  <label htmlFor="ci-svc" className="mb-1 block text-xs font-semibold text-ink">Jasa (Rp)</label>
                  <NominalInput id="ci-svc" value={newSvc} onValueChange={(v) => setNewSvc(v)} className="h-9 w-full rounded-[4px] border border-border-strong bg-panel px-2.5 font-mono text-xs text-ink" />
                </div>
                <div>
                  <label htmlFor="ci-mar" className="mb-1 block text-xs font-semibold text-ink">Margin (Rp)</label>
                  <NominalInput id="ci-mar" value={newMargin} onValueChange={(v) => setNewMargin(v)} className="h-9 w-full rounded-[4px] border border-border-strong bg-panel px-2.5 font-mono text-xs text-ink" />
                </div>
                <div>
                  <label htmlFor="ci-tax" className="mb-1 block text-xs font-semibold text-ink">Pajak (Rp)</label>
                  <NominalInput id="ci-tax" value={newTax} onValueChange={(v) => setNewTax(v)} className="h-9 w-full rounded-[4px] border border-border-strong bg-panel px-2.5 font-mono text-xs text-ink" />
                </div>
              </div>

              <div className="rounded-[4px] border border-border bg-subtle px-3 py-2 text-xs">
                <span className="text-ink-secondary">Harga Satuan Otomatis: </span>
                <span className="font-mono font-semibold text-brand">{formatIDR(autoNewUnitPrice)}</span>
              </div>

              <div>
                <label htmlFor="ci-file" className="field-label">
                  Lampiran Analisa Harga Pasar (Wajib, PDF/XLSX/JPG/PNG, maks. 10 MB)
                </label>
                <input id="ci-file" type="file" required accept=".pdf,.xlsx,.jpg,.jpeg,.png" onChange={(e) => setNewFile(e.target.files?.[0] ?? null)} className="field-file-box" />
              </div>

              <div className="flex justify-end gap-2 border-t border-border pt-3">
                <button type="button" onClick={() => setAddOpen(false)} className="h-9 rounded-[6px] border border-border-strong px-4 text-xs font-medium text-ink hover:bg-subtle">
                  Batal
                </button>
                <button type="submit" disabled={savingNew} className="h-9 rounded-[6px] bg-brand px-4 text-xs font-semibold text-brand-fg hover:bg-brand-hover disabled:opacity-50">
                  {savingNew ? "Menyimpan..." : "Simpan Item"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL UBAH HARGA ITEM (SCR-19) */}
      {priceModalOpen && selected && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Ubah Harga Item Katalog"
        >
          <div className="w-full max-w-lg rounded-[8px] border border-border bg-panel p-6 shadow-lg">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h2 className="text-base font-semibold text-ink">Ubah Harga: {selected.itemCode}</h2>
              <button type="button" onClick={() => setPriceModalOpen(false)} aria-label="Tutup modal ubah harga" className="rounded-[4px] p-1 text-ink-secondary hover:bg-subtle">
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <form onSubmit={handleUpdatePrice} className="mt-4 space-y-3.5">
              {priceError && (
                <div role="alert" className="rounded-[6px] border border-danger/40 bg-danger-bg p-3 text-xs text-danger">
                  <p className="font-semibold">{priceError}</p>
                  {Object.keys(priceFieldErrors).length > 0 && (
                    <ul className="mt-1.5 list-disc space-y-0.5 pl-4">
                      {Object.entries(priceFieldErrors).flatMap(([field, msgs]) =>
                        (msgs ?? []).map((msg, i) => (
                          <li key={`${field}-${i}`}>{msg}</li>
                        )),
                      )}
                    </ul>
                  )}
                </div>
              )}
              <div className="rounded-[6px] border border-border bg-subtle/60 p-3 text-xs space-y-1">
                <p className="font-semibold text-ink">
                  {selected.itemCode} - {selected.name} ({selected.uom})
                </p>
                <p className="text-ink-secondary">
                  Harga berlaku (v{selected.currentPriceVersion}):{" "}
                  <span className="font-mono font-semibold text-ink">
                    {formatIDR(selected.currentUnitPrice)}
                  </span>
                </p>
                {selected.priceVersions[0] && (
                  <p className="font-mono text-[11px] text-ink-muted">
                    Mat {formatIDR(selected.priceVersions[0].materialCost)} + Jasa{" "}
                    {formatIDR(selected.priceVersions[0].serviceCost)} + Margin{" "}
                    {formatIDR(selected.priceVersions[0].marginCost)} + Pajak{" "}
                    {formatIDR(selected.priceVersions[0].taxCost)}
                  </p>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="up-mat" className="mb-1 block text-xs font-semibold text-ink">Material Baru</label>
                  <NominalInput id="up-mat" value={pMat} onValueChange={(v) => setPMat(v)} className="h-9 w-full rounded-[4px] border border-border-strong bg-panel px-2.5 font-mono text-xs text-ink" />
                </div>
                <div>
                  <label htmlFor="up-svc" className="mb-1 block text-xs font-semibold text-ink">Jasa Baru</label>
                  <NominalInput id="up-svc" value={pSvc} onValueChange={(v) => setPSvc(v)} className="h-9 w-full rounded-[4px] border border-border-strong bg-panel px-2.5 font-mono text-xs text-ink" />
                </div>
                <div>
                  <label htmlFor="up-mar" className="mb-1 block text-xs font-semibold text-ink">Margin Baru</label>
                  <NominalInput id="up-mar" value={pMargin} onValueChange={(v) => setPMargin(v)} className="h-9 w-full rounded-[4px] border border-border-strong bg-panel px-2.5 font-mono text-xs text-ink" />
                </div>
                <div>
                  <label htmlFor="up-tax" className="mb-1 block text-xs font-semibold text-ink">Pajak Baru</label>
                  <NominalInput id="up-tax" value={pTax} onValueChange={(v) => setPTax(v)} className="h-9 w-full rounded-[4px] border border-border-strong bg-panel px-2.5 font-mono text-xs text-ink" />
                </div>
              </div>
              <div className="rounded-[4px] border border-border bg-subtle px-3 py-2 text-xs">
                Harga Satuan Baru: <span className="font-mono font-semibold text-brand">{formatIDR(autoUpdatedPrice)}</span>
              </div>
              <div>
                <label htmlFor="up-reason" className="mb-1 block text-xs font-semibold text-ink">Alasan Perubahan Harga (Opsional)</label>
                <textarea id="up-reason" rows={2} value={pReason} onChange={(e) => setPReason(e.target.value)} className="w-full rounded-[4px] border border-border-strong bg-panel p-2 text-xs text-ink" />
              </div>
              <div>
                <label htmlFor="up-file" className="field-label">Lampiran Analisa Harga Pasar Baru (Wajib, maks. 10 MB)</label>
                <input id="up-file" type="file" required accept=".pdf,.xlsx,.jpg,.jpeg,.png" onChange={(e) => setPFile(e.target.files?.[0] ?? null)} className="field-file-box" />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setPriceModalOpen(false)} className="h-9 rounded-[6px] border border-border-strong px-4 text-xs font-medium text-ink hover:bg-subtle">Batal</button>
                <button type="submit" disabled={savingPrice} className="h-9 rounded-[6px] bg-brand px-4 text-xs font-semibold text-brand-fg hover:bg-brand-hover disabled:opacity-50">
                  {savingPrice ? "Menyimpan..." : "Simpan Versi Harga Baru"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL AKTIF / NONAKTIF ITEM (SCR-19) */}
      {statusModalOpen && selected && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Konfirmasi Perubahan Status Item Katalog"
        >
          <div className="w-full max-w-md rounded-[8px] border border-border bg-panel p-6 shadow-lg">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h2 className="text-base font-semibold text-ink">
                {selected.isActive ? "Nonaktifkan" : "Aktifkan"} {selected.itemCode}
              </h2>
              <button type="button" onClick={() => setStatusModalOpen(false)} aria-label="Tutup modal status" className="rounded-[4px] p-1 text-ink-secondary hover:bg-subtle">
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <form onSubmit={handleToggleStatus} className="mt-4 space-y-4">
              {statusError && (
                <div role="alert" className="rounded-[6px] border border-danger/40 bg-danger-bg p-3 text-xs text-danger">
                  {statusError}
                </div>
              )}
              <div className="rounded-[6px] border border-border bg-subtle/60 p-3 text-xs space-y-1">
                <p className="font-semibold text-ink">
                  {selected.itemCode} - {selected.name}
                </p>
                <p className="text-ink-secondary">
                  Perubahan status:{" "}
                  <strong className="text-ink">{selected.isActive ? "Aktif" : "Nonaktif"}</strong> →{" "}
                  <strong className={selected.isActive ? "text-danger" : "text-success"}>
                    {selected.isActive ? "Nonaktif" : "Aktif"}
                  </strong>
                </p>
              </div>
              <div className="rounded-[4px] border border-warning/40 bg-warning-bg p-3 text-xs text-warning">
                Item berstatus Nonaktif tidak akan muncul di pencarian PR dan HPS baru. PR/HPS yang sudah ada tidak berubah, dan Template HPS yang memuat item Nonaktif akan ditandai.
              </div>
              <div>
                <label htmlFor="st-reason" className="mb-1 block text-xs font-semibold text-ink">Alasan Perubahan Status (Wajib)</label>
                <textarea id="st-reason" rows={3} required value={statusReason} onChange={(e) => setStatusReason(e.target.value)} className="w-full rounded-[4px] border border-border-strong bg-panel p-2.5 text-xs text-ink" />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setStatusModalOpen(false)} className="h-9 rounded-[6px] border border-border-strong px-4 text-xs font-medium text-ink hover:bg-subtle">Batal</button>
                <button type="submit" disabled={savingStatus} className="h-9 rounded-[6px] bg-brand px-4 text-xs font-semibold text-brand-fg hover:bg-brand-hover disabled:opacity-50">
                  {savingStatus ? "Menyimpan..." : "Konfirmasi"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
