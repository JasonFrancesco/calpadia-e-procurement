import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { saveUploadedFile } from "@/lib/storage";
import {
  appendAuditLog,
  getParamInt,
  mutateStore,
  queueEmailOutbox,
  readStore,
  type VendorDocRecord,
} from "@/lib/store";

export const vendorFieldsSchema = z.object({
  companyName: z.string().trim().min(2, "Nama perusahaan wajib diisi.").max(200),
  businessEntityType: z.enum([
    "PT",
    "CV",
    "Koperasi",
    "Perseorangan",
    "BUMN",
    "BUMD",
    "Fa",
    "Firma",
    "Perorangan",
    "Lainnya",
  ]),
  categories: z.array(z.string().trim().min(1)).min(1, "Pilih minimal 1 kategori usaha (KBLI)."),
  address: z.string().trim().min(5, "Alamat perusahaan wajib diisi.").max(500),
  city: z.string().trim().min(2, "Kota/Kabupaten wajib dipilih.").max(100),
  province: z.string().trim().min(2, "Provinsi wajib dipilih.").max(100),
  postalCode: z.string().trim().min(5, "Kode Pos wajib dipilih.").max(10),
  phone: z.string().trim().min(8, "Telepon perusahaan minimal 8 digit.").max(30),
  website: z.string().trim().max(255).optional().default(""),
  picName: z.string().trim().min(2, "Nama PIC wajib diisi.").max(150),
  picTitle: z.string().trim().min(2, "Jabatan PIC wajib diisi.").max(100),
  picPhone: z.string().trim().min(8, "No. HP PIC minimal 8 digit.").max(30),
  email: z.string().trim().email("Format email perusahaan/PIC tidak valid.").max(255),
  nib: z
    .string()
    .trim()
    .regex(/^\d{13}$/, "Nomor NIB wajib 13 digit angka."),
  npwp: z
    .string()
    .trim()
    .transform((v) => v.replace(/[.\-\s]/g, ""))
    .refine((v) => /^\d{15,16}$/.test(v), "Nomor NPWP wajib 15 atau 16 digit angka."),
  deedNumber: z.string().trim().min(2, "Nomor akta pendirian wajib diisi.").max(100),
  deedDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal akta wajib berformat YYYY-MM-DD.")
    .refine((v) => new Date(v).getTime() <= Date.now(), "Tanggal akta tidak boleh melebihi hari ini."),
  notaryName: z.string().trim().max(150).optional().default(""),
});

