import { pgTable, uuid, timestamp, text, jsonb, integer, index } from "drizzle-orm/pg-core";
import { conversations } from "./conversations";
import { imageStatusEnum, imageEditTypeEnum } from "./enums";
import { createInsertSchema, createSelectSchema } from "drizzle-typebox";

export const images = pgTable("images", {
  id: uuid("id").primaryKey().defaultRandom(),
  conversationId: uuid("conversation_id").notNull().references(() => conversations.id, { onDelete: 'cascade' }),
  url: text("url").notNull(),
  prompt: text("prompt"),
  params: jsonb("params"),
  parentId: uuid("parent_id"),
  editType: imageEditTypeEnum("edit_type"),
  version: integer("version").default(1).notNull(),
  status: imageStatusEnum("status").default("pending").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("images_conversation_idx").on(t.conversationId),
  index("images_parent_idx").on(t.parentId),
]);

export const insertImageSchema = createInsertSchema(images);
export const selectImageSchema = createSelectSchema(images);

export type Image = typeof images.$inferSelect;
export type NewImage = typeof images.$inferInsert;
