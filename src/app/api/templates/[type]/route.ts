import { NextResponse } from "next/server";
import {
  generateBudgetTemplateBuffer,
  generateCostCenterTemplateBuffer,
} from "@/lib/excel";
import { getCurrentSession } from "@/lib/session";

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
      const csv = [
        "unit,sub_unit,sub_sub_unit",
        "IT,,",
        "IT,Infra,",
        "IT,Infra,Network",
      ].join("\r\n");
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
    const ccCode =
      new URL(request.url).searchParams.get("ccCode")?.trim().toUpperCase() || "";
    const fileSuffix = ccCode ? `-${ccCode.toLowerCase()}` : "";
    if (format === "csv") {
      const csv = "Cost Center,Anggaran,Nominal\r\n";
      return new NextResponse(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="template-data-anggaran${fileSuffix}.csv"`,
          "Cache-Control": "no-store",
        },
      });
    }

    const buf = await generateBudgetTemplateBuffer();
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="template-data-anggaran${fileSuffix}.xlsx"`,
        "Cache-Control": "no-store",
      },
    });
  }

  return NextResponse.json(
    { ok: false, error: "Tipe template tidak dikenal." },
    { status: 404 },
  );
}
