import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { calculateUnitPrice } from "@/app/api/catalog/route";
import { formatIDR } from "@/lib/format";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import { saveUploadedFile } from "@/lib/storage";
import { appendAuditLog, getParamInt, mutateStore, readStore } from "@/lib/store";

const updatePriceSchema = z.object({
  materialCost: z.coerce.number().min(0, "Biaya material >= 0."),
  serviceCost: z.coerce.number().min(0, "Biaya jasa >= 0."),
  marginCost: z.coerce.number().min(0, "Margin >= 0."),
  taxCost: z.coerce.number().min(0, "Pajak >= 0."),
  changeReason: z
    .string()
    .trim()
    .max(1000)
    .optional()
    .default(""),
});

export function computePriceDiffPercentage(oldPrice: number, newPrice: number): number {
  if (oldPrice <= 0) return 0;
  return Number((((newPrice - oldPrice) / oldPrice) * 100).toFixed(2));
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["EPROC_TEAM", "SUPER_ADMIN"])) {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Khusus Tim E-Proc atau Super Admin." },
      { status: 403 },
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ ok: false, error: "Format form ubah harga tidak valid." }, { status: 400 });
  }

  const parsed = updatePriceSchema.safeParse({
    materialCost: formData.get("materialCost") ?? 0,
    serviceCost: formData.get("serviceCost") ?? 0,
    marginCost: formData.get("marginCost") ?? 0,
    taxCost: formData.get("taxCost") ?? 0,
    changeReason: formData.get("changeReason") ?? "",
  });

  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: "Periksa kembali isian komponen harga dan alasan perubahan.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  const fields = parsed.data;
  const newUnitPrice = calculateUnitPrice(fields);
  if (newUnitPrice <= 0) {
    return NextResponse.json(
      { ok: false, error: "Harga satuan baru harus lebih besar dari Rp 0." },
      { status: 400 },
    );
  }

  const analysisFile = formData.get("analysisFile");
  if (!(analysisFile instanceof File) || analysisFile.size === 0) {
    return NextResponse.json(
      { ok: false, error: "Lampiran analisa harga pasar baru wajib diunggah (maksimal 10 MB)." },
      { status: 400 },
    );
  }

  const { id } = await context.params;
  const snapshot = await readStore();
  const target = snapshot.catalogItems.find((i) => i.id === id);
  if (!target) {
    return NextResponse.json({ ok: false, error: "Item katalog tidak ditemukan." }, { status: 404 });
  }
  if (!target.isActive) {
    return NextResponse.json(
      { ok: false, error: "Hanya item berstatus Aktif yang dapat diubah harganya." },
      { status: 409 },
    );
  }
  if (newUnitPrice === target.currentUnitPrice) {
    return NextResponse.json(
      { ok: false, error: "Harga satuan baru harus berbeda dari harga yang sedang berlaku." },
      { status: 400 },
    );
  }

  // Khusus Lampiran Analisa Harga Pasar: maksimal 10 MB sesuai FSD
  const maxBytes = 10 * 1024 * 1024;
  let storedMeta;
  try {
    storedMeta = await saveUploadedFile(analysisFile, maxBytes);
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Upload lampiran gagal." },
      { status: 400 },
    );
  }

  const ipAddress = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";
  const updated = await mutateStore((data) => {
    const item = data.catalogItems.find((i) => i.id === id);
    if (!item || !item.isActive) return null;

    const oldPrice = item.currentUnitPrice;
    const nextVersion = item.currentPriceVersion + 1;
    const diffPercentage = computePriceDiffPercentage(oldPrice, newUnitPrice);
    const now = new Date().toISOString();

    // Immutable append: versi harga lama tidak pernah disentuh atau dihapus (FR-05)
    item.priceVersions.unshift({
      id: crypto.randomUUID(),
      versionNo: nextVersion,
      materialCost: fields.materialCost,
      serviceCost: fields.serviceCost,
      marginCost: fields.marginCost,
      taxCost: fields.taxCost,
      unitPrice: newUnitPrice,
      previousUnitPrice: oldPrice,
      diffPercentage,
      changeReason: fields.changeReason || "Pembaruan harga katalog",
      analysisFile: storedMeta,
      createdBy: session.id,
      createdByUsername: session.username,
      ipAddress,
      createdAt: now,
    });
    item.currentPriceVersion = nextVersion;
    item.currentUnitPrice = newUnitPrice;
    item.updatedAt = now;

    appendAuditLog(data, {
      actorUserId: session.id,
      actorUsername: session.username,
      actorRole: session.roles.join(","),
      ipAddress,
      module: "CATALOG",
      action: "UPDATE_CATALOG_PRICE",
      entityType: "CATALOG_ITEM",
      entityId: item.id,
      oldValues: { versionNo: nextVersion - 1, unitPrice: oldPrice },
      newValues: { versionNo: nextVersion, unitPrice: newUnitPrice, diffPercentage },
      notes: `Ubah harga ${item.itemCode} ke v${nextVersion}: ${formatIDR(oldPrice)} -> ${formatIDR(newUnitPrice)} (${diffPercentage}%).`,
    });

    return item;
  });

  if (!updated) {
    return NextResponse.json({ ok: false, error: "Item tidak ditemukan atau nonaktif." }, { status: 409 });
  }

  return NextResponse.json({
    ok: true,
    data: updated,
    message: `Harga baru berhasil disimpan sebagai Versi ${updated.currentPriceVersion}.`,
  });
}
