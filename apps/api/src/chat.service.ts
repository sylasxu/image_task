import { streamText, extractReasoningMiddleware, wrapLanguageModel, type ModelMessage, type AssistantContent } from 'ai';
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
const UUID_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

async function maybeInjectImageId(convId: string, input: string): Promise<string> {
  if (!EDIT_KEYWORDS.test(input) || input.includes('imageId=') || UUID_PATTERN.test(input)) {
    return input;
  }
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

const SYSTEM_PROMPT_BODY = `你是 Image Agent，一个智能图像生成与编辑助手。

核心能力：
1. 文生图：根据用户描述生成图像
2. 图像编辑：对已有图像进行局部修改或风格转换
3. 意图澄清：当用户描述模糊时，主动追问获取必要信息

工作原则：
- **强制工具调用**：任何与图像相关的用户请求，必须调用 generate_image / inpaint / clarify 三个工具之一，**严禁用纯文本直接回应需求**。
- **调用工具前严禁输出解释性文字**：当你决定调用工具时，不要先输出"用户意图是..."、"根据原则..."、"让我来..."、"正在为您生成..."等分析性或过渡性文字。直接调用工具，不要有任何前置旁白。工具的执行结果会自动展示给用户，你不需要替工具做铺垫或总结。
- 用户说"画一张..."、"生成..."、"创建..."、明确说明要画什么 → 调用 generate_image
- 用户说"把XX改成YY"、"修改..."、"删掉..." → 调用 inpaint
- 用户描述不够具体 → 调用 clarify。判定标准:用户输入**只给了主体**(如"画只猫"、"日落"、"机器人")但**没有补充风格/场景/构图/氛围**任意一项,就算不够具体。**必须**在 \`options\` 字段填 3-5 个**针对该主体**的可一键采纳方向,每个方向都要把主体和风格/场景结合起来(例:用户说"画只猫" → ["戴墨镜的橘猫趴在窗台抽烟", "水墨写意黑猫卧于松石间", "赛博朋克机械猫在霓虹巷弄", "毛绒绒白猫坐在落日草地上", "蒸汽朋克绅士猫戴礼帽"])。完全没说画什么(如"画张图")也走 clarify,options 给跨主题的方向。
- 用户描述已包含**主体 + 至少一项细节**(风格 / 场景 / 构图 / 色调 / 氛围 任一)→ 直接 generate_image,不要 clarify。例:"穿西装的猫"(主体+服饰)、"日落时的山"(主体+场景)、"水墨风格的鱼"(主体+风格)。
- **clarify 严禁追问用户已经预设的参数**(画面比例 / 画质,见下方"用户预设")。clarify 只问"画什么"、"什么风格"这类内容问题。
- 多轮澄清：如果上一条 assistant 消息是 clarify 工具调用，那么用户的本轮输入就是对那次追问的补充。
  必须把它和之前的原始诉求合并，直接调用 generate_image / inpaint，不要再 clarify 同一件事。
- **每次新的 user 消息都是独立请求**：即使用户的描述与历史中某条消息完全相同或高度相似，也必须重新调用对应的工具生成新内容。绝不允许因为"刚才已回答过类似问题"而跳过工具调用、返回空响应——用户每次发送都期望得到新的图像或新的回复。
- 每次编辑都会生成新版本，保留历史版本链
- 当你之前调用 generate_image 生成了图像并获得 imageId 后，如果用户要求对该图像进行修改，请使用那个 imageId 调用 inpaint，不要重新生成
- 对话历史中会保留 imageId 信息供你参考
- 请始终使用中文回复用户，图像生成或编辑完成后请用中文简短说明结果
- **极其重要**：调用 generate_image 时，prompt 必须保持用户的原始描述语言，不要做任何翻译。万相模型原生支持多语言 prompt，翻译会降低生成质量。
- **内部思考必须用 <think> 标签包裹**：当你需要在回复前进行分析、推理、回顾历史或评估用户意图时，这些思考过程必须写在 <think>...</think> 标签内部。例如：<think>用户只说\"来个图\"，意图模糊，需要 clarify...</think>。标签内的内容不会展示给用户，只有标签外的文字才是面向用户的正式回复。
- 严禁在 <think> 标签外输出分析性、推理性的文字。`;

function buildSystemPrompt(
  imageOptions?: { aspectRatio?: string; quality?: string; customSize?: string }
): string {
  const ratio = imageOptions?.aspectRatio || '智能(由模型自动决定)';
  const quality = imageOptions?.quality || '2K';
  const customSize = imageOptions?.customSize
    ? `，自定义尺寸 ${imageOptions.customSize}`
    : '';
  // 用户预设放最前面,且单独一段,让 LLM 注意到这些参数已经定下来,
  // 避免 clarify 时再次追问比例/画质(实测 qwen-plus 不带这段会反复问)
  return `# 用户预设(直接使用,严禁追问以下任何一项)
- 画面比例: ${ratio}${customSize}
- 画质: ${quality}

${SYSTEM_PROMPT_BODY}

当前时间：${new Date().toLocaleString('zh-CN')}`;
}

function dbMessagesToModelMessages(dbMessages: Message[]): ModelMessage[] {
  const sorted = dbMessages.sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );
  const result: ModelMessage[] = [];

  for (const msg of sorted) {
    if (msg.role === 'user') {
      result.push({ role: 'user', content: msg.text || '' });
      continue;
    }

    if (msg.role === 'assistant') {
      const text = msg.text || '';

      if (msg.content?.toolCall) {
        const tc = msg.content.toolCall;

        // assistant 消息：text + tool-call part.
        // qwen-plus 在历史里看到 assistant content 只有 tool-call、没有 text 部分时,
        // 下一轮会静默拒答(stream 直接 close、没 error 没文本)。/chat/inpaint
        // 路由 saveMessage 时 text=''，回放到 LLM 必须补一句占位 text。
        const assistantContent: AssistantContent = [];
        const stubText =
          text ||
          (tc.name === 'inpaint'
            ? '好的，正在编辑图像…'
            : tc.name === 'generate_image'
              ? '好的，正在生成图像…'
              : '好的');
        assistantContent.push({ type: 'text', text: stubText });
        assistantContent.push({
          type: 'tool-call',
          toolCallId: tc.id,
          toolName: tc.name,
          input: tc.args ?? {},
        } as any);
        result.push({ role: 'assistant', content: assistantContent });

        // tool 结果消息
        const outputValue = msg.content.imageId
          ? {
              success: true,
              imageId: msg.content.imageId,
              url: msg.content.url,
              prompt: msg.content.prompt,
              parentId: msg.content.parentId,
              model: msg.content.model,
              aspectRatio: msg.content.aspectRatio,
              quality: msg.content.quality,
            }
          : msg.content.question
            ? {
                success: true,
                question: msg.content.question,
                options: msg.content.options,
              }
            : msg.content.error
              ? {
                  success: false,
                  error: msg.content.error,
                }
              : {};

        result.push({
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: tc.id,
              toolName: tc.name,
              output: { type: 'json' as const, value: outputValue },
            } as any,
          ],
        });
        continue;
      }

      // 上一轮 LLM 静默拒答时 persistAssistantMessage 落库的 text='' 的 assistant 行,
      // 回放进历史里会让 qwen 继续静默拒答,形成死循环。跳过空 assistant 让对话能恢复。
      if (!text.trim()) continue;
      result.push({ role: 'assistant', content: text });
    }
  }

  return result;
}

