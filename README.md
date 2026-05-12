# Image Agent

> 传统图像生成产品要求用户填一张完整的表：prompt + 比例 + 画质 + 上传图 + 涂 mask。本项目把它做成对话式 Agent —— **LLM 自主决策何时生成、何时编辑、何时反问**，把"填表"压成"聊天"。

面向自然语言交互的图像创作工具。用户用一句话表达需求，Agent 走"生成 / 编辑 / 澄清"三条 pipeline 之一；编辑既支持纯文字指令式，也支持前端手绘 mask 的精确局部重绘。

**核心能力**

- **生成**：「画一只穿西装的猫」→ LLM 调 `generate_image` 直接出图
- **编辑**：「把领带换成红色」→ LLM 自主调 `inpaint`，自动绑定上一张图的 imageId
- **澄清**：「画只猫」→ LLM 调 `clarify`，给出 5 个具体方向供一键采纳
- **循环**：每轮对话历史完整重建为 ai-sdk `ModelMessage[]` 喂回 LLM —— 包括 image_id 引用、tool 参数、tool 结果、用户原始指令

**技术栈**：Bun · Elysia · `@ai-sdk` v6 · Next.js 15 · React 19 · Drizzle · PostgreSQL 17（pgvector + postgis）· DashScope（qwen-plus + 万相 + qwen-vl-plus）

## 任务要求对齐

逐条把任务要求映射到代码位置，便于按 checklist 核对。参数命名遵循 TypeScript 惯例（`aspect_ratio` → `aspectRatio`、`image_id` → `imageId`、`mask_description` → `maskDescription`），语义一致。

### 2.1 Agent 架构（图像操作通过 Tool Calling）

| 任务要求 | 实现位置 |
|---|---|
| 图像操作通过 Tool Calling 实现 | `streamText({ tools: { generate_image, inpaint, clarify } })`（`chat.service.ts:212-223`） |
| LLM 根据上下文 + 指令自主决策 | system prompt 决策规则（`chat.service.ts:34-58`）+ UI 状态注入（`chat.service.ts:60-77`） |
| `generate_image(prompt, style, aspect_ratio)` | `tools/image-tools.ts:76-112`（`generateImageTool`） |
| `inpaint(image_id, mask_description, instruction)` | `tools/image-tools.ts:122-158`（`inpaintTool`） |
| `clarify(question)` | `tools/image-tools.ts:167-178`（`clarifyTool`）—— 扩展支持 `options[]` 供一键采纳 |

### 2.3 对话上下文管理

| 任务要求 | 实现位置 |
|---|---|
| 历史生成的图像引用（`image_id`） | `messages.content.imageId` 字段 → 回放为 `ToolResultPart.output.imageId`（`chat.service.ts:119-128`） |
| 每轮 tool 调用的参数 | `messages.content.toolCall.args`（`schema/messages.ts:18-22`）→ 回放为 `ToolCallPart.input`（`chat.service.ts:110-115`） |
| 每轮 tool 调用的返回结果 | `messages.content` 字段打平存（`url / prompt / imageId / question / options / error`）→ 回放为 `ToolResultPart.output`（`chat.service.ts:119-141`） |
| 用户的原始语言指令 | `messages.text`（role=user）保留原话；Mask 编辑双轨设计，改写后的 prompt 仅给 DashScope 用，不入库（`chat.controller.ts:255-258` + `lib/prompt-rewrite.ts`） |
| 完整历史作为每次 LLM 调用输入 | `loadConversationMessages`（`db/messages.ts:15-20`）→ `dbMessagesToModelMessages`（`chat.service.ts:79-165`）→ `streamText({ messages: allMessages })`（`chat.service.ts:218`） |

## 架构总览

