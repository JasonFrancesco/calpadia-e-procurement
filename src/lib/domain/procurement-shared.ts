import type {
  ProcurementCombinedMatrixRowRecord,
  ProcurementEvalMatrixRowRecord,
  ProcurementPackageStatus,
  ProcurementWeightComposition,
} from "@/lib/store";

export const DEFAULT_WEIGHT_COMPOSITION: ProcurementWeightComposition = {
  adminWeight: 20,
  techWeight: 50,
  priceWeight: 30,
};

export function normalizeWeightComposition(
  raw: Partial<ProcurementWeightComposition> | null | undefined,
): ProcurementWeightComposition {
  if (!raw) return { ...DEFAULT_WEIGHT_COMPOSITION };
  const adminWeight = Number(raw.adminWeight ?? 0);
  const techWeight = Number(raw.techWeight ?? 0);
  const priceWeight = Number(raw.priceWeight ?? 0);
  return {
    adminWeight: Number.isFinite(adminWeight) ? Math.round(adminWeight * 100) / 100 : 0,
    techWeight: Number.isFinite(techWeight) ? Math.round(techWeight * 100) / 100 : 0,
    priceWeight: Number.isFinite(priceWeight) ? Math.round(priceWeight * 100) / 100 : 0,
  };
}

export function validateWeightComposition(
  wc: ProcurementWeightComposition | null | undefined,
): string[] {
  const errors: string[] = [];
  if (!wc) {
    errors.push("Komposisi bobot Administrasi, Teknis, dan Harga wajib diisi.");
    return errors;
  }
  const fields: [string, number][] = [
    ["Bobot Administrasi", wc.adminWeight],
    ["Bobot Teknis", wc.techWeight],
    ["Bobot Harga", wc.priceWeight],
  ];
  for (const [label, val] of fields) {
    if (!Number.isFinite(val) || val < 0 || val > 100) {
      errors.push(`${label} harus berada pada rentang 0% sampai 100%.`);
    }
  }
  const total = Math.round((wc.adminWeight + wc.techWeight + wc.priceWeight) * 100) / 100;
  if (Math.abs(total - 100) > 0.001) {
    errors.push(
      `Total Komposisi Bobot (Admin ${wc.adminWeight}% + Teknis ${wc.techWeight}% + Harga ${wc.priceWeight}%) saat ini ${total}%, harus tepat 100%.`,
    );
  }
  return errors;
}

export function buildCombinedEvaluationMatrix(params: {
  weightComposition: ProcurementWeightComposition;
  adminMatrix: ProcurementEvalMatrixRowRecord[];
  techMatrix: ProcurementEvalMatrixRowRecord[];
  priceCriterionName?: string;
}): ProcurementCombinedMatrixRowRecord[] {
  const { weightComposition, adminMatrix, techMatrix } = params;
  const rows: ProcurementCombinedMatrixRowRecord[] = [];
  const r2 = (n: number) => Math.round(n * 100) / 100;

  if (adminMatrix.length > 0) {
    for (const r of adminMatrix) {
      rows.push({
        id: `comb-admin-${r.id}`,
        category: "ADMIN",
        categoryWeight: weightComposition.adminWeight,
        criterionName: r.criterionName,
        subCriterionName: r.subCriterionName,
        internalWeight: r.effectiveWeight,
        effectiveWeight: r2((r.effectiveWeight * weightComposition.adminWeight) / 100),
        scaleMin: r.scaleMin,
        scaleMax: r.scaleMax,
      });
    }
  } else {
    rows.push({
      id: "comb-admin-default",
      category: "ADMIN",
      categoryWeight: weightComposition.adminWeight,
      criterionName: "Evaluasi Kelengkapan & Legalitas Administrasi",
      subCriterionName: weightComposition.adminWeight === 0 ? "Sistem Gugur (Pass / Fail)" : null,
      internalWeight: 100,
      effectiveWeight: r2(weightComposition.adminWeight),
      scaleMin: 0,
      scaleMax: 100,
    });
  }

  if (techMatrix.length > 0) {
    for (const r of techMatrix) {
      rows.push({
        id: `comb-tech-${r.id}`,
        category: "TEKNIS",
        categoryWeight: weightComposition.techWeight,
        criterionName: r.criterionName,
        subCriterionName: r.subCriterionName,
        internalWeight: r.effectiveWeight,
        effectiveWeight: r2((r.effectiveWeight * weightComposition.techWeight) / 100),
        scaleMin: r.scaleMin,
        scaleMax: r.scaleMax,
      });
    }
  } else {
    rows.push({
      id: "comb-tech-default",
      category: "TEKNIS",
      categoryWeight: weightComposition.techWeight,
      criterionName: "Evaluasi Kesesuaian Teknis & Metodologi",
      subCriterionName: null,
      internalWeight: 100,
      effectiveWeight: r2(weightComposition.techWeight),
      scaleMin: 0,
      scaleMax: 100,
    });
  }

  rows.push({
    id: "comb-price-default",
    category: "HARGA",
    categoryWeight: weightComposition.priceWeight,
    criterionName: params.priceCriterionName ?? "Evaluasi Harga Penawaran vs HPS",
    subCriterionName: "Kewajaran & Daya Saing Harga Penawaran",
    internalWeight: 100,
    effectiveWeight: r2(weightComposition.priceWeight),
    scaleMin: 0,
    scaleMax: 100,
  });

  return rows;
}

