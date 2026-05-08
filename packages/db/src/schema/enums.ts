import { pgEnum } from "drizzle-orm/pg-core";

// 对话角色
export const conversationRoleEnum = pgEnum("conversation_role", [
  "user",
  "assistant",
]);

// 消息类型
export const messageTypeEnum = pgEnum("message_type", [
  "text",
  "widget_image",
  "widget_clarify",
  "widget_error",
]);

// 图像状态
export const imageStatusEnum = pgEnum("image_status", [
  "pending",
  "success",
  "failed",
]);

// 编辑类型
export const imageEditTypeEnum = pgEnum("image_edit_type", [
  "generate",
  "inpaint",
  "style_transfer",
]);