```mermaid
flowchart TB
    subgraph Web["apps/web · Next.js 15 + React 19"]
        UI["对话气泡 · Sidebar · PromptInput · Canvas inpaint"]
    end

    subgraph API["apps/api · Elysia + Bun"]
        Chat["POST /chat<br/>SSE 流式"]
        Inpaint["POST /chat/inpaint<br/>REST + mask"]
        History["GET /chat/history<br/>+ /conversations"]
        Agent["Agent Core<br/>streamText + 3 tools"]
        Chat --> Agent
    end

    subgraph DashScope["DashScope · 阿里云"]
        Qwen["qwen-plus<br/>对话决策"]
        QwenVL["qwen-vl-plus<br/>mask prompt 改写"]
        Wan["万相 wan2.7-image<br/>+ wanx2.1-imageedit<br/>异步任务 submit+poll"]
    end

    DB[("PostgreSQL 17<br/>+ pgvector + postgis<br/>conversations · messages · images")]

    UI -- SSE --> Chat
    UI -- REST --> Inpaint
    UI -- REST --> History
    Agent --> Qwen
    Agent --> Wan
    Inpaint --> QwenVL
    Inpaint --> Wan
    Agent --> DB
    Inpaint --> DB
    History --> DB
```

| 层 | 技术 |
|---|---|
| Monorepo | Bun workspaces + Turbo |
| 后端 | Bun + ElysiaJS + TypeBox + `ai`（Vercel AI SDK v6）+ `@ai-sdk/openai` v3 |
| LLM Provider | 阿里 DashScope `qwen-plus`（OpenAI 兼容层，Chat Completions API） |
| 图像 Provider | 阿里 万相 `wan2.7-image`（文生图）/ `wanx2.1-imageedit`（编辑/mask） |
| 前端 | Next.js 15 + React 19 + Tailwind v4 + shadcn/ui |
| 数据库 | PostgreSQL 17 + pgvector + postgis（自带 docker-compose）+ Drizzle ORM |
| 通信 | SSE 流式（`POST /chat`）+ REST（history / inpaint / conversations） |

> **为什么 SSE 而不是 WebSocket**：对话是单向 server→client 流（文本 delta + 工具事件），SSE 协议更简单、复用 HTTP/2、浏览器 DevTools 里直接看到字节流；WebSocket 的全双工能力对这个场景过剩。

## 快速开始

### 前置

- `docker` — 用于跑 PostgreSQL
- `bun >= 1.3` — 如未安装：

  ```bash
  curl -fsSL https://bun.sh/install | bash    # macOS / Linux
  ```

### 两条命令开机

```bash
bun run setup    # 生成 .env、装依赖、build & 启动 PostgreSQL、推送 schema
                 # 首次构建 pgvector 镜像约 3–5 分钟,之后 5 秒
bun run dev      # 启动 API (1115) + Web (1116)
```

> `.env` 已包含可用的 `DASHSCOPE_API_KEY`，clone 即用，无需额外配置。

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

## 推荐体验路径

跑起来后按下面 4 步走一遍，正好覆盖任务要求的全部 checklist。每步标注了对应的验证点。

### ① 模糊输入 → 澄清（`clarify`）

1. 在输入框写 `画只猫`，回车
2. **预期**：LLM 不直接出图，调 `clarify`，返回 5 个具体方向的 chips（例：「戴墨镜的橘猫趴在窗台抽烟」「水墨写意黑猫卧于松石间」…）

> 验证点：tool-calling 在意图模糊时的"主动追问"路径，`options` 强约束必须基于主体填具体方向。

### ② 一键采纳 → 生成（`generate_image`）

3. 点击任意一个 chip
4. **预期**：LLM 调 `generate_image`，气泡显示 imageId / 模型 / 比例 / 画质

> 验证点：clarify → generate 的多轮上下文合并 —— LLM 把上一轮的 question + 本轮选中的 option 合并成完整 prompt，不会再 clarify 同一件事。

### ③ 指令式编辑（`inpaint`，Pipeline 自主选择）

5. 同一对话里继续输入 `把领带换成红色`
6. **预期**：LLM 自主判断这是编辑（不是新生成），调 `inpaint`，自动绑定 ② 生成的图 imageId，出图后形成 parent → child 版本链

> 验证点：「编辑应走哪条 pipeline」由 LLM 决策（system prompt 给规则、`maybeInjectImageId` 兜底绑定 imageId）。

### ④ Mask 局部重绘 + 历史回放

7. 点开 ② 或 ③ 任意一张图 → 「局部重绘」→ Canvas 上涂猫脸区域 → 输入 `戴墨镜` → 提交
8. **预期**：猫脸出墨镜，其他区域不变
9. 在输入框继续问 `给它换成金边的`
10. **预期**：LLM 知道「它」指上一张图，调 `inpaint` 接续编辑

