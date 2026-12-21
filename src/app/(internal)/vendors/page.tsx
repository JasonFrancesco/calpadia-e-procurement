import type { Metadata } from "next";
import { VendorManagementConsole } from "@/components/modules/vendor/vendor-management-console";
import { requirePageRoles } from "@/lib/auth-guard";

export const metadata: Metadata = {
  title: "Vendor Management | E-Procurement Calpadia",
};

export const dynamic = "force-dynamic";

export default async function VendorsPage() {
  await requirePageRoles(["SUPER_ADMIN", "EPROC_TEAM"]);
  return <VendorManagementConsole />;
}