// ---------------------------------------------------------------------------
// Label, pengelompokan status & preset (aman dipakai di Client & Server)
// ---------------------------------------------------------------------------

export const PROCUREMENT_STATUS_LABEL: Record<ProcurementPackageStatus, string> = {
  SELEKSI_VENDOR: "Seleksi Vendor",
  PRAKUALIFIKASI: "Prakualifikasi",
  PRAKUALIFIKASI_ULANG: "Prakualifikasi Ulang",
  PENYUSUNAN_DOKUMEN: "Penyusunan Dokumen",
  MENUNGGU_APPROVAL_FORMULASI: "Menunggu Approval Formulasi",
  REVISI_FORMULASI: "Revisi",
  FINALISASI_DOKUMEN: "Finalisasi Dokumen",
  MENUNGGU_APPROVAL_USER: "Menunggu Approval User",
  REVISI_DOKUMEN: "Revisi Dokumen",
  MENUNGGU_REVIEW_KELENGKAPAN: "Menunggu Review Kelengkapan",
  SIAP_UNDANG_VENDOR: "Siap Undang Vendor",
  UNDANGAN_TERKIRIM: "Undangan Terkirim",
  MENUNGGU_APPROVAL_ADDENDUM: "Menunggu Approval Addendum",
  REVISI_ADDENDUM: "Revisi Addendum",
  PENERIMAAN_PENAWARAN: "Penerimaan Penawaran",
  PENAWARAN_DITUTUP: "Penawaran Ditutup",
  EVALUASI_ADMIN: "Evaluasi Administrasi",
  EVALUASI_TEKNIS: "Evaluasi Teknis",
  EVALUASI_HARGA: "Evaluasi Harga",
  REVISI_DOKUMEN_PERSIAPAN: "Revisi Dokumen Persiapan",
  SHORTLIST_DITETAPKAN: "Shortlist Ditetapkan",
};

export type ProcurementSection = "A" | "B" | "C" | "D" | "E" | "F" | "DONE";

export function getProcurementSection(status: ProcurementPackageStatus): ProcurementSection {
  switch (status) {
    case "SELEKSI_VENDOR":
    case "PRAKUALIFIKASI":
    case "PRAKUALIFIKASI_ULANG":
      return "A";
    case "PENYUSUNAN_DOKUMEN":
    case "MENUNGGU_APPROVAL_FORMULASI":
    case "REVISI_FORMULASI":
      return "B";
    case "FINALISASI_DOKUMEN":
    case "MENUNGGU_APPROVAL_USER":
    case "REVISI_DOKUMEN":
    case "MENUNGGU_REVIEW_KELENGKAPAN":
      return "C";
    case "SIAP_UNDANG_VENDOR":
    case "UNDANGAN_TERKIRIM":
    case "MENUNGGU_APPROVAL_ADDENDUM":
    case "REVISI_ADDENDUM":
      return "D";
    case "PENERIMAAN_PENAWARAN":
    case "PENAWARAN_DITUTUP":
      return "E";
    case "EVALUASI_ADMIN":
    case "EVALUASI_TEKNIS":
    case "EVALUASI_HARGA":
    case "REVISI_DOKUMEN_PERSIAPAN":
      return "F";
    case "SHORTLIST_DITETAPKAN":
      return "DONE";
  }
}

export const PREQUAL_REQUIREMENT_PRESETS: {
  name: string;
  description: string;
  isMandatory: boolean;
}[] = [
  { name: "NIB", description: "Nomor Induk Berusaha (OSS RBA) yang masih berlaku.", isMandatory: true },
  { name: "NPWP", description: "NPWP badan usaha.", isMandatory: true },
  {
    name: "Akta Pendirian & Perubahan",
    description: "Akta pendirian beserta perubahan terakhir dan SK Kemenkumham.",
    isMandatory: true,
  },
  { name: "Laporan Keuangan", description: "Laporan keuangan 1 tahun terakhir.", isMandatory: false },
  {
    name: "Pengalaman Pekerjaan Sejenis",
    description: "Daftar dan bukti kontrak pekerjaan sejenis 3 tahun terakhir.",
    isMandatory: false,
  },
  {
    name: "Sertifikat Kompetensi / ISO",
    description: "Sertifikasi terkait bidang usaha (mis. ISO 9001).",
    isMandatory: false,
  },
];