> 验证点：用户原话（"戴墨镜"）写入历史；qwen-vl-plus 改写后的"小猫面部戴一副黑色金属框墨镜，与西装色调一致"仅给 DashScope 用，**不入库**。下一轮 LLM 看到的历史是用户原话，不会被改写后的句子带偏。

### ⑤ 多对话切换（可选）

11. 点左上角"新对话" → 任意输入 → 切回原对话
12. **预期**：历史完整恢复（text / 图像 / clarify chips / tool 元数据都还在），刷新页面亦保持

## 三个交互场景

副标题对齐任务原文的「创建 / 编辑 / 循环」三种交互。

### 场景 1 · 创建（模糊输入 → 澄清 → 生成）

```
用户：画只猫
助手：[clarify] 想要什么样的猫？
      ① 戴墨镜的橘猫趴在窗台抽烟
      ② 水墨写意黑猫卧于松石间
      ③ 赛博朋克机械猫在霓虹巷弄
      ④ 毛绒绒白猫坐在落日草地上
用户：[点击 ①]
助手：好的，正在生成图像…
      [生图气泡：戴墨镜的橘猫…]
```

LLM 判定"只给了主体没给细节"自动 clarify，**`options` 强约束必须基于该主体填具体方向**——避免"什么风格？"这种开放式问句让用户依然无法一键采纳。

### 场景 2 · 编辑（生成 → 指令编辑 → 版本链）

```
用户：画一只穿西装的猫
助手：[生图气泡：imageId=A]
用户：把领带换成红色
助手：[识别为编辑;自动注入 imageId=A]
      好的,正在编辑图像…
      [生图气泡:imageId=B, parentId=A]
```

正则捕获"换成"动词 → 后端在 LLM 前自动追加 `(请使用 imageId=A 调用 inpaint)`，LLM 无需"记住"上一张图。每次编辑形成 `parent → child` 版本链。

### 场景 3 · 循环（手绘 mask + 上下文锚定）

```
用户：[在 imageId=B 上涂抹猫脸区域] + "戴墨镜"
后端：qwen-vl-plus 看着原图把指令改写成场景锚定描述:
      "戴墨镜" → "小猫面部戴一副黑色金属框墨镜,与西装色调一致"
助手：[生图气泡:imageId=C, parentId=B]
用户：给它换成金边的
助手：[识别为接续编辑;LLM 看到的历史是用户原话"戴墨镜",不会被改写句子带偏]
      [生图气泡:imageId=D, parentId=C]
```

用户原话「戴墨镜」写进 db / 历史 / UI；改写后的 scene-anchored prompt 仅给 DashScope 用，**生命周期止于一次 API 调用**——避免下一轮 LLM 看到"已经被改写过的句子"形成上下文漂移。

## Agent 架构详解

### 工具调用是唯一决策路径

**核心范式**：**没有传统 NLU 分类器、没有规则路由**——意图识别完全押在 qwen-plus 的 tool-calling 上。三个工具（`generate_image / inpaint / clarify`）以 JSON Schema 暴露给 LLM，LLM 看 system prompt + 历史 + 当前输入，自己决定调谁、传什么参数。

四层兜底让这个不确定的过程相对稳定：

1. **system prompt 写死决策规则**（`chat.service.ts:34-58`）：主体+细节 → 生成；只给主体 → clarify 并强约束 `options` 必须基于该主体填具体方向；"换成/改成"动词 → inpaint。
2. **UI 状态注入 system prompt**（`chat.service.ts:60-77`）：前端选的画面比例/画质拼成 `# 用户预设` 段落放顶部，显式禁止 clarify 追问这些字段。
3. **LLM 前的 imageId 自动注入**（`chat.service.ts:15-27`）：正则捕获编辑动词，若用户没明示 imageId，自动取会话最新一张图 id 追加到 prompt 后，防止"忘记上一张图"。
4. **每条 user 独立**：system prompt 显式写"即使描述重复也必须重新调用工具"，避免拒答式静默 close。

