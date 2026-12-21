import { NextResponse } from "next/server";
import { clearSessionCookie, getCurrentSession } from "@/lib/session";
import { appendAuditLog, mutateStore } from "@/lib/store";

export async function POST(request: Request) {
  const session = await getCurrentSession();
  const ipAddress =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";

  if (session) {
    await mutateStore((data) => {
      appendAuditLog(data, {
        actorUserId: session.id,
        actorUsername: session.username,
        actorRole: session.roles.join(","),
        ipAddress,
        module: "AUTH",
        action: "LOGOUT",
        entityType: "USER",
        entityId: session.id,
        notes: "Pengguna keluar dari sesi.",
      });
    });
  }

  await clearSessionCookie();
  return NextResponse.json({ ok: true, redirectTo: "/login" });
}
