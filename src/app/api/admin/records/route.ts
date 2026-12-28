import { NextResponse } from "next/server";
import { z } from "zod";
import {
  applyCostCenterEditCascade,
  getDescendantCostCenters,
} from "@/lib/domain/budgeting-rules";
import { getCurrentSession, hasAnyRole } from "@/lib/session";
import { appendAuditLog, mutateStore } from "@/lib/store";

const entityTypeEnum = z.enum([
  "COST_CENTER",
  "COST_CENTER_BATCH",
  "BUDGET_PLAN",
  "BUDGET_IMPORT_BATCH",
  "BUDGET_REALLOCATION",
  "CATALOG_ITEM",
  "VENDOR",
  "VENDOR_REGISTRATION",
  "PURCHASE_REQUISITION",
  "HPS_DOCUMENT",
  "HPS_TEMPLATE",
]);

const deleteRecordSchema = z.object({
  entityType: entityTypeEnum,
  id: z.string().min(1),
});

const patchRecordSchema = z.object({
  entityType: z.enum(["COST_CENTER", "CATALOG_ITEM", "VENDOR"]),
  id: z.string().min(1),
  payload: z.record(z.string(), z.unknown()),
});

export async function PATCH(request: Request) {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["SUPER_ADMIN"])) {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Khusus Super Admin." },
      { status: 403 },
    );
  }

  const parsed = patchRecordSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Payload pembaruan tidak valid." }, { status: 400 });
  }

  const { entityType, id, payload } = parsed.data;
  const ipAddress = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";
  const now = new Date().toISOString();

  const result = await mutateStore((data) => {
    if (entityType === "COST_CENTER") {
      const cc = data.costCenters.find((c) => c.id === id);
      if (!cc) return { status: 404 as const, body: { ok: false, error: "Cost Center tidak ditemukan." } };
      const ownName = typeof payload.ownName === "string" && payload.ownName.trim() ? payload.ownName.trim() : cc.ownName;
      const isActive = typeof payload.isActive === "boolean" ? payload.isActive : cc.isActive;
      const approvalStatus =
        payload.approvalStatus === "ACTIVE" ||
        payload.approvalStatus === "PENDING_APPROVAL" ||
        payload.approvalStatus === "REJECTED"
          ? payload.approvalStatus
          : cc.approvalStatus;
      const oldSnap = { name: cc.name, isActive: cc.isActive, approvalStatus: cc.approvalStatus };

      cc.approvalStatus = approvalStatus;
      applyCostCenterEditCascade(data.costCenters, cc, ownName, isActive, now);

      appendAuditLog(data, {
        actorUserId: session.id,
        actorUsername: session.username,
        actorRole: session.roles.join(","),
        ipAddress,
        module: "ADMIN_CRUD",
        action: "ADMIN_UPDATE_COST_CENTER",
        entityType: "COST_CENTER",
        entityId: cc.id,
        oldValues: oldSnap,
        newValues: { name: cc.name, isActive: cc.isActive, approvalStatus: cc.approvalStatus },
        notes: `Super Admin memperbarui Cost Center ${cc.code}.`,
      });
      return { status: 200 as const, body: { ok: true, message: `Cost Center ${cc.code} berhasil diperbarui.` } };
    }

    if (entityType === "CATALOG_ITEM") {
      const item = data.catalogItems.find((c) => c.id === id);
      if (!item) return { status: 404 as const, body: { ok: false, error: "Item katalog tidak ditemukan." } };
      const oldSnap = { name: item.name, category: item.category, uom: item.uom, specification: item.specification };
      if (typeof payload.name === "string" && payload.name.trim()) item.name = payload.name.trim();
      if (typeof payload.category === "string" && payload.category.trim()) item.category = payload.category.trim();
      if (typeof payload.uom === "string" && payload.uom.trim()) item.uom = payload.uom.trim();
      if (typeof payload.specification === "string") item.specification = payload.specification.trim();
      if (payload.itemKind === "GOODS" || payload.itemKind === "SERVICE") item.itemKind = payload.itemKind;
      item.updatedAt = now;

      appendAuditLog(data, {
        actorUserId: session.id,
        actorUsername: session.username,
        actorRole: session.roles.join(","),
        ipAddress,
        module: "ADMIN_CRUD",
        action: "ADMIN_UPDATE_CATALOG_ITEM",
        entityType: "CATALOG_ITEM",
        entityId: item.id,
        oldValues: oldSnap,
        newValues: { name: item.name, category: item.category, uom: item.uom },
        notes: `Super Admin memperbarui item katalog ${item.itemCode}.`,
      });
      return { status: 200 as const, body: { ok: true, message: `Item katalog ${item.itemCode} berhasil diperbarui.` } };
    }

    if (entityType === "VENDOR") {
      const vendor = data.vendors.find((v) => v.id === id);
      if (!vendor) return { status: 404 as const, body: { ok: false, error: "Vendor tidak ditemukan." } };
      const oldSnap = {
        companyName: vendor.companyName,
        picName: vendor.picName,
        picPhone: vendor.picPhone,
        email: vendor.email,
        status: vendor.status,
      };
      if (typeof payload.companyName === "string" && payload.companyName.trim()) {
        vendor.companyName = payload.companyName.trim();
      }
      if (typeof payload.picName === "string" && payload.picName.trim()) {
        vendor.picName = payload.picName.trim();
      }
      if (typeof payload.picPhone === "string" && payload.picPhone.trim()) {
        vendor.picPhone = payload.picPhone.trim();
      }
      if (typeof payload.city === "string" && payload.city.trim()) {
        vendor.city = payload.city.trim();
      }
      if (
        payload.status === "ACTIVE" ||
        payload.status === "SUSPENDED" ||
        payload.status === "BLACKLISTED"
      ) {
        vendor.status = payload.status;
      }

      appendAuditLog(data, {
        actorUserId: session.id,
        actorUsername: session.username,
        actorRole: session.roles.join(","),
        ipAddress,
        module: "ADMIN_CRUD",
        action: "ADMIN_UPDATE_VENDOR",
        entityType: "VENDOR",
        entityId: vendor.id,
        oldValues: oldSnap,
        newValues: {
          companyName: vendor.companyName,
          picName: vendor.picName,
          status: vendor.status,
        },
        notes: `Super Admin memperbarui data vendor ${vendor.vendorCode}.`,
      });
      return { status: 200 as const, body: { ok: true, message: `Vendor ${vendor.vendorCode} berhasil diperbarui.` } };
    }

    return { status: 400 as const, body: { ok: false, error: "Tipe entitas tidak didukung." } };
  });

  return NextResponse.json(result.body, { status: result.status });
}