最终 LLM 的 tool-call 经 `streamText.fullStream` → SSE → 落库为 `widget_image / widget_clarify / widget_error` 三种 `messageType` → 前端按类型分发到不同组件——**意图被物化成了 widget 类型**。

### 三种 Pipeline 自主选择

任务要求写「Agent 判断应该走哪条 pipeline（局部修改 / 风格迁移 / 参数调节等）」。这里显式给出当前的 pipeline 矩阵：

| Pipeline | 触发 tool | 触发条件 |
|---|---|---|
| 文生图 / 风格表达 | `generate_image(prompt, style, aspectRatio)` | 用户主动描述要画什么；`style` 参数承载风格关键词（写实 / 动漫 / 油画 / 水墨…）|
| 局部修改 / 描述式编辑 | `inpaint(imageId, maskDescription, instruction)` | "把xx换成yy" / "改一下" / "删掉xx" → LLM 自主调；或前端手绘 mask 提交 → `/chat/inpaint` 路由 |
| 参数调节（画质 / 比例） | **不走 tool** | UI 上的画质 / 比例选择经 `imageOptions` 注入 system prompt 顶部，LLM 看到「# 用户预设」段落直接消化，且**严禁** clarify 追问这些字段 |

三个 tool 一同传给 `streamText`，LLM 看完 system prompt + 历史 + 当前输入，自主挑一个调用——pipeline 选择完全由 LLM 决策。

### 三个 Tool 定义

定义在 `apps/api/src/tools/image-tools.ts`，用 `createTool` 工厂统一封装（自动捕获 execute 异常并返回 `{ error }` 给 LLM，避免一次工具错误把整条对话搞挂）。

#### 1. `generate_image` — 文生图

```ts
{
  prompt: string;          // 图像描述,保持用户原始语言(万相原生多语言)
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
- **`chat.service.ts:15-27` 的 `maybeInjectImageId`** 在 LLM 之前做保护：用户说了"改成…/换成…"但没提 imageId，自动把会话最新一张图 id 注入到 prompt 里

#### 3. `clarify` — 主动追问

```ts
{
  question: string;        // 简短追问
  options?: string[];      // 3-5 个可一键采纳的具体方向
}
```

- **不调任何模型**，纯返回 `{ question, options }` 给前端渲染成可点击 chips
- system prompt 强约束 `options` 必须是"基于用户提到的主体的具体方向"，例如用户说"画只猫" → options 是 `["戴墨镜的橘猫趴在窗台抽烟", "水墨写意黑猫卧于松石间", ...]`，而不是 `"什么风格？"` 这种开放式问句

### System Prompt：把 UI 状态喂给 LLM

`apps/api/src/chat.service.ts` 的 `buildSystemPrompt(imageOptions)` 把前端 `PromptInput` 上选好的「画面比例 / 画质」作为 **用户预设** 注入 system prompt 顶部，并**明确禁止 clarify 再追问这些已选字段**。

```
# 用户预设(直接使用,严禁追问以下任何一项)
- 画面比例: 1:1
- 画质: 2K

(...核心人设...)

