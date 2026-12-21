import nodemailer from "nodemailer";

export interface OutboundEmailPayload {
  id: string;
  to: string;
  subject: string;
  bodyText: string;
  actionUrl?: string;
}

export interface SmtpSendResult {
  mode: "SENT_SMTP" | "LOCAL_ONLY" | "FAILED_SMTP";
  messageId?: string;
  error?: string;
}

export function isSmtpConfigured(): boolean {
  const host = (process.env.SMTP_HOST ?? "").trim();
  const user = (process.env.SMTP_USER ?? "").trim();
  const pass = (process.env.SMTP_PASS ?? "").trim();
  return Boolean(host && host !== "localhost" && user && pass);
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildHtmlEmail(payload: OutboundEmailPayload): string {
  const appUrl = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
  const fullActionUrl = payload.actionUrl
    ? payload.actionUrl.startsWith("http")
      ? payload.actionUrl
      : `${appUrl}${payload.actionUrl}`
    : null;

  const paragraphs = payload.bodyText
    .split("\n")
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return `<div style="height:10px;"></div>`;
      return `<p style="margin:0 0 8px 0;color:#1E2438;font-size:14px;line-height:1.6;">${escapeHtml(trimmed)}</p>`;
    })
    .join("");

  const actionButton = fullActionUrl
    ? `<div style="margin:24px 0 8px 0;">
         <a href="${escapeHtml(fullActionUrl)}" style="display:inline-block;background-color:#0D66AB;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:14px;padding:11px 20px;border-radius:6px;">
           Buka Tautan di Portal E-Procurement
         </a>
       </div>
       <p style="margin:8px 0 0 0;color:#5D6882;font-size:12px;word-break:break-all;">
         Jika tombol tidak berfungsi, salin tautan berikut: ${escapeHtml(fullActionUrl)}
       </p>`
    : "";

  return `<!doctype html>
<html lang="id">
  <body style="margin:0;padding:24px;background-color:#F1F4F9;font-family:'IBM Plex Sans',Arial,sans-serif;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;background-color:#FFFFFF;border:1px solid #DCE2EE;border-radius:10px;overflow:hidden;">
      <tr>
        <td style="background-color:#131B2E;padding:18px 24px;border-bottom:3px solid #0D66AB;">
          <span style="color:#FFFFFF;font-size:16px;font-weight:700;letter-spacing:0.3px;">CALPADIA</span>
          <span style="color:#8FA0BE;font-size:13px;margin-left:10px;">E-Procurement Portal</span>
        </td>
      </tr>
      <tr>
        <td style="padding:24px;">
          <h1 style="margin:0 0 16px 0;color:#141B2D;font-size:18px;line-height:1.35;">${escapeHtml(payload.subject)}</h1>
          ${paragraphs}
          ${actionButton}
        </td>
      </tr>
      <tr>
        <td style="background-color:#F6F8FC;padding:14px 24px;border-top:1px solid #DCE2EE;color:#5D6882;font-size:11px;">
          Email ini dikirim otomatis oleh sistem E-Procurement Calpadia Sistem Integrasi. Mohon tidak membalas langsung ke alamat ini.
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export async function sendSmtpEmail(
  payload: OutboundEmailPayload,
): Promise<SmtpSendResult> {
  if (!isSmtpConfigured()) {
    return { mode: "LOCAL_ONLY" };
  }

  const host = (process.env.SMTP_HOST ?? "").trim();
  const port = Number(process.env.SMTP_PORT ?? "587") || 587;
  const secure = process.env.SMTP_SECURE === "true" || port === 465;
  const user = (process.env.SMTP_USER ?? "").trim();
  const pass = (process.env.SMTP_PASS ?? "").trim();
  const from =
    (process.env.SMTP_FROM ?? "").trim() ||
    `E-Procurement Calpadia <${user}>`;

  try {
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass },
    });

    const info = await transporter.sendMail({
      from,
      to: payload.to,
      subject: payload.subject,
      text: payload.bodyText,
      html: buildHtmlEmail(payload),
    });

    return {
      mode: "SENT_SMTP",
      messageId: info.messageId,
    };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Gagal mengirim email melalui server SMTP.";
    return {
      mode: "FAILED_SMTP",
      error: message,
    };
  }
}
