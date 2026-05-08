// DashScope WanX 客户端：文生图 + 图像编辑（异步任务轮询）
const DASHSCOPE_API_KEY = process.env.DASHSCOPE_API_KEY!;
const DASHSCOPE_BASE = 'https://dashscope.aliyuncs.com';

interface AsyncTaskResponse {
  output: { task_id: string };
}

interface TaskResult {
  output: {
    task_status: 'PENDING' | 'RUNNING' | 'SUCCEEDED' | 'FAILED';
    task_trace_id?: string;
    results?: Array<{ url: string }>;
    message?: string;
  };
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
      const results = data.output.results;
      if (!results || results.length === 0) {
        throw new Error('DashScope task succeeded but no image url');
      }
      return results[0].url;
    }
    if (data.output.task_status === 'FAILED') {
      throw new Error(`DashScope task failed: ${data.output.message || 'unknown'}`);
    }
    await new Promise(r => setTimeout(r, 2000));
  }
  throw new Error('DashScope task timeout');
}

export async function createT2I(prompt: string, size: string = '1024*1024'): Promise<string> {
  const model = process.env.T2I_MODEL || 'wanx2.1-t2i-turbo';
  const taskId = await submitTask('/api/v1/services/aigc/text2image/image-synthesis', {
    model,
    input: { prompt },
    parameters: { size, n: 1 },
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
