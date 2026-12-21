import { NextResponse } from "next/server";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import { readStore } from "@/lib/store";

export const dynamic = "force-dynamic";

function csvCell(value: string): string {
  const escaped = value.replace(/"/g, '""');
  return `"${escaped}"`;
}

export async function GET() {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["SUPER_ADMIN"])) {
    return NextResponse.json({ ok: false, error: "Akses ditolak." }, { status: 403 });
  }

  const data = await readStore();
  const header = [
    "Timestamp (ISO-8601)",
    "Username",
    "Role",
    "IP Address",
    "Modul",
    "Aksi",
    "Tipe Entitas",
    "Catatan",
  ].join(",");

  const rows = data.auditLogs.map((log) =>
    [
      csvCell(log.eventTimestamp),
      csvCell(log.actorUsername),
      csvCell(log.actorRole),
      csvCell(log.ipAddress),
      csvCell(log.module),
      csvCell(log.action),
      csvCell(log.entityType),
      csvCell(log.notes),
    ].join(","),
  );

  // UTF-8 BOM agar dibuka rapi di Microsoft Excel Windows
  const csv = "\uFEFF" + [header, ...rows].join("\r\n");

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="audit-trail-calpadia-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
