import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  inet,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { users } from "./auth-org";

export const catalogCategories = pgTable("catalog_categories", {
  id: uuid("id").defaultRandom().primaryKey(),
  code: varchar("code", { length: 30 }).notNull().unique(),
  name: varchar("name", { length: 120 }).notNull(),
  itemKind: varchar("item_kind", { length: 20 }).notNull(), // GOODS | SERVICE
});

export const catalogItems = pgTable(
  "catalog_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    itemCode: varchar("item_code", { length: 50 }).notNull().unique(),
    name: varchar("name", { length: 200 }).notNull(),
    itemKind: varchar("item_kind", { length: 20 }).notNull(), // GOODS | SERVICE
    categoryId: uuid("category_id")
      .notNull()
      .references(() => catalogCategories.id),
    uom: varchar("uom", { length: 30 }).notNull(),
    specification: text("specification").notNull(),
    currentPriceVersion: integer("current_price_version").notNull().default(1),
    currentPriceVersionId: uuid("current_price_version_id"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_catalog_items_search").on(t.isActive, t.itemKind, t.categoryId),
    uniqueIndex("uq_catalog_name_spec").on(sql`lower(${t.name})`, sql`lower(${t.specification})`),
  ],
);

export const catalogPriceVersions = pgTable(
  "catalog_price_versions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    catalogItemId: uuid("catalog_item_id")
      .notNull()
      .references(() => catalogItems.id),
    versionNo: integer("version_no").notNull(),
    materialCost: numeric("material_cost", { precision: 18, scale: 2 }).notNull().default("0"),
    serviceCost: numeric("service_cost", { precision: 18, scale: 2 }).notNull().default("0"),
    marginCost: numeric("margin_cost", { precision: 18, scale: 2 }).notNull().default("0"),
    taxCost: numeric("tax_cost", { precision: 18, scale: 2 }).notNull().default("0"),
    unitPrice: numeric("unit_price", { precision: 18, scale: 2 }).notNull(),
    previousUnitPrice: numeric("previous_unit_price", { precision: 18, scale: 2 }),
    diffPercentage: numeric("diff_percentage", { precision: 8, scale: 2 }),
    changeReason: text("change_reason"),
    marketAnalysisFilePath: varchar("market_analysis_file_path", { length: 500 }).notNull(),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id),
    ipAddress: inet("ip_address"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_catalog_item_version").on(t.catalogItemId, t.versionNo),
    check("chk_catalog_price_positive", sql`${t.unitPrice} > 0`),
    check(
      "chk_catalog_components_non_negative",
      sql`${t.materialCost} >= 0 AND ${t.serviceCost} >= 0 AND ${t.marginCost} >= 0 AND ${t.taxCost} >= 0`,
    ),
  ],
);

export const catalogStatusHistories = pgTable("catalog_status_histories", {
  id: uuid("id").defaultRandom().primaryKey(),
  catalogItemId: uuid("catalog_item_id")
    .notNull()
    .references(() => catalogItems.id),
  oldIsActive: boolean("old_is_active").notNull(),
  newIsActive: boolean("new_is_active").notNull(),
  reason: text("reason").notNull(),
  changedBy: uuid("changed_by")
    .notNull()
    .references(() => users.id),
  ipAddress: inet("ip_address"),
  changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
});
