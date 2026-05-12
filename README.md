# AI Image Studio

一个面向自然语言交互的 AI 图像创作工具。用户用对话方式发起需求，Agent 决策走"生成 / 编辑 / 澄清"三条路径之一；编辑既支持纯文本指令式编辑，也支持前端手绘 mask 的精确局部重绘。

## 演示能力

- **文生图**：自然语言直接生成图像（万相 `wan2.7-image`）
- **图文混合生图**：在输入框附带参考图 + 文字，做图像引导生成
- **指令式编辑**：「把猫换成狗」「改成晚霞」等指令，走万相 `wanx2.1-imageedit` 的 `description_edit`
- **Mask 局部重绘**：前端 Canvas 涂抹选区 + 描述目标 → 万相 `description_edit_with_mask`
- **意图澄清**：模糊输入（如「画只猫」）触发 `clarify`，返回 3-5 个一键可选的具体方向 chips
- **多轮会话 + 版本链**：每条编辑保留 `parentId`，图像形成历史版本链；对话历史回放给 LLM 形成有状态 Agent

## 技术栈

| 层 | 技术 |
|---|---|
| Monorepo | Bun workspaces + Turbo |
| 后端 | Bun + ElysiaJS + TypeBox + `ai`（Vercel AI SDK v6）+ `@ai-sdk/openai` v3 |
| LLM Provider | 阿里 DashScope `qwen-plus`（OpenAI 兼容层，Chat Completions API） |
| 图像 Provider | 阿里 万相 `wan2.7-image`（文生图）/ `wanx2.1-imageedit`（编辑/mask） |
| 前端 | Next.js 15 + React 19 + Tailwind v4 + shadcn/ui |
| 数据库 | PostgreSQL 17 + pgvector + postgis（自带 docker-compose）+ Drizzle ORM |
| 通信 | SSE 流式（`POST /chat`）+ REST（history / inpaint / conversations） |

## 快速开始

> 前置：`bun >= 1.3` 与 `docker`。

```bash
# 1. 一键初始化：生成 .env、安装依赖、拉起 PostgreSQL（端口 5433）、推送 schema
bun run setup

# 2. 编辑 .env，填入 DASHSCOPE_API_KEY

# 3. 启动开发服务（API + Web 同时）
bun run dev
```

- API: http://localhost:1115
- Web: http://localhost:1116

数据库容器名 `image-task-db`，镜像 `image-task/postgres:pgvector-postgis`（由 `docker/postgres/Dockerfile` 本地构建），仅本项目使用、与其他仓库隔离。

```bash
bun run docker:up        # 启动数据库
bun run docker:down      # 停止数据库
bun run db:push          # 同步 schema
bun run db:studio        # 打开 Drizzle Studio
bun run type-check       # 全工作区类型检查
bun run regression       # 跑核心链路回归（generate + history）
```

## 项目结构

```
image_task/
├── apps/
│   ├── api/                          # Elysia 后端
│   │   └── src/
│   │       ├── index.ts              # 入口 + CORS
│   │       ├── chat.controller.ts    # SSE 流式路由 + /inpaint / history
│   │       ├── chat.service.ts       # Agent 核心：streamText + system prompt + 历史回放
│   │       ├── tools/
│   │       │   ├── create-tool.ts    # tool 工厂 + ToolContext
│   │       │   └── image-tools.ts    # 三个 tool 定义
│   │       ├── lib/
│   │       │   ├── dashscope.ts      # 万相 异步任务 submit+poll
│   │       │   └── prompt-rewrite.ts # mask 编辑前的 qwen-vl 多模态改写
│   │       └── db/messages.ts        # 消息 / 图像 / 会话存取
│   └── web/                          # Next.js 15 前端
│       └── components/
│           ├── inpaint-editor.tsx    # Canvas 涂抹 + 缩放/撤销
│           ├── image-widget.tsx      # 图像气泡组件
│           └── image-options-popover.tsx # 比例/画质预设 UI
├── packages/
│   ├── db/                           # Drizzle schema (conversations / messages / images)
│   ├── utils/                        # toJsonSchema 等
│   └── ts-config/                    # 共享 tsconfig
├── docker/postgres/                  # PG17 + pgvector + postgis 镜像
└── scripts/regression.ts             # 核心链路回归测试
```

## Agent 设计

### 决策流（一次 user 输入对应的全流程）

```mermaid
flowchart LR
    A[user input + imageOptions + imageUrl?] --> B[loadConversationMessages 取历史]
    B --> C[dbMessagesToModelMessages 序列化]
    C --> D[streamText: qwen-plus + 3 tools]
    D --> E{决策}
    E -->|主体+细节明确| F[generate_image]
    E -->|引用已有 imageId| G[inpaint description_edit]
    E -->|主体不明确| H[clarify with options]
    F & G & H --> I[fullStream → SSE]
    I --> J[persistAssistantMessage]
    J --> K[前端渲染 widget]
```

### System Prompt：把 UI 状态喂进 LLM 上下文

