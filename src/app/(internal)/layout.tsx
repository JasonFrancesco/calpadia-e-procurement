import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { InternalShell } from "@/components/shell/internal-shell";
import { getCurrentSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function InternalLayout({ children }: { children: ReactNode }) {
  const session = await getCurrentSession();
  if (!session) {
    redirect("/login");
  }
  if (session.accountType === "VENDOR") {
    redirect("/vendor/profile");
  }

  return (
    <InternalShell
      userRoles={session.roles}
      userLabel={`${session.fullName} (@${session.username})`}
    >
      {children}
    </InternalShell>
  );
}