工作原则:
- 强制工具调用 — 任何与图像相关的请求必须走 generate_image / inpaint / clarify 之一
- 描述包含「主体 + 至少一项细节」(风格/场景/构图/氛围) → 直接 generate_image
- 仅给主体没给细节 → clarify,options 必须基于该主体填 3-5 个可一键采纳的方向
- 上一条 assistant 是 clarify → 把本轮用户输入和原始诉求合并,直接调用生成/编辑
```

这一层是项目里花精力最多的部分：早期版本里，用户在 UI 上选好 16:9 + 2K 之后再说"画一张图"，LLM 仍会问"你想要什么比例什么画质"——因为它完全不知道前端 UI 上发生了什么。把 UI 状态以"用户预设"形式当成事实喂给 system prompt，这个问题才彻底解决。

### 对话上下文管理（任务要求 2.3 详解）

`dbMessagesToModelMessages`（`chat.service.ts:79-165`）负责把 DB 里的混合消息（user text / widget_image / widget_clarify / widget_error）重建成 ai-sdk 能吃的 `ModelMessage[]`。回放时显式覆盖任务要求的四条：

1. **历史图像引用（`image_id`）**：`widget_image` 行的 `content.imageId` 被装回 tool-result 的 `output.imageId`（`chat.service.ts:119-128`）。LLM 在历史里看到的每条 image 类工具结果都带 imageId，可以原样作为参数引用回 `inpaint(imageId=…)`。
2. **每轮 tool 调用的参数**：`content.toolCall.args` 被装回 ai-sdk 的 `ToolCallPart.input`（`chat.service.ts:110-115`）。LLM 看得到自己上一轮传了什么 prompt / style / imageId。
3. **每轮 tool 调用的返回结果**：把 `content` 里打平存的字段（`url / prompt / imageId / question / options / error`）重新组装成结构化的 `ToolResultPart.output`（`chat.service.ts:119-141`）。三种 widget（image / clarify / error）对应三种 result 形态。
4. **用户的原始语言指令**：`messages.text`（role=user）保留原话；特别的，`/chat/inpaint` 路由把改写后的 prompt 仅传给 DashScope，**不写入历史**（`chat.controller.ts:255-258`），保证下一轮 LLM 看到的依然是用户原话，避免上下文漂移。

回放后 + 新一条 user message → `allMessages` → 整个 array 一次性塞进 `streamText({ messages })`（`chat.service.ts:218`），每次 LLM 调用都看到完整历史。

#### 回放时踩过的两个坑

1. **assistant 必须有 text 部分** —— qwen 在历史里看到 assistant content 只有 tool-call、没有 text 时，下一轮 `streamText` 会直接静默 close，不报错也没文本。所以 `widget_image / widget_clarify` 的 assistant 即使 `text=''`，回放时也必须补一句 "好的，正在生成图像…" 之类的占位 text（`chat.service.ts:101-109`）。
2. **空 assistant 跳过不存** —— qwen 静默拒答时 `streamText` 返回 `text='' / tools=[] / results=[]`。这种空消息落库会污染历史形成死循环。`persistAssistantMessage` 检测到全空就直接跳过保存（`chat.service.ts:248-255`）。

### `/chat/inpaint` 路由（Mask 编辑）

走的不是 LLM tool-call 路径，而是前端 Canvas 涂抹 mask → 直接发到 `POST /chat/inpaint`。关键设计是 **prompt 双轨**：

- 用户原话 `userText`（如「把选中区域换成钱包」）写进 db / 历史 / UI 显示
- **`normalizeInpaintPrompt(userText, parentUrl)`** 用 `qwen-vl-plus` 多模态改写，看着原图把指令式输入转成 DashScope 想要的"目标内容描述"（如「小猫怀里抱着一个棕色皮质钱包，皮革光滑，与西装色调一致」）。改写后的 `apiPrompt` **只用于** `createImageEditWithMask` 这一次调用，不写入持久层
- 改写失败/超时（8s）静默 fallback 回原文本，不阻断主流程

这样既满足了万相 `description_edit_with_mask` 对"场景锚定的内容描述"的要求，又保证下一轮 LLM 看到的历史是用户原话——避免上下文漂移。

> **伪装成 tool-call 写历史**：路由虽不经过 LLM，但落库时仍手工构造 `toolCallMeta`（id 形如 `call_inpaint_xxx`，name=`inpaint`，args 带 `imageId / instruction / maskDescription`），塞进 `widget_image.content.toolCall`。`dbMessagesToModelMessages` 据此把这条 mask 编辑重建成 assistant tool-call + tool-result 对，下一轮 LLM 看到的历史就和 LLM 自己调用 `inpaint` 工具产出的结果一致——不会因为「这张图是用户手动涂出来的」而失去引用能力。`call_xxx` 的 id 格式是 qwen 强要求，自造的 id 必须遵守。

## 关键工程决策

> 上面是任务要求的基本对齐；下面是实施过程中遇到的真实工程问题及解决方案，体现把"跑通"做到"稳定可用"的工程考量。

把这张表前置，因为这些坑才是这个项目的工程价值。每一条都在源码里留了链接到上下文的中文注释，可以直接 grep 关键词找。

| 问题 | 现象 | 解 |
|---|---|---|
| DashScope 兼容层不认 Responses API | 多轮 tool-use 后第二轮 LLM 静默 finish，无报错 | `openai.chat(modelId)` 显式走 Chat Completions（`chat.service.ts:212-214`） |
| qwen 在 tool-call 后历史里没 assistant text 会拒答 | 单图正常，编辑第二张图时前端瞬间结束没结果 | 回放历史时即使 text='' 也补占位 text（`chat.service.ts:101-109`） |
| qwen 偶发返回 `text=''/tools=[]/results=[]` | 这条空消息存进去后下一轮继续拒答，形成死循环 | `persistAssistantMessage` 检测全空直接 skip（`chat.service.ts:248-255`） |
| `description_edit_with_mask` 要"目标内容描述"而非"指令" | 用户写"把xx换成yy"直接传 → 模型输出灰色织物 | qwen-vl-plus 看着原图把指令改写成场景锚定描述（`lib/prompt-rewrite.ts`） |
| LLM 不知道 UI 上已选的比例/画质，反复 clarify | 用户在 UI 选了 1:1 / 2K，输入"画张图"，LLM 还在问"什么比例" | system prompt 顶部注入"# 用户预设"段落 + 显式禁止追问（`chat.service.ts:60-77`） |
| ai-sdk v6 `finishReason='error'` 时 `onError` 不一定触发 | 静默失败时前端没有 error 事件，loading 卡死 | `includeRawChunks: true` + 流末 `Bun.write('/tmp/last-llm-stream.json')` 把所有 part 落盘，事后定位 |

## 数据库 Schema

`packages/db/src/schema/`，三张主表 + 四个枚举：

| 表 | 关键字段 | 用途 |
|---|---|---|
| `conversations` | id / title / lastMessageAt | 一次会话 |
| `messages` | role / messageType / text / content(jsonb) | 文本 + widget 混合存储 |
| `images` | url / prompt / parentId / editType / version | 图像 + 父子版本链 |

`messages.messageType` 枚举：`text / widget_image / widget_clarify / widget_error`，前端按类型分发到不同组件渲染。`content` 用 jsonb，承载 `toolCall` 元数据（id / name / args）以便历史回放时重建 tool-call + tool-result 对。

`images.editType` 枚举：`generate / inpaint / style_transfer`（`style_transfer` 已预留，当前未启用，所有非生成的编辑都归 inpaint）。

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

## 项目结构

```
image_task/
├── apps/
│   ├── api/                          # Elysia 后端
│   │   └── src/
│   │       ├── index.ts              # 入口 + CORS
│   │       ├── chat.controller.ts    # SSE 流式路由 + /inpaint / history
│   │       ├── chat.service.ts       # Agent 核心:streamText + system prompt + 历史回放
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