`apps/api/src/chat.service.ts` 的 `buildSystemPrompt(imageOptions)` 会把前端 `PromptInput` 上选好的「画面比例 / 画质」作为 **用户预设** 注入 system prompt 顶部，并**明确禁止 clarify 再追问这些已选字段**。

```
# 用户预设(直接使用,严禁追问以下任何一项)
- 画面比例: 1:1
- 画质: 2K

(...核心人设...)

工作原则:
- 强制工具调用 — 任何与图像相关的请求必须走 generate_image / inpaint / clarify 之一
- 描述包含「主体 + 至少一项细节」(风格/场景/构图/氛围) → 直接 generate_image
- 仅给主体没给细节 → clarify，options 必须基于该主体填 3-5 个可一键采纳的方向
- 上一条 assistant 是 clarify → 把本轮用户输入和原始诉求合并，直接调用生成/编辑
```

这一层是项目里花精力最多的部分：早期版本里，用户在 UI 上选好 16:9 + 2K 之后再说"画一张图"，qwen 仍然会问"你想要什么比例什么画质"——因为 LLM 完全不知道前端 UI 上发生了什么。把 UI 状态以"用户预设"形式当成事实喂给 system prompt，这个问题才彻底解决。

### 三个 Tool Call

定义在 `apps/api/src/tools/image-tools.ts`，用 `createTool` 工厂统一封装（自动捕获 execute 异常并返回 `{ error }` 给 LLM，避免一次工具错误把整条对话搞挂）。

#### 1. `generate_image` — 文生图

```ts
{
  prompt: string;          // 主体描述,保持用户原始语言(万相原生多语言)
  style?: string;          // 风格关键词
  aspectRatio?: string;    // 兜底,正常情况下用 UI 预设
}
```

- 优先用前端 UI 选的 `imageOptions.aspectRatio + quality` 解析为像素尺寸（`resolveImageSize`），落到万相允许的 `[768², 2048²]` 总像素区间内
- 调 `createT2I(prompt, size, referenceImage?)` 走 `wan2.7-image` 异步端点
- 落库 `images` 表（`editType: 'generate'`），返回 `imageId / url / model / aspectRatio / quality` 供前端 widget 渲染

#### 2. `inpaint` — 指令式图像编辑

```ts
{
  imageId: string;         // 引用对话历史里的某张图
  maskDescription: string; // 文字描述要改的区域
  instruction: string;     // 修改指令
}
```

- 从 `images` 表取 `parent.url`，把 `instruction (修改区域：maskDescription)` 拼成 prompt
- 调 `createImageEdit(url, prompt, 'description_edit')`（无 mask 的纯描述式编辑）
- 落库时 `parentId = parent.id`，形成版本链
- **`chat.service.ts:15-27` 的 `maybeInjectImageId`** 在 LLM 之前做一层保护：如果用户说了"改成…/换成…"但没提 imageId，自动把会话里最新一张图的 id 注入到 prompt 里（避免 qwen 偶发性地"忘记上一张图"）

#### 3. `clarify` — 主动追问

```ts
{
  question: string;        // 简短追问
  options?: string[];      // 3-5 个可一键采纳的具体方向
}
```

- **不调任何模型**，纯返回 `{ question, options }` 给前端渲染成可点击 chips
- system prompt 强约束 `options` 必须是"基于用户提到的主体的具体方向"，例如用户说"画只猫" → options 是 `["戴墨镜的橘猫趴在窗台抽烟", "水墨写意黑猫卧于松石间", ...]`，而不是 `"什么风格？"` 这种开放式问句

### 多轮对话的历史回放

`apps/api/src/chat.service.ts:75-161` 的 `dbMessagesToModelMessages` 把 DB 里的混合消息（user text / assistant widget / clarify / error）重建成 ai-sdk 能吃的 `ModelMessage[]`，对 qwen 有两个**踩过坑的细节**：

1. **assistant 必须有 text 部分**——qwen 在历史里看到 assistant content 只有 tool-call、没有 text 时，下一轮 streamText 会直接静默 close，不报错也没文本。所以 widget_image / widget_clarify 的 assistant 即使 `text=''`，回放时也必须补一句 "好的，正在生成图像…" 之类的占位 text（见 `chat.service.ts:98-105`）
2. **空 assistant 跳过不存** —— qwen 静默拒答时 streamText 返回 `text='' / tools=[] / results=[]`，这种空消息落库会污染历史形成死循环。`persistAssistantMessage` 检测到全空就直接跳过保存（见 `chat.service.ts:244-248`）

### `/chat/inpaint` 路由（Mask 编辑）

走的不是 LLM tool-call 路径，而是前端 Canvas 涂抹 mask → 直接发到 `POST /chat/inpaint` 后端路由。这里的关键设计是 **prompt 双轨**：

- 用户原话 `userText`（如"把选中区域换成钱包"）写进 db / 历史 / UI 显示
- **`normalizeInpaintPrompt(userText, parentUrl)`** 用 `qwen-vl-plus` 多模态改写，看着原图把指令式输入转成 DashScope 想要的"目标内容描述"（如"小猫怀里抱着一个棕色皮质钱包，皮革光滑，与西装色调一致"）。改写后的 `apiPrompt` **只用于** `createImageEditWithMask` 这一次调用，不写入持久层
- 改写失败/超时（8s）静默 fallback 回原文本，不阻断主流程

