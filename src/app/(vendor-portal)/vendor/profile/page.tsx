import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { VendorPortalWorkspace } from "@/components/modules/vendor/vendor-portal-workspace";
import { getCurrentSession } from "@/lib/session";
import { readStore } from "@/lib/store";

export const metadata: Metadata = {
  title: "Portal Penyedia | E-Procurement Calpadia",
};

export const dynamic = "force-dynamic";

export default async function VendorProfilePage() {
  const session = await getCurrentSession();
  if (!session) {
    redirect("/login");
  }

  let vendor = null;
  if (session.accountType === "VENDOR") {
    const data = await readStore();
    vendor = data.vendors.find((v) => v.userId === session.id) ?? null;
  }

  return <VendorPortalWorkspace initialVendor={vendor} />;
}
