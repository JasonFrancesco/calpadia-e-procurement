import {
  boolean,
  index,
  inet,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
  varchar,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";

export const organizationUnits = pgTable("organization_units", {
  id: uuid("id").defaultRandom().primaryKey(),
  parentId: uuid("parent_id").references((): AnyPgColumn => organizationUnits.id),
  code: varchar("code", { length: 30 }).notNull().unique(),
  name: varchar("name", { length: 150 }).notNull(),
  levelType: varchar("level_type", { length: 20 }).notNull(), // UNIT | SUB_UNIT | SUB_SUB_UNIT
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  username: varchar("username", { length: 100 }).notNull().unique(),
  email: varchar("email", { length: 255 }).notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  fullName: varchar("full_name", { length: 150 }).notNull(),
  accountType: varchar("account_type", { length: 20 }).notNull(), // INTERNAL | VENDOR
  orgUnitId: uuid("org_unit_id").references(() => organizationUnits.id),
  jobLevel: varchar("job_level", { length: 50 }),
  status: varchar("status", { length: 30 }).notNull().default("ACTIVE"), // PENDING_ACTIVATION | ACTIVE | LOCKED | INACTIVE
  failedLoginCount: integer("failed_login_count").notNull().default(0),
  lockedAt: timestamp("locked_at", { withTimezone: true }),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const roles = pgTable("roles", {
  id: uuid("id").defaultRandom().primaryKey(),
  code: varchar("code", { length: 40 }).notNull().unique(),
  name: varchar("name", { length: 100 }).notNull(),
  description: text("description"),
});

export const permissions = pgTable("permissions", {
  id: uuid("id").defaultRandom().primaryKey(),
  code: varchar("code", { length: 80 }).notNull().unique(),
  module: varchar("module", { length: 50 }).notNull(),
  action: varchar("action", { length: 40 }).notNull(),
});

export const userRoles = pgTable(
  "user_roles",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.userId, t.roleId] })],
);

export const rolePermissions = pgTable(
  "role_permissions",
  {
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    permissionId: uuid("permission_id")
      .notNull()
      .references(() => permissions.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.roleId, t.permissionId] })],
);

export const passwordTokens = pgTable("password_tokens", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  tokenHash: varchar("token_hash", { length: 128 }).notNull().unique(),
  purpose: varchar("purpose", { length: 30 }).notNull(), // FORGOT_PASSWORD | VENDOR_ACTIVATION
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const approvalMatrixRules = pgTable("approval_matrix_rules", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: varchar("name", { length: 120 }).notNull(),
  entityType: varchar("entity_type", { length: 30 }).notNull(), // PR_MATRIX | HPS
  matrixMode: varchar("matrix_mode", { length: 20 }).notNull(), // DYNAMIC | FIXED
  orgUnitId: uuid("org_unit_id").references(() => organizationUnits.id),
  minAmount: numeric("min_amount", { precision: 18, scale: 2 }),
  maxAmount: numeric("max_amount", { precision: 18, scale: 2 }),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const approvalMatrixLevels = pgTable("approval_matrix_levels", {
  id: uuid("id").defaultRandom().primaryKey(),
  ruleId: uuid("rule_id")
    .notNull()
    .references(() => approvalMatrixRules.id, { onDelete: "cascade" }),
  levelOrder: integer("level_order").notNull(),
  approverRoleCode: varchar("approver_role_code", { length: 40 }).notNull(),
  requiredJobLevel: varchar("required_job_level", { length: 50 }),
  specificUserId: uuid("specific_user_id").references(() => users.id),
});

export const approvalInstances = pgTable("approval_instances", {
  id: uuid("id").defaultRandom().primaryKey(),
  entityType: varchar("entity_type", { length: 30 }).notNull(), // COST_CENTER_EDIT | BUDGET_IMPORT | PR_INTERNAL | PR_MATRIX | HPS
  entityId: uuid("entity_id").notNull(),
  entityVersion: integer("entity_version").notNull().default(1),
  status: varchar("status", { length: 20 }).notNull().default("PENDING"), // PENDING | APPROVED | REVISION | REJECTED
  matrixSnapshot: jsonb("matrix_snapshot").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
});

export const approvalSteps = pgTable(
  "approval_steps",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    instanceId: uuid("instance_id")
      .notNull()
      .references(() => approvalInstances.id, { onDelete: "cascade" }),
    levelOrder: integer("level_order").notNull(),
    approverUserId: uuid("approver_user_id")
      .notNull()
      .references(() => users.id),
    isSkippedDuplicate: boolean("is_skipped_duplicate").notNull().default(false),
    decision: varchar("decision", { length: 20 }).notNull().default("PENDING"), // PENDING | APPROVED | REVISION | REJECTED | SKIPPED
    notes: text("notes"),
    ipAddress: inet("ip_address"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
  },
  (t) => [index("idx_approval_steps_inbox").on(t.approverUserId, t.decision)],
);

export const systemParameters = pgTable("system_parameters", {
  paramKey: varchar("param_key", { length: 80 }).primaryKey(),
  paramValue: varchar("param_value", { length: 500 }).notNull(),
  dataType: varchar("data_type", { length: 20 }).notNull(), // INT | STRING | BOOL | LIST
  description: text("description"),
  updatedBy: uuid("updated_by").references(() => users.id),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    channel: varchar("channel", { length: 20 }).notNull(), // IN_APP | EMAIL
    title: varchar("title", { length: 200 }).notNull(),
    body: text("body").notNull(),
    referenceType: varchar("reference_type", { length: 40 }),
    referenceId: uuid("reference_id"),
    isRead: boolean("is_read").notNull().default(false),
    emailStatus: varchar("email_status", { length: 20 }), // QUEUED | SENT | FAILED
    retryCount: integer("retry_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_notifications_unread").on(t.userId, t.isRead, t.createdAt)],
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    eventTimestamp: timestamp("event_timestamp", { withTimezone: true }).notNull().defaultNow(),
    actorUserId: uuid("actor_user_id").references(() => users.id),
    actorRole: varchar("actor_role", { length: 60 }),
    ipAddress: inet("ip_address"),
    module: varchar("module", { length: 50 }).notNull(),
    action: varchar("action", { length: 60 }).notNull(),
    entityType: varchar("entity_type", { length: 50 }).notNull(),
    entityId: uuid("entity_id"),
    oldValues: jsonb("old_values"),
    newValues: jsonb("new_values"),
    notes: text("notes"),
  },
  (t) => [
    index("idx_audit_logs_module_time").on(t.module, t.eventTimestamp),
    index("idx_audit_logs_actor_time").on(t.actorUserId, t.eventTimestamp),
  ],
);
