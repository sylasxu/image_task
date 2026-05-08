'use client';

import { Image, Sparkles, Wand2, Palette } from 'lucide-react';

interface EmptyStateProps {
  onSuggestionClick?: (text: string) => void;
}

const SUGGESTIONS = [
  {
    icon: Sparkles,
    label: '文生图',
    description: '画一只穿西装的猫，站在摩天大楼顶端',
    prompt: '画一只穿西装的猫，站在摩天大楼顶端',
  },
  {
    icon: Wand2,
    label: '风格转换',
    description: '生成一张赛博朋克风格的城市夜景',
    prompt: '生成一张赛博朋克风格的城市夜景',
  },
  {
    icon: Palette,
    label: '图像编辑',
    description: '把天空换成晚霞，增加暖色调',
    prompt: '把天空换成晚霞，增加暖色调',
  },
];

export function EmptyState({ onSuggestionClick }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center h-full px-4">
      <div className="flex flex-col items-center gap-6 max-w-md w-full">
        {/* Icon */}
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-neutral-100 border border-neutral-200">
          <Image className="h-5 w-5 text-neutral-500" />
        </div>

        {/* Title */}
        <div className="text-center space-y-1.5">
          <h2 className="text-lg font-semibold text-neutral-900">
            AI Image Studio
          </h2>
          <p className="text-sm text-neutral-500">
            描述你的想法，AI 将为你生成和编辑图像
          </p>
        </div>

        {/* Suggestions */}
        <div className="w-full space-y-2">
          {SUGGESTIONS.map((item) => (
            <button
              key={item.label}
              onClick={() => onSuggestionClick?.(item.prompt)}
              className="w-full flex items-start gap-3 rounded-xl border border-neutral-200 bg-white p-4 text-left transition-all hover:border-neutral-300 hover:bg-neutral-50 hover:shadow-sm"
            >
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-neutral-100">
                <item.icon className="h-4 w-4 text-neutral-600" />
              </div>
              <div className="space-y-0.5">
                <p className="text-sm font-medium text-neutral-900">
                  {item.label}
                </p>
                <p className="text-xs text-neutral-500">{item.description}</p>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
