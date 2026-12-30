import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  addProcurementHistory,
  applyDeadlineClosure,
  computeBidSealHash,
  getCurrentCycleBids,
  getCurrentCycleInvitations,
  getProcurementCycle,
  isBidWindowClosed,
  isInterestWindowClosed,
  isUploadWindowClosed,
  needsDeadlineClosure,
  notifyEprocTeam,
  toProcurementFile,
} from "@/lib/domain/procurement";
import { getCurrentSession } from "@/lib/session";
import { saveUploadedFile } from "@/lib/storage";
import {
  appendAuditLog,
  getParamInt,
  mutateStore,
  readStore,
  type ProcurementFileRecord,
  type ProcurementSubmissionDocRecord,
} from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getCurrentSession();
  if (!session || session.accountType !== "VENDOR") {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Khusus portal penyedia (vendor)." },
      { status: 403 },
    );
  }

  let data = await readStore();
  if (data.procurementPackages.some((p) => needsDeadlineClosure(p))) {
    data = await mutateStore((store) => {
      for (const p of store.procurementPackages) {
        applyDeadlineClosure(store, p);
      }
      return store;
    });
  }

  const vendor = data.vendors.find((v) => v.userId === session.id);
  if (!vendor) {
    return NextResponse.json({ ok: true, vendor: null, packages: [] });
  }

  const packages = data.procurementPackages
    .filter((pkg) => {
      const isParticipatingPrequal = pkg.participants.some((p) => p.vendorId === vendor.id);
      const isInvitedD = (pkg.invitedVendors ?? []).some((i) => i.vendorId === vendor.id);
      const hasBid = (pkg.bids ?? []).some((b) => b.vendorId === vendor.id);
      return (pkg.isOpen && pkg.status === "PRAKUALIFIKASI") || isParticipatingPrequal || isInvitedD || hasBid;
    })
    .map((pkg) => {
      const cycle = getProcurementCycle(pkg);
      const currentParticipant =
        pkg.participants.find((p) => p.vendorId === vendor.id && p.round === pkg.prequalRound) ??
        null;
      const pastParticipations = pkg.participants.filter(
        (p) => p.vendorId === vendor.id && p.round < pkg.prequalRound,
      );
      const currentInvitation =
        getCurrentCycleInvitations(pkg).find((i) => i.vendorId === vendor.id) ?? null;
      const currentBid =
        getCurrentCycleBids(pkg).find((b) => b.vendorId === vendor.id) ?? null;
      const qaItems = (pkg.qaBoard ?? []).filter((q) => q.cycleNo === cycle);
      const pr = data.purchaseRequisitions.find((p) => p.id === pkg.prId);

      const canAccessTenderDocs = Boolean(
        currentInvitation ||
          currentBid ||
          (currentParticipant && currentParticipant.result === "LOLOS"),
      );

      return {
        id: pkg.id,
        packageNo: pkg.packageNo,
        prNumber: pkg.prNumber,
        title: pkg.title,
        isOpen: pkg.isOpen,
        status: pkg.status,
        prequalRound: pkg.prequalRound,
        procurementCycle: cycle,
        procurementMethodType: pkg.procurementMethodType ?? null,
        registrationDate: pkg.registrationDate,
        uploadDeadline: pkg.uploadDeadline,
        uploadClosed: isUploadWindowClosed(pkg),
        requirements: pkg.requirements,
        estimatedAmount: pr?.estimatedAmount ?? null,
        specification: pr?.userRequirement.specification ?? "",
        currentParticipant,
        pastParticipations,
        // Bagian D, E, F
        invitationSchedule: pkg.invitationSchedule ?? null,
        interestClosed: isInterestWindowClosed(pkg),
        bidClosed: isBidWindowClosed(pkg),
        currentInvitation,
        rfpRfqFile: canAccessTenderDocs ? (pkg.rfpRfqFile ?? null) : null,
        finalRksFile: canAccessTenderDocs ? (pkg.finalRksFile ?? null) : null,
        finalKakFile: canAccessTenderDocs ? (pkg.finalKakFile ?? null) : null,
        aanwijzingOnsite: pkg.aanwijzingOnsite ?? null,
        aanwijzingMinutes: canAccessTenderDocs ? (pkg.aanwijzingMinutes ?? null) : null,
        addendumVersion: pkg.addendumVersion ?? 0,
        addendumNotes: pkg.addendumNotes ?? null,
        addendumApprovedAt: pkg.addendumApprovedAt ?? null,
        qaBoard: canAccessTenderDocs ? qaItems : [],
        currentBid,
        adminOpenedAt: pkg.adminOpenedAt ?? null,
        techOpenedAt: pkg.techOpenedAt ?? null,
        priceOpenedAt: pkg.priceOpenedAt ?? null,
        shortlistEstablishedAt: pkg.shortlistEstablishedAt ?? null,
      };
    });

  return NextResponse.json({
    ok: true,
    vendor: {
      id: vendor.id,
      vendorCode: vendor.vendorCode,
      companyName: vendor.companyName,
      status: vendor.status,
    },
    packages,
  });
}