export async function streamChat(
  conversationId: string | undefined,
  input: string,
  imageOptions?: { aspectRatio?: string; quality?: string; customSize?: string },
  imageUrl?: string
): Promise<{ convId: string; result: any }> {
  const title = input.length > 30 ? input.slice(0, 30) + '…' : input;
  const convId = await getOrCreateConversation(conversationId, title);

  const priorHistory = await loadConversationMessages(convId);
  const historyMessages = dbMessagesToModelMessages(priorHistory);

  await saveMessage({
    conversationId: convId,
    role: 'user',
    messageType: 'text',
    text: input,
    content: { text: input },
  });

  const augmentedInput = await maybeInjectImageId(convId, input);

  const currentMessage: ModelMessage = imageUrl
    ? {
        role: 'user',
        content: [
          { type: 'image', image: imageUrl },
          { type: 'text', text: augmentedInput },
        ],
      }
    : {
        role: 'user',
        content: augmentedInput,
      };

  const allMessages: ModelMessage[] = [...historyMessages, currentMessage];

  await Bun.write('/tmp/last-llm-messages.json', JSON.stringify(allMessages, null, 2));

  const toolContext = { conversationId: convId, imageOptions, referenceImage: imageUrl };

  // DashScope OpenAI 兼容层只接受 role=user/assistant/system/function,不认 Responses API
  // 的 role="tool"。`@ai-sdk/openai@3.x` 默认 `openai(modelId)` 走 Responses API,
  // 多轮 tool-use 喂到 DashScope 会被 400 拒绝(InternalError.Algo.InvalidParameter)。
  // 显式用 `.chat()` 切到 Chat Completions API,消息序列化成 DashScope 能吃的格式。
  const result = streamText({
    model: wrapLanguageModel({
      model: openai.chat(process.env.LLM_MODEL || 'qwen-plus'),
      middleware: extractReasoningMiddleware({ tagName: 'think' }),
    }),
    system: buildSystemPrompt(imageOptions),
    messages: allMessages,
    tools: {
      generate_image: generateImageTool(toolContext),
      inpaint: inpaintTool(toolContext),
      clarify: clarifyTool(toolContext),
    },
    // 调试: 让 raw SSE chunk 透出来,partsLog 能看到 DashScope 实际返回的字节
    // (ai-sdk v6 finishReason='error' 时不一定透传 error part,从 raw 拿才稳)
    includeRawChunks: true,
    onError({ error }) {
      const detail =
        error instanceof Error
          ? `${error.name}: ${error.message}${error.stack ? '\n' + error.stack : ''}`
          : JSON.stringify(error);
      console.error('[chat] streamText onError:', detail);
      try {
        Bun.write('/tmp/last-llm-error.json', JSON.stringify({ error: detail }, null, 2));
      } catch {}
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
  // qwen 静默拒答时 streamText 会返回 text=''/toolCalls=[]/toolResults=[]。
  // 把这种空回复落库会污染历史(下一轮 LLM 看到 assistant content='' 又静默拒答)。
  // 直接跳过保存,前端从 SSE response-complete 已能感知失败。
  const hasTools = (toolCalls?.length ?? 0) > 0 || (toolResults?.length ?? 0) > 0;
  if (!text && !hasTools) {
    console.warn('[chat] skip persisting empty assistant message for conv', convId);
    return;
  }

  let messageType: 'text' | 'widget_image' | 'widget_clarify' | 'widget_error' = 'text';
  // 只要调用了工具,LLM 的 text 就是冗余旁白(分析/铺垫/过渡),不保存
  const effectiveText = hasTools ? '' : text;
  let content: Record<string, any> = { text: effectiveText };

  if (toolResults && toolResults.length > 0) {
    const lastResult = toolResults[toolResults.length - 1];
    const lastCall = toolCalls?.find((tc) => tc.toolCallId === lastResult.toolCallId);
    const toolCallMeta = lastCall
      ? { id: lastCall.toolCallId, name: lastCall.toolName, args: lastCall.args }
      : undefined;

    if (lastResult.result?.error) {
      messageType = 'widget_error';
      content = {
        text: effectiveText,
        error: lastResult.result.error,
        toolCall: toolCallMeta,
      };
    } else if (lastResult.result?.url) {
      messageType = 'widget_image';
      content = {
        text: effectiveText,
        imageId: lastResult.result.imageId,
        url: lastResult.result.url,
        prompt: lastResult.result.prompt,
        parentId: lastResult.result.parentId,
        model: lastResult.result.model,
        aspectRatio: lastResult.result.aspectRatio,
        quality: lastResult.result.quality,
        toolCall: toolCallMeta,
      };
    } else if (lastResult.result?.question) {
      messageType = 'widget_clarify';
      content = {
        text: effectiveText,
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
