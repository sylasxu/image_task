import { pgTable, uuid, timestamp, text, jsonb, index } from "drizzle-orm/pg-core";
import { conversations } from "./conversations";
import { conversationRoleEnum, messageTypeEnum } from "./enums";
import { createInsertSchema, createSelectSchema } from "drizzle-typebox";

export const messages = pgTable("messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  conversationId: uuid("conversation_id").notNull().references(() => conversations.id, { onDelete: 'cascade' }),
  role: conversationRoleEnum("role").notNull(),
  messageType: messageTypeEnum("message_type").notNull(),
  text: text("text"),
  content: jsonb("content").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("messages_conversation_idx").on(t.conversationId),
  index("messages_created_idx").on(t.createdAt),
]);

export const insertMessageSchema = createInsertSchema(messages);
export const selectMessageSchema = createSelectSchema(messages);

export type Message = typeof messages.$inferSelect;
export type NewMessage = typeof messages.$inferInsert;
