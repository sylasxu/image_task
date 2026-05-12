import { db, conversations, messages, images } from '@image-task/db';
import { eq, desc } from 'drizzle-orm';
import type { NewMessage, NewImage, NewConversation } from '@image-task/db';

export async function getOrCreateConversation(conversationId?: string, title?: string): Promise<string> {
  if (conversationId) {
    const [existing] = await db.select().from(conversations).where(eq(conversations.id, conversationId)).limit(1);
    if (existing) return existing.id;
  }
  const convTitle = title && title.trim() ? title.trim() : '新对话';
  const [conv] = await db.insert(conversations).values({ title: convTitle } as NewConversation).returning();
  return conv.id;
}

export async function loadConversationMessages(conversationId: string) {
  return db.select().from(messages)
    .where(eq(messages.conversationId, conversationId))
    .orderBy(desc(messages.createdAt))
    .limit(50);
}

export async function saveMessage(data: NewMessage) {
  const [msg] = await db.insert(messages).values(data).returning();
  return msg;
}

export async function saveImage(data: NewImage) {
  const [img] = await db.insert(images).values(data).returning();
  return img;
}

export async function getImageById(imageId: string) {
  const [img] = await db.select().from(images).where(eq(images.id, imageId)).limit(1);
  return img;
}

export async function deleteConversation(conversationId: string) {
  await db.delete(conversations).where(eq(conversations.id, conversationId));
}
