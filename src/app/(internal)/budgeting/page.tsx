import type { Metadata } from "next";
import { BudgetingConsole } from "@/components/modules/budgeting/budgeting-console";
import { requirePageRoles } from "@/lib/auth-guard";

export const metadata: Metadata = {
  title: "Repository Budgeting | E-Procurement Calpadia",
};

export const dynamic = "force-dynamic";

export default async function BudgetingPage() {
  const session = await requirePageRoles(["SUPER_ADMIN", "FINANCE_TEAM", "FINANCE_HEAD", "REQUESTOR"]);
  return <BudgetingConsole key={session.id} />;
}
