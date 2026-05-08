# AI Image Studio

AI 图像生成与编辑工具 —— 面试项目。

## 技术栈

| 层 | 技术 |
|---|---|
| Monorepo | Bun workspaces + Turbo |
| 后端 | ElysiaJS + TypeBox + AI SDK (Moonshot) |
| 前端 | Next.js 15 + React 19 + Tailwind 4 |
| 数据库 | PostgreSQL + Drizzle ORM |

## 快速开始

> 前置：本地已安装 `bun` 与 `docker`。

```bash
# 1. 一键初始化：生成 .env、安装依赖、启动本项目自带的 PostgreSQL（端口 5433）、推送 schema
bun run setup

# 2. 编辑 .env，填入 AI_API_KEY

# 3. 启动开发服务
bun run dev
```

数据库容器名 `image-task-db`，镜像 `image-task/postgres:pgvector-postgis`（由 `docker/postgres/Dockerfile` 本地 build，PG17 + pgvector + postgis），仅本项目使用，与其他仓库隔离。常用命令：

```bash
bun run docker:up      # 启动数据库
bun run docker:down    # 停止数据库
bun run docker:logs    # 查看日志
bun run db:push        # 同步 schema
bun run db:studio      # 打开 Drizzle Studio
```

- API: http://localhost:1115
- Web: http://localhost:1116

## 核心能力

- **文生图**: `generate_image(prompt, style, aspect_ratio)`
- **图像编辑**: `inpaint(image_id, mask_description, instruction)`
- **意图澄清**: `clarify(question, options)`

## 项目结构

```
image_task/
├── apps/
│   ├── api/          # ElysiaJS 后端
│   └── web/          # Next.js 15 前端
├── packages/
│   ├── db/           # Drizzle ORM Schema
│   ├── utils/        # toJsonSchema 等工具
│   └── ts-config/    # 共享 TS 配置
├── docker/
│   ├── docker-compose.yml
│   └── postgres/     # PG17 + pgvector + postgis 镜像 Dockerfile
└── scripts/
    └── regression.ts
```

## API 协议

`POST /chat` → SSE 事件流

```
event: conversation-id
data: {"conversationId": "..."}

event: text
data: {"text": "正在"}

event: text
data: {"text": "生成"}

event: tool-result
data: {"result": {...}}

event: response-complete
data: {"conversationId": "...", "text": "..."}
```

## 回归测试

```bash
bun run regression
```
