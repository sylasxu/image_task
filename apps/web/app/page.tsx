'use client';

import { useState, useRef, useCallback, useEffect } from 'react';
import { ChatMessage } from '../components/chat-message';
import { streamChat, loadHistory, type ChatMessage as ChatMessageType } from '../lib/api';

export default function Home() {
  const [messages, setMessages] = useState<ChatMessageType[]>([]);
  const [input, setInput] = useState('');
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [isLoading, setIsLoading] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [messages, streamingText, scrollToBottom]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || isLoading) return;

    const userInput = input.trim();
    setInput('');
    setIsLoading(true);
    setStreamingText('');

    // 乐观添加用户消息
    const userMsg: ChatMessageType = {
      id: `user_${Date.now()}`,
      role: 'user',
      messageType: 'text',
      text: userInput,
      content: { text: userInput },
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);

    let assistantText = '';
    let currentConvId = conversationId;

    await streamChat(userInput, conversationId, {
      onConversationId: (id) => {
        if (!currentConvId) {
          currentConvId = id;
          setConversationId(id);
        }
      },
      onTextDelta: (text) => {
        assistantText += text;
        setStreamingText(assistantText);
      },
      onToolResult: (result) => {
        // tool result 会在 onComplete 后通过刷新历史拿到
        console.log('Tool result:', result);
      },
      onComplete: async (text) => {
        setStreamingText('');
        setIsLoading(false);

        // 刷新历史消息
        if (currentConvId) {
          const history = await loadHistory(currentConvId);
          setMessages(history);
        }
      },
      onError: (message) => {
        setStreamingText('');
        setIsLoading(false);
        const errorMsg: ChatMessageType = {
          id: `error_${Date.now()}`,
          role: 'assistant',
          messageType: 'widget_error',
          text: message,
          content: { text: message },
          createdAt: new Date().toISOString(),
        };
        setMessages((prev) => [...prev, errorMsg]);
      },
    });
  };

  const handleEditImage = useCallback((imageId: string, instruction: string) => {
    setInput(`编辑图像 ${imageId}：${instruction}`);
  }, []);

  const handleNewChat = () => {
    setConversationId(undefined);
    setMessages([]);
    setInput('');
    setStreamingText('');
  };

  return (
    <main className="flex flex-col h-screen bg-neutral-50">
      {/* Header */}
      <header className="flex items-center justify-between px-6 py-4 bg-white border-b border-neutral-200">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center text-white font-bold text-sm">
            AI
          </div>
          <h1 className="font-semibold text-lg">Image Studio</h1>
        </div>
        <button
          onClick={handleNewChat}
          className="text-sm px-4 py-2 rounded-lg border border-neutral-200 hover:bg-neutral-50 transition"
        >
          新对话
        </button>
      </header>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 py-6 space-y-4">
        {messages.length === 0 && !isLoading && (
          <div className="flex flex-col items-center justify-center h-full text-neutral-400 space-y-4">
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-blue-100 to-purple-100 flex items-center justify-center">
              <svg className="w-8 h-8 text-blue-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9.53 16.122a3 3 0 00-5.78 1.128 2.25 2.25 0 01-2.4 2.245 4.5 4.5 0 008.4-2.245c0-.399-.078-.78-.22-1.128zm0 0a15.998 15.998 0 003.388-1.62m-5.048 4.025a3 3 0 01-4.293 0l-3.171-3.172a3 3 0 010-4.292l7.07-7.071a3 3 0 014.293 0l3.171 3.172a3 3 0 010 4.292l-7.07 7.07z" />
              </svg>
            </div>
            <p className="text-lg font-medium">试试描述你想要的图像</p>
            <div className="flex gap-2 flex-wrap justify-center max-w-md">
              {['画一只穿西装的猫', '生成一张赛博朋克风格的城市夜景', '把天空换成晚霞'].map((q) => (
                <button
                  key={q}
                  onClick={() => setInput(q)}
                  className="text-sm px-4 py-2 rounded-full bg-white border border-neutral-200 hover:border-blue-300 hover:bg-blue-50 transition text-neutral-600"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((msg) => (
          <ChatMessage
            key={msg.id}
            id={msg.id}
            role={msg.role}
            messageType={msg.messageType}
            text={msg.text}
            content={msg.content}
            onEditImage={handleEditImage}
          />
        ))}

        {streamingText && (
          <ChatMessage
            id="streaming"
            role="assistant"
            messageType="text"
            text={streamingText}
            content={{ text: streamingText }}
          />
        )}

        {isLoading && !streamingText && (
          <div className="flex justify-start">
            <div className="bg-white border border-neutral-200 rounded-2xl px-4 py-3">
              <div className="flex gap-1">
                <div className="w-2 h-2 rounded-full bg-neutral-300 animate-bounce" style={{ animationDelay: '0ms' }} />
                <div className="w-2 h-2 rounded-full bg-neutral-300 animate-bounce" style={{ animationDelay: '150ms' }} />
                <div className="w-2 h-2 rounded-full bg-neutral-300 animate-bounce" style={{ animationDelay: '300ms' }} />
              </div>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Input */}
      <div className="px-4 py-4 bg-white border-t border-neutral-200">
        <form onSubmit={handleSubmit} className="max-w-3xl mx-auto flex gap-3">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="描述你想要的图像，或输入编辑指令..."
            className="flex-1 px-4 py-3 rounded-xl border border-neutral-200 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-neutral-50"
            disabled={isLoading}
          />
          <button
            type="submit"
            disabled={isLoading || !input.trim()}
            className="px-6 py-3 rounded-xl bg-blue-600 text-white font-medium hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition"
          >
            发送
          </button>
        </form>
      </div>
    </main>
  );
}
