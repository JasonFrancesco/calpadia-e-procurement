import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { organizationUnits, users } from "./auth-org";
import { budgetPlans, costCenters } from "./budgeting";
import { catalogItems, catalogPriceVersions } from "./catalog";

export const purchaseRequisitions = pgTable(
  "purchase_requisitions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    prNumber: varchar("pr_number", { length: 50 }).unique(),
    // 1 Rencana Belanja = 1 PR (FR-06)
    budgetPlanId: uuid("budget_plan_id")
      .notNull()
      .unique()
      .references(() => budgetPlans.id),
    costCenterId: uuid("cost_center_id")
      .notNull()
      .references(() => costCenters.id),
    orgUnitId: uuid("org_unit_id")
      .notNull()
      .references(() => organizationUnits.id),
    title: varchar("title", { length: 200 }).notNull(),
    budgetType: varchar("budget_type", { length: 10 }).notNull(), // CAPEX | OPEX
    estimatedAmount: numeric("estimated_amount", { precision: 18, scale: 2 }).notNull(),
    procurementMethod: varchar("procurement_method", { length: 20 }), // OPEN | CLOSED (ditentukan Tim E-Proc)
    currentVersion: integer("current_version").notNull().default(1),
    status: varchar("status", { length: 30 }).notNull().default("DRAFT"), // DRAFT | WAIT_INTERNAL_APPR | WAIT_EPROC_REV | WAIT_MATRIX_APPR | NEED_REVISION | APPROVED | REJECTED
    internalApprovedBy: uuid("internal_approved_by").references(() => users.id),
    eprocReviewedBy: uuid("eproc_reviewed_by").references(() => users.id),
    eprocReviewNotes: text("eproc_review_notes"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_pr_status_creator").on(t.createdBy, t.status, t.submittedAt),
    check("chk_pr_estimated_positive", sql`${t.estimatedAmount} > 0`),
  ],
);

export const userRequirements = pgTable("user_requirements", {
  id: uuid("id").defaultRandom().primaryKey(),
  prId: uuid("pr_id")
    .notNull()
    .unique()
    .references(() => purchaseRequisitions.id, { onDelete: "cascade" }),
  specification: text("specification").notNull(),
  volumeDescription: varchar("volume_description", { length: 200 }).notNull(),
  needStartDate: date("need_start_date").notNull(),
  needEndDate: date("need_end_date").notNull(),
  businessJustification: text("business_justification").notNull(),
});

export const prItems = pgTable("pr_items", {
  id: uuid("id").defaultRandom().primaryKey(),
  prId: uuid("pr_id")
    .notNull()
    .references(() => purchaseRequisitions.id, { onDelete: "cascade" }),
  isCatalogItem: boolean("is_catalog_item").notNull().default(false),
  catalogItemId: uuid("catalog_item_id").references(() => catalogItems.id),
  catalogPriceVersionId: uuid("catalog_price_version_id").references(
    () => catalogPriceVersions.id,
  ),
  itemName: varchar("item_name", { length: 200 }).notNull(),
  itemSpecification: text("item_specification"),
  uom: varchar("uom", { length: 30 }).notNull(),
  quantity: numeric("quantity", { precision: 14, scale: 3 }).notNull(),
  snapshotUnitPrice: numeric("snapshot_unit_price", { precision: 18, scale: 2 }),
});

export const prAttachments = pgTable("pr_attachments", {
  id: uuid("id").defaultRandom().primaryKey(),
  prId: uuid("pr_id")
    .notNull()
    .references(() => purchaseRequisitions.id, { onDelete: "cascade" }),
  docType: varchar("doc_type", { length: 30 }).notNull(), // KAK_DRAFT | JUSTIFICATION | SUPPORTING
  fileName: varchar("file_name", { length: 255 }).notNull(),
  filePath: varchar("file_path", { length: 500 }).notNull(),
  prVersion: integer("pr_version").notNull().default(1),
  uploadedAt: timestamp("uploaded_at", { withTimezone: true }).notNull().defaultNow(),
});

