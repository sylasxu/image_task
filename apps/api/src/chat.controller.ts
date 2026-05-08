import { Elysia, t } from 'elysia';
import { streamChat, persistAssistantMessage } from './chat.service';

export const chatController = new Elysia({ prefix: '/chat' })
  .post(
    '/',
    async ({ body, set }) => {
      const { conversationId, input } = body;

      const { convId, result } = await streamChat(conversationId, input);

      let fullText = '';
      const toolCalls: any[] = [];
      const toolResults: any[] = [];

      const stream = new ReadableStream({
        async start(controller) {
          try {
            const send = (event: string, data: any) => {
              controller.enqueue(
                new TextEncoder().encode(
                  `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
                )
              );
            };

            send('conversation-id', { conversationId: convId });

            for await (const textDelta of result.textStream) {
              fullText += textDelta;
              send('text', { text: textDelta });
            }

            const final = await result;
            const calls = await final.toolCalls;
            const results = await final.toolResults;

            if (calls) {
              for (const tc of calls) toolCalls.push(tc);
            }
            if (results) {
              for (const tr of results) toolResults.push(tr);
            }

            for (const tr of toolResults) {
              send('tool-result', tr);
            }

            send('response-complete', {
              conversationId: convId,
              text: fullText,
              toolCalls: toolCalls.length,
              toolResults: toolResults.length,
            });

            await persistAssistantMessage(convId, fullText, toolCalls, toolResults);

            controller.close();
          } catch (error) {
            const message = error instanceof Error ? error.message : 'AI 服务异常';
            controller.enqueue(
              new TextEncoder().encode(
                `event: error\ndata: ${JSON.stringify({ message })}\n\n`
              )
            );
            controller.close();
          }
        },
      });

      set.headers['Content-Type'] = 'text/event-stream';
      set.headers['Cache-Control'] = 'no-cache';
      set.headers['Connection'] = 'keep-alive';

      return stream;
    },
    {
      body: t.Object({
        conversationId: t.Optional(t.String()),
        input: t.String({ minLength: 1 }),
      }),
      detail: {
        summary: 'AI 图像对话',
        description: '流式对话接口，支持图像生成、编辑和意图澄清。返回 SSE 事件流。',
      },
    }
  )

  .get(
    '/history',
    async ({ query }) => {
      const { conversationId } = query;
      if (!conversationId) return { messages: [] };

      const { loadConversationMessages } = await import('./db/messages');
      const msgs = await loadConversationMessages(conversationId);
      return {
        messages: msgs.reverse().map((m) => ({
          id: m.id,
          role: m.role,
          messageType: m.messageType,
          text: m.text,
          content: m.content,
          createdAt: m.createdAt,
        })),
      };
    },
    {
      query: t.Object({
        conversationId: t.String(),
      }),
    }
  );
