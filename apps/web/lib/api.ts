import type { UIMessage } from 'ai';

export interface ChatCallbacks {
  onConversationId?: (id: string) => void;
  onTextDelta?: (text: string) => void;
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

export async function streamChat(
  input: string,
  conversationId: string | undefined,
  callbacks: ChatCallbacks
) {
  const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:1115'}/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ input, conversationId }),
  });

  if (!res.ok || !res.body) {
    callbacks.onError?.('网络请求失败');
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n\n');
    buffer = lines.pop() || '';

    for (const block of lines) {
      const eventMatch = block.match(/^event: (\w+)/m);
      const dataMatch = block.match(/^data: (.+)$/m);
      if (!eventMatch || !dataMatch) continue;

      const event = eventMatch[1];
      const data = JSON.parse(dataMatch[1]);

      switch (event) {
        case 'conversation-id':
          callbacks.onConversationId?.(data.conversationId);
          break;
        case 'text':
          callbacks.onTextDelta?.(data.text);
          break;
        case 'tool-result':
          callbacks.onToolResult?.(data);
          break;
        case 'response-complete':
          callbacks.onComplete?.(data.text);
          break;
        case 'error':
          callbacks.onError?.(data.message);
          break;
      }
    }
  }
}

export async function loadHistory(conversationId: string): Promise<HistoryMessage[]> {
  const res = await fetch(
    `${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:1115'}/chat/history?conversationId=${conversationId}`
  );
  if (!res.ok) return [];
  const data = await res.json();
  return data.messages || [];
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
