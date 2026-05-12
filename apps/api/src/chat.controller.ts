import { Elysia, sse, t } from 'elysia';
import { streamChat, persistAssistantMessage } from './chat.service';
import { createImageEditWithMask } from './lib/dashscope';
import { normalizeInpaintPrompt } from './lib/prompt-rewrite';
import { saveImage, getImageById, saveMessage, getOrCreateConversation } from './db/messages';

// 描述式 —— DashScope description_edit_with_mask 把 prompt 当 mask 区域要出现的内容,
// 不是指令。前端必填 prompt 后此默认值不会触发,留作 curl/第三方直调时的安全网。
const DEFAULT_INPAINT_PROMPT = '自然延续周围背景';

export const chatController = new Elysia({ prefix: '/chat' })
  .post(
    '/',
    async function* ({ body }) {
      const { conversationId, input, imageOptions, imageUrl } = body;

      try {
        const { convId, result } = await streamChat(conversationId, input, imageOptions, imageUrl);

        yield sse({
          event: 'conversation-id',
          data: { conversationId: convId },
        });

        let fullText = '';
        const toolCalls: Array<{ toolCallId: string; toolName: string; args: any }> = [];
        const toolResults: Array<{ toolCallId: string; toolName: string; result: any }> = [];
        // qwen "静默拒答"调试: 把每个 stream part 落盘,事后看 LLM 实际产出。
        // 文件名带 convId 以便多对话不互相覆盖。
        const partsLog: any[] = [];

        for await (const part of result.fullStream) {
          partsLog.push({
            t: Date.now(),
            type: part.type,
            ...('text' in part ? { text: part.text } : {}),
            ...('delta' in part ? { delta: part.delta } : {}),
            ...('id' in part ? { id: part.id } : {}),
            ...('toolName' in part ? { toolName: (part as any).toolName } : {}),
            ...('toolCallId' in part ? { toolCallId: (part as any).toolCallId } : {}),
            ...('finishReason' in part ? { finishReason: (part as any).finishReason } : {}),
            ...('error' in part ? { error: String((part as any).error) } : {}),
            ...('warnings' in part ? { warnings: (part as any).warnings } : {}),
            ...('rawValue' in part ? { rawValue: (part as any).rawValue } : {}),
          });
          switch (part.type) {
            case 'text-delta': {
              fullText += part.text;
              yield sse({ event: 'text', data: { text: part.text } });
              break;
            }
            case 'reasoning-delta': {
              yield sse({ event: 'reasoning', data: { text: part.text } });
              break;
            }
            case 'tool-call': {
              const normalized = {
                toolCallId: part.toolCallId,
                toolName: part.toolName,
                args: part.input,
              };
              toolCalls.push(normalized);
              yield sse({ event: 'tool-call-start', data: normalized });
              break;
            }
            case 'tool-result': {
              const normalized = {
                toolCallId: part.toolCallId,
                toolName: part.toolName,
                result: part.output,
              };
              toolResults.push(normalized);
              yield sse({ event: 'tool-result', data: normalized });
              break;
            }
            case 'tool-error':
              yield sse({
                event: 'error',
                data: {
                  message:
                    part.error instanceof Error
                      ? part.error.message
                      : String(part.error),
                },
              });
              break;
            case 'error':
              yield sse({
                event: 'error',
                data: {
                  message:
                    part.error instanceof Error
                      ? part.error.message
                      : typeof part.error === 'string'
                        ? part.error
                        : 'AI 流异常',
                },
              });
              break;
          }
        }

        await persistAssistantMessage(convId, fullText, toolCalls, toolResults);

        // 调试: 流结束后把所有 part 落盘,定位 qwen 静默拒答的根因
        try {
          await Bun.write(
            '/tmp/last-llm-stream.json',
            JSON.stringify(
              {
                convId,
                fullText,
                toolCalls,
                toolResults,
                parts: partsLog,
              },
              null,
              2
            )
          );
        } catch {}

        yield sse({
          event: 'response-complete',
          data: {
            conversationId: convId,
            text: fullText,
            toolCalls: toolCalls.length,
            toolResults: toolResults.length,
          },
        });
      } catch (error) {
        console.error('[chat] /chat handler error:', error);
        const message = error instanceof Error ? error.message : 'AI 服务异常';
        yield sse({ event: 'error', data: { message } });
      }
    },
    {
      body: t.Object({
        conversationId: t.Optional(t.String()),
        input: t.String({ minLength: 1 }),
        imageUrl: t.Optional(t.String()),
        imageOptions: t.Optional(
          t.Object({
            aspectRatio: t.Optional(t.String()),
            quality: t.Optional(t.String()),
            customSize: t.Optional(t.String()),
          })
        ),
      }),
      detail: {
        summary: 'AI 图像对话',
        description: '流式对话接口，支持图像生成、编辑和意图澄清。返回 SSE 事件流。',
      },
    }
  )

  .get(
    '/conversations',
    async () => {
      try {
        const { db, conversations } = await import('@image-task/db');
        const { desc } = await import('drizzle-orm');
        const list = await db
          .select()
          .from(conversations)
          .orderBy(desc(conversations.lastMessageAt))
          .limit(50);
        return {
          conversations: list.map((c) => ({
            id: c.id,
            title: c.title || '新对话',
            updatedAt: c.lastMessageAt,
          })),
        };
      } catch (err: any) {
        console.error('DB ERROR:', err?.message || err);
        return { conversations: [], error: err?.message || String(err) };
      }
    },
    {
      detail: {
        summary: '获取对话列表',
        description: '返回最近 50 条对话',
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
  )

  .post(
    '/inpaint',
    async ({ body }) => {
      const { maskBase64, prompt, imageId, conversationId } = body;

      const parent = await getImageById(imageId);
      if (!parent || !parent.url) {
        return { success: false, error: '未找到原图' };
      }

      const userText = prompt?.trim() || DEFAULT_INPAINT_PROMPT;

      const convId = await getOrCreateConversation(
        conversationId || parent.conversationId || undefined,
        userText.slice(0, 30),
      );

      // 先写 user 消息，让历史回放 / 下一轮 LLM 都能看到这次发起
      await saveMessage({
        conversationId: convId,
        role: 'user',
        messageType: 'text',
        text: userText,
        content: { text: userText },
      });

      const model = process.env.EDIT_MODEL || 'wanx2.1-imageedit';
      // qwen 要求 toolCallId 是 call_xxx 格式，自己造的 id 必须遵守，否则历史里
      // 这一对 assistant tool-call + tool-result 会让模型直接拒答（返回空文本、不调用工具）。
      const toolCallMeta = {
        id: `call_inpaint_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
        name: 'inpaint',
        args: {
          imageId: parent.id,
          instruction: userText,
          maskDescription: '用户手绘遮罩',
        },
      };

      try {
        // userText 是用户原话(可能是指令式如「把xx换成yy」),用于 db / 历史 / UI 显示;
        // apiPrompt 是为 DashScope 归一化后的目标内容描述,仅给 createImageEditWithMask 用。
        // rewriter 接 parent.url 让它看到原图,产出 scene-anchored 描述(直调测试证实必须有主体锚定)。
        const apiPrompt = await normalizeInpaintPrompt(userText, parent.url);
        const url = await createImageEditWithMask(parent.url, maskBase64, apiPrompt);

        const saved = await saveImage({
          conversationId: convId,
          url,
          prompt: userText,
          parentId: parent.id,
          editType: 'inpaint',
          status: 'success',
        });

        // 写 assistant widget_image：带 toolCall 元数据，
        // dbMessagesToModelMessages 会把它重建成 tool-call + tool-result 给 LLM
        await saveMessage({
          conversationId: convId,
          role: 'assistant',
          messageType: 'widget_image',
          text: '',
          content: {
            imageId: saved.id,
            url,
            prompt: userText,
            parentId: parent.id,
            model,
            toolCall: toolCallMeta,
          },
        });

        return {
          success: true,
          imageId: saved.id,
          url,
          parentId: parent.id,
          prompt: userText,
          model,
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : '生成失败';
        await saveMessage({
          conversationId: convId,
          role: 'assistant',
          messageType: 'widget_error',
          text: '',
          content: {
            error: message,
            toolCall: toolCallMeta,
          },
        });
        return { success: false, error: message };
      }
    },
    {
      body: t.Object({
        imageUrl: t.String(),
        maskBase64: t.String(),
        prompt: t.Optional(t.String()),
        imageId: t.String(),
        conversationId: t.Optional(t.String()),
      }),
      detail: {
        summary: '局部重绘',
        description: '基于用户手绘遮罩对图像进行局部编辑',
      },
    }
  )

  .delete(
    '/conversations/:id',
    async ({ params }) => {
      const { deleteConversation } = await import('./db/messages');
      await deleteConversation(params.id);
      return { success: true };
    },
    {
      params: t.Object({
        id: t.String(),
      }),
      detail: {
        summary: '删除对话',
        description: '删除指定对话及其所有消息和图像',
      },
    }
  );
