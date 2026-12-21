import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { organizationUnits, users } from "./auth-org";

export const costCenters = pgTable("cost_centers", {
  id: uuid("id").defaultRandom().primaryKey(),
  code: varchar("code", { length: 50 }).notNull().unique(),
  name: varchar("name", { length: 300 }).notNull(),
  ownName: varchar("own_name", { length: 150 }).notNull(),
  levelType: varchar("level_type", { length: 20 }).notNull().default("UNIT"), // UNIT | SUB_UNIT | SUB_SUB_UNIT
  parentCostCenterId: uuid("parent_cost_center_id"),
  unitName: varchar("unit_name", { length: 150 }).notNull(),
  subUnitName: varchar("sub_unit_name", { length: 150 }),
  subSubUnitName: varchar("sub_sub_unit_name", { length: 150 }),
  unitId: uuid("unit_id").references(() => organizationUnits.id),
  subUnitId: uuid("sub_unit_id").references(() => organizationUnits.id),
  subSubUnitId: uuid("sub_sub_unit_id").references(() => organizationUnits.id),
  approvalStatus: varchar("approval_status", { length: 25 }).notNull().default("PENDING_APPROVAL"), // PENDING_APPROVAL | ACTIVE | REJECTED
  isActive: boolean("is_active").notNull().default(false),
  batchId: uuid("batch_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const costCenterBatches = pgTable("cost_center_batches", {
  id: uuid("id").defaultRandom().primaryKey(),
  batchCode: varchar("batch_code", { length: 40 }).notNull().unique(),
  batchType: varchar("batch_type", { length: 25 }).notNull(), // IMPORT_NEW | FORM_NEW | EDIT_BATCH
  sourceFileName: varchar("source_file_name", { length: 255 }),
  targetCostCenterId: uuid("target_cost_center_id").references(() => costCenters.id),
  proposedOwnName: varchar("proposed_own_name", { length: 150 }),
  proposedIsActive: boolean("proposed_is_active"),
  changeNotes: text("change_notes"),
  status: varchar("status", { length: 25 }).notNull().default("PENDING_APPROVAL"), // PENDING_APPROVAL | APPROVED | REJECTED
  submittedBy: uuid("submitted_by")
    .notNull()
    .references(() => users.id),
  decidedBy: uuid("decided_by").references(() => users.id),
  decisionNotes: text("decision_notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
});

export const costCenterChangeRequests = pgTable("cost_center_change_requests", {
  id: uuid("id").defaultRandom().primaryKey(),
  costCenterId: uuid("cost_center_id")
    .notNull()
    .references(() => costCenters.id),
  proposedCode: varchar("proposed_code", { length: 50 }).notNull(),
  proposedName: varchar("proposed_name", { length: 200 }).notNull(),
  proposedUnitId: uuid("proposed_unit_id")
    .notNull()
    .references(() => organizationUnits.id),
  proposedSubUnitId: uuid("proposed_sub_unit_id")
    .notNull()
    .references(() => organizationUnits.id),
  proposedSubSubUnitId: uuid("proposed_sub_sub_unit_id")
    .notNull()
    .references(() => organizationUnits.id),
  proposedIsActive: boolean("proposed_is_active").notNull(),
  status: varchar("status", { length: 25 }).notNull().default("PENDING_APPROVAL"), // PENDING_APPROVAL | APPROVED | REJECTED
  requestedBy: uuid("requested_by")
    .notNull()
    .references(() => users.id),
  decidedBy: uuid("decided_by").references(() => users.id),
  decisionNotes: text("decision_notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
});

export const userCostCenterAccess = pgTable(
  "user_cost_center_access",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    costCenterId: uuid("cost_center_id")
      .notNull()
      .references(() => costCenters.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.userId, t.costCenterId] })],
);

