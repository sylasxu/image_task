import { t } from 'elysia';
import { createTool } from './create-tool';
import type { ToolContext } from './create-tool';
import { createT2I, createImageEdit } from '../lib/dashscope';
import { saveImage, getImageById } from '../db/messages';

const RATIO_MAP: Record<string, [number, number]> = {
  '21:9': [21, 9],
  '16:9': [16, 9],
  '3:2': [3, 2],
  '4:3': [4, 3],
  '1:1': [1, 1],
  '3:4': [3, 4],
  '2:3': [2, 3],
  '9:16': [9, 16],
};

// wan2.7-image 总像素上限 2048×2048，下限 768×768，宽高比 [1:8, 8:1]
const MAX_TOTAL = 2048 * 2048;
const MIN_TOTAL = 768 * 768;
const MAX_SIDE = 2048;

const QUALITY_TARGET: Record<string, number> = {
  '1K': 1024 * 1024,
  '2K': 2048 * 2048,
  // 4K 仅 wan2.7-image-pro 支持，前端已 disable；这里降级到 2K 以防绕过
  '4K': 2048 * 2048,
};

function resolveImageSize(opts: ToolContext['imageOptions']): string | undefined {
  const aspectRatio = opts?.aspectRatio;
  const quality = opts?.quality ?? '2K';
  const customSize = opts?.customSize;

  if (customSize) {
    const match = /^(\d+)\s*[*x×]\s*(\d+)$/.exec(customSize.trim());
    if (!match) throw new Error(`无效的自定义尺寸：${customSize}`);
    const w = Number(match[1]);
    const h = Number(match[2]);
    const total = w * h;
    const ratio = w / h;
    if (total > MAX_TOTAL) throw new Error(`总像素 ${total} 超过上限 ${MAX_TOTAL}`);
    if (total < MIN_TOTAL) throw new Error(`总像素 ${total} 低于下限 ${MIN_TOTAL}`);
    if (ratio < 1 / 8 || ratio > 8) throw new Error(`宽高比 ${w}:${h} 超出 [1:8, 8:1]`);
    return `${w}*${h}`;
  }

  if (!aspectRatio || aspectRatio === 'auto' || aspectRatio === 'custom') return undefined;

  const ratio = RATIO_MAP[aspectRatio];
  if (!ratio) return undefined;
  const target = QUALITY_TARGET[quality] ?? QUALITY_TARGET['2K'];
  const [a, b] = ratio;
  const k = Math.sqrt(target / (a * b));
  let w = Math.round(a * k);
  let h = Math.round(b * k);

  // clamp to max side while preserving ratio
  if (w > MAX_SIDE || h > MAX_SIDE) {
    const scale = MAX_SIDE / Math.max(w, h);
    w = Math.round(w * scale);
    h = Math.round(h * scale);
  }

  return `${w}*${h}`;
}

const generateImageSchema = t.Object({
  prompt: t.String({ description: '图像描述' }),
  style: t.Optional(t.String({ description: '风格，如：写实、动漫、油画' })),
  aspectRatio: t.Optional(t.String({ description: '比例，如：1:1, 16:9, 9:16' })),
});

type GenerateImageParams = typeof generateImageSchema.static;

export function generateImageTool(context: ToolContext) {
  return createTool({
    name: 'generate_image',
    description: '根据用户描述生成图像。当用户要求"画一张图"、"生成图像"、"创建一个图片"时调用。',
    parameters: generateImageSchema,
    execute: async (params: GenerateImageParams) => {
      const finalPrompt = params.style
        ? `${params.prompt}，${params.style}风格`
        : params.prompt;
      const optionsForSize = {
        ...(context.imageOptions ?? {}),
        aspectRatio:
          context.imageOptions?.aspectRatio ?? params.aspectRatio,
      };
      const size = resolveImageSize(optionsForSize);
      const url = await createT2I(finalPrompt, size, context.referenceImage);
      const saved = await saveImage({
        conversationId: context.conversationId,
        url,
        prompt: finalPrompt,
        editType: 'generate',
        status: 'success',
      });
      return {
        success: true,
        imageId: saved.id,
        url,
        prompt: finalPrompt,
        model: process.env.T2I_MODEL || 'wan2.7-image',
        aspectRatio:
          context.imageOptions?.aspectRatio ?? params.aspectRatio ?? 'auto',
        quality: context.imageOptions?.quality ?? '2K',
        size,
      };
    },
  }, context);
}

const inpaintSchema = t.Object({
  imageId: t.String({ description: '要编辑的图像ID' }),
  maskDescription: t.String({ description: '要修改的区域描述，如："左上角的天空"、"人物的衣服"' }),
  instruction: t.String({ description: '修改指令，如："把天空换成晚霞"、"把衣服变成红色"' }),
});

type InpaintParams = typeof inpaintSchema.static;

export function inpaintTool(context: ToolContext) {
  return createTool({
    name: 'inpaint',
    description: '对已有图像进行局部编辑。当用户说"把XX改成YY"、"删掉XX"、"修改XX"时调用。',
    parameters: inpaintSchema,
    execute: async (params: InpaintParams) => {
      const parent = await getImageById(params.imageId);
      if (!parent) {
        throw new Error(`未找到 imageId=${params.imageId} 的图像`);
      }
      if (!parent.url) {
        throw new Error('原图没有 url，无法编辑');
      }
      const prompt = `${params.instruction}（修改区域：${params.maskDescription}）`;
      const url = await createImageEdit(parent.url, prompt, 'description_edit');
      const saved = await saveImage({
        conversationId: context.conversationId,
        url,
        prompt,
        parentId: parent.id,
        editType: 'inpaint',
        status: 'success',
      });
      return {
        success: true,
        imageId: saved.id,
        url,
        parentId: parent.id,
        instruction: params.instruction,
        prompt,
        model: process.env.EDIT_MODEL || 'wanx2.1-imageedit',
        aspectRatio: context.imageOptions?.aspectRatio ?? 'auto',
        quality: context.imageOptions?.quality ?? '2K',
      };
    },
  }, context);
}

const clarifySchema = t.Object({
  question: t.String({ description: '追问用户的问题' }),
  options: t.Optional(t.Array(t.String(), { description: '可选方案列表' })),
});

type ClarifyParams = typeof clarifySchema.static;

export function clarifyTool(context: ToolContext) {
  return createTool({
    name: 'clarify',
    description: '当用户意图模糊、缺少必要参数、或描述不清楚时，主动追问用户以获取更多信息。',
    parameters: clarifySchema,
    execute: async (params: ClarifyParams) => ({
      success: true,
      question: params.question,
      options: params.options || [],
    }),
  }, context);
}
