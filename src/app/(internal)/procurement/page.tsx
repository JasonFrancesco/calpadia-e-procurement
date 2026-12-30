import type { Metadata } from "next";
import { ProcurementConsole } from "@/components/modules/procurement/procurement-console";
import { requirePageRoles } from "@/lib/auth-guard";

export const metadata: Metadata = {
  title: "Modul Pengadaan | E-Procurement Calpadia",
};

export const dynamic = "force-dynamic";

export default async function ProcurementPage() {
  await requirePageRoles(["SUPER_ADMIN", "EPROC_TEAM", "PROCUREMENT_OFFICER", "REQUESTOR", "APPROVER"]);
  return <ProcurementConsole />;
}
