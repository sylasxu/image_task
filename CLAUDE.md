# UI 设计规范

本项目（AI 图像创作）UI 直接对齐 [`satnaing/shadcn-admin`](https://github.com/satnaing/shadcn-admin)。改任何布局/间距前先去那里翻对应文件。

**基调**：纯白 + 黑 + 扁平。第一眼要干净克制，让生成的图像成为视觉焦点。

## 配色（shadcn Neutral）

- `--primary: oklch(0.205 0 0)` 黑
- `--background: oklch(1 0 0)` 纯白
- `--foreground: oklch(0.145 0 0)` 主体正文（深黑）
- `--secondary: oklch(0.97 0 0)` 极浅灰，仅用于 hover/accent 等需要对比的场景
- **Sidebar 通体白底**：`--sidebar: var(--background)`，`--sidebar-accent: var(--secondary)` 给 hover 用
- **Sidebar 文字**：`--sidebar-foreground: var(--foreground)`，用满色，不额外软化
- 主导航列表的 active 项**不要**自定义 className，直接用 `SidebarMenuButton` 的 `isActive` prop，默认就会应用 `data-active:bg-sidebar-accent`（浅灰填充，和 shadcn-admin 的 "Chats" 项一致）
- 不要引入 cyan / blue / 任何彩色 accent
- 静止态不要 `shadow-sm` 以上的阴影、渐变、glass / `backdrop-blur`
- **例外**：核心交互组件（如 PromptInput）允许 `focus-within` 时浮起一层柔和阴影作为聚焦反馈（即梦风格），静止态仍保持扁平

## Sidebar 布局（参照 `src/components/layout/`）

参考文件：`app-sidebar.tsx`、`team-switcher.tsx`、`nav-user.tsx`、`nav-group.tsx`。

- 使用 `<Sidebar variant="sidebar">` —— **不要**用 `variant="inset"`（inset 会带 `m-2 ml-0 rounded-xl shadow-sm`，破坏通体白色 + 扁平的观感）
- `SidebarHeader` / `SidebarFooter` 用默认 `flex flex-col gap-2 p-2`，**不加 `border-b/border-t`**
- 顶部 logo+标题：用 `SidebarMenuButton size='lg'`（h-12）或等高 div
  - logo 方块：`flex aspect-square size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground`
  - 内部图标：`size-4`
  - 文字容器：`grid flex-1 text-start text-sm leading-tight`
  - 主标题：`truncate font-semibold`；副标题：`truncate text-xs text-muted-foreground`
- 分组用 `<SidebarGroupLabel>` 做小灰标签（如 "对话" / "General"）拉节奏，**不要**用 border 切分
- `SidebarGroup` 保持默认 `p-2`，不要覆写 `px-2 py-2`

## 主 Header（参照 `header.tsx`）

```
flex h-16 items-center gap-3 border-b bg-background px-4 sm:gap-4
```

不要加 `bg-background/80` 或 `backdrop-blur-sm`。
