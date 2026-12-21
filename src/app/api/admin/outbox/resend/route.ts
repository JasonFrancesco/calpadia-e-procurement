import { NextResponse } from "next/server";
import { z } from "zod";
import { isSmtpConfigured, sendSmtpEmail } from "@/lib/mailer";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import { appendAuditLog, mutateStore, readStore } from "@/lib/store";

const resendSchema = z.object({
  id: z.string().min(1),
});

export async function POST(request: Request) {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["SUPER_ADMIN"])) {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Khusus Super Admin." },
      { status: 403 },
    );
  }

  if (!isSmtpConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "SMTP belum dikonfigurasi di .env.local (isi SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS lalu restart server).",
      },
      { status: 400 },
    );
  }

  const parsed = resendSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: "ID email outbox tidak valid." },
      { status: 400 },
    );
  }

  const store = await readStore();
  const target = store.emailOutbox.find((e) => e.id === parsed.data.id);
  if (!target) {
    return NextResponse.json(
      { ok: false, error: "Email tidak ditemukan di Outbox." },
      { status: 404 },
    );
  }

  const res = await sendSmtpEmail({
    id: target.id,
    to: target.to,
    subject: target.subject,
    bodyText: target.bodyText,
    actionUrl: target.actionUrl,
  });

  const ipAddress =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";

  await mutateStore((data) => {
    const item = data.emailOutbox.find((e) => e.id === target.id);
    if (!item) return;
    if (res.mode === "SENT_SMTP") {
      item.status = "SENT_SMTP";
      item.sentAt = new Date().toISOString();
      item.deliveryError = undefined;
      appendAuditLog(data, {
        actorUserId: session.id,
        actorUsername: session.username,
        actorRole: session.roles.join(","),
        ipAddress,
        module: "SYSTEM",
        action: "RESEND_SMTP_EMAIL",
        entityType: "EMAIL_OUTBOX",
        entityId: item.id,
        notes: `Berhasil mengirim email "${item.subject}" ke ${item.to} via SMTP.`,
      });
    } else if (res.mode === "FAILED_SMTP") {
      item.status = "FAILED_SMTP";
      item.deliveryError = res.error;
    }
  });

  if (res.mode !== "SENT_SMTP") {
    return NextResponse.json(
      { ok: false, error: `Gagal kirim SMTP: ${res.error ?? "Periksa kredensial SMTP."}` },
      { status: 502 },
    );
  }

  return NextResponse.json({
    ok: true,
    message: `Email berhasil dikirim sungguhan ke ${target.to} via SMTP.`,
  });
}
