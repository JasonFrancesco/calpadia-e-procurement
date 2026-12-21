import type { Metadata } from "next";
import { CatalogConsole } from "@/components/modules/catalog/catalog-console";
import { requirePageRoles } from "@/lib/auth-guard";

export const metadata: Metadata = {
  title: "Repository Katalog | E-Procurement Calpadia",
};

export const dynamic = "force-dynamic";

export default async function CatalogPage() {
  await requirePageRoles(["SUPER_ADMIN", "EPROC_TEAM", "HPS_QS"]);
  return <CatalogConsole />;
}
