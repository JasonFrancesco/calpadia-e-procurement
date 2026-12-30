import crypto from "node:crypto";
import { cookies, headers } from "next/headers";
import { env } from "@/config/env";
import type { SessionUser } from "@/types/common";

export const SESSION_COOKIE_NAME = "calpadia_eproc_session";
export const TAB_SESSION_HEADER = "x-tab-session";
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 jam

interface SessionPayload {
  user: SessionUser;
  exp: number;
}

function sign(data: string): string {
  return crypto
    .createHmac("sha256", env.AUTH_SECRET)
    .update(data)
    .digest("base64url");
}

export function encodeSessionToken(user: SessionUser): string {
  const payload: SessionPayload = {
    user,
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${encoded}.${sign(encoded)}`;
}

export function decodeSessionToken(token: string | undefined): SessionUser | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expected = sign(encoded);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8"),
    ) as SessionPayload;
    if (!parsed.user || Date.now() > parsed.exp) return null;
    return parsed.user;
  } catch {
    return null;
  }
}

export async function getCurrentSession(): Promise<SessionUser | null> {
  try {
    const hdrs = await headers();
    const tabToken = hdrs.get(TAB_SESSION_HEADER);
    if (tabToken) {
      const tabUser = decodeSessionToken(tabToken);
      if (tabUser) return tabUser;
    }
  } catch {
    // Fallback ke cookie jika dipanggil di konteks tanpa request headers
  }

  const store = await cookies();
  return decodeSessionToken(store.get(SESSION_COOKIE_NAME)?.value);
}

export async function setSessionCookie(user: SessionUser): Promise<void> {
  const store = await cookies();
  const token = encodeSessionToken(user);
  store.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
}

export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  store.delete(SESSION_COOKIE_NAME);
}

export function hasAnyRole(
  user: SessionUser | null,
  allowed: SessionUser["roles"],
): boolean {
  if (!user) return false;
  return user.roles.some((r) => allowed.includes(r));
}
