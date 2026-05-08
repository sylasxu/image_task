import { streamText, convertToModelMessages, type UIMessage } from 'ai';
import { createOpenAI } from '@ai-sdk/openai';
import { db, images, type Message } from '@image-task/db';
import { eq, desc } from 'drizzle-orm';
import { generateImageTool, inpaintTool, clarifyTool } from './tools/image-tools';
import {
  getOrCreateConversation,
  loadConversationMessages,
  saveMessage,
} from './db/messages';

const EDIT_KEYWORDS = /编辑|修改|改成|换成|改一下|调整|换个|变|变成|改为/;

async function maybeInjectImageId(convId: string, input: string): Promise<string> {
  if (!EDIT_KEYWORDS.test(input) || input.includes('imageId=')) return input;
  const [latest] = await db.select().from(images)
    .where(eq(images.conversationId, convId))
    .orderBy(desc(images.createdAt))
    .limit(1);
  if (latest) {
    return `${input}（请使用 imageId=${latest.id} 调用 inpaint）`;
  }
  return input;
}

const openai = createOpenAI({
  apiKey: process.env.DASHSCOPE_API_KEY!,
  baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
});

const SYSTEM_PROMPT = `你是 AI Image Studio，一个智能图像生成与编辑助手。

核心能力：
1. 文生图：根据用户描述生成图像
2. 图像编辑：对已有图像进行局部修改或风格转换
3. 意图澄清：当用户描述模糊时，主动追问获取必要信息

工作原则：
- 用户说"画一张..."、"生成..."、"创建..." → 调用 generate_image
- 用户说"把XX改成YY"、"修改..."、"删掉..." → 调用 inpaint
- 用户描述模糊、缺少关键信息 → 调用 clarify 追问
- 每次编辑都会生成新版本，保留历史版本链
- 当你之前调用 generate_image 生成了图像并获得 imageId 后，如果用户要求对该图像进行修改，请使用那个 imageId 调用 inpaint，不要重新生成
- 对话历史中会保留 imageId 信息供你参考

当前时间：${new Date().toLocaleString('zh-CN')}`;

function dbMessagesToUIMessages(dbMessages: Message[]): UIMessage[] {
  return dbMessages
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
    .map((msg) => {
      let text = msg.text || '';
      if (msg.role === 'assistant' && msg.messageType === 'widget_image' && msg.content?.imageId) {
        text = text || `已完成图像操作，imageId: ${msg.content.imageId}`;
      }

      const parts: UIMessage['parts'] = [{ type: 'text' as const, text }];

      // 重建 tool-invocation part，让 convertToModelMessages 生成标准的 OpenAI tool_call 历史
      if (msg.role === 'assistant' && msg.content?.toolCall) {
        const tc = msg.content.toolCall;
        const result = msg.content.imageId
          ? {
              success: true,
              imageId: msg.content.imageId,
              url: msg.content.url,
              prompt: msg.content.prompt,
              parentId: msg.content.parentId,
            }
          : msg.content.question
            ? {
                success: true,
                question: msg.content.question,
                options: msg.content.options,
              }
            : {};
        parts.push({
          type: 'tool-invocation',
          toolInvocation: {
            state: 'result',
            toolCallId: tc.id,
            toolName: tc.name,
            args: tc.args,
            result,
          },
        } as any);
      }

      return { id: msg.id, role: msg.role, parts };
    });
}

export async function streamChat(
  conversationId: string | undefined,
  input: string
): Promise<{ convId: string; result: any }> {
  const convId = await getOrCreateConversation(conversationId);

  await saveMessage({
    conversationId: convId,
    role: 'user',
    messageType: 'text',
    text: input,
    content: { text: input },
  });

  const history = await loadConversationMessages(convId);
  const uiMessages = dbMessagesToUIMessages(history);

  const augmentedInput = await maybeInjectImageId(convId, input);

  const currentMessage: UIMessage = {
    id: `msg_${Date.now()}`,
    role: 'user',
    parts: [{ type: 'text', text: augmentedInput }],
  };

  const allMessages = [...uiMessages, currentMessage];
  const modelMessages = await convertToModelMessages(allMessages);

  const toolContext = { conversationId: convId };

  const result = streamText({
    model: openai(process.env.LLM_MODEL || 'qwen-plus'),
    system: SYSTEM_PROMPT,
    messages: modelMessages,
    tools: {
      generate_image: generateImageTool(toolContext),
      inpaint: inpaintTool(toolContext),
      clarify: clarifyTool(toolContext),
    },
  });

  return { convId, result };
}

export async function persistAssistantMessage(
  convId: string,
  text: string,
  toolCalls?: any[],
  toolResults?: any[]
) {
  let messageType: 'text' | 'widget_image' | 'widget_clarify' | 'widget_error' = 'text';
  let content: Record<string, any> = { text };

  if (toolResults && toolResults.length > 0) {
    const lastResult = toolResults[toolResults.length - 1];
    const lastCall = toolCalls?.find((tc) => tc.toolCallId === lastResult.toolCallId);
    const toolCallMeta = lastCall
      ? { id: lastCall.toolCallId, name: lastCall.toolName, args: lastCall.args }
      : undefined;

    if (lastResult.result?.url) {
      messageType = 'widget_image';
      content = {
        text,
        imageId: lastResult.result.imageId,
        url: lastResult.result.url,
        prompt: lastResult.result.prompt,
        parentId: lastResult.result.parentId,
        toolCall: toolCallMeta,
      };
      // images 表已由 tool 内部写入，此处不再重复 save
    } else if (lastResult.result?.question) {
      messageType = 'widget_clarify';
      content = {
        text,
        question: lastResult.result.question,
        options: lastResult.result.options,
        toolCall: toolCallMeta,
      };
    }
  }

  await saveMessage({
    conversationId: convId,
    role: 'assistant',
    messageType,
    text,
    content,
  });
}
