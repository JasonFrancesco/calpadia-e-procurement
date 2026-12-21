import crypto from "node:crypto";
import { env } from "@/config/env";

const CAPTCHA_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export interface CaptchaChallenge {
  token: string;
  svg: string;
  expiresAt: number;
}

function signPayload(payload: string): string {
  return crypto
    .createHmac("sha256", env.AUTH_SECRET)
    .update(payload)
    .digest("base64url");
}

export function createCaptchaChallenge(ttlMs = 5 * 60 * 1000): CaptchaChallenge {
  const bytes = crypto.randomBytes(6);
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += CAPTCHA_CHARS[bytes[i] % CAPTCHA_CHARS.length];
  }

  const expiresAt = Date.now() + ttlMs;
  const nonce = crypto.randomBytes(8).toString("hex");
  const payload = Buffer.from(
    JSON.stringify({ code, expiresAt, nonce }),
    "utf8",
  ).toString("base64url");
  const signature = signPayload(payload);
  const token = `${payload}.${signature}`;

  const letters = code
    .split("")
    .map((ch, idx) => {
      const x = 18 + idx * 28;
      const y = 32 + ((bytes[idx] % 9) - 4);
      const rot = (bytes[idx] % 17) - 8;
      return `<text x="${x}" y="${y}" transform="rotate(${rot} ${x} ${y})" font-family="IBM Plex Mono, monospace" font-size="23" font-weight="600" fill="#1E2438">${ch}</text>`;
    })
    .join("");

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 192 48" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Kode verifikasi captcha">`,
    `<rect width="192" height="48" rx="4" fill="#F1F4F9"/>`,
    `<path d="M8 14 Q96 2 184 20" stroke="#9AA5BC" stroke-width="1.2" fill="none"/>`,
    `<path d="M12 36 Q96 44 180 28" stroke="#0D66AB" stroke-opacity="0.35" stroke-width="1.2" fill="none"/>`,
    letters,
    `</svg>`,
  ].join("");

  return { token, svg, expiresAt };
}

export function verifyCaptchaChallenge(token: string, input: string): boolean {
  if (!token || !input) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;

  const [payload, sig] = parts;
  const expectedSig = signPayload(payload);
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return false;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      code: string;
      expiresAt: number;
    };
    if (Date.now() > parsed.expiresAt) return false;
    return parsed.code.toUpperCase() === input.trim().toUpperCase();
  } catch {
    return false;
  }
}
