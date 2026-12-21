import { NextResponse } from "next/server";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import { readStore } from "@/lib/store";
import { readStoredFile } from "@/lib/storage";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getCurrentSession();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Sesi autentikasi diperlukan untuk mengunduh dokumen." },
      { status: 401 },
    );
  }

  const { id } = await context.params;
  const store = await readStore();

  // Cari di dokumen registrasi vendor, vendor aktif, atau lampiran analisa harga pasar katalog
  let targetDoc: {
    originalName: string;
    storedFileName: string;
    mimeType: string;
  } | null = null;
  let ownerUserId: string | null = null;
  let isInternalCatalogDoc = false;

  for (const reg of store.vendorRegistrations) {
    const doc = reg.documents.find((d) => d.id === id);
    if (doc) {
      targetDoc = doc;
      const linkedVendor = store.vendors.find((v) => v.registrationId === reg.id);
      ownerUserId = linkedVendor?.userId ?? null;
      break;
    }
  }

  if (!targetDoc) {
    for (const v of store.vendors) {
      const doc = v.documents.find((d) => d.id === id);
      if (doc) {
        targetDoc = doc;
        ownerUserId = v.userId;
        break;
      }
    }
  }

  if (!targetDoc) {
    for (const item of store.catalogItems) {
      for (const pv of item.priceVersions) {
        if (pv.analysisFile.id === id) {
          targetDoc = pv.analysisFile;
          isInternalCatalogDoc = true;
          break;
        }
      }
      if (targetDoc) break;
    }
  }

  if (!targetDoc) {
    for (const pr of store.purchaseRequisitions) {
      const att = pr.attachments.find((a) => a.id === id);
      if (att) {
        targetDoc = att;
        isInternalCatalogDoc = true;
        break;
      }
    }
  }

  if (!targetDoc) {
    return NextResponse.json(
      { ok: false, error: "Dokumen tidak ditemukan." },
      { status: 404 },
    );
  }

  const isPrivileged = hasAnyRole(session, ["SUPER_ADMIN", "EPROC_TEAM"]);
  const isOwner = ownerUserId !== null && ownerUserId === session.id;
  const canReadCatalog = isInternalCatalogDoc && session.accountType === "INTERNAL";
  if (!isPrivileged && !isOwner && !canReadCatalog) {
    return NextResponse.json(
      { ok: false, error: "Anda tidak memiliki izin mengunduh dokumen ini." },
      { status: 403 },
    );
  }

  try {
    const buf = await readStoredFile(targetDoc.storedFileName);
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Type": targetDoc.mimeType,
        "Content-Disposition": `inline; filename="${encodeURIComponent(targetDoc.originalName)}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "File fisik tidak ditemukan di storage." },
      { status: 404 },
    );
  }
}
