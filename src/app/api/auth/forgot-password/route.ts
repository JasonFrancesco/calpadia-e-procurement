import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { env } from "@/config/env";
import { verifyCaptchaChallenge } from "@/lib/captcha";
import {
  appendAuditLog,
  getParamInt,
  hashToken,
  mutateStore,
  queueEmailOutbox,
} from "@/lib/store";

const forgotSchema = z.object({
  identifier: z.string().trim().min(1, "Username atau email wajib diisi.").max(255),
  captchaInput: z.string().trim().min(1, "Kode captcha wajib diisi.").max(10),
  captchaToken: z.string().min(1, "Sesi captcha tidak valid."),
});

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Format permintaan tidak valid." }, { status: 400 });
  }

  const parsed = forgotSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: "Periksa kembali isian form Anda.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  const { identifier, captchaInput, captchaToken } = parsed.data;
  if (!verifyCaptchaChallenge(captchaToken, captchaInput)) {
    return NextResponse.json(
      {
        ok: false,
        code: "INVALID_CAPTCHA",
        error: "Kode captcha salah atau kadaluarsa.",
        fieldErrors: { captchaInput: ["Kode captcha tidak sesuai."] },
      },
      { status: 400 },
    );
  }

  const ipAddress =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";

  const devResetLink = await mutateStore((data) => {
    const user = data.users.find(
      (u) =>
        u.status === "ACTIVE" &&
        (u.username.toLowerCase() === identifier.toLowerCase() ||
          u.email.toLowerCase() === identifier.toLowerCase()),
    );

    if (!user) {
      return null;
    }

    const rawToken = crypto.randomBytes(24).toString("base64url");
    const validHours = getParamInt(data, "forgot_password_hours", 24);
    const expiresAt = new Date(Date.now() + validHours * 3600 * 1000).toISOString();

    data.passwordTokens.push({
      id: crypto.randomUUID(),
      userId: user.id,
      tokenHash: hashToken(rawToken),
      purpose: "FORGOT_PASSWORD",
      expiresAt,
      usedAt: null,
      createdAt: new Date().toISOString(),
    });

    const resetPath = `/reset-password?token=${encodeURIComponent(rawToken)}`;
    const fullUrl = `${env.APP_URL}${resetPath}`;

    queueEmailOutbox(data, {
      to: user.email,
      subject: "[E-Procurement Calpadia] Link Atur Ulang Password",
      bodyText: `Halo ${user.fullName}, klik tautan berikut untuk mengatur password baru (sekali pakai, berlaku ${validHours} jam): ${fullUrl}`,
      actionUrl: resetPath,
      meta: { username: user.username, purpose: "FORGOT_PASSWORD" },
    });

    appendAuditLog(data, {
      actorUserId: user.id,
      actorUsername: user.username,
      actorRole: user.roles.join(","),
      ipAddress,
      module: "AUTH",
      action: "FORGOT_PASSWORD_REQUEST",
      entityType: "USER",
      entityId: user.id,
      notes: `Link atur password dikirim ke ${user.email} (berlaku ${validHours} jam).`,
    });

    return resetPath;
  });

  // Respons netral untuk mencegah enumerasi akun (FR-01)
  return NextResponse.json({
    ok: true,
    message:
      "Jika username atau email terdaftar dan akun berstatus Aktif, tautan atur password sekali pakai telah dikirimkan ke email Anda.",
    // Hanya untuk memudahkan uji lokal ketika SMTP belum tersambung
    devPreviewNote:
      process.env.NODE_ENV !== "production" && devResetLink
        ? "Mode Dev Lokal: email juga tercatat pada Outbox Email di menu Administrasi Sistem."
        : undefined,
  });
}
