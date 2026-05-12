import { generateText } from 'ai';
import { createOpenAI } from '@ai-sdk/openai';

// DashScope description_edit_with_mask 的 prompt 字段是 mask 区域的"目标内容描述",
// 不是指令(参考 https://www.alibabacloud.com/help/en/model-studio/wanx-image-edit-api-reference)。
// 直调测试发现:必须把目标内容锚定到原图主体/场景上(如"小猫怀里")才能稳定出图;
// 纯抽象描述("一个棕色钱包")会被模型保守渲染成灰色织物。所以这里用 qwen-vl 多模态,
// 把原图一并喂给改写器,让它产出 scene-anchored 描述。
// 失败 / 超时直接回退原文本,不阻断生成。

const client = createOpenAI({
  apiKey: process.env.DASHSCOPE_API_KEY!,
  baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
});

const SYSTEM_PROMPT = `你是图像局部重绘 prompt 改写器。你会看到一张待编辑的原图,以及用户对蒙版区域的描述。
用户描述可能是:
- 指令式: 「把xx换成yy」「删掉xx」(把动作应用到原图主体上)
- 描述式: 「一只柴犬」「一个钱包」(把这个目标内容放进原图场景)

任务: 输出 15~40 字的目标内容描述,只描述蒙版区域最终应出现什么。
要求:
- 仔细观察原图,识别其主体、场景、光线、色调
- 必须把目标内容融入原图: 用原图主体的位置(如"小猫怀里"、"桌面中央")锚定,或显式声明与原图风格/光线一致
- 包含 1~2 个视觉细节(颜色、材质、姿态)
- 禁止「把/换成/改成/删掉/修改/替换」等动词
- 禁止解释、引号、前缀、markdown
- 仅在输出栏放最终描述,不要多余文字

示例(假设原图是一只穿西装的猫):
用户输入「把选中部分换成钱包」  → 小猫怀里抱着一个棕色皮质钱包,皮革光滑,与西装色调一致
用户输入「删掉这里」           → 自然延续的背景,光线和色调与原图一致
用户输入「戴帽子」             → 小猫头顶戴一顶红色针织帽,色调与西装协调
用户输入「一只白色柴犬」        → 一只白色柴犬坐在小猫旁边,毛发蓬松,光线与原图一致
用户输入「一杯咖啡」           → 桌面上一杯冒着热气的咖啡,色调暖黄,与原场景融合`;

export async function normalizeInpaintPrompt(
  userText: string,
  sourceImageUrl: string,
): Promise<string> {
  const trimmed = userText.trim();
  if (!trimmed) return trimmed;

  try {
    const { text } = await generateText({
      model: client.chat(process.env.REWRITE_MODEL || 'qwen-vl-plus'),
      system: SYSTEM_PROMPT,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', image: sourceImageUrl },
            { type: 'text', text: `用户原话: ${trimmed}` },
          ],
        },
      ],
      maxOutputTokens: 120,
      temperature: 0.4,
      abortSignal: AbortSignal.timeout(8000),
    });
    const cleaned = text.trim().replace(/^["'「『]+|["'」』]+$/g, '');
    return cleaned || trimmed;
  } catch (err) {
    console.warn('[inpaint] prompt rewrite fallback to raw:', err);
    return trimmed;
  }
}
