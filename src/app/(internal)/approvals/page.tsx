import type { Metadata } from "next";
import { ApprovalConsole } from "@/components/modules/approval/approval-console";
import { requirePageRoles } from "@/lib/auth-guard";

export const metadata: Metadata = {
  title: "List Approval | E-Procurement Calpadia",
};

export const dynamic = "force-dynamic";

export default async function ApprovalsPage() {
  await requirePageRoles(["SUPER_ADMIN", "FINANCE_HEAD", "APPROVER", "REQUESTOR"]);
  return <ApprovalConsole />;
}
