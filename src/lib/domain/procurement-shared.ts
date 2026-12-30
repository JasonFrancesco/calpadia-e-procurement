import type { ProcurementPackageStatus } from "@/lib/store";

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
