import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import { appendAuditLog, mutateStore } from "@/lib/store";

const updateParamsSchema = z.object({
  failed_login_limit: z.coerce.number().int().min(3, "Minimal 3 kali.").max(20, "Maksimal 20 kali."),
  forgot_password_hours: z.coerce.number().int().min(1, "Minimal 1 jam.").max(168),
  vendor_temp_cred_days: z.coerce.number().int().min(1, "Minimal 1 hari.").max(30),
  max_upload_mb: z.coerce.number().int().min(1, "Minimal 1 MB.").max(5, "Maksimal 5 MB sesuai kebijakan sistem."),
  allowed_upload_extensions: z.string().trim().min(3, "Daftar ekstensi wajib diisi."),
});

export async function PATCH(request: Request) {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["SUPER_ADMIN"])) {
    return NextResponse.json({ ok: false, error: "Akses ditolak." }, { status: 403 });
  }

  const parsed = updateParamsSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: "Nilai parameter tidak valid.", fieldErrors: parsed.error.flatten().fieldErrors },
      { status: 400 },
    );
  }

  const ipAddress = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";
  const updates = parsed.data;

  await mutateStore((data) => {
    const oldSnapshot: Record<string, string> = {};
    const newSnapshot: Record<string, string> = {};
    const now = new Date().toISOString();

    for (const [key, value] of Object.entries(updates)) {
      const strVal = String(value);
      const param = data.systemParameters.find((p) => p.paramKey === key);
      if (param) {
        oldSnapshot[key] = param.paramValue;
        param.paramValue = strVal;
        param.updatedAt = now;
        newSnapshot[key] = strVal;
      }
    }

    appendAuditLog(data, {
      actorUserId: session.id,
      actorUsername: session.username,
      actorRole: session.roles.join(","),
      ipAddress,
      module: "ADMIN_PARAM",
      action: "UPDATE_SYSTEM_PARAMETERS",
      entityType: "SYSTEM_PARAMETER",
      entityId: null,
      oldValues: oldSnapshot,
      newValues: newSnapshot,
      notes: "Memperbarui konfigurasi parameter sistem.",
    });
  });

  return NextResponse.json({ ok: true, message: "Parameter sistem berhasil diperbarui." });
}
