'use client';

import { useState, useCallback, useEffect, useRef } from 'react';
import { Image, Sparkles, Copy, Check, RotateCcw, Plus } from 'lucide-react';
import {
  SidebarProvider,
  Sidebar,
  SidebarInset,
  SidebarTrigger,
  useSidebar,
} from '@/components/ui/sidebar';
import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from '@/components/ai-elements/conversation';
import {
  Message,
  MessageContent,
  MessageActions,
  MessageAction,
  MessageResponse,
} from '@/components/ai-elements/message';
import {
  PromptInput,
  PromptInputBody,
  PromptInputTextarea,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTools,
  PromptInputActionMenu,
  PromptInputActionMenuTrigger,
  PromptInputActionMenuContent,
  PromptInputActionMenuItem,
  PromptInputProvider,
  usePromptInputController,
} from '@/components/ai-elements/prompt-input';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { AppSidebar } from '@/components/sidebar';
import { ImageWidget } from '@/components/image-widget';
import { ImageDetailDialog } from '@/components/image-detail-dialog';
import { ImageOptionsPopover } from '@/components/image-options-popover';
import { InpaintEditor } from '@/components/inpaint-editor';
import MetaBalls from '@/components/MetaBalls';
import SplitText from '@/components/SplitText';
import ShinyText from '@/components/ui/shiny-text';
import {
  streamChat,
  loadHistory,
  loadConversations,
  deleteConversation,
  historyToAppMessages,
  type AppMessage,
  type AppMessagePart,
  type ImageOptions,
} from '@/lib/api';
import { api } from '@/lib/eden';
import type { FileUIPart } from 'ai';
import { cn } from '@/lib/utils';

function MainHeader({ onNewChat }: { onNewChat: () => void }) {
  const { open } = useSidebar();

  return (
    <header className="flex h-16 items-center gap-3 px-4 shrink-0 sm:gap-4">
      {!open && (
        <>
          <SidebarTrigger className="text-muted-foreground hover:text-foreground" />
          <div className="flex aspect-square size-7 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Image className="size-4" />
          </div>
          <span className="text-sm font-semibold">Image Task</span>
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto gap-1.5 text-foreground hover:text-foreground"
            onClick={onNewChat}
          >
            <Plus className="size-4" />
            新对话
          </Button>
        </>
      )}
    </header>
  );
}

function getMessageText(msg: AppMessage): string {
  const texts: string[] = [];
  for (const part of msg.parts) {
    if (part.type === 'text' && part.text) {
      texts.push(part.text);
    } else if (part.type === 'tool-result') {
      if (part.result?.question) texts.push(part.result.question);
      else if (part.result?.error) texts.push(`生成失败：${String(part.result.error)}`);
    }
  }
  return texts.join('\n').trim();
}

// pending 骨架屏的 aspect-ratio CSS:
// inpaint 没拿到原图比例,默认方形;generate_image 用用户在 PromptInput 里选的比例。
function pendingAspectRatioCss(
  ratio: string | undefined,
  toolName: string | undefined
): string {
  if (toolName === 'inpaint') return '1 / 1';
  if (!ratio || ratio === 'auto' || ratio === 'custom') return '1 / 1';
  const [w, h] = ratio.split(':').map(Number);
  if (w && h) return `${w} / ${h}`;
  return '1 / 1';
}

function formatRatioLabel(ratio: string | undefined): string | undefined {
  if (!ratio) return undefined;
  if (ratio === 'auto') return '智能';
  if (ratio === 'custom') return '自定义';
  return ratio;
}

// loading 区 ShinyText 的文案优先级:
// 1. 工具名合成的兜底(qwen 对意图明确的请求不会先说话,直接 tool-call,此时需要合成文案)
// 2. 最终兜底"✨ 创意分析中..."(还没开始任何动作)
function pendingStatusText(
  toolCallName: string | undefined
): string {
  if (toolCallName === 'generate_image') return '✨ 正在生成图像...';
  if (toolCallName === 'inpaint') return '✨ 正在编辑图像...';
  if (toolCallName === 'clarify') return '✨ 思考中...';
  return '✨ 创意分析中...';
}

