import type { Metadata } from "next";
import { HpsConsole } from "@/components/modules/hps/hps-console";
import { requirePageRoles } from "@/lib/auth-guard";

export const metadata: Metadata = {
  title: "Repository HPS | E-Procurement Calpadia",
};

export const dynamic = "force-dynamic";

export default async function HpsPage() {
  await requirePageRoles(["SUPER_ADMIN", "EPROC_TEAM", "HPS_QS", "APPROVER", "REQUESTOR"]);
  return <HpsConsole />;
}
