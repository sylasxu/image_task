'use client';

import { useState } from 'react';
import { Pencil, RefreshCw, Download, Maximize2, ImageOff, Paintbrush } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ButtonGroup } from '@/components/ui/button-group';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

interface ImageWidgetProps {
  url: string;
  prompt?: string;
  parentId?: string | null;
  imageId?: string;
  model?: string;
  aspectRatio?: string;
  quality?: string;
  onClick?: () => void;
  onReEdit?: (imageId: string) => void;
  onRegenerate?: (prompt: string) => void;
  onInpaint?: (imageId: string) => void;
  className?: string;
}

const MODEL_LABEL: Record<string, string> = {
  'wan2.7-image': '万相 2.7',
  'wan2.7-image-pro': '万相 2.7 Pro',
  'wanx2.1-imageedit': '万相编辑 2.1',
};

function formatModel(model?: string): string | undefined {
  if (!model) return undefined;
  return MODEL_LABEL[model] ?? model;
}

function formatRatio(aspectRatio?: string): string | undefined {
  if (!aspectRatio) return undefined;
  if (aspectRatio === 'auto') return '智能';
  if (aspectRatio === 'custom') return '自定义';
  return aspectRatio;
}

function formatQuality(quality?: string): string | undefined {
  if (!quality) return undefined;
  return `${quality}`;
}

async function downloadImage(url: string, filename: string) {
  try {
    const resp = await fetch(url);
    const blob = await resp.blob();
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = filename;
    document.body.append(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(objectUrl);
  } catch {
    window.open(url, '_blank');
  }
}

function MetaChip({ children }: { children: React.ReactNode }) {
  return (
    <span className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
      {children}
    </span>
  );
}

export function ImageWidget({
  url,
  prompt,
  parentId,
  imageId,
  model,
  aspectRatio,
  quality,
  onClick,
  onReEdit,
  onRegenerate,
  onInpaint,
  className,
}: ImageWidgetProps) {
  const [loaded, setLoaded] = useState(false);
  const [errored, setErrored] = useState(false);

  const modelLabel = formatModel(model);
  const ratioLabel = formatRatio(aspectRatio);
  const qualityLabel = formatQuality(quality);
  const hasMeta = modelLabel || ratioLabel || qualityLabel;

  return (
    <div className={cn('flex max-w-sm flex-col gap-2', className)}>
      {/* 顶部信息条:只显示系统执行参数(模型/比例/画质/版本),不显示 prompt
          (用户原话在右侧 bubble,LLM 改写后的完整 prompt 进 ImageDetailDialog 看) */}
      {hasMeta && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          {modelLabel && <MetaChip>{modelLabel}</MetaChip>}
          {ratioLabel && <MetaChip>{ratioLabel}</MetaChip>}
          {qualityLabel && <MetaChip>{qualityLabel}</MetaChip>}
          {parentId && <MetaChip>编辑版本</MetaChip>}
        </div>
      )}

      {/* 图片 */}
      <button
        type="button"
        onClick={onClick}
        disabled={!loaded || errored}
        className={cn(
          'group/image relative block overflow-hidden rounded-xl border bg-muted shadow-sm',
          'aspect-square w-full max-w-sm',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          loaded && !errored && 'cursor-zoom-in'
        )}
        aria-label={prompt || '生成的图像'}
      >
        {!loaded && !errored && (
          <Skeleton className="absolute inset-0 h-full w-full" />
        )}
        {errored ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-muted-foreground">
            <ImageOff className="size-6" />
            <span className="text-xs">图片加载失败</span>
          </div>
        ) : (
          <img
            src={url}
            alt={prompt || '生成的图像'}
            loading="lazy"
            onLoad={() => setLoaded(true)}
            onError={() => setErrored(true)}
            className={cn(
              'h-full w-full object-cover scale-[1.02] transition-all duration-300 group-hover/image:scale-[1.06]',
              loaded ? 'opacity-100' : 'opacity-0'
            )}
          />
        )}

        {/* hover overlay + actions */}
        {loaded && !errored && (
          <div
            className={cn(
              'absolute inset-0 flex flex-col justify-between',
              'bg-gradient-to-t from-black/50 via-black/10 to-transparent',
              'opacity-0 transition-opacity duration-200 group-hover/image:opacity-100'
            )}
          >
            {/* top-right: zoom icon */}
            <div className="flex justify-end p-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-background/90 text-foreground shadow-sm">
                <Maximize2 className="size-3.5" />
              </div>
            </div>
            {/* bottom: quick actions */}
            <div className="flex items-center justify-center gap-2 p-3">
              {imageId && onInpaint && (
                <Button
                  variant="secondary"
                  size="sm"
                  className="bg-white/90 text-foreground hover:bg-white shadow-sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    onInpaint(imageId);
                  }}
                >
                  <Paintbrush className="size-3.5" />
                  局部重绘
                </Button>
              )}
              <Button
                variant="secondary"
                size="icon-sm"
                className="bg-white/90 text-foreground hover:bg-white shadow-sm"
                onClick={(e) => {
                  e.stopPropagation();
                  downloadImage(url, `${imageId ?? 'image'}.png`);
                }}
              >
                <Download className="size-3.5" />
              </Button>
            </div>
          </div>
        )}
      </button>

      {/* 底部操作 */}
      <ButtonGroup className="self-start">
        {imageId && onReEdit && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => onReEdit(imageId)}
          >
            <Pencil className="size-3.5" />
            重新编辑
          </Button>
        )}
        {prompt && onRegenerate && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => onRegenerate(prompt)}
          >
            <RefreshCw className="size-3.5" />
            再次生成
          </Button>
        )}
      </ButtonGroup>
    </div>
  );
}
