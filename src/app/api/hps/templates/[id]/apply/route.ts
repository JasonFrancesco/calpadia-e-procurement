import { NextResponse } from "next/server";
import { buildHpsItemSnapshotFromCatalog } from "@/lib/domain/pr-hps-rules";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import { readStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["HPS_QS", "SUPER_ADMIN"])) {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Khusus Penyusun HPS (QS) atau Super Admin." },
      { status: 403 },
    );
  }

  const { id } = await context.params;
  const data = await readStore();
  const template = data.hpsTemplates.find((t) => t.id === id);
  if (!template) {
    return NextResponse.json(
      { ok: false, error: "Template HPS tidak ditemukan." },
      { status: 404 },
    );
  }

  const catalogMap = new Map(data.catalogItems.map((c) => [c.id, c]));

  // Aturan FR-07: Template TIDAK menyimpan harga. Sistem menarik harga terbaru dari Repository Katalog
  // dan memberi flag merah pada item yang status katalognya sudah Nonaktif.
  const hydratedItems = template.items
    .map((tplItem) => {
      const cat = catalogMap.get(tplItem.catalogItemId);
      if (!cat) return null;
      return buildHpsItemSnapshotFromCatalog(cat, tplItem.defaultQuantity);
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  const inactiveCount = hydratedItems.filter((i) => i.flaggedInactive).length;

  return NextResponse.json({
    ok: true,
    template: {
      id: template.id,
      templateName: template.templateName,
      sourceHpsNumber: template.sourceHpsNumber,
    },
    items: hydratedItems,
    inactiveCount,
  });
}
