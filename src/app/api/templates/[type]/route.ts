import { NextResponse } from "next/server";
import { isCostCenterUsableForBudget } from "@/lib/domain/budgeting-rules";
import {
  generateBudgetTemplateBuffer,
  generateCostCenterTemplateBuffer,
  generateRfpRfqTemplateBuffer,
} from "@/lib/excel";
import {
  generateKakDocxBuffer,
  generateRksDocxBuffer,
} from "@/lib/word-templates";
import { getCurrentSession } from "@/lib/session";
import { readStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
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

  if (type === "cost-center") {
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
      .filter((c) =>
        isCostCenterUsableForBudget(
          { costCenters: store.costCenters, costCenterBatches: store.costCenterBatches },
          c,
        ),
      )
      .sort((a, b) => a.code.localeCompare(b.code));
    const activeCostCenters = activeRows.map((c) => ({ code: c.code, name: c.name }));
    const totalCompanyPagu = activeRows.reduce(
      (sum, c) => sum + Math.max(0, Number(c.paguAmount ?? 0)),
      0,
    );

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

  if (type === "rks") {
    const buf = await generateRksDocxBuffer();
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": 'attachment; filename="template-rks.docx"',
        "Cache-Control": "no-store",
      },
    });
  }

  if (type === "kak") {
    const buf = await generateKakDocxBuffer();
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": 'attachment; filename="template-kak.docx"',
        "Cache-Control": "no-store",
      },
    });
  }

  if (type === "rfp-rfq") {
    const buf = await generateRfpRfqTemplateBuffer();
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="template-rfp-rfq.xlsx"',
        "Cache-Control": "no-store",
      },
    });
  }

  return NextResponse.json(
    { ok: false, error: "Tipe template tidak dikenal." },
    { status: 404 },
  );
}