export const prRevisions = pgTable("pr_revisions", {
  id: uuid("id").defaultRandom().primaryKey(),
  prId: uuid("pr_id")
    .notNull()
    .references(() => purchaseRequisitions.id, { onDelete: "cascade" }),
  versionNo: integer("version_no").notNull(),
  snapshotPayload: jsonb("snapshot_payload").notNull(),
  revisionNotes: text("revision_notes"),
  requestedBy: uuid("requested_by").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const hpsDocuments = pgTable(
  "hps_documents",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    prId: uuid("pr_id")
      .notNull()
      .unique()
      .references(() => purchaseRequisitions.id),
    hpsNumber: varchar("hps_number", { length: 60 }).unique(),
    assignedQsUserId: uuid("assigned_qs_user_id")
      .notNull()
      .references(() => users.id),
    assignedByEprocId: uuid("assigned_by_eproc_id")
      .notNull()
      .references(() => users.id),
    dueDate: date("due_date").notNull(),
    assignmentNotes: text("assignment_notes"),
    sourceTemplateId: uuid("source_template_id"),
    currentVersion: integer("current_version").notNull().default(1),
    totalHpsAmount: numeric("total_hps_amount", { precision: 18, scale: 2 })
      .notNull()
      .default("0"),
    status: varchar("status", { length: 25 }).notNull().default("ASSIGNED"), // ASSIGNED | DRAFT | WAIT_APPROVAL | REVISION | APPROVED_LOCKED
    stampApproverName: varchar("stamp_approver_name", { length: 150 }),
    stampApprovedAt: timestamp("stamp_approved_at", { withTimezone: true }),
    isPermanentlyLocked: boolean("is_permanently_locked").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_hps_status_qs").on(t.status, t.assignedQsUserId, t.dueDate)],
);

export const hpsItems = pgTable(
  "hps_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    hpsId: uuid("hps_id")
      .notNull()
      .references(() => hpsDocuments.id, { onDelete: "cascade" }),
    catalogItemId: uuid("catalog_item_id")
      .notNull()
      .references(() => catalogItems.id),
    catalogPriceVersionId: uuid("catalog_price_version_id")
      .notNull()
      .references(() => catalogPriceVersions.id),
    quantity: numeric("quantity", { precision: 14, scale: 3 }).notNull(),
    snapshotMaterialCost: numeric("snapshot_material_cost", { precision: 18, scale: 2 }).notNull(),
    snapshotServiceCost: numeric("snapshot_service_cost", { precision: 18, scale: 2 }).notNull(),
    snapshotMarginCost: numeric("snapshot_margin_cost", { precision: 18, scale: 2 }).notNull(),
    snapshotTaxCost: numeric("snapshot_tax_cost", { precision: 18, scale: 2 }).notNull(),
    snapshotUnitPrice: numeric("snapshot_unit_price", { precision: 18, scale: 2 }).notNull(),
    subtotalAmount: numeric("subtotal_amount", { precision: 18, scale: 2 }).notNull(),
    snapshotAnalysisFilePath: varchar("snapshot_analysis_file_path", { length: 500 }).notNull(),
  },
  (t) => [check("chk_hps_item_qty_positive", sql`${t.quantity} > 0`)],
);

export const hpsVersions = pgTable("hps_versions", {
  id: uuid("id").defaultRandom().primaryKey(),
  hpsId: uuid("hps_id")
    .notNull()
    .references(() => hpsDocuments.id, { onDelete: "cascade" }),
  versionNo: integer("version_no").notNull(),
  totalHpsAmount: numeric("total_hps_amount", { precision: 18, scale: 2 }).notNull(),
  itemsSnapshotJson: jsonb("items_snapshot_json").notNull(),
  rejectNotes: text("reject_notes"),
  submittedBy: uuid("submitted_by")
    .notNull()
    .references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const hpsTemplates = pgTable("hps_templates", {
  id: uuid("id").defaultRandom().primaryKey(),
  sourceHpsId: uuid("source_hps_id")
    .notNull()
    .unique()
    .references(() => hpsDocuments.id),
  templateName: varchar("template_name", { length: 200 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const hpsTemplateItems = pgTable("hps_template_items", {
  id: uuid("id").defaultRandom().primaryKey(),
  templateId: uuid("template_id")
    .notNull()
    .references(() => hpsTemplates.id, { onDelete: "cascade" }),
  catalogItemId: uuid("catalog_item_id")
    .notNull()
    .references(() => catalogItems.id),
  defaultQuantity: numeric("default_quantity", { precision: 14, scale: 3 }).notNull(),
});
