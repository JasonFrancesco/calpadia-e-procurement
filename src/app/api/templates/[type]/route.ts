import { NextResponse } from "next/server";
import {
  generateBudgetTemplateBuffer,
  generateBudgetTemplateCsv,
  generateCostCenterTemplateBuffer,
} from "@/lib/excel";
import { getCurrentSession } from "@/lib/session";
import { readStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ type: string }> },
) {
  const session = await getCurrentSession();
  if (!session || session.accountType !== "INTERNAL") {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Khusus pengguna internal." },
      { status: 403 },
    );
  }

  const { type } = await context.params;
  const format = new URL(request.url).searchParams.get("format")?.toLowerCase() ?? "xlsx";

  if (type === "cost-center") {
    if (format === "csv") {
      const csv = "Unit,Sub Unit,Sub Sub Unit,Pagu\r\n";
      return new NextResponse(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="template-cost-center.csv"',
          "Cache-Control": "no-store",
        },
      });
    }

    const buf = await generateCostCenterTemplateBuffer();
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="template-cost-center.xlsx"',
        "Cache-Control": "no-store",
      },
    });
  }

  if (type === "budget") {
    const store = await readStore();
    const activeRows = store.costCenters
      .filter((c) => c.approvalStatus === "ACTIVE" && c.isActive)
      .sort((a, b) => a.code.localeCompare(b.code));
    const activeCostCenters = activeRows.map((c) => ({ code: c.code, name: c.name }));
    const totalCompanyPagu = activeRows.reduce(
      (sum, c) => sum + Math.max(0, Number(c.paguAmount ?? 0)),
      0,
    );

    if (format === "csv") {
      const csv = generateBudgetTemplateCsv(activeCostCenters);
      return new NextResponse(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="template-data-anggaran.csv"',
          "Cache-Control": "no-store",
        },
      });
    }

    const buf = await generateBudgetTemplateBuffer(activeCostCenters, totalCompanyPagu);
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="template-data-anggaran.xlsx"',
        "Cache-Control": "no-store",
      },
    });
  }

  return NextResponse.json(
    { ok: false, error: "Tipe template tidak dikenal." },
    { status: 404 },
  );
}
