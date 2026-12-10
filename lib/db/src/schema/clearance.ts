import { createInsertSchema } from "drizzle-zod";
import {
  boolean,
  date,
  integer,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { z } from "zod/v4";

export const clearanceCasesTable = pgTable("clearance_cases", {
  id: uuid("id").defaultRandom().primaryKey(),
  ownerUserId: text("owner_user_id").notNull(),
  trackingCode: text("tracking_code").notNull().unique(),
  vehiclePlate: text("vehicle_plate").notNull(),
  containerNumber: text("container_number"),
  customerName: text("customer_name").notNull(),
  customerPhone: text("customer_phone"),
  carrierName: text("carrier_name"),
  status: text("status").notNull().default("at_customs"),
  delayReason: text("delay_reason"),
  missingDocuments: text("missing_documents")
    .array()
    .notNull()
    .default(sql`ARRAY[]::text[]`),
  nextAction: text("next_action"),
  assignedTo: text("assigned_to"),
  targetDate: date("target_date", { mode: "string" }),
  serviceFeeAfn: integer("service_fee_afn"),
  feeStatus: text("fee_status").notNull().default("not_billable"),
  clearedAt: timestamp("cleared_at", { withTimezone: true }),
  archived: boolean("archived").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const clearanceActivityTable = pgTable("clearance_activity", {
  id: uuid("id").defaultRandom().primaryKey(),
  ownerUserId: text("owner_user_id").notNull(),
  caseId: uuid("case_id")
    .notNull()
    .references(() => clearanceCasesTable.id, { onDelete: "cascade" }),
  vehiclePlate: text("vehicle_plate").notNull(),
  action: text("action").notNull(),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const insertClearanceCaseSchema = createInsertSchema(
  clearanceCasesTable,
).omit({
  id: true,
  ownerUserId: true,
  trackingCode: true,
  clearedAt: true,
  archived: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertClearanceCase = z.infer<typeof insertClearanceCaseSchema>;
export type ClearanceCase = typeof clearanceCasesTable.$inferSelect;
