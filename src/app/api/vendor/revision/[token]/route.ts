import argon2 from "argon2";
import { NextResponse } from "next/server";
import { z } from "zod";
import { vendorFieldsSchema } from "@/app/api/vendor/register/route";
import { saveUploadedFile } from "@/lib/storage";
import {
  appendAuditLog,
  getParamInt,
  hashToken,
  mutateStore,
  queueEmailOutbox,
  readStore,
} from "@/lib/store";

const authRevisionSchema = z.object({
  tempUsername: z.string().trim().min(1, "Username sementara wajib diisi."),
  tempPassword: z.string().min(1, "Password sementara wajib diisi."),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  const contentType = request.headers.get("content-type") ?? "";
  const data = await readStore();
  const tokenHash = hashToken(token);
  const cred = data.vendorRevisionCredentials.find((c) => c.linkTokenHash === tokenHash);

  if (
    !cred ||
    cred.usedAt !== null ||
    new Date(cred.expiresAt).getTime() <= Date.now()
  ) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Link revisi sudah tidak berlaku atau melewati masa berlaku 1 minggu. Hubungi Tim E-Proc.",
      },
      { status: 410 },
    );
  }

  const reg = data.vendorRegistrations.find((r) => r.id === cred.registrationId);
  if (!reg || reg.status !== "NEED_REVISION") {
    return NextResponse.json(
      { ok: false, error: "Registrasi ini tidak lagi berada pada status Perlu Revisi." },
      { status: 409 },
    );
  }

  // Mode 1 (JSON): Verifikasi kredensial sementara dan muat data form sebelumnya + highlight revisi
  if (contentType.includes("application/json")) {
    const parsed = authRevisionSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Isi username dan password sementara." }, { status: 400 });
    }
    const userOk = parsed.data.tempUsername === cred.tempUsername;
    const passOk = userOk && (await argon2.verify(cred.tempPasswordHash, parsed.data.tempPassword));
    if (!passOk) {
      return NextResponse.json(
        { ok: false, error: "Username atau password sementara tidak sesuai." },
        { status: 401 },
      );
    }

    const latestReview = reg.reviews[0];
    return NextResponse.json({
      ok: true,
      registration: {
        id: reg.id,
        companyName: reg.companyName,
        businessEntityType: reg.businessEntityType,
        categories: reg.categories,
        address: reg.address,
        city: reg.city,
        province: reg.province,
        phone: reg.phone,
        picName: reg.picName,
        picTitle: reg.picTitle,
        picPhone: reg.picPhone,
        email: reg.email, // Read-only di form revisi
        nib: reg.nib,
        npwp: reg.npwp,
        deedNumber: reg.deedNumber,
        deedDate: reg.deedDate,
        documents: reg.documents.map((d) => ({
          id: d.id,
          docType: d.docType,
          originalName: d.originalName,
          revisionNo: d.revisionNo,
        })),
      },
      revisionNote: latestReview?.notes ?? "",
      highlightedFields: latestReview?.highlightedFields ?? [],
      expiresAt: cred.expiresAt,
    });
  }

  // Mode 2 (Multipart FormData): Submit ulang perbaikan data
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ ok: false, error: "Format form revisi tidak valid." }, { status: 400 });
  }

  const tempUsername = String(formData.get("tempUsername") ?? "");
  const tempPassword = String(formData.get("tempPassword") ?? "");
  if (
    tempUsername !== cred.tempUsername ||
    !(await argon2.verify(cred.tempPasswordHash, tempPassword))
  ) {
    return NextResponse.json(
      { ok: false, error: "Sesi kredensial sementara tidak valid." },
      { status: 401 },
    );
  }

  const rawCategories = String(formData.get("categories") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  // Email dikunci read-only mengikuti registrasi awal (FR-02)
  const parsed = vendorFieldsSchema.safeParse({
    companyName: formData.get("companyName"),
    businessEntityType: formData.get("businessEntityType"),
    categories: rawCategories,
    address: formData.get("address"),
    city: formData.get("city"),
    province: formData.get("province"),
    phone: formData.get("phone"),
    picName: formData.get("picName"),
    picTitle: formData.get("picTitle"),
    picPhone: formData.get("picPhone"),
    email: reg.email,
    nib: formData.get("nib"),
    npwp: formData.get("npwp"),
    deedNumber: formData.get("deedNumber"),
    deedDate: formData.get("deedDate"),
  });

  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: "Periksa kembali field revisi yang belum valid.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  const fields = parsed.data;
  // Cek duplikasi mengecualikan registrasi milik vendor itu sendiri & status REJECTED
  const otherRegs = data.vendorRegistrations.filter(
    (r) => r.id !== reg.id && r.status !== "REJECTED",
  );
  const dupErrors: Record<string, string[]> = {};
  if (otherRegs.some((r) => r.nib === fields.nib) || data.vendors.some((v) => v.nib === fields.nib)) {
    dupErrors.nib = ["Nomor NIB sudah terdaftar pada vendor lain."];
  }
  if (otherRegs.some((r) => r.npwp === fields.npwp) || data.vendors.some((v) => v.npwp === fields.npwp)) {
    dupErrors.npwp = ["Nomor NPWP sudah terdaftar pada vendor lain."];
  }
  if (Object.keys(dupErrors).length > 0) {
    return NextResponse.json(
      { ok: false, error: "Ditemukan duplikasi NIB atau NPWP.", fieldErrors: dupErrors },
      { status: 409 },
    );
  }

  const maxBytes = getParamInt(data, "max_upload_mb", 5) * 1024 * 1024;
  const nextRevisionNo = reg.submissionCount + 1;
  const newDocs = [...reg.documents];

  const docEntries: [string, "NIB" | "NPWP" | "DEED" | "QUALIFICATION"][] = [
    ["fileNib", "NIB"],
    ["fileNpwp", "NPWP"],
    ["fileDeed", "DEED"],
    ["fileQualification", "QUALIFICATION"],
  ];

  try {
    for (const [key, docType] of docEntries) {
      const f = formData.get(key);
      if (f instanceof File && f.size > 0) {
        const meta = await saveUploadedFile(f, maxBytes);
        newDocs.push({ ...meta, docType, revisionNo: nextRevisionNo });
      }
    }
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Upload dokumen revisi gagal." },
      { status: 400 },
    );
  }

  const ipAddress = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";

  await mutateStore((storeData) => {
    const targetReg = storeData.vendorRegistrations.find((r) => r.id === reg.id);
    const targetCred = storeData.vendorRevisionCredentials.find((c) => c.id === cred.id);
    if (!targetReg || !targetCred) return;

    const now = new Date().toISOString();
    Object.assign(targetReg, {
      ...fields,
      email: targetReg.email,
      status: "WAITING_VERIFICATION",
      submissionCount: nextRevisionNo,
      documents: newDocs,
      updatedAt: now,
    });
    targetCred.usedAt = now;

    queueEmailOutbox(storeData, {
      to: targetReg.email,
      subject: "[E-Procurement Calpadia] Revisi Registrasi Vendor Diterima",
      bodyText: `Halo ${targetReg.picName}, revisi ke-${nextRevisionNo} untuk ${targetReg.companyName} telah diterima dan kembali berstatus Menunggu Verifikasi Tim E-Proc.`,
      meta: { registrationId: targetReg.id, revisionNo: String(nextRevisionNo) },
    });

    appendAuditLog(storeData, {
      actorUserId: null,
      actorUsername: targetReg.email,
      actorRole: "VENDOR_APPLICANT",
      ipAddress,
      module: "VENDOR_REG",
      action: "RESUBMIT_VENDOR_REVISION",
      entityType: "VENDOR_REGISTRATION",
      entityId: targetReg.id,
      newValues: { submissionCount: nextRevisionNo },
      notes: `Vendor ${targetReg.companyName} mengirim ulang revisi registrasi ke-${nextRevisionNo}.`,
    });
  });

  return NextResponse.json({
    ok: true,
    message:
      "Perbaikan data berhasil dikirim ulang. Status registrasi kembali menjadi Menunggu Verifikasi Tim E-Proc.",
  });
}
