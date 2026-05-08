'use client';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface ImageWidgetProps {
  url: string;
  prompt?: string;
  imageId?: string;
  parentId?: string | null;
  onEdit?: (imageId: string, prompt: string) => void;
  className?: string;
}

export function ImageWidget({
  url,
  prompt,
  imageId,
  parentId,
  onEdit,
  className,
}: ImageWidgetProps) {
  return (
    <div
      className={cn(
        'rounded-xl overflow-hidden border bg-card max-w-sm shadow-sm',
        className
      )}
    >
      <img
        src={url}
        alt={prompt || '生成的图像'}
        className="w-full h-auto object-cover"
        loading="lazy"
      />
      <div className="p-3 space-y-2">
        {prompt && (
          <p className="text-sm text-muted-foreground line-clamp-2">{prompt}</p>
        )}
        {imageId && onEdit && (
          <div className="flex gap-2 flex-wrap">
            <Button
              variant="outline"
              size="sm"
              className="h-7 text-xs rounded-full px-3"
              onClick={() => onEdit(imageId, '把风格改成动漫')}
            >
              改动漫风
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-7 text-xs rounded-full px-3"
              onClick={() => onEdit(imageId, '把色调改成暖色')}
            >
              改暖色调
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-7 text-xs rounded-full px-3"
              onClick={() => onEdit(imageId, '提高分辨率')}
            >
              高清重绘
            </Button>
          </div>
        )}
        {parentId && (
          <span className="text-xs text-muted-foreground">编辑版本</span>
        )}
      </div>
    </div>
  );
}
