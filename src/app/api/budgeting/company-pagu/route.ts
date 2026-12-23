import { NextResponse } from "next/server";
import { z } from "zod";
import { formatIDR } from "@/lib/format";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import { appendAuditLog, mutateStore } from "@/lib/store";

const setCompanyPaguSchema = z.object({
  fiscalYear: z.coerce.number().int().min(2020).max(2100),
  totalPagu: z.coerce.number().min(0, "Total Pagu Anggaran Perusahaan tidak boleh negatif."),
});

export async function POST(request: Request) {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["FINANCE_TEAM", "SUPER_ADMIN"])) {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Khusus Tim Finance atau Super Admin." },
      { status: 403 },
    );
  }

  const parsed = setCompanyPaguSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Nominal Total Pagu Perusahaan tidak valid.",
      },
      { status: 400 },
    );
  }

  const { fiscalYear, totalPagu } = parsed.data;
  const ipAddress =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";

  const result = await mutateStore((data) => {
    const distributedPagu = data.costCenters
      .filter((c) => c.approvalStatus !== "REJECTED")
      .reduce((sum, c) => sum + Math.max(0, Number(c.paguAmount ?? 0)), 0);

    if (totalPagu > 0 && totalPagu < distributedPagu) {
      return {
        status: 400 as const,
        body: {
          ok: false,
          error: `Total Pagu Perusahaan (${formatIDR(totalPagu)}) tidak boleh lebih kecil dari total pagu yang sudah dibagikan ke Cost Center (${formatIDR(distributedPagu)}).`,
        },
      };
    }

    data.companyBudgetCeilings = data.companyBudgetCeilings ?? {};
    const prev = data.companyBudgetCeilings[String(fiscalYear)] ?? 0;
    data.companyBudgetCeilings[String(fiscalYear)] = totalPagu;

    appendAuditLog(data, {
      actorUserId: session.id,
      actorUsername: session.username,
      actorRole: session.roles.join(","),
      ipAddress,
      module: "BUDGETING",
      action: "SET_COMPANY_PAGU",
      entityType: "COMPANY_PAGU",
      entityId: String(fiscalYear),
      oldValues: { fiscalYear, totalPagu: prev },
      newValues: { fiscalYear, totalPagu },
      notes: `Menetapkan Plafon Pagu Anggaran Perusahaan tahun ${fiscalYear} sebesar ${formatIDR(totalPagu)}.`,
    });

    return {
      status: 200 as const,
      body: {
        ok: true,
        fiscalYear,
        totalPagu,
        message: `Total Pagu Anggaran Perusahaan tahun ${fiscalYear} berhasil ditetapkan sebesar ${formatIDR(totalPagu)}.`,
      },
    };
  });

  return NextResponse.json(result.body, { status: result.status });
}
