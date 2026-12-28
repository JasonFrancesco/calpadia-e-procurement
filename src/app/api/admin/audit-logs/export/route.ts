import ExcelJS from "exceljs";
import { NextResponse } from "next/server";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import { readStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["SUPER_ADMIN"])) {
    return NextResponse.json({ ok: false, error: "Akses ditolak." }, { status: 403 });
  }

  const data = await readStore();
  const wb = new ExcelJS.Workbook();
  wb.creator = "Calpadia E-Procurement";
  wb.created = new Date();

  const ws = wb.addWorksheet("Audit_Trail");
  ws.columns = [
    { header: "Timestamp (ISO-8601)", key: "eventTimestamp", width: 26 },
    { header: "Username", key: "actorUsername", width: 20 },
    { header: "Role", key: "actorRole", width: 18 },
    { header: "IP Address", key: "ipAddress", width: 16 },
    { header: "Modul", key: "module", width: 18 },
    { header: "Aksi", key: "action", width: 26 },
    { header: "Tipe Entitas", key: "entityType", width: 22 },
    { header: "Catatan", key: "notes", width: 54 },
  ];

  const headerRow = ws.getRow(1);
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A8A" } };
  });

  for (const log of data.auditLogs) {
    ws.addRow({
      eventTimestamp: log.eventTimestamp,
      actorUsername: log.actorUsername,
      actorRole: log.actorRole,
      ipAddress: log.ipAddress,
      module: log.module,
      action: log.action,
      entityType: log.entityType,
      notes: log.notes,
    });
  }

  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  return new NextResponse(new Uint8Array(buf), {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="audit-trail-calpadia-${new Date().toISOString().slice(0, 10)}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
