import type { JSONSchema7 } from '@ai-sdk/provider';
import type { TSchema } from '@sinclair/typebox';
import { tool, jsonSchema } from 'ai';

export interface ToolContext {
  conversationId: string;
  imageOptions?: {
    aspectRatio?: string;
    quality?: string;
    customSize?: string;
  };
  referenceImage?: string;
}

export interface ToolConfig<TParams, TResult> {
  name: string;
  description: string;
  parameters: TSchema;
  execute: (params: TParams, context: ToolContext) => Promise<TResult>;
}

export function toJsonSchema<T extends TSchema>(schema: T): JSONSchema7 {
  return JSON.parse(JSON.stringify(schema));
}

export function createTool<TParams, TResult>(
  config: ToolConfig<TParams, TResult>,
  context: ToolContext
) {
  return tool({
    description: config.description,
    inputSchema: jsonSchema<TParams>(toJsonSchema(config.parameters)) as any,
    execute: async (params: TParams) => {
      try {
        return await config.execute(params, context);
      } catch (error) {
        console.error(`[${config.name}] Error:`, error);
        return { error: error instanceof Error ? error.message : '执行失败' };
      }
    },
  } as any);
}
