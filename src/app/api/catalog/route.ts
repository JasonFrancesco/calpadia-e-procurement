import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import { saveUploadedFile } from "@/lib/storage";
import { appendAuditLog, getParamInt, mutateStore, readStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export const createCatalogItemSchema = z.object({
  itemCode: z.string().trim().max(50).optional(),
  name: z.string().trim().min(2, "Nama item wajib diisi.").max(200),
  itemKind: z.enum(["GOODS", "SERVICE"]),
  category: z.string().trim().min(2, "Kategori wajib dipilih.").max(100),
  uom: z.string().trim().min(1, "Satuan (UoM) wajib dipilih.").max(30),
  specification: z.string().trim().min(3, "Spesifikasi item wajib diisi.").max(2000),
  materialCost: z.coerce.number().min(0, "Biaya material tidak boleh negatif."),
  serviceCost: z.coerce.number().min(0, "Biaya jasa tidak boleh negatif."),
  marginCost: z.coerce.number().min(0, "Margin tidak boleh negatif."),
  taxCost: z.coerce.number().min(0, "Pajak tidak boleh negatif."),
});

export function generateNextCatalogCode(existingCodes: Iterable<string>): string {
  const used = new Set<string>();
  let maxNum = 0;
  for (const code of existingCodes) {
    const upper = code.trim().toUpperCase();
    used.add(upper);
    const match = /^CAT-(\d+)$/.exec(upper);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  let next = maxNum + 1;
  let candidate = `CAT-${String(next).padStart(4, "0")}`;
  while (used.has(candidate)) {
    next += 1;
    candidate = `CAT-${String(next).padStart(4, "0")}`;
  }
  return candidate;
}

export function calculateUnitPrice(costs: {
  materialCost: number;
  serviceCost: number;
  marginCost: number;
  taxCost: number;
}): number {
  return (
    costs.materialCost +
    costs.serviceCost +
    costs.marginCost +
    costs.taxCost
  );
}

export async function GET(request: Request) {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["SUPER_ADMIN", "EPROC_TEAM", "HPS_QS"])) {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Khusus Tim E-Proc, Penyusun HPS (QS), atau Super Admin." },
      { status: 403 },
    );
  }

  const { searchParams } = new URL(request.url);
  const q = (searchParams.get("q") ?? "").trim().toLowerCase();
  const kind = searchParams.get("kind") ?? "ALL";
  const category = searchParams.get("category") ?? "ALL";
  const status = searchParams.get("status") ?? "ALL";
  const page = Math.max(1, Number(searchParams.get("page") ?? 1));
  const pageSize = Math.min(50, Math.max(1, Number(searchParams.get("pageSize") ?? 10)));

  const data = await readStore();
  const categories = Array.from(new Set(data.catalogItems.map((i) => i.category))).sort();

  const filtered = data.catalogItems.filter((item) => {
    const matchQ =
      !q ||
      item.itemCode.toLowerCase().includes(q) ||
      item.name.toLowerCase().includes(q);
    const matchKind = kind === "ALL" || item.itemKind === kind;
    const matchCat = category === "ALL" || item.category === category;
    const matchStatus =
      status === "ALL" ||
      (status === "ACTIVE" && item.isActive) ||
      (status === "INACTIVE" && !item.isActive);
    return matchQ && matchKind && matchCat && matchStatus;
  });

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * pageSize;

  const nextItemCode = generateNextCatalogCode(
    data.catalogItems.map((i) => i.itemCode),
  );

  return NextResponse.json({
    ok: true,
    userRoles: session.roles,
    items: filtered.slice(start, start + pageSize),
    total,
    page: safePage,
    pageSize,
    totalPages,
    categories,
    nextItemCode,
  });
}

