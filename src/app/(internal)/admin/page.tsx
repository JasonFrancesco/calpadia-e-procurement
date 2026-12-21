import type { Metadata } from "next";
import { AdminConsole } from "@/components/modules/admin/admin-console";
import { requirePageRoles } from "@/lib/auth-guard";

export const metadata: Metadata = {
  title: "Administrasi Sistem | E-Procurement Calpadia",
};

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  await requirePageRoles(["SUPER_ADMIN"]);
  return <AdminConsole />;
}
