import { NextResponse } from "next/server";
import { z } from "zod";
import {
  ensurePersistenceTables,
  getPgPool,
  isPostgresPersistenceEnabled,
} from "@/lib/pg-client";
import { getCurrentSession } from "@/lib/session";
import { mutateStore, readStore, type InAppNotificationRecord } from "@/lib/store";

export const dynamic = "force-dynamic";

function isRecipient(
  notif: InAppNotificationRecord,
  userId: string,
  userEmail: string,
): boolean {
  if (notif.recipientUserId && notif.recipientUserId === userId) return true;
  return notif.recipientEmail.trim().toLowerCase() === userEmail.trim().toLowerCase();
}

export async function GET() {
  const session = await getCurrentSession();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Sesi tidak aktif. Silakan login kembali." },
      { status: 401 },
    );
  }

  let notifications: InAppNotificationRecord[] = [];
  if (isPostgresPersistenceEnabled()) {
    await ensurePersistenceTables();
    const pool = getPgPool();
    const res = await pool.query<{ items: InAppNotificationRecord[] | null }>(
      `SELECT data->'inAppNotifications' AS items FROM eproc_app_state WHERE id = 'primary' LIMIT 1`,
    );
    if (res.rows.length > 0 && Array.isArray(res.rows[0].items)) {
      notifications = res.rows[0].items;
    } else {
      const data = await readStore();
      notifications = data.inAppNotifications ?? [];
    }
  } else {
    const data = await readStore();
    notifications = data.inAppNotifications ?? [];
  }

  const mine = notifications.filter((n) =>
    isRecipient(n, session.id, session.email),
  );
  const unreadCount = mine.filter((n) => !n.isRead).length;

  return NextResponse.json({
    ok: true,
    unreadCount,
    items: mine.slice(0, 50),
  });
}

const patchNotificationSchema = z.union([
  z.object({ markAll: z.literal(true) }),
  z.object({ id: z.string().trim().min(1) }),
]);

export async function PATCH(request: Request) {
  const session = await getCurrentSession();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Sesi tidak aktif. Silakan login kembali." },
      { status: 401 },
    );
  }

  const parsed = patchNotificationSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: "Permintaan pembaruan notifikasi tidak valid." },
      { status: 400 },
    );
  }

  const payload = parsed.data;
  const now = new Date().toISOString();
  const unreadCount = await mutateStore((data) => {
    const list = data.inAppNotifications ?? [];
    if ("markAll" in payload) {
      for (const n of list) {
        if (!n.isRead && isRecipient(n, session.id, session.email)) {
          n.isRead = true;
          n.readAt = now;
        }
      }
    } else {
      const targetId = payload.id;
      const target = list.find(
        (n) => n.id === targetId && isRecipient(n, session.id, session.email),
      );
      if (target && !target.isRead) {
        target.isRead = true;
        target.readAt = now;
      }
    }
    return list.filter((n) => !n.isRead && isRecipient(n, session.id, session.email)).length;
  });

  return NextResponse.json({ ok: true, unreadCount });
}
