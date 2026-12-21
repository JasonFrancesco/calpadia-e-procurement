import { NextResponse } from "next/server";
import { getCurrentSession } from "@/lib/session";
import { readStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getCurrentSession();
  if (!session || session.accountType !== "VENDOR") {
    return NextResponse.json({ ok: false, error: "Khusus akun Vendor aktif." }, { status: 403 });
  }

  const data = await readStore();
  const vendor = data.vendors.find((v) => v.userId === session.id);
  if (!vendor) {
    return NextResponse.json({ ok: false, error: "Profil vendor tidak ditemukan." }, { status: 404 });
  }

  return NextResponse.json({ ok: true, vendor });
}
