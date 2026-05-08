'use client';

import { useState, useCallback, useEffect } from 'react';
import { Image, PanelLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Conversation,
  ConversationContent,
  ConversationEmptyState,
} from '@/components/ai-elements/conversation';
import { Message, MessageContent } from '@/components/ai-elements/message';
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
import { Sidebar } from '@/components/sidebar';
import { ImageWidget } from '@/components/image-widget';
import {
  streamChat,
  loadHistory,
  historyToAppMessages,
  type AppMessage,
} from '@/lib/api';

function ChatInputArea({
  status,
  onStop,
  onSubmit,
  onSuggestion,
}: {
  status: 'ready' | 'submitted' | 'streaming' | 'error';
  onStop: () => void;
  onSubmit: (text: string) => void;
  onSuggestion: (text: string) => void;
}) {
  const controller = usePromptInputController();
  const isGenerating = status === 'submitted' || status === 'streaming';

  return (
    <PromptInput
      onSubmit={({ text }) => {
        if (!text.trim() || isGenerating) return;
        onSubmit(text);
      }}
      className="px-4 py-4"
    >
      <PromptInputBody>
        <PromptInputTextarea
          placeholder="描述你想要的图像..."
          disabled={isGenerating}
        />
      </PromptInputBody>
      <PromptInputFooter>
        <PromptInputTools>
          <PromptInputActionMenu>
            <PromptInputActionMenuTrigger tooltip="快捷指令" />
            <PromptInputActionMenuContent>
              <PromptInputActionMenuItem
                onSelect={() => onSuggestion('画一只穿西装的猫')}
              >
                画一只穿西装的猫
              </PromptInputActionMenuItem>
              <PromptInputActionMenuItem
                onSelect={() => onSuggestion('生成赛博朋克城市夜景')}
              >
                生成赛博朋克城市夜景
              </PromptInputActionMenuItem>
              <PromptInputActionMenuItem
                onSelect={() => onSuggestion('把天空换成晚霞')}
              >
                把天空换成晚霞
              </PromptInputActionMenuItem>
            </PromptInputActionMenuContent>
          </PromptInputActionMenu>
        </PromptInputTools>
        <PromptInputSubmit
          status={status}
          onStop={onStop}
          disabled={!controller.textInput.value.trim() && !isGenerating}
        />
      </PromptInputFooter>
    </PromptInput>
  );
}

