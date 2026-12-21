import { NextResponse } from "next/server";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import { readStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getCurrentSession();
  if (!hasAnyRole(session, ["SUPER_ADMIN"])) {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Khusus Super Admin." },
      { status: 403 },
    );
  }

  const data = await readStore();
  return NextResponse.json({
    ok: true,
    organizationUnits: data.organizationUnits,
    users: data.users.map((u) => ({
      id: u.id,
      username: u.username,
      email: u.email,
      fullName: u.fullName,
      accountType: u.accountType,
      roles: u.roles,
      orgUnitId: u.orgUnitId,
      jobLevel: u.jobLevel,
      status: u.status,
      failedLoginCount: u.failedLoginCount,
      lockedAt: u.lockedAt,
      lastLoginAt: u.lastLoginAt,
      createdAt: u.createdAt,
    })),
    approvalMatrixRules: data.approvalMatrixRules,
    systemParameters: data.systemParameters,
    auditLogs: data.auditLogs.slice(0, 200),
    emailOutbox: data.emailOutbox.slice(0, 50),
  });
}
