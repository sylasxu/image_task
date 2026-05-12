// DashScope 客户端：文生图（wan2.7-image）+ 图像编辑（wanx2.1-imageedit）
const DASHSCOPE_API_KEY = process.env.DASHSCOPE_API_KEY!;
const DASHSCOPE_BASE = process.env.DASHSCOPE_API_BASE || 'https://dashscope.aliyuncs.com';

interface AsyncTaskResponse {
  output: { task_id: string };
}

interface TaskResult {
  output: {
    task_status: 'PENDING' | 'RUNNING' | 'SUCCEEDED' | 'FAILED';
    task_trace_id?: string;
    // wanx2.1-imageedit / wanx2.1-t2i 等旧端点的响应字段
    results?: Array<{ url: string }>;
    // wan2.7-image 异步端点（image-generation/generation）的响应字段
    choices?: Array<{
      message?: {
        content?: Array<{ image?: string; type?: string }>;
      };
    }>;
    message?: string;
    code?: string;
  };
}

function extractImageUrl(output: TaskResult['output']): string | undefined {
  const fromChoices = output.choices?.[0]?.message?.content?.find((c) => c.image)?.image;
  if (fromChoices) return fromChoices;
  return output.results?.[0]?.url;
}

async function submitTask(endpoint: string, body: Record<string, any>): Promise<string> {
  const resp = await fetch(`${DASHSCOPE_BASE}${endpoint}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${DASHSCOPE_API_KEY}`,
      'Content-Type': 'application/json',
      'X-DashScope-Async': 'enable',
    },
    body: JSON.stringify(body),
  });
  if (!resp.ok) {
    const text = await resp.text().catch(() => '');
    throw new Error(`DashScope submit failed: ${resp.status} ${text}`);
  }
  const data = (await resp.json()) as AsyncTaskResponse;
  return data.output.task_id;
}

async function pollTask(taskId: string): Promise<string> {
  const url = `${DASHSCOPE_BASE}/api/v1/tasks/${taskId}`;
  const maxAttempts = 60; // ~2 min
  for (let i = 0; i < maxAttempts; i++) {
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${DASHSCOPE_API_KEY}` },
    });
    if (!resp.ok) {
      await new Promise(r => setTimeout(r, 2000));
      continue;
    }
    const data = (await resp.json()) as TaskResult;
    if (data.output.task_status === 'SUCCEEDED') {
      const imageUrl = extractImageUrl(data.output);
      if (!imageUrl) {
        throw new Error('DashScope task succeeded but no image url');
      }
      return imageUrl;
    }
    if (data.output.task_status === 'FAILED') {
      const reason = data.output.message || data.output.code || 'unknown';
      throw new Error(`DashScope task failed: ${reason}`);
    }
    await new Promise(r => setTimeout(r, 2000));
  }
  throw new Error('DashScope task timeout');
}

export async function createT2I(prompt: string, size?: string, referenceImage?: string): Promise<string> {
  const model = process.env.T2I_MODEL || 'wan2.7-image';
  const content: Array<{ text: string } | { image: string }> = [];
  if (referenceImage) {
    content.push({ image: referenceImage });
  }
  content.push({ text: prompt });
  // wan2.7 系列异步端点：multimodal-generation/generation 是同步端点，加 async header 会被拒绝
  const taskId = await submitTask('/api/v1/services/aigc/image-generation/generation', {
    model,
    input: {
      messages: [{ role: 'user', content }],
    },
    parameters: {
      ...(size ? { size } : {}),
      n: 1,
      watermark: false,
    },
  });
  return await pollTask(taskId);
}

export async function createImageEdit(
  imageUrl: string,
  prompt: string,
  functionName: string = 'description_edit',
): Promise<string> {
  const model = process.env.EDIT_MODEL || 'wanx2.1-imageedit';
  const taskId = await submitTask('/api/v1/services/aigc/image2image/image-synthesis', {
    model,
    input: {
      base_image_url: imageUrl,
      prompt,
      function: functionName,
    },
    parameters: { n: 1 },
  });
  return await pollTask(taskId);
}

export async function createImageEditWithMask(
  imageUrl: string,
  maskImageUrl: string,
  prompt?: string,
): Promise<string> {
  const model = process.env.EDIT_MODEL || 'wanx2.1-imageedit';
  const taskId = await submitTask('/api/v1/services/aigc/image2image/image-synthesis', {
    model,
    input: {
      base_image_url: imageUrl,
      mask_image_url: maskImageUrl,
      prompt: prompt || '',
      function: 'description_edit_with_mask',
    },
    parameters: { n: 1 },
  });
  return await pollTask(taskId);
}
