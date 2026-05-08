'use client';

import { ImageWidget } from './image-widget';

interface ChatMessageProps {
  id: string;
  role: 'user' | 'assistant';
  messageType: string;
  text: string | null;
  content: Record<string, any>;
  onEditImage?: (imageId: string, prompt: string) => void;
}

export function ChatMessage({ role, messageType, text, content, onEditImage }: ChatMessageProps) {
  const isUser = role === 'user';

  return (
    <div className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
      <div
        className={`max-w-[80%] rounded-2xl px-4 py-3 ${
          isUser
            ? 'bg-blue-600 text-white'
            : 'bg-white border border-neutral-200 text-neutral-800'
        }`}
      >
        {messageType === 'widget_image' && content.url && (
          <div className="mb-2">
            <ImageWidget
              url={content.url}
              prompt={content.prompt}
              imageId={content.imageId}
              parentId={content.parentId}
              onEdit={onEditImage}
            />
          </div>
        )}

        {messageType === 'widget_clarify' && (
          <div className="space-y-2">
            <p className="text-sm">{text}</p>
            {content.options?.length > 0 && (
              <div className="flex gap-2 flex-wrap">
                {content.options.map((opt: string, i: number) => (
                  <span
                    key={i}
                    className="text-xs px-3 py-1.5 rounded-full bg-neutral-100 text-neutral-700 border border-neutral-200"
                  >
                    {opt}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {text && messageType !== 'widget_clarify' && (
          <p className="text-sm whitespace-pre-wrap">{text}</p>
        )}
      </div>
    </div>
  );
}
