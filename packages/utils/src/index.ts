import type { JSONSchema7 } from '@ai-sdk/provider'
import type { TSchema } from '@sinclair/typebox';

/**
 * 将 TypeBox Schema 转换为纯 JSON Schema
 */
export function toJsonSchema<T extends TSchema>(schema: T): JSONSchema7 {
  return JSON.parse(JSON.stringify(schema));
}
