export interface VendorRevisionFieldDef {
  key: string;
  label: string;
}

export interface VendorRevisionGroupDef {
  groupKey: string;
  groupLabel: string;
  legacySectionName: string;
  fields: VendorRevisionFieldDef[];
}

export const VENDOR_REVISION_FIELD_GROUPS: VendorRevisionGroupDef[] = [
  {
    groupKey: "company",
    groupLabel: "Data Perusahaan",
    legacySectionName: "Data Perusahaan",
    fields: [
      { key: "companyName", label: "Nama Perusahaan" },
      { key: "businessEntityType", label: "Bentuk Badan Usaha" },
      { key: "categories", label: "Bidang Usaha" },
      { key: "address", label: "Alamat Lengkap Perusahaan" },
      { key: "city", label: "Kota / Kabupaten" },
      { key: "province", label: "Provinsi" },
      { key: "phone", label: "Telepon Kantor" },
    ],
  },
  {
    groupKey: "pic",
    groupLabel: "Kontak PIC",
    legacySectionName: "Kontak PIC",
    fields: [
      { key: "picName", label: "Nama Lengkap PIC" },
      { key: "picTitle", label: "Jabatan PIC" },
      { key: "picPhone", label: "No. HP PIC" },
    ],
  },
  {
    groupKey: "legal",
    groupLabel: "Data Legalitas",
    legacySectionName: "Legalitas (NIB/NPWP/Akta)",
    fields: [
      { key: "nib", label: "Nomor NIB" },
      { key: "npwp", label: "Nomor NPWP" },
      { key: "deedNumber", label: "Nomor Akta Pendirian / Perubahan" },
      { key: "deedDate", label: "Tanggal Akta" },
    ],
  },
  {
    groupKey: "documents",
    groupLabel: "Dokumen Kualifikasi",
    legacySectionName: "Dokumen Kualifikasi",
    fields: [
      { key: "fileNib", label: "Salinan NIB" },
      { key: "fileNpwp", label: "Salinan NPWP" },
      { key: "fileDeed", label: "Salinan Akta Perusahaan" },
      { key: "fileQualification", label: "Dokumen Kualifikasi Pendukung" },
    ],
  },
];

const FIELD_LABEL_MAP = new Map<string, string>(
  VENDOR_REVISION_FIELD_GROUPS.flatMap((g) =>
    g.fields.map((f) => [f.key, `${g.groupLabel}: ${f.label}`] as const),
  ),
);

const SHORT_FIELD_LABEL_MAP = new Map<string, string>(
  VENDOR_REVISION_FIELD_GROUPS.flatMap((g) =>
    g.fields.map((f) => [f.key, f.label] as const),
  ),
);

export function formatRevisionFieldLabel(keyOrLegacy: string): string {
  return FIELD_LABEL_MAP.get(keyOrLegacy) ?? keyOrLegacy;
}

export function formatShortRevisionFieldLabel(keyOrLegacy: string): string {
  return SHORT_FIELD_LABEL_MAP.get(keyOrLegacy) ?? keyOrLegacy;
}
