import type { UIMessage } from 'ai';
import { api } from './eden';

export interface ChatCallbacks {
  onConversationId?: (id: string) => void;
  onTextDelta?: (text: string) => void;
  onReasoningDelta?: (text: string) => void;
  onToolCallStart?: (toolName: string, args: any) => void;
  onToolResult?: (result: any) => void;
  onComplete?: (text: string) => void;
  onError?: (message: string) => void;
}

export interface HistoryMessage {
  id: string;
  role: 'user' | 'assistant';
  messageType: string;
  text: string | null;
  content: Record<string, any>;
  createdAt: string;
}

export type AppMessagePart =
  | { type: 'text'; text: string }
  | {
      type: 'tool-result';
      toolCallId: string;
      toolName: string;
      result: Record<string, any>;
    };

export interface AppMessage {
  id: string;
  role: 'user' | 'assistant';
  parts: AppMessagePart[];
  createdAt?: Date;
}

export interface ImageOptions {
  aspectRatio?:
    | 'auto'
    | '21:9'
    | '16:9'
    | '3:2'
    | '4:3'
    | '1:1'
    | '3:4'
    | '2:3'
    | '9:16'
    | 'custom';
  quality?: '1K' | '2K' | '4K';
  customSize?: string; // "1728*2304"
}

function isAbortError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof DOMException && err.name === 'AbortError') return true;
  const name = (err as { name?: string }).name;
  return name === 'AbortError';
}

export async function streamChat(
  input: string,
  conversationId: string | undefined,
  callbacks: ChatCallbacks,
  imageOptions?: ImageOptions,
  imageUrl?: string,
  signal?: AbortSignal
) {
  if (signal?.aborted) return;

  let response: Awaited<ReturnType<typeof api.chat.post>>;
  try {
    response = await api.chat.post(
      { input, conversationId, imageOptions, imageUrl },
      { fetch: { signal } }
    );
  } catch (err) {
    if (isAbortError(err)) return;
    callbacks.onError?.((err as Error)?.message ?? '网络请求失败');
    return;
  }

  const { data, error } = response;

  if (error) {
    const message =
      (error.value as { message?: string } | undefined)?.message ??
      '网络请求失败';
    callbacks.onError?.(message);
    return;
  }

  if (!data) {
    callbacks.onError?.('网络请求失败');
    return;
  }

  try {
    for await (const chunk of data) {
      if (signal?.aborted) return;
      const event = (chunk as { event?: string }).event;
      const payload = (chunk as { data?: any }).data;
      if (!event) continue;

      switch (event) {
        case 'conversation-id':
          callbacks.onConversationId?.(payload.conversationId);
          break;
        case 'text':
          callbacks.onTextDelta?.(payload.text);
          break;
        case 'reasoning':
          callbacks.onReasoningDelta?.(payload.text);
          break;
        case 'tool-call-start':
          callbacks.onToolCallStart?.(payload.toolName, payload.args);
          break;
        case 'tool-result':
          callbacks.onToolResult?.(payload);
          break;
        case 'response-complete':
          callbacks.onComplete?.(payload.text);
          break;
        case 'error':
          callbacks.onError?.(payload.message);
          break;
      }
    }
  } catch (err) {
    if (isAbortError(err)) return;
    callbacks.onError?.((err as Error)?.message ?? '流读取异常');
  }
}

export async function loadHistory(
  conversationId: string
): Promise<HistoryMessage[]> {
  const { data } = await api.chat.history.get({ query: { conversationId } });
  return (data?.messages as HistoryMessage[] | undefined) ?? [];
}

export async function loadConversations(): Promise<
  { id: string; title: string; updatedAt: string }[]
> {
  const { data } = await api.chat.conversations.get();
  return (data?.conversations as
    | { id: string; title: string; updatedAt: string }[]
    | undefined) ?? [];
}

export async function deleteConversation(id: string): Promise<void> {
  await api.chat.conversations({ id }).delete();
}

export function historyToAppMessages(history: HistoryMessage[]): AppMessage[] {
  return history.map((msg) => {
    const parts: AppMessagePart[] = [];

    if (msg.text) {
      parts.push({ type: 'text', text: msg.text });
    }

    if (msg.messageType === 'widget_image' && msg.content?.url) {
      parts.push({
        type: 'tool-result',
        toolCallId: msg.content.toolCall?.id || `call_${msg.id}`,
        toolName: msg.content.toolCall?.name || 'generate_image',
        result: {
          url: msg.content.url,
          imageId: msg.content.imageId,
          prompt: msg.content.prompt,
          parentId: msg.content.parentId,
          model: msg.content.model,
          aspectRatio: msg.content.aspectRatio,
          quality: msg.content.quality,
        },
      });
    }

    if (msg.messageType === 'widget_clarify') {
      parts.push({
        type: 'tool-result',
        toolCallId: `call_${msg.id}`,
        toolName: 'clarify',
        result: {
          question: msg.content.question,
          options: msg.content.options,
        },
      });
    }

    if (msg.messageType === 'widget_error' && msg.content?.error) {
      parts.push({
        type: 'tool-result',
        toolCallId: msg.content.toolCall?.id || `call_${msg.id}`,
        toolName: msg.content.toolCall?.name || 'generate_image',
        result: {
          error: msg.content.error,
        },
      });
    }

    return {
      id: msg.id,
      role: msg.role,
      parts,
      createdAt: new Date(msg.createdAt),
    };
  });
}

export function appMessageToUIMessage(msg: AppMessage): UIMessage {
  return {
    id: msg.id,
    role: msg.role,
    parts: msg.parts.map((part) => {
      if (part.type === 'text') {
        return { type: 'text', text: part.text };
      }
      // Fallback for tool-result parts - map to text to satisfy UIMessage type
      return {
        type: 'text',
        text: `[${part.toolName}] ${JSON.stringify(part.result)}`,
      };
    }),
    createdAt: msg.createdAt,
  } as UIMessage;
}
