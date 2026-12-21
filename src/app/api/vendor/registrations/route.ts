import { NextResponse } from "next/server";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import { readStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["SUPER_ADMIN", "EPROC_TEAM"])) {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Khusus Tim E-Proc atau Super Admin." },
      { status: 403 },
    );
  }

  const data = await readStore();
  return NextResponse.json({
    ok: true,
    userRoles: session.roles,
    registrations: data.vendorRegistrations,
    vendors: data.vendors,
  });
}
