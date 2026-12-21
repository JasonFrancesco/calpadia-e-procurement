import argon2 from "argon2";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  appendAuditLog,
  hashToken,
  mutateStore,
  readStore,
} from "@/lib/store";

export const passwordPolicySchema = z
  .string()
  .min(8, "Password minimal 8 karakter.")
  .max(128, "Password maksimal 128 karakter.")
  .regex(/[A-Z]/, "Password wajib mengandung minimal 1 huruf besar.")
  .regex(/[a-z]/, "Password wajib mengandung minimal 1 huruf kecil.")
  .regex(/[0-9]/, "Password wajib mengandung minimal 1 angka.")
  .regex(/[^A-Za-z0-9]/, "Password wajib mengandung minimal 1 simbol.");

const resetSchema = z
  .object({
    token: z.string().min(10, "Token tidak valid."),
    newPassword: passwordPolicySchema,
    confirmPassword: z.string().min(1, "Konfirmasi password wajib diisi."),
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    path: ["confirmPassword"],
    message: "Konfirmasi password tidak sama dengan password baru.",
  });

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const rawToken = searchParams.get("token") ?? "";
  if (!rawToken) {
    return NextResponse.json(
      { ok: false, error: "Link atur password tidak valid atau tidak lengkap." },
      { status: 400 },
    );
  }

  const data = await readStore();
  const tokenHash = hashToken(rawToken);
  const tokenRec = data.passwordTokens.find((t) => t.tokenHash === tokenHash);

  if (
    !tokenRec ||
    tokenRec.usedAt !== null ||
    new Date(tokenRec.expiresAt).getTime() <= Date.now()
  ) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Link atur password sudah tidak berlaku atau pernah digunakan. Silakan gunakan menu Lupa Password kembali.",
      },
      { status: 410 },
    );
  }

  const user = data.users.find((u) => u.id === tokenRec.userId);
  if (!user) {
    return NextResponse.json(
      { ok: false, error: "Akun terkait link ini tidak ditemukan." },
      { status: 404 },
    );
  }

  return NextResponse.json({
    ok: true,
    purpose: tokenRec.purpose,
    username: user.username,
    email: user.email,
    fullName: user.fullName,
  });
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Format permintaan tidak valid." }, { status: 400 });
  }

  const parsed = resetSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: "Ketentuan password belum sesuai.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  const { token, newPassword } = parsed.data;
  const ipAddress =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";

  const result = await mutateStore(async (data) => {
    const tokenHash = hashToken(token);
    const tokenRec = data.passwordTokens.find((t) => t.tokenHash === tokenHash);
    if (
      !tokenRec ||
      tokenRec.usedAt !== null ||
      new Date(tokenRec.expiresAt).getTime() <= Date.now()
    ) {
      return {
        status: 410 as const,
        body: {
          ok: false,
          error:
            "Link atur password sudah kadaluarsa atau sudah digunakan. Silakan minta link baru.",
        },
      };
    }

    const user = data.users.find((u) => u.id === tokenRec.userId);
    if (!user) {
      return {
        status: 404 as const,
        body: { ok: false, error: "Akun pengguna tidak ditemukan." },
      };
    }

    const newHash = await argon2.hash(newPassword, { type: argon2.argon2id });
    const now = new Date().toISOString();

    user.passwordHash = newHash;
    user.failedLoginCount = 0;
    user.lockedAt = null;
    if (user.status === "PENDING_ACTIVATION") {
      user.status = "ACTIVE";
    }

    // Nonaktifkan seluruh token aktivasi/reset milik user ini agar sekali pakai
    for (const t of data.passwordTokens) {
      if (t.userId === user.id && !t.usedAt) {
        t.usedAt = now;
      }
    }

    appendAuditLog(data, {
      actorUserId: user.id,
      actorUsername: user.username,
      actorRole: user.roles.join(","),
      ipAddress,
      module: "AUTH",
      action:
        tokenRec.purpose === "VENDOR_ACTIVATION"
          ? "VENDOR_ACCOUNT_ACTIVATED"
          : "PASSWORD_RESET_COMPLETED",
      entityType: "USER",
      entityId: user.id,
      notes: "Password baru tersimpan dan link dinonaktifkan.",
    });

    return {
      status: 200 as const,
      body: {
        ok: true,
        message: "Password baru berhasil disimpan. Silakan masuk menggunakan password baru Anda.",
      },
    };
  });

  return NextResponse.json(result.body, { status: result.status });
}