这样既满足了万相 `description_edit_with_mask` 对"场景锚定的内容描述"的要求，又保证下一轮 LLM 看到的历史是用户原话——避免上下文漂移。

## 数据库 Schema

`packages/db/src/schema/`，三张主表 + 四个枚举：

| 表 | 关键字段 | 用途 |
|---|---|---|
| `conversations` | id / title / lastMessageAt | 一次会话 |
| `messages` | role / messageType / text / content(jsonb) | 文本 + widget 混合存储 |
| `images` | url / prompt / parentId / editType / version | 图像 + 父子版本链 |

`messages.messageType` 枚举：`text / widget_image / widget_clarify / widget_error`，前端按类型分发到不同组件渲染。`content` 用 jsonb，承载 `toolCall` 元数据（id / name / args）以便历史回放时重建 tool-call + tool-result 对。

## API 接口

### `POST /chat` — SSE 流式对话

```ts
// Request
{
  conversationId?: string;
  input: string;
  imageUrl?: string;                          // 参考图(base64 data URL)
  imageOptions?: {
    aspectRatio?: '1:1' | '16:9' | ...;
    quality?: '1K' | '2K' | '4K';
    customSize?: string;                      // "1728*2304"
  };
}
```

```
event: conversation-id     data: { conversationId }
event: text                data: { text }            // text-delta,流式打字机
event: tool-call-start     data: { toolCallId, toolName, args }
event: tool-result         data: { toolCallId, toolName, result }
event: response-complete   data: { conversationId, text, toolCalls, toolResults }
event: error               data: { message }
```

### `POST /chat/inpaint` — Mask 局部重绘

```ts
{
  imageUrl: string;        // 原图 URL
  maskBase64: string;      // 前端 Canvas 导出的 mask data URL
  prompt?: string;         // 用户对 mask 区域的描述
  imageId: string;
  conversationId?: string;
}
```

### `GET /chat/conversations` — 最近 50 条对话

### `GET /chat/history?conversationId=…` — 一次对话的全部消息

### `DELETE /chat/conversations/:id` — 删除对话（级联删消息和图像）

## 关键工程决策（难点摘要）

| 问题 | 现象 | 解 |
|---|---|---|
| DashScope 兼容层不认 Responses API | 多轮 tool-use 后第二轮 LLM 静默 finish，无报错 | `openai.chat(modelId)` 显式走 Chat Completions（`chat.service.ts:209`） |
| qwen 在 tool-call 后历史里没 assistant text 会拒答 | 单图正常，编辑第二张图时前端瞬间结束没结果 | 回放历史时即使 text='' 也补占位 text（`chat.service.ts:98-105`） |
| qwen 偶发返回 `text=''/tools=[]/results=[]` | 这条空消息存进去后下一轮继续拒答，形成死循环 | `persistAssistantMessage` 检测全空直接 skip（`chat.service.ts:244-248`） |
| `description_edit_with_mask` 要"目标内容描述"而非"指令" | 用户写"把xx换成yy"直接传 → 模型输出灰色织物 | qwen-vl-plus 看着原图把指令改写成场景锚定描述（`lib/prompt-rewrite.ts`） |
| LLM 不知道 UI 上已选的比例/画质，反复 clarify | 用户在 UI 选了 1:1 / 2K，输入"画张图"，LLM 还在问"什么比例" | system prompt 顶部注入"# 用户预设"段落 + 显式禁止追问（`chat.service.ts:56-73`） |
| ai-sdk v6 `finishReason='error'` 时 `onError` 不一定触发 | 静默失败时前端没有 error 事件，loading 卡死 | `includeRawChunks: true` + 流末 `Bun.write('/tmp/last-llm-stream.json')` 把所有 part 落盘，事后定位 |

每一条都在源码里留了链接到上下文的中文注释，可以直接 grep 关键词找。

## 回归测试

```bash
bun run regression
```

跑 `scripts/regression.ts`：

1. `POST /chat` 发 `"画一只穿西装的猫"`，验证 SSE 收到 `text` / `response-complete` / `conversationId`
2. `GET /chat/history` 验证 user + assistant 消息都已落库

输出全绿即代表核心链路（LLM 决策 → 工具调用 → 万相出图 → 流式回包 → 落库）端到端通。

## 环境变量

详见 `.env.example`：

```
DATABASE_URL=postgresql://postgres:password@localhost:5433/image_task
API_PORT=1115
DASHSCOPE_API_KEY=...
LLM_MODEL=qwen-plus              # 对话/决策模型
T2I_MODEL=wan2.7-image           # 文生图模型
EDIT_MODEL=wanx2.1-imageedit     # 图像编辑模型
REWRITE_MODEL=qwen-vl-plus       # mask 编辑前的多模态 prompt 改写器
NEXT_PUBLIC_API_URL=http://localhost:1115
```