export async function POST(request: Request) {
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
    return NextResponse.json({ ok: false, error: "Format form tambah item tidak valid." }, { status: 400 });
  }

  const parsed = createCatalogItemSchema.safeParse({
    itemCode: formData.get("itemCode") ?? undefined,
    name: formData.get("name"),
    itemKind: formData.get("itemKind"),
    category: formData.get("category"),
    uom: formData.get("uom"),
    specification: formData.get("specification"),
    materialCost: formData.get("materialCost") ?? 0,
    serviceCost: formData.get("serviceCost") ?? 0,
    marginCost: formData.get("marginCost") ?? 0,
    taxCost: formData.get("taxCost") ?? 0,
  });

  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: "Periksa kembali field item katalog yang belum valid.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  const fields = parsed.data;
  const unitPrice = calculateUnitPrice(fields);
  if (unitPrice <= 0) {
    return NextResponse.json(
      {
        ok: false,
        error: "Harga satuan (Material + Jasa + Margin + Pajak) harus lebih besar dari 0.",
        fieldErrors: { materialCost: ["Total harga satuan harus > Rp 0."] },
      },
      { status: 400 },
    );
  }

  const analysisFile = formData.get("analysisFile");
  if (!(analysisFile instanceof File) || analysisFile.size === 0) {
    return NextResponse.json(
      {
        ok: false,
        error: "Lampiran analisa harga pasar wajib diunggah (maksimal 10 MB).",
        fieldErrors: { analysisFile: ["Lampiran analisa harga pasar wajib diunggah."] },
      },
      { status: 400 },
    );
  }

  const snapshot = await readStore();
  const dupErrors: Record<string, string[]> = {};
  if (
    snapshot.catalogItems.some(
      (i) =>
        i.name.trim().toLowerCase() === fields.name.toLowerCase() &&
        i.specification.trim().toLowerCase() === fields.specification.toLowerCase(),
    )
  ) {
    dupErrors.name = ["Item dengan kombinasi Nama dan Spesifikasi yang sama sudah ada di Katalog."];
  }
  if (Object.keys(dupErrors).length > 0) {
    return NextResponse.json(
      { ok: false, error: "Ditemukan duplikasi item katalog.", fieldErrors: dupErrors },
      { status: 409 },
    );
  }

  // Khusus Lampiran Analisa Harga Pasar: maksimal 10 MB sesuai FSD
  const maxBytes = 10 * 1024 * 1024;
  let storedMeta;
  try {
    storedMeta = await saveUploadedFile(analysisFile, maxBytes);
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Upload analisa harga pasar gagal." },
      { status: 400 },
    );
  }

  const ipAddress = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";
  const created = await mutateStore((data) => {
    const now = new Date().toISOString();
    const generatedCode = generateNextCatalogCode(data.catalogItems.map((i) => i.itemCode));
    const record = {
      id: crypto.randomUUID(),
      itemCode: generatedCode,
      name: fields.name,
      itemKind: fields.itemKind,
      category: fields.category,
      uom: fields.uom,
      specification: fields.specification,
      currentPriceVersion: 1,
      currentUnitPrice: unitPrice,
      isActive: true,
      priceVersions: [
        {
          id: crypto.randomUUID(),
          versionNo: 1,
          materialCost: fields.materialCost,
          serviceCost: fields.serviceCost,
          marginCost: fields.marginCost,
          taxCost: fields.taxCost,
          unitPrice,
          previousUnitPrice: null,
          diffPercentage: null,
          changeReason: "Harga awal item katalog baru",
          analysisFile: storedMeta,
          createdBy: session.id,
          createdByUsername: session.username,
          ipAddress,
          createdAt: now,
        },
      ],
      statusHistories: [],
      createdAt: now,
      updatedAt: now,
    };

    data.catalogItems.unshift(record);
    appendAuditLog(data, {
      actorUserId: session.id,
      actorUsername: session.username,
      actorRole: session.roles.join(","),
      ipAddress,
      module: "CATALOG",
      action: "CREATE_CATALOG_ITEM",
      entityType: "CATALOG_ITEM",
      entityId: record.id,
      newValues: { itemCode: record.itemCode, unitPrice, versionNo: 1 },
      notes: `Menambahkan item katalog ${record.itemCode} (${record.name}) versi harga 1.`,
    });
    return record;
  });

  return NextResponse.json(
    { ok: true, data: created, message: "Item berhasil ditambahkan ke Repository Katalog." },
    { status: 201 },
  );
}