export async function POST(request: Request) {
  const session = await getCurrentSession();
  if (!session || session.accountType !== "VENDOR") {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Khusus portal penyedia (vendor)." },
      { status: 403 },
    );
  }

  const ipAddress =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";
  const contentType = request.headers.get("content-type") ?? "";

  // -------------------------------------------------------------------------
  // JSON Actions (Step 42 CONFIRM_INTEREST, Step 43 ASK_QA)
  // -------------------------------------------------------------------------
  if (contentType.includes("application/json")) {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body.action !== "string" || typeof body.packageId !== "string") {
      return NextResponse.json({ ok: false, error: "Payload tidak valid." }, { status: 400 });
    }
    const { action, packageId } = body;

    const result = await mutateStore((data) => {
      const vendor = data.vendors.find((v) => v.userId === session.id);
      if (!vendor || vendor.status !== "ACTIVE") {
        return { status: 403 as const, body: { ok: false, error: "Akun vendor Anda belum aktif." } };
      }
      const pkg = data.procurementPackages.find((p) => p.id === packageId);
      if (!pkg) {
        return { status: 404 as const, body: { ok: false, error: "Paket pengadaan tidak ditemukan." } };
      }

      applyDeadlineClosure(data, pkg);
      const now = new Date().toISOString();
      const cycle = getProcurementCycle(pkg);

      // Step 42 & 42a: Konfirmasi Minat Undangan
      if (action === "CONFIRM_INTEREST") {
        if (pkg.status !== "UNDANGAN_TERKIRIM" && pkg.status !== "PENERIMAAN_PENAWARAN") {
          return {
            status: 400 as const,
            body: { ok: false, error: "Konfirmasi minat hanya tersedia saat paket berstatus Undangan Terkirim." },
          };
        }
        if (isInterestWindowClosed(pkg)) {
          return {
            status: 400 as const,
            body: { ok: false, error: "Batas waktu konfirmasi minat telah berakhir." },
          };
        }
        const inv = getCurrentCycleInvitations(pkg).find((i) => i.vendorId === vendor.id);
        if (!inv) {
          return {
            status: 403 as const,
            body: { ok: false, error: "Vendor Anda tidak termasuk daftar peserta yang diundang." },
          };
        }
        const decision = String(body.decision ?? "");
        const reason = String(body.declineReason ?? "").trim().slice(0, 500);
        if (decision !== "BERMINAT" && decision !== "TIDAK_BERPARTISIPASI") {
          return {
            status: 400 as const,
            body: { ok: false, error: "Pilihan konfirmasi harus BERMINAT atau TIDAK_BERPARTISIPASI." },
          };
        }
        inv.interestStatus = decision;
        inv.respondedAt = now;
        inv.declineReason = decision === "TIDAK_BERPARTISIPASI" ? (reason || "Menolak berpartisipasi.") : null;

        addProcurementHistory(
          pkg,
          vendor.companyName,
          decision === "BERMINAT" ? "KONFIRMASI_MINAT_IKUT" : "KONFIRMASI_TIDAK_PARTISIPASI",
          `${vendor.companyName} mengonfirmasi: ${decision === "BERMINAT" ? "Berminat Mengikuti Pengadaan" : `Tidak Berpartisipasi (${inv.declineReason})`}.`,
          now,
        );
        notifyEprocTeam(
          data,
          `Konfirmasi Minat ${pkg.packageNo}: ${vendor.companyName}`,
          `${vendor.companyName} mengonfirmasi ${decision === "BERMINAT" ? "BERMINAT" : "TIDAK BERPARTISIPASI"} pada paket ${pkg.packageNo} (${pkg.title}).`,
          "/procurement",
        );
        appendAuditLog(data, {
          actorUserId: session.id,
          actorUsername: session.username,
          actorRole: "VENDOR",
          ipAddress,
          module: "PROCUREMENT",
          action: "VENDOR_CONFIRM_INTEREST",
          entityType: "PROCUREMENT_PACKAGE",
          entityId: pkg.id,
          newValues: { vendorId: vendor.id, decision, cycle },
          notes: `${vendor.companyName} konfirmasi minat (${decision}) pada paket ${pkg.packageNo}.`,
        });

        return {
          status: 200 as const,
          body: {
            ok: true,
            message:
              decision === "BERMINAT"
                ? "Konfirmasi minat tersimpan. Anda dapat mengakses Q&A Board dan mengirim penawaran sesuai jadwal."
                : "Status Anda dicatat sebagai Tidak Berpartisipasi pada paket ini.",
          },
        };
      }

      // Step 43: Ajukan Pertanyaan di Q&A Board
      if (action === "ASK_QA") {
        if (pkg.status !== "UNDANGAN_TERKIRIM" && pkg.status !== "MENUNGGU_APPROVAL_ADDENDUM" && pkg.status !== "REVISI_ADDENDUM") {
          return {
            status: 400 as const,
            body: { ok: false, error: "Q&A Board hanya aktif pada tahap Undangan / Aanwijzing." },
          };
        }
        const inv = getCurrentCycleInvitations(pkg).find((i) => i.vendorId === vendor.id);
        if (!inv || inv.interestStatus !== "BERMINAT") {
          return {
            status: 403 as const,
            body: { ok: false, error: "Konfirmasi minat terlebih dahulu sebelum mengajukan pertanyaan di Q&A Board." },
          };
        }
        const question = String(body.question ?? "").trim().slice(0, 1500);
        if (question.length < 5) {
          return { status: 400 as const, body: { ok: false, error: "Pertanyaan minimal 5 karakter." } };
        }
        if (!Array.isArray(pkg.qaBoard)) pkg.qaBoard = [];
        pkg.qaBoard.push({
          id: crypto.randomUUID(),
          cycleNo: cycle,
          vendorId: vendor.id,
          vendorName: vendor.companyName,
          question,
          askedAt: now,
          answer: null,
          answeredByName: null,
          answeredAt: null,
        });
        addProcurementHistory(
          pkg,
          vendor.companyName,
          "QA_PERTANYAAN",
          `${vendor.companyName} mengajukan pertanyaan di Q&A Board.`,
          now,
        );
        notifyEprocTeam(
          data,
          `Pertanyaan Q&A Baru: ${pkg.packageNo}`,
          `${vendor.companyName} mengajukan pertanyaan pada Q&A Board paket ${pkg.packageNo} (${pkg.title}).`,
          "/procurement",
        );
        return {
          status: 200 as const,
          body: { ok: true, message: "Pertanyaan berhasil dikirim ke Q&A Board." },
        };
      }

      return { status: 400 as const, body: { ok: false, error: `Aksi vendor "${action}" tidak dikenali.` } };
    });

    return NextResponse.json(result.body, { status: result.status });
  }

  // -------------------------------------------------------------------------
  // Multipart Actions:
  // - PREQUAL (default, Step 8)
  // - SUBMIT_BID (Step 47-50)
  // - SUBMIT_CLARIFICATION (Step 56a)
  // -------------------------------------------------------------------------
  const form = await request.formData();
  const action = String(form.get("action") ?? "PREQUAL");
  const packageId = String(form.get("packageId") ?? "");
  if (!packageId) {
    return NextResponse.json({ ok: false, error: "ID paket pengadaan wajib diisi." }, { status: 400 });
  }

  const snapshot = await readStore();
  const vendor = snapshot.vendors.find((v) => v.userId === session.id);
  if (!vendor || vendor.status !== "ACTIVE") {
    return NextResponse.json(
      { ok: false, error: "Akun vendor Anda belum aktif atau tidak terdaftar." },
      { status: 403 },
    );
  }

  const pkgSnap = snapshot.procurementPackages.find((p) => p.id === packageId);
  if (!pkgSnap) {
    return NextResponse.json({ ok: false, error: "Paket pengadaan tidak ditemukan." }, { status: 404 });
  }

  const maxBytes = getParamInt(snapshot, "max_upload_mb", 5) * 1024 * 1024;

  // -------------------------------------------------------------------------
  // Step 47-50: SUBMIT_BID (Penawaran Admin, Teknis, Harga + Hardcopy + Sealed Hash)
  // -------------------------------------------------------------------------
  if (action === "SUBMIT_BID") {
    if (pkgSnap.status !== "PENERIMAAN_PENAWARAN" || isBidWindowClosed(pkgSnap)) {
      return NextResponse.json(
        { ok: false, error: "Penerimaan penawaran sudah ditutup atau batas waktu telah berakhir (Step 49)." },
        { status: 400 },
      );
    }

    const inv = getCurrentCycleInvitations(pkgSnap).find((i) => i.vendorId === vendor.id);
    const isDirectMethod = pkgSnap.procurementMethodType === "LANGSUNG";
    if (!inv || (!isDirectMethod && inv.interestStatus !== "BERMINAT")) {
      return NextResponse.json(
        { ok: false, error: "Anda tidak memiliki izin mengirim penawaran (pastikan sudah diundang dan konfirmasi minat)." },
        { status: 403 },
      );
    }

    const adminEntry = form.get("adminDoc");
    const techEntry = form.get("techDoc");
    const priceEntry = form.get("priceDoc");
    const quotedPriceRaw = String(form.get("quotedPrice") ?? "").trim();
    const quotedPrice = quotedPriceRaw ? Number(quotedPriceRaw) : null;
    if (quotedPrice !== null && (!Number.isFinite(quotedPrice) || quotedPrice <= 0)) {
      return NextResponse.json(
        { ok: false, error: "Nominal harga penawaran (opsional) harus berupa angka positif." },
        { status: 400 },
      );
    }
    const hardcopySent = String(form.get("hardcopySent") ?? "false") === "true";
    const hardcopyNotes = String(form.get("hardcopyNotes") ?? "").trim().slice(0, 500) || null;

    const existingBid = getCurrentCycleBids(pkgSnap).find((b) => b.vendorId === vendor.id);
    let adminDoc: ProcurementFileRecord | null = existingBid?.adminDoc ?? null;
    let techDoc: ProcurementFileRecord | null = existingBid?.techDoc ?? null;
    let priceDoc: ProcurementFileRecord | null = existingBid?.priceDoc ?? null;

    // Step 49a: Validasi file (format & ukuran)
    try {
      if (adminEntry instanceof File && adminEntry.size > 0) {
        adminDoc = toProcurementFile(await saveUploadedFile(adminEntry, maxBytes), vendor.companyName);
      }
      if (techEntry instanceof File && techEntry.size > 0) {
        techDoc = toProcurementFile(await saveUploadedFile(techEntry, maxBytes), vendor.companyName);
      }
      if (priceEntry instanceof File && priceEntry.size > 0) {
        priceDoc = toProcurementFile(await saveUploadedFile(priceEntry, maxBytes), vendor.companyName);
      }
    } catch (err) {
      return NextResponse.json(
        {
          ok: false,
          error: `Validasi file gagal (Step 49a): ${err instanceof Error ? err.message : "Format/ukuran file tidak valid."}`,
        },
        { status: 400 },
      );
    }

    const missing: string[] = [];
    if (!adminDoc) missing.push("Dokumen Penawaran Administrasi");
    if (!techDoc) missing.push("Dokumen Penawaran Teknis");
    if (!priceDoc) missing.push("Dokumen Penawaran Harga");
    if (missing.length > 0) {
      return NextResponse.json(
        { ok: false, error: `Dokumen penawaran wajib lengkap: ${missing.join(", ")}.` },
        { status: 400 },
      );
    }

    const finalAdmin = adminDoc!;
    const finalTech = techDoc!;
    const finalPrice = priceDoc!;

    const result = await mutateStore((data) => {
      const pkg = data.procurementPackages.find((p) => p.id === packageId);
      if (!pkg) return { status: 404 as const, body: { ok: false, error: "Paket tidak ditemukan." } };

      applyDeadlineClosure(data, pkg);
      if (pkg.status !== "PENERIMAAN_PENAWARAN" || isBidWindowClosed(pkg)) {
        return {
          status: 400 as const,
          body: { ok: false, error: "Batas waktu penerimaan penawaran telah berakhir." },
        };
      }

      const now = new Date().toISOString();
      const cycle = getProcurementCycle(pkg);
      if (!Array.isArray(pkg.bids)) pkg.bids = [];

      const sealedHash = computeBidSealHash({
        packageId: pkg.id,
        vendorId: vendor.id,
        cycleNo: cycle,
        adminFileId: finalAdmin.id,
        techFileId: finalTech.id,
        priceFileId: finalPrice.id,
        submittedAt: now,
      });

      const idx = pkg.bids.findIndex((b) => b.vendorId === vendor.id && b.cycleNo === cycle);
      if (idx >= 0) {
        pkg.bids[idx] = {
          ...pkg.bids[idx],
          submittedAt: now,
          adminDoc: finalAdmin,
          techDoc: finalTech,
          priceDoc: finalPrice,
          quotedPrice: quotedPrice ?? pkg.bids[idx].quotedPrice,
          hardcopySent,
          hardcopyNotes,
          sealedHash,
        };
      } else {
        pkg.bids.push({
          id: crypto.randomUUID(),
          vendorId: vendor.id,
          vendorCode: vendor.vendorCode,
          companyName: vendor.companyName,
          email: vendor.email,
          cycleNo: cycle,
          submittedAt: now,
          adminDoc: finalAdmin,
          techDoc: finalTech,
          priceDoc: finalPrice,
          quotedPrice,
          hardcopySent,
          hardcopyNotes,
          sealedHash,
          adminStatus: "PENDING",
          adminScore: null,
          adminNotes: null,
          adminEvaluatedAt: null,
          adminEvaluatedByName: null,
          clarifications: [],
          techStatus: "PENDING",
          techNotes: null,
          techEvaluatedAt: null,
          techEvaluatedByName: null,
          priceStatus: "PENDING",
          priceNotes: null,
          priceEvaluatedAt: null,
          priceEvaluatedByName: null,
          shortlisted: false,
        });
      }

      // Pastikan status invitation otomatis BERMINAT untuk penunjukan langsung
      const invRec = getCurrentCycleInvitations(pkg).find((i) => i.vendorId === vendor.id);
      if (invRec && invRec.interestStatus === "PENDING") {
        invRec.interestStatus = "BERMINAT";
        invRec.respondedAt = now;
      }

      addProcurementHistory(
        pkg,
        vendor.companyName,
        "SUBMIT_PENAWARAN",
        `${vendor.companyName} mengunggah penawaran Admin, Teknis & Harga (terenkripsi/sealed SHA-256: ${sealedHash.slice(0, 12)}...)${hardcopySent ? " + konfirmasi kirim hardcopy amplop" : ""}.`,
        now,
      );
      notifyEprocTeam(
        data,
        `Penawaran Masuk (Terenkripsi): ${pkg.packageNo}`,
        `${vendor.companyName} telah men-submit dokumen penawaran (Admin, Teknis & Harga) pada paket ${pkg.packageNo} (${pkg.title}). Dokumen terkunci sampai jadwal pembukaan.`,
        "/procurement",
      );
      appendAuditLog(data, {
        actorUserId: session.id,
        actorUsername: session.username,
        actorRole: "VENDOR",
        ipAddress,
        module: "PROCUREMENT",
        action: "VENDOR_SUBMIT_BID",
        entityType: "PROCUREMENT_PACKAGE",
        entityId: pkg.id,
        newValues: { vendorId: vendor.id, cycle, sealedHash: sealedHash.slice(0, 16), hardcopySent },
        notes: `${vendor.companyName} submit penawaran terenkripsi untuk paket ${pkg.packageNo}.`,
      });

      return {
        status: 200 as const,
        body: {
          ok: true,
          message: `Penawaran berhasil dienkripsi & disimpan (Seal: ${sealedHash.slice(0, 12)}...). Akses dikunci sampai jadwal buka dokumen.`,
        },
      };
    });

    return NextResponse.json(result.body, { status: result.status });
  }

  // -------------------------------------------------------------------------
  // Step 56a: SUBMIT_CLARIFICATION (Klarifikasi Admin tanpa ubah substansi/harga)
  // -------------------------------------------------------------------------
  if (action === "SUBMIT_CLARIFICATION") {
    if (pkgSnap.status !== "EVALUASI_ADMIN") {
      return NextResponse.json(
        { ok: false, error: "Klarifikasi administrasi hanya berlaku pada tahap Evaluasi Administrasi." },
        { status: 400 },
      );
    }

    const responseText = String(form.get("responseText") ?? "").trim().slice(0, 2000);
    if (responseText.length < 5) {
      return NextResponse.json(
        { ok: false, error: "Tanggapan klarifikasi wajib diisi minimal 5 karakter." },
        { status: 400 },
      );
    }

    const fileEntry = form.get("responseFile");
    let responseFile: ProcurementFileRecord | null = null;
    try {
      if (fileEntry instanceof File && fileEntry.size > 0) {
        responseFile = toProcurementFile(await saveUploadedFile(fileEntry, maxBytes), vendor.companyName);
      }
    } catch (err) {
      return NextResponse.json(
        { ok: false, error: err instanceof Error ? err.message : "File klarifikasi tidak valid." },
        { status: 400 },
      );
    }

    const result = await mutateStore((data) => {
      const pkg = data.procurementPackages.find((p) => p.id === packageId);
      if (!pkg) return { status: 404 as const, body: { ok: false, error: "Paket tidak ditemukan." } };

      const bid = getCurrentCycleBids(pkg).find((b) => b.vendorId === vendor.id);
      if (!bid || bid.adminStatus !== "KLARIFIKASI") {
        return {
          status: 400 as const,
          body: { ok: false, error: "Tidak ada permintaan klarifikasi administrasi aktif untuk penawaran Anda." },
        };
      }
      const openClar = [...bid.clarifications].reverse().find((c) => !c.respondedAt);
      if (!openClar) {
        return {
          status: 400 as const,
          body: { ok: false, error: "Permintaan klarifikasi sudah ditanggapi." },
        };
      }
      if (new Date(openClar.deadline).getTime() < Date.now()) {
        return {
          status: 400 as const,
          body: { ok: false, error: "Batas waktu pengiriman klarifikasi telah berakhir." },
        };
      }

      const now = new Date().toISOString();
      openClar.responseText = responseText;
      openClar.responseFile = responseFile;
      openClar.respondedAt = now;
      // Loop kembali ke Step 54 (Tim E-Proc menilai ulang administrasi)
      bid.adminStatus = "PENDING";

      addProcurementHistory(
        pkg,
        vendor.companyName,
        "KIRIM_KLARIFIKASI_ADMIN",
        `${vendor.companyName} mengirimkan klarifikasi administrasi (tanpa mengubah substansi/harga). Menunggu penilaian ulang Tim E-Proc.`,
        now,
      );
      notifyEprocTeam(
        data,
        `Klarifikasi Administrasi Masuk: ${pkg.packageNo}`,
        `${vendor.companyName} telah mengirim tanggapan klarifikasi administrasi untuk paket ${pkg.packageNo} (${pkg.title}). Silakan periksa kembali hasil & skor admin.`,
        "/procurement",
      );
      appendAuditLog(data, {
        actorUserId: session.id,
        actorUsername: session.username,
        actorRole: "VENDOR",
        ipAddress,
        module: "PROCUREMENT",
        action: "VENDOR_SUBMIT_CLARIFICATION",
        entityType: "PROCUREMENT_PACKAGE",
        entityId: pkg.id,
        newValues: { vendorId: vendor.id, clarificationId: openClar.id },
        notes: `${vendor.companyName} mengirim klarifikasi administrasi paket ${pkg.packageNo}.`,
      });

      return {
        status: 200 as const,
        body: { ok: true, message: "Klarifikasi berhasil dikirim ke Tim E-Proc untuk penilaian ulang." },
      };
    });

    return NextResponse.json(result.body, { status: result.status });
  }

  // -------------------------------------------------------------------------
  // Default action = PREQUAL (Step 8-10)
  // -------------------------------------------------------------------------
  if (!pkgSnap.isOpen) {
    return NextResponse.json({ ok: false, error: "Paket prakualifikasi tidak ditemukan." }, { status: 404 });
  }

  if (pkgSnap.status !== "PRAKUALIFIKASI" || isUploadWindowClosed(pkgSnap)) {
    return NextResponse.json(
      { ok: false, error: "Batas waktu upload prakualifikasi telah berakhir. Submit dinonaktifkan." },
      { status: 400 },
    );
  }

  const existingParticipant = pkgSnap.participants.find(
    (p) => p.vendorId === vendor.id && p.round === pkgSnap.prequalRound,
  );
  const existingDocsByReq = new Map(
    (existingParticipant?.documents ?? []).map((d) => [d.requirementId, d]),
  );

  // Validasi kelengkapan dokumen wajib & format/ukuran (Step 9 & 9a)
  const newDocs: ProcurementSubmissionDocRecord[] = [];
  const missingMandatory: string[] = [];

  for (const req of pkgSnap.requirements) {
    const fileEntry = form.get(`doc_${req.id}`);
    if (fileEntry instanceof File && fileEntry.size > 0) {
      try {
        const meta = await saveUploadedFile(fileEntry, maxBytes);
        newDocs.push({
          requirementId: req.id,
          requirementName: req.name,
          file: toProcurementFile(meta, vendor.companyName),
        });
      } catch (err) {
        return NextResponse.json(
          {
            ok: false,
            error: `Dokumen "${req.name}": ${err instanceof Error ? err.message : "Format atau ukuran file tidak sesuai."}`,
          },
          { status: 400 },
        );
      }
    } else if (existingDocsByReq.has(req.id)) {
      newDocs.push(existingDocsByReq.get(req.id)!);
    } else if (req.isMandatory) {
      missingMandatory.push(req.name);
    }
  }

  if (missingMandatory.length > 0) {
    return NextResponse.json(
      {
        ok: false,
        error: `Dokumen wajib belum lengkap: ${missingMandatory.join(", ")}. Submit ditolak.`,
      },
      { status: 400 },
    );
  }

  const result = await mutateStore((data) => {
    const pkg = data.procurementPackages.find((p) => p.id === packageId);
    if (!pkg) return { status: 404 as const, body: { ok: false, error: "Paket tidak ditemukan." } };

    applyDeadlineClosure(data, pkg);
    if (pkg.status !== "PRAKUALIFIKASI" || isUploadWindowClosed(pkg)) {
      return {
        status: 400 as const,
        body: { ok: false, error: "Batas waktu upload prakualifikasi telah berakhir." },
      };
    }

    const now = new Date().toISOString();
    let participant = pkg.participants.find(
      (p) => p.vendorId === vendor.id && p.round === pkg.prequalRound,
    );
    if (!participant) {
      participant = {
        id: crypto.randomUUID(),
        vendorId: vendor.id,
        vendorCode: vendor.vendorCode,
        companyName: vendor.companyName,
        email: vendor.email,
        categories: [...vendor.categories],
        source: "ANNOUNCEMENT",
        round: pkg.prequalRound,
        invitedAt: now,
        submittedAt: now,
        documents: newDocs,
        result: "PENDING",
        resultNotes: null,
        autoDisqualified: false,
        evaluatedAt: null,
        evaluatedByName: null,
      };
      pkg.participants.push(participant);
    } else {
      participant.documents = newDocs;
      participant.submittedAt = now;
      if (participant.result !== "PENDING") {
        participant.result = "PENDING";
        participant.resultNotes = null;
        participant.evaluatedAt = null;
        participant.evaluatedByName = null;
      }
    }

    addProcurementHistory(
      pkg,
      vendor.companyName,
      "VENDOR_SUBMIT_PRAKUALIFIKASI",
      `${vendor.companyName} mengunggah ${newDocs.length} dokumen persyaratan prakualifikasi putaran #${pkg.prequalRound}.`,
      now,
    );

    notifyEprocTeam(
      data,
      `Dokumen Prakualifikasi Masuk: ${pkg.packageNo}`,
      `${vendor.companyName} (${vendor.vendorCode}) telah mengunggah ${newDocs.length} dokumen persyaratan prakualifikasi untuk paket ${pkg.packageNo} (${pkg.title}).`,
      `/procurement`,
    );

    appendAuditLog(data, {
      actorUserId: session.id,
      actorUsername: session.username,
      actorRole: "VENDOR",
      ipAddress,
      module: "PROCUREMENT",
      action: "VENDOR_SUBMIT_PREQUAL",
      entityType: "PROCUREMENT_PACKAGE",
      entityId: pkg.id,
      newValues: { vendorId: vendor.id, round: pkg.prequalRound, docCount: newDocs.length },
      notes: `${vendor.companyName} submit dokumen prakualifikasi paket ${pkg.packageNo}.`,
    });

    return {
      status: 200 as const,
      body: {
        ok: true,
        message: `${newDocs.length} dokumen prakualifikasi berhasil di-submit untuk paket ${pkg.packageNo}.`,
      },
    };
  });

  return NextResponse.json(result.body, { status: result.status });
}
