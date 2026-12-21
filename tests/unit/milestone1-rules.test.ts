import { describe, expect, it } from "vitest";
import { passwordPolicySchema } from "@/app/api/auth/reset-password/route";
import { vendorFieldsSchema } from "@/app/api/vendor/register/route";
import { decodeSessionToken, encodeSessionToken } from "@/lib/session";

describe("Milestone 1 Business Rules (FR-01, FR-02, FR-03)", () => {
  it("menegakkan kebijakan password kuat (min 8, huruf besar, kecil, angka, simbol)", () => {
    expect(passwordPolicySchema.safeParse("Calpadia#2026").success).toBe(true);
    expect(passwordPolicySchema.safeParse("lemah123").success).toBe(false);
    expect(passwordPolicySchema.safeParse("TANPAANGKA#").success).toBe(false);
    expect(passwordPolicySchema.safeParse("TanpaSimbol1").success).toBe(false);
  });

  it("memvalidasi token sesi signed cookie dan menolak token yang dimodifikasi", () => {
    const token = encodeSessionToken({
      id: "u-1",
      username: "superadmin",
      fullName: "Super Admin Sistem",
      email: "superadmin@calpadia.local",
      accountType: "INTERNAL",
      roles: ["SUPER_ADMIN"],
    });
    const decoded = decodeSessionToken(token);
    expect(decoded?.username).toBe("superadmin");
    expect(decodeSessionToken(`${token}tampered`)).toBeNull();
  });

  it("memvalidasi format NIB 13 digit, NPWP 15/16 digit, dan tanggal akta <= hari ini", () => {
    const base = {
      companyName: "Mitra Solusi Nusantara",
      businessEntityType: "PT",
      categories: ["IT & Infrastruktur"],
      address: "Jl. Sudirman Kav. 10 Jakarta Selatan",
      city: "Jakarta Selatan",
      province: "DKI Jakarta",
      postalCode: "12190",
      phone: "0215550100",
      picName: "Penanggung Jawab",
      picTitle: "Direktur",
      picPhone: "081234567890",
      email: "pic@mitrasolusi.co.id",
      nib: "1234567890123",
      npwp: "12.345.678.9-012.345",
      deedNumber: "AHU-00123/2025",
      deedDate: "2025-01-15",
    };

    const valid = vendorFieldsSchema.safeParse(base);
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.npwp).toBe("123456789012345");
    }

    expect(
      vendorFieldsSchema.safeParse({ ...base, nib: "12345" }).success,
    ).toBe(false);
    expect(
      vendorFieldsSchema.safeParse({ ...base, deedDate: "2099-01-01" }).success,
    ).toBe(false);
  });
});
