export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  messageType: string;
  text: string | null;
  content: Record<string, any>;
  createdAt: string;
}

export interface ChatCallbacks {
  onConversationId?: (id: string) => void;
  onTextDelta?: (text: string) => void;
  onToolResult?: (result: any) => void;
  onComplete?: (text: string) => void;
  onError?: (message: string) => void;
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

export async function loadHistory(conversationId: string): Promise<ChatMessage[]> {
  const res = await fetch(
    `${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:1115'}/chat/history?conversationId=${conversationId}`
  );
  if (!res.ok) return [];
  const data = await res.json();
  return data.messages || [];
}