export const budgetImportBatches = pgTable("budget_import_batches", {
  id: uuid("id").defaultRandom().primaryKey(),
  fiscalYear: integer("fiscal_year").notNull(),
  fileName: varchar("file_name", { length: 255 }).notNull(),
  filePath: varchar("file_path", { length: 500 }).notNull(),
  totalRows: integer("total_rows").notNull(),
  status: varchar("status", { length: 25 }).notNull().default("PREVIEW"), // PREVIEW | PENDING_APPROVAL | APPROVED | REJECTED
  uploadedBy: uuid("uploaded_by")
    .notNull()
    .references(() => users.id),
  approvedBy: uuid("approved_by").references(() => users.id),
  rejectReason: text("reject_reason"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
});

export const budgetImportItems = pgTable("budget_import_items", {
  id: uuid("id").defaultRandom().primaryKey(),
  batchId: uuid("batch_id")
    .notNull()
    .references(() => budgetImportBatches.id, { onDelete: "cascade" }),
  costCenterId: uuid("cost_center_id")
    .notNull()
    .references(() => costCenters.id),
  budgetName: varchar("budget_name", { length: 200 }).notNull(),
  budgetType: varchar("budget_type", { length: 10 }).notNull(), // CAPEX | OPEX
  implementationQuarter: varchar("implementation_quarter", { length: 5 }).notNull().default("Q1"), // Q1 | Q2 | Q3 | Q4
  annualBudget: numeric("annual_budget", { precision: 18, scale: 2 }).notNull(),
  allocatedBudget: numeric("allocated_budget", { precision: 18, scale: 2 }).notNull(),
});

export const budgetAllocations = pgTable(
  "budget_allocations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    costCenterId: uuid("cost_center_id")
      .notNull()
      .references(() => costCenters.id),
    fiscalYear: integer("fiscal_year").notNull(),
    budgetName: varchar("budget_name", { length: 200 }).notNull(),
    budgetType: varchar("budget_type", { length: 10 }).notNull(), // CAPEX | OPEX
    implementationQuarter: varchar("implementation_quarter", { length: 5 }).notNull().default("Q1"), // Q1 | Q2 | Q3 | Q4
    annualAmount: numeric("annual_amount", { precision: 18, scale: 2 }).notNull().default("0"),
    allocatedAmount: numeric("allocated_amount", { precision: 18, scale: 2 }).notNull().default("0"),
    realizedAmount: numeric("realized_amount", { precision: 18, scale: 2 }).notNull().default("0"),
    heldAmount: numeric("held_amount", { precision: 18, scale: 2 }).notNull().default("0"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_budget_alloc_cc_year_name_type_q").on(
      t.costCenterId,
      t.fiscalYear,
      t.budgetName,
      t.budgetType,
      t.implementationQuarter,
    ),
    check(
      "chk_budget_alloc_non_negative_remaining",
      sql`${t.allocatedAmount} - ${t.realizedAmount} - ${t.heldAmount} >= 0`,
    ),
  ],
);

export const budgetPlans = pgTable(
  "budget_plans",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    planCode: varchar("plan_code", { length: 40 }).notNull().unique(),
    budgetAllocationId: uuid("budget_allocation_id")
      .notNull()
      .references(() => budgetAllocations.id),
    costCenterId: uuid("cost_center_id")
      .notNull()
      .references(() => costCenters.id),
    budgetType: varchar("budget_type", { length: 10 }).notNull(), // CAPEX | OPEX
    title: varchar("title", { length: 200 }).notNull(),
    estimatedAmount: numeric("estimated_amount", { precision: 18, scale: 2 }).notNull(),
    plannedQuarter: varchar("planned_quarter", { length: 5 }).notNull(), // Q1 | Q2 | Q3 | Q4
    plannedYear: integer("planned_year").notNull(),
    status: varchar("status", { length: 30 }).notNull().default("HOLD_BUDGET_SUBMITTED"), // HOLD_BUDGET_SUBMITTED | USED_IN_PR | PR_APPROVED | CANCELLED | RELEASED
    cancelReason: text("cancel_reason"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_budget_plans_cc_status").on(t.costCenterId, t.status, t.plannedYear),
    check("chk_budget_plan_positive", sql`${t.estimatedAmount} > 0`),
  ],
);

export const budgetLedgerHistories = pgTable("budget_ledger_histories", {
  id: uuid("id").defaultRandom().primaryKey(),
  budgetAllocationId: uuid("budget_allocation_id")
    .notNull()
    .references(() => budgetAllocations.id),
  budgetPlanId: uuid("budget_plan_id").references(() => budgetPlans.id),
  movementType: varchar("movement_type", { length: 30 }).notNull(), // ALLOCATE | HOLD | UPGRADE_HOLD | RELEASE_CANCEL | RELEASE_REJECT
  amountDelta: numeric("amount_delta", { precision: 18, scale: 2 }).notNull(),
  balanceAfter: numeric("balance_after", { precision: 18, scale: 2 }).notNull(),
  notes: text("notes"),
  actorUserId: uuid("actor_user_id")
    .notNull()
    .references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