function MessageActionsBar({
  role,
  text,
  onResend,
  disabled,
}: {
  role: 'user' | 'assistant';
  text: string;
  onResend?: () => void;
  disabled: boolean;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = useCallback(async () => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard 不可用时静默失败
    }
  }, [text]);

  if (!text && !onResend) return null;

  return (
    <MessageActions
      className={cn(
        role === 'user' ? 'justify-end' : 'justify-start',
        '-mt-1'
      )}
    >
      {text && (
        <MessageAction
          tooltip={copied ? '已复制' : '复制'}
          onClick={handleCopy}
          className="text-muted-foreground"
        >
          {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
        </MessageAction>
      )}
      {onResend && (
        <MessageAction
          tooltip={role === 'user' ? '重新发送' : '重新生成'}
          onClick={onResend}
          disabled={disabled}
          className="text-muted-foreground"
        >
          <RotateCcw className="size-3.5" />
        </MessageAction>
      )}
    </MessageActions>
  );
}

async function blobUrlToDataUrl(url: string): Promise<string | null> {
  try {
    const response = await fetch(url);
    const blob = await response.blob();
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result as string);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

function ChatInputArea({
  status,
  onStop,
  onSubmit,
  imageOptions,
  onImageOptionsChange,
  compact,
}: {
  status: 'ready' | 'submitted' | 'streaming' | 'error';
  onStop: () => void;
  onSubmit: (text: string, files: FileUIPart[]) => void;
  imageOptions: ImageOptions;
  onImageOptionsChange: (next: ImageOptions) => void;
  compact: boolean;
}) {
  const controller = usePromptInputController();
  const isGenerating = status === 'submitted' || status === 'streaming';

  const handlePreset = useCallback(
    (text: string) => {
      if (!text.trim() || isGenerating) return;
      controller.textInput.setInput(text);
      onSubmit(text, []);
      controller.textInput.clear();
    },
    [isGenerating, onSubmit, controller]
  );

  return (
    <PromptInput
      onSubmit={({ text, files }) => {
        if ((!text.trim() && files.length === 0) || isGenerating) return;
        onSubmit(text, files);
      }}
      className="px-4 py-4"
    >
      <PromptInputBody>
        <PromptInputTextarea
          placeholder="输入文字描述你想生成的图片。"
          disabled={isGenerating}
          className={compact ? 'min-h-10' : 'px-5 pt-3'}
        />
      </PromptInputBody>
      <PromptInputFooter className={compact ? 'py-1' : undefined}>
        <PromptInputTools>
          <PromptInputActionMenu>
            <PromptInputActionMenuTrigger size="sm" className="border-[#0000000d] bg-background rounded-[8px] px-3 text-xs text-[oklch(0.371_0_0)] hover:border-[#0000001a] hover:bg-accent">
              快捷指令
            </PromptInputActionMenuTrigger>
            <PromptInputActionMenuContent className="w-auto min-w-56">
              <PromptInputActionMenuItem
                onClick={() => handlePreset('画一只穿西装的猫')}
              >
                画一只穿西装的猫
              </PromptInputActionMenuItem>
              <PromptInputActionMenuItem
                onClick={() => handlePreset('生成赛博朋克城市夜景')}
              >
                生成赛博朋克城市夜景
              </PromptInputActionMenuItem>
              <PromptInputActionMenuItem
                onClick={() => handlePreset('把天空换成晚霞')}
              >
                来一张英国的晚霞
              </PromptInputActionMenuItem>
            </PromptInputActionMenuContent>
          </PromptInputActionMenu>

          <ImageOptionsPopover
            value={imageOptions}
            onChange={onImageOptionsChange}
          />
        </PromptInputTools>
        <div className="flex items-center gap-2">
          <span className="flex items-center gap-1 text-xs text-[oklch(0.371_0_0)]">
            <Sparkles className="size-3" />
            0.5/张
          </span>
          <PromptInputSubmit
            status={status}
            onStop={onStop}
            disabled={!controller.textInput.value.trim() && !isGenerating}
            className="size-10 rounded-full bg-neutral-950 text-white hover:bg-neutral-800 disabled:bg-muted disabled:text-muted-foreground"
          />
        </div>
      </PromptInputFooter>
    </PromptInput>
  );
}

export default function Home() {
  const [messages, setMessages] = useState<AppMessage[]>([]);
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [status, setStatus] = useState<'ready' | 'submitted' | 'streaming' | 'error'>('ready');
  const [pendingText, setPendingText] = useState('');
  const [pendingReasoning, setPendingReasoning] = useState('');
  const [pendingParts, setPendingParts] = useState<AppMessagePart[]>([]);
  const [pendingTool, setPendingTool] = useState(false);
  const [toolCallName, setToolCallName] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [conversations, setConversations] = useState<
    { id: string; title: string; updatedAt: string }[]
  >([]);
  const conversationsLoaded = useRef(false);
  const streamAbortRef = useRef<AbortController | null>(null);
  const reEditImageUrlRef = useRef<string | undefined>(undefined);

  const abortActiveStream = useCallback(() => {
    streamAbortRef.current?.abort();
    streamAbortRef.current = null;
  }, []);
  const [imageOptions, setImageOptions] = useState<ImageOptions>({
    aspectRatio: '1:1',
    quality: '2K',
  });
  const [detailImage, setDetailImage] = useState<{
    url: string;
    prompt?: string;
    imageId?: string;
    parentId?: string | null;
    model?: string;
    aspectRatio?: string;
    quality?: string;
  } | null>(null);

  const [inpaintEditor, setInpaintEditor] = useState<{
    open: boolean;
    imageUrl: string;
    imageId: string;
  } | null>(null);
  const [initialized, setInitialized] = useState(false);

  const resetPending = useCallback(() => {
    setPendingText('');
    setPendingReasoning('');
    setPendingParts([]);
    setPendingTool(false);
    setToolCallName(undefined);
  }, []);

  const handleSubmit = useCallback(
    async (input: string, files: FileUIPart[] = []) => {
      if ((!input.trim() && files.length === 0 && !reEditImageUrlRef.current) || status !== 'ready') return;

      // Extract first image attachment and convert to base64
      let imageUrl: string | undefined;
      const imageFile = files.find((f) => f.mediaType?.startsWith('image/'));
      if (imageFile?.url) {
        const dataUrl = await blobUrlToDataUrl(imageFile.url);
        if (dataUrl) imageUrl = dataUrl;
      }

      // Use re-edit image URL if no uploaded file
      if (!imageUrl && reEditImageUrlRef.current) {
        imageUrl = reEditImageUrlRef.current;
        reEditImageUrlRef.current = undefined;
      }

      abortActiveStream();
      const controller = new AbortController();
      streamAbortRef.current = controller;

      setStatus('submitted');
      resetPending();
      setError(undefined);

      const userMsg: AppMessage = {
        id: `user_${Date.now()}`,
        role: 'user',
        parts: [{ type: 'text', text: input }],
      };
      setMessages((prev) => [...prev, userMsg]);

      let currentConvId = conversationId;
      let assistantText = '';
      const collectedParts: AppMessagePart[] = [];

      await streamChat(
        input,
        conversationId,
        {
          onConversationId: (id) => {
            if (controller.signal.aborted) return;
            if (!currentConvId) {
              currentConvId = id;
              setConversationId(id);
            }
          },
          onTextDelta: (text) => {
            if (controller.signal.aborted) return;
            assistantText += text;
            setPendingText(assistantText);
            setPendingReasoning('');
            setStatus('streaming');
          },
          onReasoningDelta: (text) => {
            if (controller.signal.aborted) return;
            setPendingReasoning((prev) => prev + text);
            setStatus('streaming');
          },
          onToolCallStart: (name) => {
            if (controller.signal.aborted) return;
            setToolCallName(name);
            setPendingTool(true);
          },
          onToolResult: (payload) => {
            if (controller.signal.aborted) return;
            const part: AppMessagePart = {
              type: 'tool-result',
              toolCallId: payload.toolCallId,
              toolName: payload.toolName,
              result: payload.result ?? {},
            };
            collectedParts.push(part);
            setPendingParts([...collectedParts]);
            setPendingTool(false);
          },
          onComplete: async () => {
            if (controller.signal.aborted) return;
            const finalParts: AppMessagePart[] = [];
            if (assistantText)
              finalParts.push({ type: 'text', text: assistantText });
            finalParts.push(...collectedParts);
            if (finalParts.length > 0) {
              setMessages((prev) => [
                ...prev,
                {
                  id: `assistant_${Date.now()}`,
                  role: 'assistant',
                  parts: finalParts,
                },
              ]);
            }
            resetPending();
            setStatus('ready');
            streamAbortRef.current = null;
            const list = await loadConversations();
            setConversations(list);
          },
          onError: (message) => {
            if (controller.signal.aborted) return;
            resetPending();
            setStatus('error');
            setError(message);
            streamAbortRef.current = null;
          },
        },
        imageOptions,
        imageUrl,
        controller.signal
      );
    },
    [conversationId, status, resetPending, imageOptions, abortActiveStream]
  );

  const handleStop = useCallback(() => {
    abortActiveStream();
    setStatus('ready');
    resetPending();
  }, [resetPending, abortActiveStream]);

  const handleNewChat = useCallback(() => {
    abortActiveStream();
    setConversationId(undefined);
    setMessages([]);
    resetPending();
    setError(undefined);
    setStatus('ready');
  }, [resetPending, abortActiveStream]);

  const handleDeleteConversation = useCallback(
    async (id: string) => {
      await deleteConversation(id);
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (conversationId === id) {
        handleNewChat();
      }
    },
    [conversationId, handleNewChat]
  );

  const handleReEdit = useCallback((imageId: string) => {
    let imageUrl: string | undefined;
    for (const msg of messages) {
      for (const part of msg.parts) {
        if (part.type === 'tool-result' && part.result?.imageId === imageId) {
          imageUrl = part.result.url;
          break;
        }
      }
      if (imageUrl) break;
    }
    reEditImageUrlRef.current = imageUrl;
    const text = `编辑图像 ${imageId}：`;
    const event = new CustomEvent('set-prompt-input', { detail: text });
    window.dispatchEvent(event);
  }, [messages]);

  const handleRegenerate = useCallback((prompt: string) => {
    const event = new CustomEvent('set-prompt-input', { detail: prompt });
    window.dispatchEvent(event);
  }, []);

  const handleInpaint = useCallback((imageId: string) => {
    // Find image URL from existing messages
    for (const msg of messages) {
      for (const part of msg.parts) {
        if (part.type === 'tool-result' && part.result?.imageId === imageId) {
          setInpaintEditor({
            open: true,
            imageUrl: part.result.url,
            imageId,
          });
          return;
        }
      }
    }
  }, [messages]);

  const handleInpaintSubmit = useCallback(async (params: {
    prompt: string;
    maskBase64: string;
    imageId: string;
    imageUrl: string;
  }) => {
    setInpaintEditor(null);

    const userMsg: AppMessage = {
      id: `user_${Date.now()}`,
      role: 'user',
      parts: [{ type: 'text', text: params.prompt }],
    };
    setMessages((prev) => [...prev, userMsg]);

    setStatus('submitted');
    setPendingTool(true);
    setToolCallName('inpaint');
    setError(undefined);

    try {
      const { data, error } = await api.chat.inpaint.post({
        imageUrl: params.imageUrl,
        maskBase64: params.maskBase64,
        prompt: params.prompt,
        imageId: params.imageId,
        conversationId,
      });

      if (error) {
        throw new Error((error.value as { message?: string })?.message || '请求失败');
      }

      if (data?.success && data.url) {
        const assistantMsg: AppMessage = {
          id: `assistant_${Date.now()}`,
          role: 'assistant',
          parts: [{
            type: 'tool-result',
            toolCallId: `inpaint_${Date.now()}`,
            toolName: 'inpaint',
            result: {
              url: data.url,
              imageId: data.imageId,
              prompt: data.prompt,
              parentId: data.parentId,
              model: data.model || 'wanx2.1-imageedit',
              aspectRatio: 'auto',
              quality: '2K',
            },
          }],
        };
        setMessages((prev) => [...prev, assistantMsg]);
        setPendingTool(false);
        setToolCallName(undefined);
        setStatus('ready');
      } else {
        throw new Error((data?.error as string) || '生成失败');
      }
    } catch (err) {
      setPendingTool(false);
      setToolCallName(undefined);
      setError(err instanceof Error ? err.message : '生成失败');
      setStatus('error');
    } finally {
      const list = await loadConversations();
      setConversations(list);
    }
  }, [conversationId]);

  useEffect(() => {
    if (conversationsLoaded.current) return;
    conversationsLoaded.current = true;
    loadConversations().then((list) => {
      setConversations(list);
      // 等浏览器完成渲染后再显示，避免 MetaBalls 等组件初始化过程中的闪烁
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setInitialized(true);
        });
      });
    });
  }, []);

  const displayMessages = [...messages];
  const pendingDisplayParts: AppMessagePart[] = [];
  if (pendingText) pendingDisplayParts.push({ type: 'text', text: pendingText });
  pendingDisplayParts.push(...pendingParts);
  const showPendingMessage =
    pendingDisplayParts.length > 0 || pendingTool || status === 'submitted';
  if (showPendingMessage) {
    displayMessages.push({
      id: 'streaming',
      role: 'assistant',
      parts: pendingDisplayParts,
    });
  }
  if (error) {
    displayMessages.push({
      id: 'error',
      role: 'assistant',
      parts: [{ type: 'text', text: error }],
    });
  }

  return (
    <div className="flex h-screen overflow-hidden">
      <SidebarProvider className="h-full min-h-0" defaultOpen={false}>
        <Sidebar collapsible="offcanvas" variant="sidebar">
          <AppSidebar
            conversations={conversations}
            onNewChat={handleNewChat}
            currentId={conversationId}
            onSelectConversation={(id) => {
              abortActiveStream();
              setConversationId(id);
              loadHistory(id).then((history) => {
                setMessages(historyToAppMessages(history));
                resetPending();
                setError(undefined);
                setStatus('ready');
              });
            }}
            onDeleteConversation={handleDeleteConversation}
          />
        </Sidebar>

        <SidebarInset className="min-h-0">
          <PromptInputProvider>
            <MainHeader onNewChat={handleNewChat} />
            <div className={cn('relative flex flex-1 flex-col min-h-0 transition-opacity duration-500', initialized ? 'opacity-100' : 'opacity-0')}>
            {displayMessages.length === 0 && status === 'ready' ? (
              <div className="flex flex-1 flex-col items-center gap-0 justify-between md:justify-start md:pt-8">
                <div className="flex flex-col items-center justify-center gap-4 p-8 h-auto">
                  <div className="w-auto max-w-lg aspect-square">
                    <MetaBalls
                      color="#252525"
                      cursorBallColor="#252525"
                      cursorBallSize={2}
                      ballCount={15}
                      animationSize={22}
                      enableMouseInteraction
                      enableTransparency={true}
                      hoverSmoothness={0.15}
                      clumpFactor={1}
                      speed={0.3}
                    />
                  </div>
                  <SplitText
                    text="欢迎来到 Image Task"
                    className="text-2xl text-foreground font-medium"
                    delay={20}
                    duration={0.6}
                    splitType="chars"
                    tag="p"
                  />
                </div>
                <div className="w-full max-w-3xl px-4">
                  <PromptInputListener />
                  <ChatInputArea
                    status={status}
                    onStop={handleStop}
                    onSubmit={handleSubmit}
                    imageOptions={imageOptions}
                    onImageOptionsChange={setImageOptions}
                    compact={false}
                  />
                </div>
              </div>
            ) : (
              <>
                <Conversation className="flex-1 min-h-0">
                  <ConversationContent className="max-w-3xl mx-auto w-full px-8 pt-8 pb-48">
                    {displayMessages.map((msg, idx) => {
                      const isPending = msg.id === 'streaming';
                      const isError = msg.id === 'error';
                      const showActions = !isPending && !isError;
                      const text = getMessageText(msg);
                      const hasImage = msg.parts.some(
                        (p) => p.type === 'tool-result' && p.result?.url
                      );
                      // hasToolResult = 这条 assistant 消息已经/即将出图(或澄清/报错)
                      // 一旦命中,LLM 的 text 部分就是冗余旁白(右侧 bubble 已有用户原话,
                      // 左侧出图/出问题就是答复),text 部分不再渲染
                      const hasToolResult = msg.parts.some(
                        (p) => p.type === 'tool-result'
                      );
                      const prevMsg = displayMessages[idx - 1];
                      const prevUserText =
                        prevMsg?.role === 'user' ? getMessageText(prevMsg) : '';
                      let onResend: (() => void) | undefined;
                      if (showActions && status === 'ready') {
                        if (msg.role === 'user' && text) {
                          onResend = () => handleSubmit(text, []);
                        } else if (msg.role === 'assistant' && prevUserText) {
                          onResend = () => handleSubmit(prevUserText, []);
                        }
                      }
                      return (
                        <Message key={msg.id} from={msg.role}>
                          <MessageContent>
                            {msg.parts.map((part, i) => {
                              if (part.type === 'text') {
                                // 有 tool-result(图/澄清/报错)时,LLM 的文字纯属冗余旁白,跳过
                                if (hasToolResult) return null;
                                // image generation / inpaint 的旁白走 ShinyText，不走 MessageResponse
                                if (
                                  isPending &&
                                  pendingTool &&
                                  (toolCallName === 'generate_image' ||
                                    toolCallName === 'inpaint')
                                ) {
                                  return null;
                                }
                                return (
                                  <MessageResponse
                                    key={i}
                                    isAnimating={isPending}
                                    mode={isPending ? 'streaming' : 'static'}
                                    animated={isPending ? { sep: 'char', stagger: 30 } : false}
                                    className="text-sm leading-relaxed"
                                  >
                                    {part.text}
                                  </MessageResponse>
                                );
                              }

                              if (part.type === 'tool-result') {
                                if (part.result?.error) {
                                  return (
                                    <div
                                      key={i}
                                      className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive max-w-sm"
                                    >
                                      生成失败：{String(part.result.error)}
                                    </div>
                                  );
                                }
                                if (part.result?.url) {
                                  return (
                                    <ImageWidget
                                      key={i}
                                      url={part.result.url}
                                      prompt={part.result.prompt}
                                      parentId={part.result.parentId}
                                      imageId={part.result.imageId}
                                      model={part.result.model}
                                      aspectRatio={part.result.aspectRatio}
                                      quality={part.result.quality}
                                      onReEdit={handleReEdit}
                                      onRegenerate={handleRegenerate}
                                      onInpaint={handleInpaint}
                                      onClick={() =>
                                        setDetailImage({
                                          url: part.result.url,
                                          prompt: part.result.prompt,
                                          imageId: part.result.imageId,
                                          parentId: part.result.parentId,
                                          model: part.result.model,
                                          aspectRatio: part.result.aspectRatio,
                                          quality: part.result.quality,
                                        })
                                      }
                                    />
                                  );
                                }
                                if (part.result?.question) {
                                  return (
                                    <div key={i} className="space-y-2">
                                      <MessageResponse
                                        isAnimating={isPending}
                                        mode={isPending ? 'streaming' : 'static'}
                                        animated={isPending ? { sep: 'char', stagger: 30 } : false}
                                        className="text-sm leading-relaxed"
                                      >
                                        {part.result.question}
                                      </MessageResponse>
                                      {part.result.options?.length > 0 && (
                                        <div className="flex gap-2 flex-wrap">
                                          {part.result.options.map(
                                            (opt: string, idx: number) => (
                                              <button
                                                key={idx}
                                                type="button"
                                                disabled={status !== 'ready'}
                                                className="text-xs px-3 py-1.5 rounded-full bg-muted text-muted-foreground border cursor-pointer transition-colors hover:bg-foreground/5 hover:text-foreground hover:border-foreground/20 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-muted disabled:hover:text-muted-foreground"
                                                onClick={() => handleSubmit(opt, [])}
                                              >
                                                {opt}
                                              </button>
                                            )
                                          )}
                                        </div>
                                      )}
                                    </div>
                                  );
                                }
                              }

                              return null;
                            })}
                            {isPending &&
                              pendingParts.length === 0 &&
                              (() => {
                                if (pendingReasoning) {
                                  return (
                                    <div className="flex items-center gap-2 text-sm">
                                      <ShinyText
                                        text={pendingStatusText(toolCallName)}
                                        speed={2}
                                        delay={0}
                                        color="#b5b5b5"
                                        shineColor="#ffffff"
                                        spread={120}
                                        direction="left"
                                        yoyo={false}
                                        pauseOnHover={false}
                                        disabled={false}
                                      />
                                    </div>
                                  );
                                }
                                if (
                                  pendingTool &&
                                  (toolCallName === 'generate_image' ||
                                    toolCallName === 'inpaint')
                                ) {
                                  return (
                                    <div className="flex max-w-sm flex-col gap-2">
                                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
                                        <ShinyText
                                          text={pendingStatusText(
                                            toolCallName
                                          )}
                                          speed={2}
                                          delay={0}
                                          color="#b5b5b5"
                                          shineColor="#ffffff"
                                          spread={120}
                                          direction="left"
                                          yoyo={false}
                                          pauseOnHover={false}
                                          disabled={false}
                                          className="font-medium"
                                        />
                                        {toolCallName === 'generate_image' &&
                                          formatRatioLabel(
                                            imageOptions.aspectRatio
                                          ) && (
                                            <span className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                                              {formatRatioLabel(
                                                imageOptions.aspectRatio
                                              )}
                                            </span>
                                          )}
                                        {toolCallName === 'generate_image' &&
                                          imageOptions.quality && (
                                            <span className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                                              {imageOptions.quality}
                                            </span>
                                          )}
                                      </div>
                                      <div
                                        className="relative w-96 max-w-full overflow-hidden rounded-xl border bg-muted shadow-sm animate-pulse"
                                        style={{
                                          aspectRatio: pendingAspectRatioCss(
                                            imageOptions.aspectRatio,
                                            toolCallName
                                          ),
                                        }}
                                      >
                                        <div className="absolute inset-0 flex items-center justify-center">
                                          <Sparkles className="size-10 text-muted-foreground/50" />
                                        </div>
                                      </div>
                                    </div>
                                  );
                                }
                                if (!pendingText) {
                                  return (
                                    <div className="flex items-center gap-2 text-sm">
                                      <ShinyText
                                        text={pendingStatusText(
                                          toolCallName
                                        )}
                                        speed={2}
                                        delay={0}
                                        color="#b5b5b5"
                                        shineColor="#ffffff"
                                        spread={120}
                                        direction="left"
                                        yoyo={false}
                                        pauseOnHover={false}
                                        disabled={false}
                                      />
                                    </div>
                                  );
                                }
                                return null;
                              })()}
                          </MessageContent>
                          {showActions && !hasImage && text && (
                            <MessageActionsBar
                              role={msg.role}
                              text={text}
                              onResend={onResend}
                              disabled={status !== 'ready'}
                            />
                          )}
                        </Message>
                      );
                    })}
                  </ConversationContent>
                  <ConversationScrollButton className="!bottom-44 z-30 shadow-lg" />
                </Conversation>

                <div
                  className="absolute bottom-0 left-0 right-0 pt-12 pointer-events-none"
                  style={{
                    background:
                      'linear-gradient(to top, var(--background) 0%, var(--background) calc(100% - 48px), transparent 100%)',
                  }}
                >
                  <div className="max-w-3xl mx-auto w-full pointer-events-auto px-4">
                    <PromptInputListener />
                    <ChatInputArea
                      status={status}
                      onStop={handleStop}
                      onSubmit={handleSubmit}
                      imageOptions={imageOptions}
                      onImageOptionsChange={setImageOptions}
                      compact={false}
                    />
                  </div>
                </div>
              </>
            )}
            </div>
          </PromptInputProvider>
        </SidebarInset>
      </SidebarProvider>

      <ImageDetailDialog
        open={!!detailImage}
        onOpenChange={(open) => {
          if (!open) setDetailImage(null);
        }}
        url={detailImage?.url ?? ''}
        prompt={detailImage?.prompt}
        imageId={detailImage?.imageId}
        parentId={detailImage?.parentId}
        model={detailImage?.model}
        aspectRatio={detailImage?.aspectRatio}
        quality={detailImage?.quality}
        onReEdit={handleReEdit}
        onRegenerate={handleRegenerate}
        onInpaint={handleInpaint}
      />

      {inpaintEditor && (
        <InpaintEditor
          open={inpaintEditor.open}
          onOpenChange={(open) => {
            if (!open) setInpaintEditor(null);
          }}
          imageUrl={inpaintEditor.imageUrl}
          imageId={inpaintEditor.imageId}
          onSubmit={handleInpaintSubmit}
        />
      )}
    </div>
  );
}

function PromptInputListener() {
  const controller = usePromptInputController();

  useEffect(() => {
    const handler = (e: Event) => {
      const text = (e as CustomEvent).detail;
      controller.textInput.setInput(text);
    };
    window.addEventListener('set-prompt-input', handler);
    return () => window.removeEventListener('set-prompt-input', handler);
  }, [controller]);

  return null;
}
