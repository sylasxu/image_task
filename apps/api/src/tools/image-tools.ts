import { t } from 'elysia';
import { createTool } from './create-tool';
import type { ToolContext } from './create-tool';
import { createT2I, createImageEdit } from '../lib/dashscope';
import { saveImage, getImageById } from '../db/messages';

function aspectToSize(aspectRatio?: string): string {
  switch (aspectRatio) {
    case '16:9': return '1280*720';
    case '9:16': return '720*1280';
    case '4:3': return '1024*768';
    case '3:4': return '768*1024';
    case '1:1':
    default: return '1024*1024';
  }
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
      const url = await createT2I(finalPrompt, aspectToSize(params.aspectRatio));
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
