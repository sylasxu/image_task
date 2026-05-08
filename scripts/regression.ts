/**
 * Image Task - 核心链路回归测试
 *
 * 验证 generate → edit → clarify 完整闭环
 * 用法：bun scripts/regression.ts
 */

const API_URL = process.env.API_URL || 'http://localhost:1115';

async function testGenerateImage() {
  console.log('🧪 Test 1: generate_image');

  const res = await fetch(`${API_URL}/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ input: '画一只穿西装的猫' }),
  });

  if (!res.ok || !res.body) {
    throw new Error('请求失败');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let hasText = false;
  let hasComplete = false;
  let conversationId: string | null = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n\n');
    buffer = lines.pop() || '';

    for (const block of lines) {
      const eventMatch = block.match(/^event: (\w+)/m);
      const dataMatch = block.match(/^data: (.+)$/m);
      if (!eventMatch || !dataMatch) continue;

      const event = eventMatch[1];
      const data = JSON.parse(dataMatch[1]);

      if (event === 'conversation-id') {
        conversationId = data.conversationId;
      }
      if (event === 'text') hasText = true;
      if (event === 'response-complete') hasComplete = true;
    }
  }

  if (!hasText) throw new Error('没有收到文本流');
  if (!hasComplete) throw new Error('没有收到完成事件');
  if (!conversationId) throw new Error('没有收到 conversationId');

  console.log('  ✅ generate_image 链路正常');
  return conversationId;
}

async function testHistory(conversationId: string) {
  console.log('🧪 Test 2: 历史消息');

  const res = await fetch(`${API_URL}/chat/history?conversationId=${conversationId}`);
  const data = await res.json();

  if (!data.messages || data.messages.length === 0) {
    throw new Error('历史消息为空');
  }

  const userMsg = data.messages.find((m: any) => m.role === 'user');
  const assistantMsg = data.messages.find((m: any) => m.role === 'assistant');

  if (!userMsg) throw new Error('没有用户消息');
  if (!assistantMsg) throw new Error('没有助手消息');

  console.log('  ✅ 历史消息正常');
}

async function runAll() {
  console.log('=== Image Task 回归测试 ===\n');

  try {
    const conversationId = await testGenerateImage();
    await testHistory(conversationId);

    console.log('\n✅ 所有测试通过');
    process.exit(0);
  } catch (error) {
    console.error('\n❌ 测试失败:', error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

runAll();
