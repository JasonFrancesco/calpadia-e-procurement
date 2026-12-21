import { redirect } from "next/navigation";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import type { UserRoleCode } from "@/types/common";

export async function requirePageRoles(allowedRoles: UserRoleCode[]) {
  const session = await getCurrentSession();
  if (!session) {
    redirect("/login");
  }
  if (session.accountType === "VENDOR") {
    redirect("/vendor/profile");
  }
  if (!hasAnyRole(session, allowedRoles)) {
    redirect("/dashboard");
  }
  return session;
}
