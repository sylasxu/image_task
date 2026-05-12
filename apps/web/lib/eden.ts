import { treaty } from '@elysiajs/eden';
import type { App } from '@image-task/api';

export const api = treaty<App>(
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:1115'
);