export async function POST(request: Request) {
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Format form registrasi tidak valid." },
      { status: 400 },
    );
  }

  const rawCategories = String(formData.get("categories") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const parsed = vendorFieldsSchema.safeParse({
    companyName: formData.get("companyName"),
    businessEntityType: formData.get("businessEntityType"),
    categories: rawCategories,
    address: formData.get("address"),
    city: formData.get("city"),
    province: formData.get("province"),
    postalCode: formData.get("postalCode"),
    phone: formData.get("phone"),
    website: formData.get("website") ?? "",
    picName: formData.get("picName"),
    picTitle: formData.get("picTitle"),
    picPhone: formData.get("picPhone"),
    email: formData.get("email"),
    nib: formData.get("nib"),
    npwp: formData.get("npwp"),
    deedNumber: formData.get("deedNumber"),
    deedDate: formData.get("deedDate"),
    notaryName: formData.get("notaryName") ?? "",
  });

  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: "Periksa kembali field yang belum lengkap atau tidak sesuai format.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  const fileNib = formData.get("fileNib");
  const fileNpwp = formData.get("fileNpwp");
  const fileDeed = formData.get("fileDeed");
  const fileQualList = formData
    .getAll("fileQualification")
    .filter((f): f is File => f instanceof File && f.size > 0);

  const fileErrors: Record<string, string[]> = {};
  if (!(fileNib instanceof File) || fileNib.size === 0) {
    fileErrors.fileNib = ["Salinan file NIB wajib diunggah."];
  }
  if (!(fileNpwp instanceof File) || fileNpwp.size === 0) {
    fileErrors.fileNpwp = ["Salinan file NPWP wajib diunggah."];
  }
  if (!(fileDeed instanceof File) || fileDeed.size === 0) {
    fileErrors.fileDeed = ["Salinan file Akta Perusahaan wajib diunggah."];
  }
  if (Object.keys(fileErrors).length > 0) {
    return NextResponse.json(
      {
        ok: false,
        error: "Dokumen legalitas wajib (NIB, NPWP, Akta) harus diunggah.",
        fieldErrors: fileErrors,
      },
      { status: 400 },
    );
  }

  const snapshot = await readStore();
  const maxBytes = getParamInt(snapshot, "max_upload_mb", 5) * 1024 * 1024;
  const fields = parsed.data;

  // Cek duplikasi NIB / NPWP / Email (status REJECTED tidak dihitung - FR-02)
  const dupErrors: Record<string, string[]> = {};
  const emailLower = fields.email.toLowerCase();
  const activeRegs = snapshot.vendorRegistrations.filter((r) => r.status !== "REJECTED");

  if (
    activeRegs.some((r) => r.email.toLowerCase() === emailLower) ||
    snapshot.users.some((u) => u.email.toLowerCase() === emailLower)
  ) {
    dupErrors.email = ["Email sudah terdaftar pada registrasi aktif atau akun pengguna."];
  }
  if (
    activeRegs.some((r) => r.nib === fields.nib) ||
    snapshot.vendors.some((v) => v.nib === fields.nib)
  ) {
    dupErrors.nib = ["Nomor NIB sudah terdaftar pada registrasi atau vendor aktif."];
  }
  if (
    activeRegs.some((r) => r.npwp === fields.npwp) ||
    snapshot.vendors.some((v) => v.npwp === fields.npwp)
  ) {
    dupErrors.npwp = ["Nomor NPWP sudah terdaftar pada registrasi atau vendor aktif."];
  }

  if (Object.keys(dupErrors).length > 0) {
    return NextResponse.json(
      {
        ok: false,
        error: "Ditemukan duplikasi data legalitas atau email.",
        fieldErrors: dupErrors,
      },
      { status: 409 },
    );
  }

  const uploadedDocs: VendorDocRecord[] = [];
  try {
    const nibMeta = await saveUploadedFile(fileNib as File, maxBytes);
    uploadedDocs.push({ ...nibMeta, docType: "NIB", revisionNo: 1 });

    const npwpMeta = await saveUploadedFile(fileNpwp as File, maxBytes);
    uploadedDocs.push({ ...npwpMeta, docType: "NPWP", revisionNo: 1 });

    const deedMeta = await saveUploadedFile(fileDeed as File, maxBytes);
    uploadedDocs.push({ ...deedMeta, docType: "DEED", revisionNo: 1 });

    for (const qFile of fileQualList) {
      const qualMeta = await saveUploadedFile(qFile, maxBytes);
      uploadedDocs.push({ ...qualMeta, docType: "QUALIFICATION", revisionNo: 1 });
    }
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Gagal memvalidasi file upload.",
      },
      { status: 400 },
    );
  }

  const ipAddress =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";

  const created = await mutateStore((data) => {
    const now = new Date().toISOString();
    const record = {
      id: crypto.randomUUID(),
      ...fields,
      email: emailLower,
      status: "WAITING_VERIFICATION" as const,
      submissionCount: 1,
      documents: uploadedDocs,
      reviews: [],
      createdAt: now,
      updatedAt: now,
    };
    data.vendorRegistrations.unshift(record);

    queueEmailOutbox(data, {
      to: record.email,
      subject: "[E-Procurement Calpadia] Konfirmasi Pendaftaran Vendor Diterima",
      bodyText:
        `Halo ${record.picName} (${record.companyName}),\n\n` +
        `Registrasi vendor Anda telah kami terima dengan status Menunggu Verifikasi Tim E-Proc.\n` +
        `Seluruh informasi hasil verifikasi, permintaan revisi, atau kredensial aktivasi akan dikirimkan melalui email ini.`,
      meta: { registrationId: record.id, status: "WAITING_VERIFICATION" },
    });

    appendAuditLog(data, {
      actorUserId: null,
      actorUsername: record.email,
      actorRole: "VENDOR_APPLICANT",
      ipAddress,
      module: "VENDOR_REG",
      action: "SUBMIT_REGISTRATION",
      entityType: "VENDOR_REGISTRATION",
      entityId: record.id,
      newValues: { companyName: record.companyName, nib: record.nib, email: record.email },
      notes: `Registrasi publik vendor ${record.companyName} berhasil dikirim.`,
    });

    return record;
  });

  return NextResponse.json(
    {
      ok: true,
      id: created.id,
      message:
        "Registrasi vendor berhasil dikirim dengan status Menunggu Verifikasi. Pemberitahuan hasil verifikasi akan dikirimkan ke email terdaftar Anda.",
    },
    { status: 201 },
  );
}