export default function Home() {
  const [messages, setMessages] = useState<AppMessage[]>([]);
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [status, setStatus] = useState<'ready' | 'submitted' | 'streaming' | 'error'>('ready');
  const [streamingText, setStreamingText] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [sidebarOpen, setSidebarOpen] = useState(true);

  const handleSuggestion = useCallback(
    (text: string) => {
      const event = new CustomEvent('set-prompt-input', { detail: text });
      window.dispatchEvent(event);
    },
    []
  );

  const handleSubmit = useCallback(
    async (input: string) => {
      if (!input.trim() || status !== 'ready') return;

      setStatus('submitted');
      setStreamingText('');
      setError(undefined);

      const userMsg: AppMessage = {
        id: `user_${Date.now()}`,
        role: 'user',
        parts: [{ type: 'text', text: input }],
      };
      setMessages((prev) => [...prev, userMsg]);

      let currentConvId = conversationId;
      let assistantText = '';

      await streamChat(input, conversationId, {
        onConversationId: (id) => {
          if (!currentConvId) {
            currentConvId = id;
            setConversationId(id);
          }
        },
        onTextDelta: (text) => {
          assistantText += text;
          setStreamingText(assistantText);
          setStatus('streaming');
        },
        onToolResult: () => {
          // tool result 会在 onComplete 后通过刷新历史拿到
        },
        onComplete: async () => {
          setStreamingText('');
          setStatus('ready');
          if (currentConvId) {
            const history = await loadHistory(currentConvId);
            setMessages(historyToAppMessages(history));
          }
        },
        onError: (message) => {
          setStreamingText('');
          setStatus('error');
          setError(message);
        },
      });
    },
    [conversationId, status]
  );

  const handleStop = useCallback(() => {
    setStatus('ready');
    setStreamingText('');
  }, []);

  const handleNewChat = useCallback(() => {
    setConversationId(undefined);
    setMessages([]);
    setStreamingText('');
    setError(undefined);
    setStatus('ready');
  }, []);

  const handleEditImage = useCallback(
    (imageId: string, instruction: string) => {
      const text = `编辑图像 ${imageId}：${instruction}`;
      const event = new CustomEvent('set-prompt-input', { detail: text });
      window.dispatchEvent(event);
    },
    []
  );

  const displayMessages = [...messages];
  if (streamingText) {
    displayMessages.push({
      id: 'streaming',
      role: 'assistant',
      parts: [{ type: 'text', text: streamingText }],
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
    <div className="flex h-screen relative">
      {/* Background layer - reserved for future effects */}
      <div className="fixed inset-0 z-0 bg-background" />

      <div className="relative z-10 flex w-full h-full">
        {/* Sidebar */}
        {sidebarOpen && (
          <Sidebar
            onNewChat={handleNewChat}
            currentId={conversationId}
            onClose={() => setSidebarOpen(false)}
          />
        )}

        {/* Main */}
        <main className="flex flex-col flex-1 min-w-0">
          {/* Header */}
          <header className="flex h-14 items-center justify-between border-b px-6 shrink-0 bg-background/80 backdrop-blur-sm">
            <div className="flex items-center gap-2.5">
              {!sidebarOpen && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 -ml-2 text-muted-foreground hover:text-foreground"
                  onClick={() => setSidebarOpen(true)}
                  title="打开侧边栏"
                >
                  <PanelLeft className="h-4 w-4" />
                </Button>
              )}
              <div className="flex h-7 w-7 items-center justify-center rounded-md bg-primary">
                <Image className="h-3.5 w-3.5 text-primary-foreground" />
              </div>
              <span className="text-sm font-semibold">Image Studio</span>
            </div>
          </header>

          {/* Conversation */}
          <Conversation className="flex-1">
            <ConversationContent className="max-w-3xl mx-auto w-full py-8">
              {displayMessages.length === 0 && status === 'ready' && (
                <ConversationEmptyState
                  icon={<Image className="h-8 w-8" />}
                  title="AI Image Studio"
                  description="描述你的想法，AI 将为你生成和编辑图像"
                />
              )}

              {displayMessages.map((msg) => (
                <Message key={msg.id} from={msg.role}>
                  <MessageContent>
                    {msg.parts.map((part, i) => {
                      if (part.type === 'text') {
                        return (
                          <p
                            key={i}
                            className="whitespace-pre-wrap text-sm leading-relaxed"
                          >
                            {part.text}
                          </p>
                        );
                      }

                      if (part.type === 'tool-result') {
                        if (part.result?.url) {
                          return (
                            <ImageWidget
                              key={i}
                              url={part.result.url}
                              prompt={part.result.prompt}
                              imageId={part.result.imageId}
                              parentId={part.result.parentId}
                              onEdit={handleEditImage}
                            />
                          );
                        }
                        if (part.result?.question) {
                          return (
                            <div key={i} className="space-y-2">
                              <p className="text-sm">{part.result.question}</p>
                              {part.result.options?.length > 0 && (
                                <div className="flex gap-2 flex-wrap">
                                  {part.result.options.map(
                                    (opt: string, idx: number) => (
                                      <span
                                        key={idx}
                                        className="text-xs px-3 py-1.5 rounded-full bg-muted text-muted-foreground border"
                                      >
                                        {opt}
                                      </span>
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
                  </MessageContent>
                </Message>
              ))}

              {status === 'submitted' && !streamingText && (
                <Message from="assistant">
                  <MessageContent>
                    <div className="flex items-center gap-2 text-muted-foreground text-sm">
                      <div className="h-4 w-4 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-muted-foreground" />
                      正在思考...
                    </div>
                  </MessageContent>
                </Message>
              )}
            </ConversationContent>
          </Conversation>

          {/* Input */}
          <div className="border-t bg-background/80 backdrop-blur-sm shrink-0">
            <div className="max-w-3xl mx-auto w-full">
              <PromptInputProvider>
                <PromptInputListener onSuggestion={handleSuggestion} />
                <ChatInputArea
                  status={status}
                  onStop={handleStop}
                  onSubmit={handleSubmit}
                  onSuggestion={handleSuggestion}
                />
              </PromptInputProvider>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}

function PromptInputListener({
  onSuggestion,
}: {
  onSuggestion: (text: string) => void;
}) {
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
