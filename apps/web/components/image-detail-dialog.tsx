'use client';

import { useEffect, useState } from 'react';
import { Download, ImageOff, Pencil, Paintbrush, RefreshCw, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
} from '@/components/ui/dialog';

interface ImageDetailDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  url: string;
  prompt?: string;
  imageId?: string;
  parentId?: string | null;
  model?: string;
  aspectRatio?: string;
  quality?: string;
  onReEdit?: (imageId: string) => void;
  onRegenerate?: (prompt: string) => void;
  onInpaint?: (imageId: string) => void;
}

const MODEL_LABEL: Record<string, string> = {
  'wan2.7-image': '万相 2.7',
  'wan2.7-image-pro': '万相 2.7 Pro',
  'wanx2.1-imageedit': '万相编辑 2.1',
};

function formatModel(model?: string) {
  if (!model) return undefined;
  return MODEL_LABEL[model] ?? model;
}

function formatRatio(aspectRatio?: string) {
  if (!aspectRatio) return undefined;
  if (aspectRatio === 'auto') return '智能';
  if (aspectRatio === 'custom') return '自定义';
  return aspectRatio;
}

function aspectToCss(aspectRatio?: string): string {
  if (!aspectRatio || aspectRatio === 'auto' || aspectRatio === 'custom') {
    return '1 / 1';
  }
  const [w, h] = aspectRatio.split(':').map(Number);
  if (w && h) return `${w} / ${h}`;
  return '1 / 1';
}

export function ImageDetailDialog({
  open,
  onOpenChange,
  url,
  prompt,
  imageId,
  parentId,
  model,
  aspectRatio,
  quality,
  onReEdit,
  onRegenerate,
  onInpaint,
}: ImageDetailDialogProps) {
  const [loaded, setLoaded] = useState(false);
  const [errored, setErrored] = useState(false);
  const [naturalAspect, setNaturalAspect] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setLoaded(false);
    setErrored(false);
    setNaturalAspect(null);
  }, [open, url]);

  const handleDownload = async () => {
    try {
      const res = await fetch(url);
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = `${imageId || `image-${Date.now()}`}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objectUrl);
    } catch (err) {
      console.error('下载失败', err);
    }
  };

  const handleReEditClick = () => {
    if (!imageId) return;
    onReEdit?.(imageId);
    onOpenChange(false);
  };

  const handleRegenerateClick = () => {
    if (!prompt) return;
    onRegenerate?.(prompt);
    onOpenChange(false);
  };

  const handleInpaintClick = () => {
    if (!imageId) return;
    onInpaint?.(imageId);
    onOpenChange(false);
  };

  const modelLabel = formatModel(model);
  const ratioLabel = formatRatio(aspectRatio);
  const qualityLabel = quality;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="max-w-5xl sm:max-w-5xl w-auto h-auto max-h-[85vh] p-0 gap-0 overflow-hidden flex flex-col"
      >
        <DialogTitle className="sr-only">图片详情</DialogTitle>

        <div className="flex min-h-0 items-stretch bg-muted">
          {/* 左：大图 */}
          <div
            className="w-[28rem] shrink-0 bg-muted relative overflow-hidden"
            style={{ aspectRatio: naturalAspect ?? aspectToCss(aspectRatio) }}
          >
            {!loaded && !errored && url && (
              <Skeleton className="absolute inset-0 rounded-none bg-muted" />
            )}
            {errored ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-muted-foreground">
                <ImageOff className="size-8" />
                <span className="text-sm">图片加载失败</span>
              </div>
            ) : (
              url && (
                <img
                  src={url}
                  alt={prompt || '生成的图像'}
                  onLoad={(e) => {
                    setLoaded(true);
                    const img = e.currentTarget;
                    if (img.naturalWidth && img.naturalHeight) {
                      setNaturalAspect(
                        `${img.naturalWidth} / ${img.naturalHeight}`
                      );
                    }
                  }}
                  onError={() => setErrored(true)}
                  className={`block h-full w-full object-cover scale-[1.02] transition-opacity duration-300 ${
                    loaded ? 'opacity-100' : 'opacity-0'
                  }`}
                />
              )
            )}
          </div>

          {/* 右：信息 + 操作 */}
          <aside className="w-80 shrink-0 flex flex-col self-stretch border-l bg-popover">
            {/* 顶部：关闭 + 下载 */}
            <header className="flex items-center justify-between gap-2 px-3 py-2.5 border-b">
              <Button
                variant="ghost"
                size="sm"
                onClick={handleDownload}
                disabled={!url || errored}
              >
                <Download />
                下载
              </Button>
              <DialogClose
                render={
                  <Button variant="ghost" size="icon-sm" aria-label="关闭" />
                }
              >
                <X />
              </DialogClose>
            </header>

            {/* 中部：prompt + 元数据 */}
            <div className="flex-1 overflow-y-auto min-h-0 p-4 space-y-4">
              {prompt && (
                <div>
                  <p className="text-xs text-muted-foreground mb-1.5">
                    图片提示词
                  </p>
                  <p className="text-sm whitespace-pre-wrap break-words leading-relaxed">
                    {prompt}
                  </p>
                </div>
              )}
              {(modelLabel || ratioLabel || qualityLabel) && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-foreground/80">
                  {modelLabel && <span>{modelLabel}</span>}
                  {modelLabel && (ratioLabel || qualityLabel) && (
                    <span className="text-muted-foreground/40">|</span>
                  )}
                  {ratioLabel && <span>{ratioLabel}</span>}
                  {ratioLabel && qualityLabel && (
                    <span className="text-muted-foreground/40">|</span>
                  )}
                  {qualityLabel && <span>{qualityLabel}</span>}
                </div>
              )}
              {(imageId || parentId) && (
                <div className="text-xs text-muted-foreground space-y-1.5 pt-2 border-t">
                  {imageId && (
                    <p className="break-all">
                      ID：<span className="font-mono">{imageId}</span>
                    </p>
                  )}
                  {parentId && (
                    <p className="break-all">
                      来源：
                      <span className="font-mono">{parentId}</span> 的编辑版本
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* 底部：核心操作 */}
            <footer className="border-t p-3">
              <div className="grid grid-cols-2 gap-1">
                <Button
                  variant="ghost"
                  className="justify-start gap-2 text-sm font-normal"
                  onClick={handleInpaintClick}
                  disabled={!imageId}
                >
                  <Paintbrush className="size-4" />
                  局部重绘
                </Button>
                <Button
                  variant="ghost"
                  className="justify-start gap-2 text-sm font-normal"
                  onClick={handleReEditClick}
                  disabled={!imageId}
                >
                  <Pencil className="size-4" />
                  重新编辑
                </Button>
                <Button
                  variant="ghost"
                  className="justify-start gap-2 text-sm font-normal"
                  onClick={handleRegenerateClick}
                  disabled={!prompt}
                >
                  <RefreshCw className="size-4" />
                  再次生成
                </Button>
              </div>
            </footer>
          </aside>
        </div>
      </DialogContent>
    </Dialog>
  );
}
