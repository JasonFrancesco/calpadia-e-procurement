import type { Metadata } from "next";
import { PrConsole } from "@/components/modules/pr/pr-console";
import { requirePageRoles } from "@/lib/auth-guard";

export const metadata: Metadata = {
  title: "Purchase Requisition | E-Procurement Calpadia",
};

export const dynamic = "force-dynamic";

export default async function PurchaseRequisitionPage() {
  await requirePageRoles(["SUPER_ADMIN", "REQUESTOR", "APPROVER", "EPROC_TEAM"]);
  return <PrConsole />;
}