export async function DELETE(request: Request) {
  const session = await getCurrentSession();
  if (!session || !hasAnyRole(session, ["SUPER_ADMIN"])) {
    return NextResponse.json(
      { ok: false, error: "Akses ditolak. Khusus Super Admin." },
      { status: 403 },
    );
  }

  const parsed = deleteRecordSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Permintaan hapus tidak valid." }, { status: 400 });
  }

  const { entityType, id } = parsed.data;
  const ipAddress = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";
  const now = new Date().toISOString();

  const result = await mutateStore((data) => {
    if (entityType === "COST_CENTER") {
      const target = data.costCenters.find((c) => c.id === id);
      if (!target) return { status: 404 as const, body: { ok: false, error: "Cost Center tidak ditemukan." } };
      const descendants = getDescendantCostCenters(data.costCenters, target.id);
      const removeIds = new Set([target.id, ...descendants.map((d) => d.id)]);

      data.costCenters = data.costCenters.filter((c) => !removeIds.has(c.id));
      data.budgetAllocations = data.budgetAllocations.filter((a) => !removeIds.has(a.costCenterId));
      data.budgetPlans = data.budgetPlans.filter((p) => !removeIds.has(p.costCenterId));
      data.costCenterChangeRequests = data.costCenterChangeRequests.filter(
        (r) => !removeIds.has(r.costCenterId),
      );
      data.costCenterBatches = data.costCenterBatches.filter(
        (b) =>
          !(b.editProposal && removeIds.has(b.editProposal.targetCostCenterId)) &&
          !b.createdCostCenterIds.every((cid) => removeIds.has(cid)),
      );

      appendAuditLog(data, {
        actorUserId: session.id,
        actorUsername: session.username,
        actorRole: session.roles.join(","),
        ipAddress,
        module: "ADMIN_CRUD",
        action: "ADMIN_DELETE_COST_CENTER",
        entityType: "COST_CENTER",
        entityId: target.id,
        oldValues: { code: target.code, name: target.name, removedCount: removeIds.size },
        notes: `Super Admin menghapus Cost Center ${target.code} beserta ${descendants.length} turunannya.`,
      });
      return {
        status: 200 as const,
        body: {
          ok: true,
          message: `Cost Center ${target.code}${descendants.length > 0 ? ` beserta ${descendants.length} turunan` : ""} berhasil dihapus.`,
        },
      };
    }

    if (entityType === "COST_CENTER_BATCH") {
      const idx = data.costCenterBatches.findIndex((b) => b.id === id);
      if (idx === -1) return { status: 404 as const, body: { ok: false, error: "Batch Cost Center tidak ditemukan." } };
      const [removed] = data.costCenterBatches.splice(idx, 1);
      appendAuditLog(data, {
        actorUserId: session.id,
        actorUsername: session.username,
        actorRole: session.roles.join(","),
        ipAddress,
        module: "ADMIN_CRUD",
        action: "ADMIN_DELETE_COST_CENTER_BATCH",
        entityType: "COST_CENTER_BATCH",
        entityId: removed.id,
        oldValues: { batchCode: removed.batchCode },
        notes: `Super Admin menghapus riwayat batch Cost Center ${removed.batchCode}.`,
      });
      return { status: 200 as const, body: { ok: true, message: `Batch ${removed.batchCode} berhasil dihapus.` } };
    }

    if (entityType === "BUDGET_PLAN") {
      const idx = data.budgetPlans.findIndex((p) => p.id === id);
      if (idx === -1) return { status: 404 as const, body: { ok: false, error: "Pengajuan budget tidak ditemukan." } };
      const [removed] = data.budgetPlans.splice(idx, 1);
      if (
        removed.status === "HOLD_BUDGET_SUBMITTED" ||
        removed.status === "USED_IN_PR" ||
        removed.status === "PR_APPROVED"
      ) {
        const alloc = data.budgetAllocations.find((a) => a.id === removed.budgetAllocationId);
        const regAmt =
          typeof removed.regularHoldAmount === "number"
            ? removed.regularHoldAmount
            : Math.max(0, removed.estimatedAmount - (removed.adhocHoldAmount ?? 0));
        if (alloc) {
          if (removed.status === "PR_APPROVED") {
            const decRealized = Math.min(alloc.realizedAmount, regAmt);
            if (decRealized > 0) {
              alloc.realizedAmount = Math.max(0, alloc.realizedAmount - decRealized);
            } else {
              alloc.heldAmount = Math.max(0, alloc.heldAmount - regAmt);
            }
          } else {
            alloc.heldAmount = Math.max(0, alloc.heldAmount - regAmt);
          }
          alloc.updatedAt = now;
        }
        const adhocAmt = removed.adhocHoldAmount ?? 0;
        if (adhocAmt > 0 && removed.adhocAllocationId) {
          const adhocAlloc = data.budgetAllocations.find((a) => a.id === removed.adhocAllocationId);
          if (adhocAlloc) {
            if (removed.status === "PR_APPROVED") {
              const decAdhocRealized = Math.min(adhocAlloc.realizedAmount, adhocAmt);
              if (decAdhocRealized > 0) {
                adhocAlloc.realizedAmount = Math.max(0, adhocAlloc.realizedAmount - decAdhocRealized);
              } else {
                adhocAlloc.heldAmount = Math.max(0, adhocAlloc.heldAmount - adhocAmt);
              }
            } else {
              adhocAlloc.heldAmount = Math.max(0, adhocAlloc.heldAmount - adhocAmt);
            }
            adhocAlloc.updatedAt = now;
          }
        }
      }
      appendAuditLog(data, {
        actorUserId: session.id,
        actorUsername: session.username,
        actorRole: session.roles.join(","),
        ipAddress,
        module: "ADMIN_CRUD",
        action: "ADMIN_DELETE_BUDGET_PLAN",
        entityType: "BUDGET_PLAN",
        entityId: removed.id,
        oldValues: { planCode: removed.planCode, title: removed.title, estimatedAmount: removed.estimatedAmount },
        notes: `Super Admin menghapus pengajuan budget ${removed.planCode}.`,
      });
      return { status: 200 as const, body: { ok: true, message: `Pengajuan ${removed.planCode} berhasil dihapus.` } };
    }

    if (entityType === "BUDGET_IMPORT_BATCH") {
      const idx = data.budgetImportBatches.findIndex((b) => b.id === id);
      if (idx === -1) return { status: 404 as const, body: { ok: false, error: "Batch import anggaran tidak ditemukan." } };
      const [removed] = data.budgetImportBatches.splice(idx, 1);
      appendAuditLog(data, {
        actorUserId: session.id,
        actorUsername: session.username,
        actorRole: session.roles.join(","),
        ipAddress,
        module: "ADMIN_CRUD",
        action: "ADMIN_DELETE_BUDGET_IMPORT",
        entityType: "BUDGET_IMPORT_BATCH",
        entityId: removed.id,
        oldValues: { fileName: removed.fileName, fiscalYear: removed.fiscalYear },
        notes: `Super Admin menghapus riwayat import anggaran ${removed.fileName}.`,
      });
      return { status: 200 as const, body: { ok: true, message: `Batch import ${removed.fileName} berhasil dihapus.` } };
    }

    if (entityType === "BUDGET_REALLOCATION") {
      const list = data.budgetReallocations ?? [];
      const idx = list.findIndex((r) => r.id === id);
      if (idx === -1) return { status: 404 as const, body: { ok: false, error: "Riwayat realokasi pagu tidak ditemukan." } };
      const [removed] = list.splice(idx, 1);
      data.budgetReallocations = list;
      appendAuditLog(data, {
        actorUserId: session.id,
        actorUsername: session.username,
        actorRole: session.roles.join(","),
        ipAddress,
        module: "ADMIN_CRUD",
        action: "ADMIN_DELETE_BUDGET_REALLOCATION",
        entityType: "BUDGET_REALLOCATION",
        entityId: removed.id,
        oldValues: { reallocationCode: removed.reallocationCode, totalAmount: removed.totalAmount },
        notes: `Super Admin menghapus riwayat realokasi pagu ${removed.reallocationCode}.`,
      });
      return { status: 200 as const, body: { ok: true, message: `Riwayat realokasi ${removed.reallocationCode} berhasil dihapus.` } };
    }

    if (entityType === "CATALOG_ITEM") {
      const idx = data.catalogItems.findIndex((c) => c.id === id);
      if (idx === -1) return { status: 404 as const, body: { ok: false, error: "Item katalog tidak ditemukan." } };
      const [removed] = data.catalogItems.splice(idx, 1);
      appendAuditLog(data, {
        actorUserId: session.id,
        actorUsername: session.username,
        actorRole: session.roles.join(","),
        ipAddress,
        module: "ADMIN_CRUD",
        action: "ADMIN_DELETE_CATALOG_ITEM",
        entityType: "CATALOG_ITEM",
        entityId: removed.id,
        oldValues: { itemCode: removed.itemCode, name: removed.name },
        notes: `Super Admin menghapus item katalog ${removed.itemCode} (${removed.name}).`,
      });
      return { status: 200 as const, body: { ok: true, message: `Item katalog ${removed.itemCode} berhasil dihapus.` } };
    }

    if (entityType === "VENDOR") {
      const idx = data.vendors.findIndex((v) => v.id === id);
      if (idx === -1) return { status: 404 as const, body: { ok: false, error: "Vendor tidak ditemukan." } };
      const [removed] = data.vendors.splice(idx, 1);
      data.users = data.users.filter((u) => u.id !== removed.userId);
      data.vendorRegistrations = data.vendorRegistrations.filter(
        (r) => r.id !== removed.registrationId && r.email.toLowerCase() !== removed.email.toLowerCase(),
      );
      data.vendorRevisionCredentials = data.vendorRevisionCredentials.filter(
        (c) => c.registrationId !== removed.registrationId,
      );
      appendAuditLog(data, {
        actorUserId: session.id,
        actorUsername: session.username,
        actorRole: session.roles.join(","),
        ipAddress,
        module: "ADMIN_CRUD",
        action: "ADMIN_DELETE_VENDOR",
        entityType: "VENDOR",
        entityId: removed.id,
        oldValues: { vendorCode: removed.vendorCode, companyName: removed.companyName, email: removed.email },
        notes: `Super Admin menghapus vendor ${removed.vendorCode} (${removed.companyName}).`,
      });
      return { status: 200 as const, body: { ok: true, message: `Vendor ${removed.companyName} berhasil dihapus.` } };
    }

    if (entityType === "VENDOR_REGISTRATION") {
      const idx = data.vendorRegistrations.findIndex((r) => r.id === id);
      if (idx === -1) return { status: 404 as const, body: { ok: false, error: "Data registrasi vendor tidak ditemukan." } };
      const [removed] = data.vendorRegistrations.splice(idx, 1);
      data.vendorRevisionCredentials = data.vendorRevisionCredentials.filter(
        (c) => c.registrationId !== removed.id,
      );
      appendAuditLog(data, {
        actorUserId: session.id,
        actorUsername: session.username,
        actorRole: session.roles.join(","),
        ipAddress,
        module: "ADMIN_CRUD",
        action: "ADMIN_DELETE_VENDOR_REGISTRATION",
        entityType: "VENDOR_REGISTRATION",
        entityId: removed.id,
        oldValues: { companyName: removed.companyName, email: removed.email },
        notes: `Super Admin menghapus registrasi vendor ${removed.companyName}.`,
      });
      return { status: 200 as const, body: { ok: true, message: `Registrasi ${removed.companyName} berhasil dihapus.` } };
    }

    if (entityType === "PURCHASE_REQUISITION") {
      const idx = data.purchaseRequisitions.findIndex((p) => p.id === id);
      if (idx === -1) return { status: 404 as const, body: { ok: false, error: "Dokumen PR tidak ditemukan." } };
      const [removed] = data.purchaseRequisitions.splice(idx, 1);
      // Kembalikan status budgetPlan ke HOLD_BUDGET_SUBMITTED jika sebelumnya USED_IN_PR
      const plan = data.budgetPlans.find((bp) => bp.id === removed.budgetPlanId);
      if (plan && plan.status === "USED_IN_PR") {
        plan.status = "HOLD_BUDGET_SUBMITTED";
        plan.updatedAt = now;
      }
      data.hpsDocuments = data.hpsDocuments.filter((h) => h.prId !== removed.id);
      appendAuditLog(data, {
        actorUserId: session.id,
        actorUsername: session.username,
        actorRole: session.roles.join(","),
        ipAddress,
        module: "ADMIN_CRUD",
        action: "ADMIN_DELETE_PR",
        entityType: "PURCHASE_REQUISITION",
        entityId: removed.id,
        oldValues: { prNumber: removed.prNumber, title: removed.title },
        notes: `Super Admin menghapus PR ${removed.prNumber ?? removed.id}.`,
      });
      return { status: 200 as const, body: { ok: true, message: `PR ${removed.prNumber ?? removed.title} berhasil dihapus.` } };
    }

    if (entityType === "HPS_DOCUMENT") {
      const idx = data.hpsDocuments.findIndex((h) => h.id === id);
      if (idx === -1) return { status: 404 as const, body: { ok: false, error: "Dokumen HPS tidak ditemukan." } };
      const [removed] = data.hpsDocuments.splice(idx, 1);
      appendAuditLog(data, {
        actorUserId: session.id,
        actorUsername: session.username,
        actorRole: session.roles.join(","),
        ipAddress,
        module: "ADMIN_CRUD",
        action: "ADMIN_DELETE_HPS",
        entityType: "HPS_DOCUMENT",
        entityId: removed.id,
        oldValues: { hpsNumber: removed.hpsNumber, prId: removed.prId },
        notes: `Super Admin menghapus dokumen HPS ${removed.hpsNumber ?? removed.id}.`,
      });
      return { status: 200 as const, body: { ok: true, message: `Dokumen HPS ${removed.hpsNumber ?? removed.id} berhasil dihapus.` } };
    }

    if (entityType === "HPS_TEMPLATE") {
      const idx = data.hpsTemplates.findIndex((t) => t.id === id);
      if (idx === -1) return { status: 404 as const, body: { ok: false, error: "Template HPS tidak ditemukan." } };
      const [removed] = data.hpsTemplates.splice(idx, 1);
      appendAuditLog(data, {
        actorUserId: session.id,
        actorUsername: session.username,
        actorRole: session.roles.join(","),
        ipAddress,
        module: "ADMIN_CRUD",
        action: "ADMIN_DELETE_HPS_TEMPLATE",
        entityType: "HPS_TEMPLATE",
        entityId: removed.id,
        oldValues: { templateName: removed.templateName },
        notes: `Super Admin menghapus template HPS "${removed.templateName}".`,
      });
      return { status: 200 as const, body: { ok: true, message: `Template HPS "${removed.templateName}" berhasil dihapus.` } };
    }

    return { status: 400 as const, body: { ok: false, error: "Tipe entitas tidak dikenali." } };
  });

  return NextResponse.json(result.body, { status: result.status });
}
