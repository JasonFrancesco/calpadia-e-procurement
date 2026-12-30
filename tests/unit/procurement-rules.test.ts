import { describe, expect, it } from "vitest";
import {
  buildCombinedEvaluationMatrix,
  validateWeightComposition,
} from "@/lib/domain/procurement-shared";
import {
  generateKakDocxBuffer,
  generateRksDocxBuffer,
} from "@/lib/word-templates";
import {
  applyDeadlineClosure,
  buildEvaluationMatrix,
  computeBidSealHash,
  getProcurementSection,
  getQualifiedShortlistCandidates,
  isMatrixConsistent,
  isVendorSelectionDone,
  validateFormulation,
} from "@/lib/domain/procurement";
import type {
  EprocStoreData,
  ProcurementBidRecord,
  ProcurementFormulationRecord,
  ProcurementPackageRecord,
} from "@/lib/store";

describe("Procurement domain rules (Bagian A-F)", () => {
  it("validates admin & technical scoring formulation weights summing to 100% each", () => {
    const validAdmin: ProcurementFormulationRecord = {
      scaleMin: 0,
      scaleMax: 100,
      criteria: [
        { id: "a1", name: "Legalitas", description: "", weight: 60, subCriteria: [] },
        { id: "a2", name: "Format Penawaran", description: "", weight: 40, subCriteria: [] },
      ],
    };
    const validTech: ProcurementFormulationRecord = {
      scaleMin: 0,
      scaleMax: 100,
      criteria: [
        {
          id: "c1",
          name: "Spesifikasi Teknis",
          description: "Kesesuaian KAK",
          weight: 60,
          subCriteria: [
            { id: "s1", name: "Hardware", weight: 70 },
            { id: "s2", name: "Software", weight: 30 },
          ],
        },
        {
          id: "c2",
          name: "Pengalaman",
          description: "Proyek sejenis",
          weight: 40,
          subCriteria: [],
        },
      ],
    };

    expect(validateFormulation(validAdmin, "administrasi")).toEqual([]);
    expect(validateFormulation(validTech, "teknis")).toEqual([]);

    const matrix = buildEvaluationMatrix(validTech);
    expect(matrix).toHaveLength(3);
    expect(matrix[0].effectiveWeight).toBe(42);
    expect(matrix[0].scaleMin).toBe(0);
    expect(matrix[0].scaleMax).toBe(100);
    expect(matrix[1].effectiveWeight).toBe(18);
    expect(matrix[2].effectiveWeight).toBe(40);
    expect(isMatrixConsistent(matrix, validTech)).toBe(true);

    const tampered = matrix.map((r, i) => (i === 0 ? { ...r, effectiveWeight: 50 } : r));
    expect(isMatrixConsistent(tampered, validTech)).toBe(false);
  });

  it("rejects formulation when total weight != 100% or scale invalid", () => {
    const invalid: ProcurementFormulationRecord = {
      scaleMin: 5,
      scaleMax: 5,
      criteria: [
        {
          id: "c1",
          name: "Teknis",
          description: "",
          weight: 80,
          subCriteria: [{ id: "s1", name: "Sub 1", weight: 50 }],
        },
      ],
    };
    const errors = validateFormulation(invalid, "teknis");
    expect(errors.length).toBeGreaterThanOrEqual(3);
  });

  it("maps procurement statuses across sections A, B, C, D, E, F, and DONE", () => {
    expect(getProcurementSection("SELEKSI_VENDOR")).toBe("A");
    expect(getProcurementSection("PRAKUALIFIKASI")).toBe("A");
    expect(getProcurementSection("PRAKUALIFIKASI_ULANG")).toBe("A");
    expect(getProcurementSection("PENYUSUNAN_DOKUMEN")).toBe("B");
    expect(getProcurementSection("MENUNGGU_APPROVAL_FORMULASI")).toBe("B");
    expect(getProcurementSection("REVISI_FORMULASI")).toBe("B");
    expect(getProcurementSection("FINALISASI_DOKUMEN")).toBe("C");
    expect(getProcurementSection("MENUNGGU_APPROVAL_USER")).toBe("C");
    expect(getProcurementSection("REVISI_DOKUMEN")).toBe("C");
    expect(getProcurementSection("MENUNGGU_REVIEW_KELENGKAPAN")).toBe("C");
    expect(getProcurementSection("SIAP_UNDANG_VENDOR")).toBe("D");
    expect(getProcurementSection("UNDANGAN_TERKIRIM")).toBe("D");
    expect(getProcurementSection("MENUNGGU_APPROVAL_ADDENDUM")).toBe("D");
    expect(getProcurementSection("REVISI_ADDENDUM")).toBe("D");
    expect(getProcurementSection("PENERIMAAN_PENAWARAN")).toBe("E");
    expect(getProcurementSection("PENAWARAN_DITUTUP")).toBe("E");
    expect(getProcurementSection("EVALUASI_ADMIN")).toBe("F");
    expect(getProcurementSection("EVALUASI_TEKNIS")).toBe("F");
    expect(getProcurementSection("EVALUASI_HARGA")).toBe("F");
    expect(getProcurementSection("REVISI_DOKUMEN_PERSIAPAN")).toBe("F");
    expect(getProcurementSection("SHORTLIST_DITETAPKAN")).toBe("DONE");

    expect(isVendorSelectionDone({ status: "PRAKUALIFIKASI" } as ProcurementPackageRecord)).toBe(false);
    expect(isVendorSelectionDone({ status: "PENYUSUNAN_DOKUMEN" } as ProcurementPackageRecord)).toBe(true);
  });

  it("auto-closes interest deadline (Step 42a), bid deadline (Step 51), computes SHA-256 seal, and filters qualified shortlist candidates", () => {
    const past = "2026-01-01T00:00:00.000Z";
    const dummyStore = {
      users: [],
      emailOutbox: [],
      inAppNotifications: [],
    } as unknown as EprocStoreData;

    const pkgInterest = {
      id: "pkg-1",
      packageNo: "PKT-2026-0001",
      title: "Pengadaan Server",
      status: "UNDANGAN_TERKIRIM",
      procurementCycle: 1,
      invitationSchedule: {
        interestDeadline: past,
        qaStartAt: null,
        qaEndAt: null,
        onsiteAanwijzingAt: null,
        onsiteLocation: null,
        bidDeadline: "2027-01-01T00:00:00.000Z",
        adminOpenAt: "2027-01-02T00:00:00.000Z",
        techOpenAt: "2027-01-03T00:00:00.000Z",
        priceOpenAt: "2027-01-04T00:00:00.000Z",
      },
      invitedVendors: [
        {
          id: "inv-1",
          vendorId: "v-1",
          vendorCode: "VND-001",
          companyName: "PT Satu",
          email: "satu@example.com",
          cycleNo: 1,
          invitedAt: past,
          interestStatus: "PENDING",
          respondedAt: null,
          declineReason: null,
        },
      ],
      participants: [],
      history: [],
    } as unknown as ProcurementPackageRecord;

    expect(applyDeadlineClosure(dummyStore, pkgInterest, new Date("2026-12-30T00:00:00.000Z"))).toBe(true);
    expect(pkgInterest.invitedVendors?.[0].interestStatus).toBe("TIDAK_BERPARTISIPASI");

    // Step 51 bid deadline auto-closure
    const pkgBid = {
      ...pkgInterest,
      status: "PENERIMAAN_PENAWARAN",
      bidClosedAt: null,
      invitationSchedule: {
        ...pkgInterest.invitationSchedule!,
        bidDeadline: past,
      },
      bids: [
        {
          id: "b1",
          vendorId: "v-1",
          cycleNo: 1,
          adminStatus: "LOLOS",
          techStatus: "LENGKAP",
          priceStatus: "LENGKAP",
        } as ProcurementBidRecord,
        {
          id: "b2",
          vendorId: "v-2",
          cycleNo: 1,
          adminStatus: "LOLOS",
          techStatus: "GUGUR",
          priceStatus: "PENDING",
        } as ProcurementBidRecord,
      ],
    } as unknown as ProcurementPackageRecord;

    expect(applyDeadlineClosure(dummyStore, pkgBid, new Date("2026-12-30T00:00:00.000Z"))).toBe(true);
    expect(pkgBid.status).toBe("PENAWARAN_DITUTUP");
    expect(pkgBid.bidClosedAt).toBeTruthy();

    const qualified = getQualifiedShortlistCandidates(pkgBid);
    expect(qualified).toHaveLength(1);
    expect(qualified[0].id).toBe("b1");

    const seal = computeBidSealHash({
      packageId: "pkg-1",
      vendorId: "v-1",
      cycleNo: 1,
      adminFileId: "f1",
      techFileId: "f2",
      priceFileId: "f3",
      submittedAt: past,
    });
    expect(seal).toHaveLength(64);
  });

  it("menghasilkan template Word (.docx) valid untuk RKS dan KAK", async () => {
    const rksBuf = await generateRksDocxBuffer();
    const kakBuf = await generateKakDocxBuffer();
    // Signature ZIP/OOXML (PK)
    expect(rksBuf[0]).toBe(0x50);
    expect(rksBuf[1]).toBe(0x4b);
    expect(rksBuf.length).toBeGreaterThan(5000);

    expect(kakBuf[0]).toBe(0x50);
    expect(kakBuf[1]).toBe(0x4b);
    expect(kakBuf.length).toBeGreaterThan(5000);
  });

  it("memvalidasi komposisi bobot Admin/Teknis/Harga (total 100%) dan membentuk Matriks Evaluasi Gabungan", () => {
    expect(validateWeightComposition({ adminWeight: 20, techWeight: 50, priceWeight: 30 })).toEqual([]);
    expect(validateWeightComposition({ adminWeight: 0, techWeight: 70, priceWeight: 30 })).toEqual([]);
    expect(validateWeightComposition({ adminWeight: 20, techWeight: 50, priceWeight: 20 }).length).toBeGreaterThan(0);

    const adminM = buildEvaluationMatrix({
      scaleMin: 0,
      scaleMax: 100,
      criteria: [
        { id: "a1", name: "Legalitas", description: "", weight: 60, subCriteria: [] },
        { id: "a2", name: "Pengalaman", description: "", weight: 40, subCriteria: [] },
      ],
    });
    const techM = buildEvaluationMatrix({
      scaleMin: 0,
      scaleMax: 100,
      criteria: [
        { id: "t1", name: "Spesifikasi", description: "", weight: 70, subCriteria: [] },
        { id: "t2", name: "Jadwal", description: "", weight: 30, subCriteria: [] },
      ],
    });

    const combined = buildCombinedEvaluationMatrix({
      weightComposition: { adminWeight: 20, techWeight: 50, priceWeight: 30 },
      adminMatrix: adminM,
      techMatrix: techM,
    });
    expect(combined).toHaveLength(5);
    expect(combined.find((r) => r.category === "HARGA")?.effectiveWeight).toBe(30);
    expect(combined.find((r) => r.criterionName === "Legalitas")?.effectiveWeight).toBe(12);
    expect(combined.find((r) => r.criterionName === "Spesifikasi")?.effectiveWeight).toBe(35);
    const total = Math.round(combined.reduce((s, r) => s + r.effectiveWeight, 0) * 100) / 100;
    expect(total).toBe(100);
  });

  it("memvalidasi rentang skala skor 0-100 dan skala minimum harus lebih kecil dari skala maksimum", () => {
    const baseCriteria = [{ id: "k1", name: "Kriteria 1", description: "", weight: 100, subCriteria: [] }];
    expect(validateFormulation({ scaleMin: 0, scaleMax: 100, criteria: baseCriteria }, "administrasi")).toEqual([]);
    expect(validateFormulation({ scaleMin: 10, scaleMax: 80, criteria: baseCriteria }, "teknis")).toEqual([]);
    expect(validateFormulation({ scaleMin: -1, scaleMax: 100, criteria: baseCriteria }, "administrasi").length).toBeGreaterThan(0);
    expect(validateFormulation({ scaleMin: 0, scaleMax: 105, criteria: baseCriteria }, "teknis").length).toBeGreaterThan(0);
    expect(validateFormulation({ scaleMin: 50, scaleMax: 50, criteria: baseCriteria }, "administrasi").length).toBeGreaterThan(0);
    expect(validateFormulation({ scaleMin: 80, scaleMax: 40, criteria: baseCriteria }, "teknis").length).toBeGreaterThan(0);
  });
});
