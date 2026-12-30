import { NextResponse } from "next/server";
import {
  decodeSessionToken,
  encodeSessionToken,
  getCurrentSession,
  setSessionCookie,
  TAB_SESSION_HEADER,
} from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getCurrentSession();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Sesi tidak aktif." },
      { status: 401, headers: { "Cache-Control": "no-store, private" } },
    );
  }

  return NextResponse.json(
    {
      ok: true,
      tabToken: encodeSessionToken(session),
      user: {
        id: session.id,
        username: session.username,
        fullName: session.fullName,
        roles: session.roles,
        accountType: session.accountType,
        orgUnitName: session.orgUnitName ?? null,
      },
    },
    { headers: { "Cache-Control": "no-store, private" } },
  );
}

export async function POST(request: Request) {
  let bodyToken: string | undefined;
  try {
    const body = (await request.json().catch(() => null)) as { tabToken?: string } | null;
    if (body && typeof body.tabToken === "string") {
      bodyToken = body.tabToken;
    }
  } catch {
    // Abaikan jika body kosong
  }

  const headerToken = request.headers.get(TAB_SESSION_HEADER) ?? undefined;
  const rawToken = bodyToken || headerToken;
  const user = decodeSessionToken(rawToken);
  if (!user) {
    return NextResponse.json(
      { ok: false, error: "Token sesi tab tidak valid atau sudah kadaluarsa." },
      { status: 401, headers: { "Cache-Control": "no-store, private" } },
    );
  }

  await setSessionCookie(user);
  return NextResponse.json(
    { ok: true, userId: user.id, username: user.username },
    { headers: { "Cache-Control": "no-store, private" } },
  );
}