## 已知边界

- **Mask 局部重绘不经 LLM tool-call**：前端按钮触发，LLM 本身没有"要求用户涂蒙版"的能力。接通需要新增 `request_mask` tool + system prompt 配套规则 + 前端响应该 tool 事件
- **不支持多图同时生成**：`wan2.7-image` 单次返回 1 张，前端按 1 张渲染
- **`image_edit_type` enum 含 `style_transfer` 但未启用**：当前所有非生成的编辑都归 `inpaint`，独立的"风格迁移"pipeline 未拆出（风格表达走 `generate_image.style` 参数）
- **pgvector / postgis 已接但未启用**：db 里向量列已预留，图像 embedding 与相似度搜索未实现
- **跨会话无长期记忆**：历史只覆盖当前 conversation，未抓取用户偏好
- **无 OAuth / 用户隔离**：所有对话共享同一 DB namespace
- **静默拒答兜底有覆盖盲区**：已有三层兜底（`maybeInjectImageId` / 占位 text / 跳过空消息），极端 case 已识别但未完全闭环；调试落盘文件在 `/tmp/last-llm-stream.json` 与 `/tmp/last-llm-messages.json`

## 下一步方向

- Mask 接成 LLM 自主调用的 `request_mask` tool，把"涂蒙版"纳入 Agent 决策
- pgvector 接图像 embedding，做"基于这张图找类似 / 风格复用"
- 多模型路由：按风格关键词在 wan / SD3 / flux 之间自动路由
- RAG：把用户历史偏好做成 system prompt 上下文片段
- 独立的 `style_transfer` pipeline（IP-Adapter / reference-only 等技术接入）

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
