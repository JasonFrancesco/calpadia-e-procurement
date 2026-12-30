import crypto from "node:crypto";
import argon2 from "argon2";
import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyCaptchaChallenge } from "@/lib/captcha";
import { encodeSessionToken, setSessionCookie } from "@/lib/session";
import {
  appendAuditLog,
  getParamInt,
  hashToken,
  mutateStore,
  readStore,
} from "@/lib/store";
import type { SessionUser } from "@/types/common";

const loginRequestSchema = z.object({
  username: z.string().trim().min(1, "Username wajib diisi.").max(100),
  password: z.string().min(1, "Password wajib diisi.").max(128),
  captchaInput: z.string().trim().max(10).optional().default(""),
  captchaToken: z.string().optional().default(""),
});

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Format permintaan tidak valid." },
      { status: 400 },
    );
  }

  const parsed = loginRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: "Periksa kembali isian form login Anda.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  const { username, password, captchaInput, captchaToken } = parsed.data;

  const ipAddress =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";

  // Verifikasi awal + argon2.verify() dilakukan di luar transaksi FOR UPDATE
  // agar tidak menahan row lock database selama CPU hashing (~100ms).
  const snapshot = await readStore();
  const preUser = snapshot.users.find(
    (u) => u.username.toLowerCase() === username.toLowerCase(),
  );
  const isDemoVendorAccount =
    preUser?.username === "vendor.nusantara" ||
    preUser?.username === "vendor.prima";
  const requiresCaptcha =
    !preUser || (preUser.accountType === "VENDOR" && !isDemoVendorAccount);
  if (requiresCaptcha) {
    if (!captchaInput || !captchaToken || !verifyCaptchaChallenge(captchaToken, captchaInput)) {
      return NextResponse.json(
        {
          ok: false,
          code: "INVALID_CAPTCHA",
          error: "Kode captcha salah atau kadaluarsa. Silakan masukkan kode baru.",
          fieldErrors: { captchaInput: ["Kode captcha wajib diisi dengan benar untuk akun Vendor."] },
        },
        { status: 400 },
      );
    }
  }

  if (preUser && preUser.status === "LOCKED") {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Akun terkunci karena batas percobaan gagal login terlampaui. Hubungi Super Admin.",
      },
      { status: 423 },
    );
  }
  if (preUser && preUser.status === "INACTIVE") {
    return NextResponse.json(
      { ok: false, error: "Akun tidak aktif. Hubungi administrator sistem." },
      { status: 403 },
    );
  }

  const prePasswordMatch = preUser
    ? await argon2.verify(preUser.passwordHash, password)
    : false;

  const outcome = await mutateStore(async (data) => {
    const foundUser = data.users.find(
      (u) => u.username.toLowerCase() === username.toLowerCase(),
    );

    if (!foundUser) {
      appendAuditLog(data, {
        actorUserId: null,
        actorUsername: username,
        actorRole: "ANONYMOUS",
        ipAddress,
        module: "AUTH",
        action: "LOGIN_FAILED",
        entityType: "USER",
        entityId: null,
        notes: `Username tidak ditemukan: ${username}`,
      });
      return {
        status: 401 as const,
        body: { ok: false, error: "Username atau password salah." },
      };
    }

    if (foundUser.status === "LOCKED") {
      return {
        status: 423 as const,
        body: {
          ok: false,
          error:
            "Akun terkunci karena batas percobaan gagal login terlampaui. Hubungi Super Admin.",
        },
      };
    }

    if (foundUser.status === "INACTIVE") {
      return {
        status: 403 as const,
        body: {
          ok: false,
          error: "Akun tidak aktif. Hubungi administrator sistem.",
        },
      };
    }

    const passwordMatch =
      preUser && foundUser.passwordHash === preUser.passwordHash
        ? prePasswordMatch
        : await argon2.verify(foundUser.passwordHash, password);
    if (!passwordMatch) {
      const maxAttempts = getParamInt(data, "failed_login_limit", 5);
      foundUser.failedLoginCount += 1;
      const shouldLock = foundUser.failedLoginCount >= maxAttempts;
      if (shouldLock) {
        foundUser.status = "LOCKED";
        foundUser.lockedAt = new Date().toISOString();
      }

      appendAuditLog(data, {
        actorUserId: foundUser.id,
        actorUsername: foundUser.username,
        actorRole: foundUser.roles.join(","),
        ipAddress,
        module: "AUTH",
        action: shouldLock ? "ACCOUNT_LOCKED" : "LOGIN_FAILED",
        entityType: "USER",
        entityId: foundUser.id,
        notes: `Gagal login ke-${foundUser.failedLoginCount} dari batas ${maxAttempts}.`,
      });

      return {
        status: shouldLock ? (423 as const) : (401 as const),
        body: {
          ok: false,
          error: shouldLock
            ? "Akun dikunci karena melebihi batas percobaan gagal login. Hubungi Super Admin."
            : "Username atau password salah.",
        },
      };
    }

    // Jika akun vendor baru (Menunggu Aktivasi), arahkan wajib atur password baru (FR-02 langkah 14)
    if (foundUser.status === "PENDING_ACTIVATION") {
      const activeActivationToken = data.passwordTokens.find(
        (t) =>
          t.userId === foundUser.id &&
          t.purpose === "VENDOR_ACTIVATION" &&
          !t.usedAt &&
          new Date(t.expiresAt).getTime() > Date.now(),
      );

      if (!activeActivationToken) {
        return {
          status: 403 as const,
          body: {
            ok: false,
            error:
              "Masa berlaku kredensial sementara telah berakhir. Hubungi Tim E-Proc untuk penerbitan ulang aktivasi.",
          },
        };
      }

      const rawToken = crypto.randomBytes(24).toString("base64url");
      const tokenHash = hashToken(rawToken);
      const validHours = getParamInt(data, "forgot_password_hours", 24);
      data.passwordTokens.push({
        id: crypto.randomUUID(),
        userId: foundUser.id,
        tokenHash,
        purpose: "VENDOR_ACTIVATION",
        expiresAt: new Date(Date.now() + validHours * 3600 * 1000).toISOString(),
        usedAt: null,
        createdAt: new Date().toISOString(),
      });

      appendAuditLog(data, {
        actorUserId: foundUser.id,
        actorUsername: foundUser.username,
        actorRole: foundUser.roles.join(","),
        ipAddress,
        module: "AUTH",
        action: "VENDOR_TEMP_LOGIN",
        entityType: "USER",
        entityId: foundUser.id,
        notes: "Vendor login dengan password sementara; diarahkan ke halaman Atur Password Baru.",
      });

      return {
        status: 200 as const,
        body: {
          ok: true,
          requiresPasswordSetup: true,
          redirectTo: `/reset-password?token=${encodeURIComponent(rawToken)}`,
        },
      };
    }

    foundUser.failedLoginCount = 0;
    foundUser.lastLoginAt = new Date().toISOString();

    const orgUnit = data.organizationUnits.find((o) => o.id === foundUser.orgUnitId);
    const sessionUser: SessionUser = {
      id: foundUser.id,
      username: foundUser.username,
      fullName: foundUser.fullName,
      email: foundUser.email,
      accountType: foundUser.accountType,
      roles: foundUser.roles,
      orgUnitName: orgUnit?.name,
    };

    appendAuditLog(data, {
      actorUserId: foundUser.id,
      actorUsername: foundUser.username,
      actorRole: foundUser.roles.join(","),
      ipAddress,
      module: "AUTH",
      action: "LOGIN_SUCCESS",
      entityType: "USER",
      entityId: foundUser.id,
      notes: `Login berhasil (${foundUser.accountType}).`,
    });

    const redirectTo =
      foundUser.accountType === "VENDOR" ? "/vendor/profile" : "/dashboard";

    return {
      status: 200 as const,
      sessionUser,
      body: {
        ok: true,
        redirectTo,
        accountType: foundUser.accountType,
        tabToken: encodeSessionToken(sessionUser),
        user: {
          fullName: foundUser.fullName,
          roles: foundUser.roles,
          orgUnitName: orgUnit?.name ?? null,
        },
      },
    };
  });

  if (outcome.status === 200 && "sessionUser" in outcome && outcome.sessionUser) {
    await setSessionCookie(outcome.sessionUser);
  }

  return NextResponse.json(outcome.body, { status: outcome.status });
}
