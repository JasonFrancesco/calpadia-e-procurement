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

  let sealedLockReason: string | null = null;
  let vendorReadableForPkg: string | null = null;

  if (!targetDoc) {
    for (const pkg of store.procurementPackages) {
      const internalOnlyFiles = [pkg.rksFile, pkg.kakFile];
      for (const f of internalOnlyFiles) {
        if (f && f.id === id) {
          targetDoc = f;
          isInternalCatalogDoc = true;
          break;
        }
      }
      if (targetDoc) break;

      // Dokumen persiapan final, RFP/RFQ, Berita Acara Aanwijzing, & Addendum bisa dibaca internal + vendor peserta
      const sharedPkgFiles = [
        pkg.finalRksFile,
        pkg.finalKakFile,
        pkg.rfpRfqFile,
        pkg.aanwijzingMinutes?.file ?? null,
        pkg.addendumRksFile,
        pkg.addendumKakFile,
      ];
      for (const f of sharedPkgFiles) {
        if (f && f.id === id) {
          targetDoc = f;
          isInternalCatalogDoc = true;
          vendorReadableForPkg = pkg.id;
          break;
        }
      }
      if (targetDoc) break;

      for (const ver of pkg.docVersions) {
        if (ver.rksFile?.id === id) {
          targetDoc = ver.rksFile;
          isInternalCatalogDoc = true;
          break;
        }
        if (ver.kakFile?.id === id) {
          targetDoc = ver.kakFile;
          isInternalCatalogDoc = true;
          break;
        }
      }
      if (targetDoc) break;

      for (const part of pkg.participants) {
        const subDoc = part.documents.find((d) => d.file.id === id);
        if (subDoc) {
          targetDoc = subDoc.file;
          const v = store.vendors.find((vn) => vn.id === part.vendorId);
          ownerUserId = v?.userId ?? null;
          isInternalCatalogDoc = true;
          break;
        }
      }
      if (targetDoc) break;

      // Dokumen Penawaran Vendor (Step 50: Sealed-bid — terkunci hingga jadwal pembukaan masing-masing tahap!)
      for (const bid of pkg.bids ?? []) {
        const v = store.vendors.find((vn) => vn.id === bid.vendorId);
        const bidOwner = v?.userId ?? null;
        if (bid.adminDoc.id === id) {
          targetDoc = bid.adminDoc;
          ownerUserId = bidOwner;
          isInternalCatalogDoc = true;
          if (!pkg.adminOpenedAt && session.id !== bidOwner) {
            sealedLockReason = "Dokumen Penawaran Administrasi masih terenkripsi/terkunci sampai tahap Buka Dokumen Administrasi.";
          }
          break;
        }
        if (bid.techDoc.id === id) {
          targetDoc = bid.techDoc;
          ownerUserId = bidOwner;
          isInternalCatalogDoc = true;
          if (!pkg.techOpenedAt && session.id !== bidOwner) {
            sealedLockReason = "Dokumen Penawaran Teknis masih terenkripsi/terkunci sampai tahap Buka Dokumen Teknis.";
          }
          break;
        }
        if (bid.priceDoc.id === id) {
          targetDoc = bid.priceDoc;
          ownerUserId = bidOwner;
          isInternalCatalogDoc = true;
          if (!pkg.priceOpenedAt && session.id !== bidOwner) {
            sealedLockReason = "Dokumen Penawaran Harga masih terenkripsi/terkunci sampai tahap Buka Dokumen Harga.";
          }
          break;
        }
        for (const clar of bid.clarifications ?? []) {
          if (clar.responseFile?.id === id) {
            targetDoc = clar.responseFile;
            ownerUserId = bidOwner;
            isInternalCatalogDoc = true;
            break;
          }
        }
        if (targetDoc) break;
      }
      if (targetDoc) break;
    }
  }

  if (!targetDoc) {
    return NextResponse.json(
      { ok: false, error: "Dokumen tidak ditemukan." },
      { status: 404 },
    );
  }

  if (sealedLockReason) {
    return NextResponse.json(
      { ok: false, error: sealedLockReason },
      { status: 403 },
    );
  }

  const isPrivileged = hasAnyRole(session, ["SUPER_ADMIN", "EPROC_TEAM"]);
  const isOwner = ownerUserId !== null && ownerUserId === session.id;
  const canReadCatalog = isInternalCatalogDoc && session.accountType === "INTERNAL";
  let isInvitedVendorForPkg = false;
  if (vendorReadableForPkg && session.accountType === "VENDOR") {
    const vendor = store.vendors.find((v) => v.userId === session.id);
    const pkg = store.procurementPackages.find((p) => p.id === vendorReadableForPkg);
    if (vendor && pkg) {
      const invited = (pkg.invitedVendors ?? []).some((i) => i.vendorId === vendor.id);
      const passedPart = pkg.participants.some((p) => p.vendorId === vendor.id && p.result === "LOLOS");
      isInvitedVendorForPkg = invited || passedPart;
    }
  }
  if (!isPrivileged && !isOwner && !canReadCatalog && !isInvitedVendorForPkg) {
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
