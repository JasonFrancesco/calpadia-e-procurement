import { sql } from "drizzle-orm";
import {
  bigint,
  date,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { users } from "./auth-org";
import { catalogCategories } from "./catalog";

export const vendorRegistrations = pgTable(
  "vendor_registrations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    companyName: varchar("company_name", { length: 200 }).notNull(),
    businessEntityType: varchar("business_entity_type", { length: 40 }).notNull(),
    address: text("address").notNull(),
    city: varchar("city", { length: 100 }).notNull(),
    province: varchar("province", { length: 100 }).notNull(),
    phone: varchar("phone", { length: 30 }).notNull(),
    picName: varchar("pic_name", { length: 150 }).notNull(),
    picTitle: varchar("pic_title", { length: 100 }).notNull(),
    picPhone: varchar("pic_phone", { length: 30 }).notNull(),
    email: varchar("email", { length: 255 }).notNull(),
    nib: varchar("nib", { length: 20 }).notNull(),
    npwp: varchar("npwp", { length: 25 }).notNull(),
    deedNumber: varchar("deed_number", { length: 100 }).notNull(),
    deedDate: date("deed_date").notNull(),
    status: varchar("status", { length: 30 }).notNull().default("WAITING_VERIFICATION"), // WAITING_VERIFICATION | NEED_REVISION | APPROVED | REJECTED
    submissionCount: integer("submission_count").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // Partial unique index: status REJECTED tidak dihitung sebagai duplikat (FR-02)
    uniqueIndex("uq_vendor_reg_active_email")
      .on(t.email)
      .where(sql`${t.status} <> 'REJECTED'`),
    uniqueIndex("uq_vendor_reg_active_nib")
      .on(t.nib)
      .where(sql`${t.status} <> 'REJECTED'`),
    uniqueIndex("uq_vendor_reg_active_npwp")
      .on(t.npwp)
      .where(sql`${t.status} <> 'REJECTED'`),
  ],
);

export const vendorRegistrationDocuments = pgTable("vendor_registration_documents", {
  id: uuid("id").defaultRandom().primaryKey(),
  registrationId: uuid("registration_id")
    .notNull()
    .references(() => vendorRegistrations.id, { onDelete: "cascade" }),
  docType: varchar("doc_type", { length: 30 }).notNull(), // NIB | NPWP | DEED | QUALIFICATION
  fileName: varchar("file_name", { length: 255 }).notNull(),
  filePath: varchar("file_path", { length: 500 }).notNull(),
  mimeType: varchar("mime_type", { length: 100 }).notNull(),
  fileSizeBytes: bigint("file_size_bytes", { mode: "number" }).notNull(),
  revisionNo: integer("revision_no").notNull().default(1),
  uploadedAt: timestamp("uploaded_at", { withTimezone: true }).notNull().defaultNow(),
});

export const vendorRegistrationReviews = pgTable("vendor_registration_reviews", {
  id: uuid("id").defaultRandom().primaryKey(),
  registrationId: uuid("registration_id")
    .notNull()
    .references(() => vendorRegistrations.id, { onDelete: "cascade" }),
  reviewerUserId: uuid("reviewer_user_id")
    .notNull()
    .references(() => users.id),
  decision: varchar("decision", { length: 20 }).notNull(), // APPROVED | NEED_REVISION | REJECTED
  highlightedFields: jsonb("highlighted_fields"),
  notes: text("notes").notNull(),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }).notNull().defaultNow(),
});

export const vendorRevisionCredentials = pgTable("vendor_revision_credentials", {
  id: uuid("id").defaultRandom().primaryKey(),
  registrationId: uuid("registration_id")
    .notNull()
    .references(() => vendorRegistrations.id, { onDelete: "cascade" }),
  linkTokenHash: varchar("link_token_hash", { length: 128 }).notNull().unique(),
  tempUsername: varchar("temp_username", { length: 100 }).notNull().unique(),
  tempPasswordHash: text("temp_password_hash").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(), // Default +7 hari parameter
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const vendors = pgTable("vendors", {
  id: uuid("id").defaultRandom().primaryKey(),
  registrationId: uuid("registration_id")
    .notNull()
    .unique()
    .references(() => vendorRegistrations.id),
  userId: uuid("user_id")
    .notNull()
    .unique()
    .references(() => users.id),
  vendorCode: varchar("vendor_code", { length: 40 }).notNull().unique(),
  companyName: varchar("company_name", { length: 200 }).notNull(),
  businessEntityType: varchar("business_entity_type", { length: 40 }).notNull(),
  email: varchar("email", { length: 255 }).notNull().unique(),
  nib: varchar("nib", { length: 20 }).notNull().unique(),
  npwp: varchar("npwp", { length: 25 }).notNull().unique(),
  status: varchar("status", { length: 20 }).notNull().default("ACTIVE"), // ACTIVE | SUSPENDED | BLACKLISTED
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const vendorDocuments = pgTable("vendor_documents", {
  id: uuid("id").defaultRandom().primaryKey(),
  vendorId: uuid("vendor_id")
    .notNull()
    .references(() => vendors.id, { onDelete: "cascade" }),
  docType: varchar("doc_type", { length: 30 }).notNull(),
  fileName: varchar("file_name", { length: 255 }).notNull(),
  filePath: varchar("file_path", { length: 500 }).notNull(),
  validUntil: date("valid_until"),
  uploadedAt: timestamp("uploaded_at", { withTimezone: true }).notNull().defaultNow(),
});

export const vendorCategories = pgTable(
  "vendor_categories",
  {
    vendorId: uuid("vendor_id")
      .notNull()
      .references(() => vendors.id, { onDelete: "cascade" }),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => catalogCategories.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.vendorId, t.categoryId] })],
);
