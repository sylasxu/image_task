'use client';

import { Plus, Image, PanelLeftClose, MessageSquare } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface Conversation {
  id: string;
  title: string;
  updatedAt: string;
}

interface SidebarProps {
  conversations?: Conversation[];
  currentId?: string;
  onNewChat: () => void;
  onSelectConversation?: (id: string) => void;
  onClose: () => void;
  className?: string;
}

export function Sidebar({
  conversations = [],
  currentId,
  onNewChat,
  onSelectConversation,
  onClose,
  className,
}: SidebarProps) {
  return (
    <aside
      className={cn(
        'flex flex-col border-r bg-muted/50 h-full w-[260px] shrink-0',
        className
      )}
    >
      {/* Header */}
      <div className="flex h-14 items-center justify-between px-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-primary shrink-0">
            <Image className="h-3.5 w-3.5 text-primary-foreground" />
          </div>
          <span className="text-sm font-semibold truncate">Image Studio</span>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 text-muted-foreground hover:text-foreground"
          onClick={onClose}
          title="关闭侧边栏"
        >
          <PanelLeftClose className="h-4 w-4" />
        </Button>
      </div>

      {/* New Chat Button */}
      <div className="pb-2 px-3 shrink-0">
        <Button
          variant="outline"
          className="h-9 w-full justify-start gap-2 text-sm"
          onClick={onNewChat}
          title="新对话"
        >
          <Plus className="h-4 w-4" />
          新对话
        </Button>
      </div>

      {/* Conversation List */}
      <div className="flex-1 overflow-y-auto px-2 py-2 space-y-0.5">
        {conversations.map((conv) => (
          <button
            key={conv.id}
            onClick={() => onSelectConversation?.(conv.id)}
            className={cn(
              'w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors',
              currentId === conv.id
                ? 'bg-accent text-accent-foreground'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            )}
          >
            <MessageSquare className="h-4 w-4 shrink-0" />
            <div className="flex-1 min-w-0">
              <p className="truncate">{conv.title}</p>
            </div>
          </button>
        ))}
      </div>
    </aside>
  );
}
