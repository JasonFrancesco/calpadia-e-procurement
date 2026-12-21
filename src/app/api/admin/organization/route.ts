import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import { appendAuditLog, mutateStore } from "@/lib/store";

const createOrgSchema = z.object({
  code: z.string().trim().min(2, "Kode minimal 2 karakter.").max(30),
  name: z.string().trim().min(2, "Nama organisasi wajib diisi.").max(150),
  levelType: z.enum(["UNIT", "SUB_UNIT", "SUB_SUB_UNIT"]),
  parentId: z.string().nullable().optional(),
});

const patchOrgSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(2).max(150).optional(),
  isActive: z.boolean().optional(),
});

export async function POST(request: Request) {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["SUPER_ADMIN"])) {
    return NextResponse.json({ ok: false, error: "Akses ditolak." }, { status: 403 });
  }

  const parsed = createOrgSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: "Data organisasi belum valid.", fieldErrors: parsed.error.flatten().fieldErrors },
      { status: 400 },
    );
  }

  const { code, name, levelType, parentId } = parsed.data;
  const ipAddress = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";

  const result = await mutateStore((data) => {
    if (data.organizationUnits.some((o) => o.code.toLowerCase() === code.toLowerCase())) {
      return {
        status: 409 as const,
        body: { ok: false, error: `Kode organisasi ${code} sudah terdaftar.` },
      };
    }

    if (levelType !== "UNIT") {
      if (!parentId) {
        return {
          status: 400 as const,
          body: { ok: false, error: "Induk organisasi wajib dipilih untuk Sub-Unit / Sub-Sub Unit." },
        };
      }
      const parent = data.organizationUnits.find((o) => o.id === parentId);
      const expectedParentLevel = levelType === "SUB_UNIT" ? "UNIT" : "SUB_UNIT";
      if (!parent || parent.levelType !== expectedParentLevel) {
        return {
          status: 400 as const,
          body: {
            ok: false,
            error: `Induk untuk ${levelType} harus berlevel ${expectedParentLevel}.`,
          },
        };
      }
    }

    const record = {
      id: crypto.randomUUID(),
      parentId: levelType === "UNIT" ? null : (parentId ?? null),
      code: code.toUpperCase(),
      name,
      levelType,
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    data.organizationUnits.push(record);

    appendAuditLog(data, {
      actorUserId: session.id,
      actorUsername: session.username,
      actorRole: session.roles.join(","),
      ipAddress,
      module: "ADMIN_ORG",
      action: "CREATE_ORG_UNIT",
      entityType: "ORGANIZATION_UNIT",
      entityId: record.id,
      newValues: record,
      notes: `Menambahkan ${levelType} ${record.code} (${record.name}).`,
    });

    return { status: 201 as const, body: { ok: true, data: record } };
  });

  return NextResponse.json(result.body, { status: result.status });
}

export async function PATCH(request: Request) {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["SUPER_ADMIN"])) {
    return NextResponse.json({ ok: false, error: "Akses ditolak." }, { status: 403 });
  }

  const parsed = patchOrgSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Data perubahan tidak valid." }, { status: 400 });
  }

  const ipAddress = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";
  const result = await mutateStore((data) => {
    const unit = data.organizationUnits.find((o) => o.id === parsed.data.id);
    if (!unit) {
      return { status: 404 as const, body: { ok: false, error: "Unit organisasi tidak ditemukan." } };
    }
    const oldValues = { ...unit };
    if (parsed.data.name !== undefined) unit.name = parsed.data.name;
    if (parsed.data.isActive !== undefined) unit.isActive = parsed.data.isActive;

    appendAuditLog(data, {
      actorUserId: session.id,
      actorUsername: session.username,
      actorRole: session.roles.join(","),
      ipAddress,
      module: "ADMIN_ORG",
      action: "UPDATE_ORG_UNIT",
      entityType: "ORGANIZATION_UNIT",
      entityId: unit.id,
      oldValues,
      newValues: { ...unit },
      notes: `Memperbarui organisasi ${unit.code}.`,
    });

    return { status: 200 as const, body: { ok: true, data: unit } };
  });

  return NextResponse.json(result.body, { status: result.status });
}

export async function DELETE(request: Request) {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["SUPER_ADMIN"])) {
    return NextResponse.json({ ok: false, error: "Akses ditolak." }, { status: 403 });
  }

  const parsed = z
    .object({ id: z.string().min(1) })
    .safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "ID organisasi tidak valid." }, { status: 400 });
  }

  const ipAddress = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";
  const result = await mutateStore((data) => {
    const idx = data.organizationUnits.findIndex((o) => o.id === parsed.data.id);
    if (idx === -1) {
      return { status: 404 as const, body: { ok: false, error: "Unit organisasi tidak ditemukan." } };
    }
    const target = data.organizationUnits[idx];
    const hasChild = data.organizationUnits.some((o) => o.parentId === target.id);
    if (hasChild) {
      return {
        status: 409 as const,
        body: { ok: false, error: "Hapus terlebih dahulu Sub-Unit / Sub-Sub Unit di bawah organisasi ini." },
      };
    }

    data.organizationUnits.splice(idx, 1);
    for (const u of data.users) {
      if (u.orgUnitId === target.id) u.orgUnitId = null;
    }

    appendAuditLog(data, {
      actorUserId: session.id,
      actorUsername: session.username,
      actorRole: session.roles.join(","),
      ipAddress,
      module: "ADMIN_ORG",
      action: "DELETE_ORG_UNIT",
      entityType: "ORGANIZATION_UNIT",
      entityId: target.id,
      oldValues: target,
      notes: `Menghapus organisasi ${target.code} (${target.name}).`,
    });

    return {
      status: 200 as const,
      body: { ok: true, message: `Organisasi ${target.code} berhasil dihapus.` },
    };
  });

  return NextResponse.json(result.body, { status: result.status });
}
