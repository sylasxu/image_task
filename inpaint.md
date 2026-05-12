# Inpaint + 图文混合生图 迭代计划

## 功能概述

本次迭代实现两个功能：

1. **局部重绘（Inpaint）**：用户手动在图片上涂抹选区，基于遮罩精确编辑指定区域
2. **图文混合生图**：用户在 PromptInput 上传参考图 + 输入文字，AI 基于"图+文"生成新图

## 技术方案

### 共享基础设施

两者底层共享同一套"接收 base64 图片 -> 传给 DashScope"的能力。

| 能力 | 图文混合生图 | 局部重绘 |
|---|---|---|
| 接收 base64 | 参考图传给 LLM / T2I | Mask 传给 image2image |
| DashScope 模式 | `wan2.7-image` 多模态输入 | `wanx2.1-imageedit` `mask_edit` |

### DashScope API 格式

**多模态生图（wan2.7-image）**：
```json
{
  "model": "wan2.7-image",
  "input": {
    "messages": [{
      "role": "user",
      "content": [
        { "image": "data:image/png;base64,..." },
        { "text": "prompt 描述" }
      ]
    }]
  },
  "parameters": { "n": 1, "watermark": false }
}
```

**Mask 编辑（wanx2.1-imageedit）**：
```json
{
  "model": "wanx2.1-imageedit",
  "input": {
    "base_image_url": "https://...",
    "mask_image_url": "data:image/png;base64,...",
    "prompt": "修改描述",
    "function": "mask_edit"
  },
  "parameters": { "n": 1 }
}
```

## 后端改动

### 1. 扩展对话接口支持多模态

**文件**: `apps/api/src/chat.controller.ts`
- `POST /chat` body 增加可选 `imageUrl?: string`（base64 data URL）

**文件**: `apps/api/src/chat.service.ts`
- `streamChat()` 接收 `imageUrl?: string`
- 有 `imageUrl` 时，`currentMessage.content` 构建为数组：`[{type: 'image', image}, {type: 'text', text}]`
- `ToolContext` 增加 `referenceImage?: string`
- `generate_image` tool 执行时把 `context.referenceImage` 传给 `createT2I()`

**文件**: `apps/api/src/tools/create-tool.ts`
- `ToolContext` 接口加 `referenceImage?: string`

**文件**: `apps/api/src/tools/image-tools.ts`
- `generate_image` execute 增加：`const url = await createT2I(finalPrompt, size, context.referenceImage)`

### 2. 新增 Mask 编辑接口

**文件**: `apps/api/src/lib/dashscope.ts`
- `createT2I()` 增加可选 `referenceImage?: string` 参数，放到 content 数组中
- 新增 `createImageEditWithMask(imageUrl, maskBase64, prompt?)`
  - 调用 `mask_edit` function
  - `mask_image_url` 直接传 base64 data URL（DashScope 支持）

**文件**: `apps/api/src/chat.controller.ts`
- 新增 `POST /chat/inpaint`：
  - body: `{ imageUrl: string, maskBase64: string, prompt?: string, imageId: string }`
  - 调用 `createImageEditWithMask()`
  - 保存结果到 images 表（`editType: 'inpaint'`, `parentId: imageId`）
  - 返回 `{ success, imageId, url, parentId, prompt }`

## 前端改动

### 1. 图文混合生图

**文件**: `apps/web/lib/api.ts`
- `streamChat()` 增加 `imageUrl?: string` 参数
- 传给 `api.chat.post({ input, conversationId, imageUrl, imageOptions })`

**文件**: `apps/web/app/page.tsx`
- 从 `PromptInput` 的 `files` 中提取第一个图片附件
- `convertBlobUrlToDataUrl()` 转成 base64
- 传给 `streamChat(text, conversationId, callbacks, imageOptions, imageUrl)`

### 2. 局部重绘编辑器

**新建文件**: `apps/web/components/inpaint-editor.tsx`

Canvas 分层架构（两层叠放）：
```
viewCanvas（可视化层）：原图 + 半透明遮罩 + 涂抹区域高亮
maskCanvas（隐藏层）：纯黑白，白色=选区，黑色=保留区
```

交互：
- 笔刷涂抹：maskCanvas 画白色圆点，viewCanvas 同步显示透明/高亮
- 橡皮擦：maskCanvas 画黑色圆点
- 笔刷大小：Slider 组件调节（10px - 100px）
- 撤销/重做：ImageData 历史栈（最多 20 步）
- 缩放：CSS transform scale，鼠标坐标反向换算
- 手型拖拽：canvas 容器 overflow + 滚动，或 translate

提交：
- `maskCanvas.toDataURL('image/png')` 导出 base64
- `POST /chat/inpaint` 提交
- 成功后关闭编辑器，插入新消息到对话流

**文件**: `apps/web/components/image-widget.tsx`
- 底部 ButtonGroup 增加「局部重绘」按钮（`Paintbrush` icon）
- 点击打开 `InpaintEditor`

**文件**: `apps/web/components/image-detail-dialog.tsx`
- 底部操作区增加「局部重绘」按钮
- 点击打开 `InpaintEditor`

## UI 规范（扁平化）

严格遵循 `CLAUDE.md` 规范：

- **编辑器 Dialog**：纯白背景 `--background: oklch(1 0 0)`，无 `backdrop-blur`
- **画布区域**：浅灰背景 `#f5f5f5`，圆角 `rounded-xl`
- **遮罩层**：半透明灰 `rgba(0,0,0,0.5)`，涂抹区域透明/原图显示
- **工具按钮**：`ghost` variant，hover `bg-secondary`
- **笔刷大小滑块**：shadcn `Slider` 组件
- **输入框**：底部固定，类似 PromptInput 样式，纯白 + 聚焦阴影
- **静止态无阴影**：工具栏静止态扁平，hover 时才轻微浮起
- **不要彩色 accent**：笔刷光标用白色/黑色，不用 cyan/blue

## 文件改动清单

| 文件 | 改动 |
|---|---|
| `apps/api/src/chat.controller.ts` | `/chat` body 加 `imageUrl`；新增 `POST /chat/inpaint` |
| `apps/api/src/chat.service.ts` | `streamChat` 加 `imageUrl`，构建多模态 message |
| `apps/api/src/tools/create-tool.ts` | `ToolContext` 加 `referenceImage?` |
| `apps/api/src/tools/image-tools.ts` | `generate_image` 透传 `referenceImage` |
| `apps/api/src/lib/dashscope.ts` | `createT2I` 加 `referenceImage`；新增 `createImageEditWithMask` |
| `apps/api/src/db/messages.ts` | 确认 `saveImage` 支持 `parentId`（已有，无需改动） |
| `apps/web/lib/api.ts` | `streamChat` 加 `imageUrl` 参数 |
| `apps/web/lib/eden.ts` | 确认 eden API 类型匹配（可能需要补充 `inpaint` 端点） |
| `apps/web/app/page.tsx` | 从 PromptInput 附件提取图片，传给 streamChat |
| `apps/web/components/inpaint-editor.tsx` | 新建：Canvas 编辑器 |
| `apps/web/components/image-widget.tsx` | 加「局部重绘」入口 |
| `apps/web/components/image-detail-dialog.tsx` | 加「局部重绘」入口 |

## 执行顺序

1. 后端基础设施（共享部分）
2. 图文混合生图（前端 + 后端联动）
3. 局部重绘编辑器（前端 Canvas）
4. 局部重绘后端接口
5. 整合测试
