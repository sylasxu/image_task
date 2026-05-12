'use client';

import { useEffect, useState } from 'react';
import { Sparkles, Link2, Link2Off, Maximize2 } from 'lucide-react';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import type { ImageOptions } from '@/lib/api';

type Ratio = readonly [number, number];

interface RatioOption {
  value: NonNullable<ImageOptions['aspectRatio']>;
  label: string;
  ratio: Ratio | null;
}

const ASPECT_RATIOS: RatioOption[] = [
  { value: 'auto', label: '智能', ratio: null },
  { value: '21:9', label: '21:9', ratio: [21, 9] },
  { value: '16:9', label: '16:9', ratio: [16, 9] },
  { value: '3:2', label: '3:2', ratio: [3, 2] },
  { value: '4:3', label: '4:3', ratio: [4, 3] },
  { value: '1:1', label: '1:1', ratio: [1, 1] },
  { value: '3:4', label: '3:4', ratio: [3, 4] },
  { value: '2:3', label: '2:3', ratio: [2, 3] },
  { value: '9:16', label: '9:16', ratio: [9, 16] },
];

const QUALITY_LABEL: Record<NonNullable<ImageOptions['quality']>, string> = {
  '1K': '高清 1K',
  '2K': '高清 2K',
  '4K': '超清 4K',
};

const MAX_TOTAL = 2048 * 2048;
const MIN_TOTAL = 768 * 768;
const MIN_SIDE = 768;
const MAX_SIDE = 2048;

interface SizeValidation {
  valid: boolean;
  wInvalid: boolean;
  hInvalid: boolean;
  error?: string;
}

function validateCustomSize(w: number, h: number): SizeValidation {
  if (
    !Number.isFinite(w) ||
    !Number.isFinite(h) ||
    w <= 0 ||
    h <= 0
  ) {
    return { valid: false, wInvalid: true, hInvalid: true };
  }
  const wOOR = w < MIN_SIDE || w > MAX_SIDE;
  const hOOR = h < MIN_SIDE || h > MAX_SIDE;
  if (wOOR || hOOR) {
    return {
      valid: false,
      wInvalid: wOOR,
      hInvalid: hOOR,
      error: `单边需在 ${MIN_SIDE}~${MAX_SIDE} 范围内`,
    };
  }
  const total = w * h;
  if (total > MAX_TOTAL) {
    return {
      valid: false,
      wInvalid: true,
      hInvalid: true,
      error: `总像素 ${total.toLocaleString()} 超过上限 ${MAX_TOTAL.toLocaleString()}`,
    };
  }
  if (total < MIN_TOTAL) {
    return {
      valid: false,
      wInvalid: true,
      hInvalid: true,
      error: `总像素 ${total.toLocaleString()} 低于下限 ${MIN_TOTAL.toLocaleString()}`,
    };
  }
  const r = w / h;
  if (r < 1 / 8 || r > 8) {
    return {
      valid: false,
      wInvalid: true,
      hInvalid: true,
      error: '宽高比超出 1:8 ~ 8:1 范围',
    };
  }
  return { valid: true, wInvalid: false, hInvalid: false };
}

function RatioIcon({
  ratio,
  className,
}: {
  ratio: Ratio | null;
  className?: string;
}) {
  const max = 16;
  let w = max;
  let h = max;
  if (ratio) {
    const [a, b] = ratio;
    if (a >= b) {
      w = max;
      h = (max * b) / a;
    } else {
      h = max;
      w = (max * a) / b;
    }
  }
  const cx = 12;
  const cy = 12;
  return (
    <svg
      viewBox="0 0 24 24"
      className={cn('size-5', className)}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
    >
      <rect
        x={cx - w / 2}
        y={cy - h / 2}
        width={w}
        height={h}
        rx="2.5"
      />
    </svg>
  );
}

function getCurrentRatio(value: ImageOptions): Ratio | null {
  const found = ASPECT_RATIOS.find((r) => r.value === value.aspectRatio);
  return found?.ratio ?? null;
}

function parseSize(s?: string): { w: number; h: number } | null {
  if (!s) return null;
  const m = /^(\d+)\s*[*x×]\s*(\d+)$/.exec(s.trim());
  if (!m) return null;
  return { w: Number(m[1]), h: Number(m[2]) };
}

function inferDefaultSize(ratio: Ratio | null, quality: string): { w: number; h: number } {
  const target = quality === '1K' ? 1024 * 1024 : 2048 * 2048;
  const [a, b] = ratio ?? [1, 1];
  const k = Math.sqrt(target / (a * b));
  return { w: Math.round(a * k), h: Math.round(b * k) };
}

interface Props {
  value: ImageOptions;
  onChange: (next: ImageOptions) => void;
}

export function ImageOptionsPopover({ value, onChange }: Props) {
  const ratioOption =
    ASPECT_RATIOS.find((r) => r.value === value.aspectRatio) ?? ASPECT_RATIOS[5];
  const quality = (value.quality ?? '2K') as NonNullable<ImageOptions['quality']>;

  const initial =
    parseSize(value.customSize) ??
    inferDefaultSize(ratioOption.ratio, quality);
  const [draftW, setDraftW] = useState<string>(String(initial.w));
  const [draftH, setDraftH] = useState<string>(String(initial.h));
  const [linked, setLinked] = useState(true);

  // 当外部参数变化（chip 或 quality 切换）时同步 draft
  useEffect(() => {
    const dim =
      parseSize(value.customSize) ??
      inferDefaultSize(getCurrentRatio(value), value.quality ?? '2K');
    setDraftW(String(dim.w));
    setDraftH(String(dim.h));
  }, [value.aspectRatio, value.quality, value.customSize]);

  const handleRatioPick = (next: NonNullable<ImageOptions['aspectRatio']>) => {
    onChange({ ...value, aspectRatio: next, customSize: undefined });
  };

  const handleQualityPick = (next: NonNullable<ImageOptions['quality']>) => {
    onChange({ ...value, quality: next });
  };

  const commit = (w: number, h: number) => {
    if (!validateCustomSize(w, h).valid) return;
    onChange({ ...value, aspectRatio: 'custom', customSize: `${w}*${h}` });
  };

  const handleWBlur = () => {
    const w = parseInt(draftW, 10);
    if (!Number.isFinite(w)) return;
    const lockedRatio = linked ? getEffectiveRatio() : null;
    if (lockedRatio) {
      const [a, b] = lockedRatio;
      const newH = Math.round((w * b) / a);
      setDraftH(String(newH));
      commit(w, newH);
    } else {
      const h = parseInt(draftH, 10);
      if (Number.isFinite(h)) commit(w, h);
    }
  };

  const handleHBlur = () => {
    const h = parseInt(draftH, 10);
    if (!Number.isFinite(h)) return;
    const lockedRatio = linked ? getEffectiveRatio() : null;
    if (lockedRatio) {
      const [a, b] = lockedRatio;
      const newW = Math.round((h * a) / b);
      setDraftW(String(newW));
      commit(newW, h);
    } else {
      const w = parseInt(draftW, 10);
      if (Number.isFinite(w)) commit(w, h);
    }
  };

  // 锁定比例时使用的有效比例：预设比例直接取 RATIO_MAP；
  // 自定义/auto 模式下取当前 draftW:draftH。
  function getEffectiveRatio(): Ratio | null {
    const preset = getCurrentRatio(value);
    if (preset) return preset;
    const w = parseInt(draftW, 10);
    const h = parseInt(draftH, 10);
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
      return [w, h];
    }
    return null;
  }

  const isCustom = value.aspectRatio === 'custom';
  const customDim = isCustom ? parseSize(value.customSize) : null;
  const draftValidation = validateCustomSize(
    parseInt(draftW, 10),
    parseInt(draftH, 10)
  );
  const chipLabel = isCustom
    ? customDim
      ? `${customDim.w}×${customDim.h}`
      : '自定义'
    : ratioOption.value === 'auto'
      ? '智能'
      : ratioOption.label;
  const chipQualityLabel = QUALITY_LABEL[quality];
  const chipRatio: Ratio | null = isCustom && customDim
    ? [customDim.w, customDim.h]
    : ratioOption.ratio;

  return (
    <Popover>
      <PopoverTrigger
        className={cn(
          'flex items-center gap-1.5 rounded-[8px] border border-[#0000000d] bg-background px-3 h-8 text-xs font-medium text-[oklch(0.371_0_0)] transition-all cursor-pointer hover:border-[#0000001a] hover:bg-accent',
          'data-[popup-open]:border-[#0000001a] data-[popup-open]:bg-accent',
        )}
      >
        {!isCustom && ratioOption.value === 'auto' ? (
          <Maximize2 className="size-3.5" />
        ) : (
          <RatioIcon ratio={chipRatio} className="size-3.5" />
        )}
        <span>{chipLabel}</span>
        {!isCustom && (
          <>
            <span className="text-muted-foreground/60">|</span>
            <span>{chipQualityLabel}</span>
          </>
        )}
      </PopoverTrigger>
      <PopoverContent
        className="w-[480px] space-y-4 p-5"
        side="top"
        align="start"
        sideOffset={12}
      >
        {/* 选择比例 */}
        <section className="space-y-2">
          <h4 className="text-xs text-muted-foreground">选择比例</h4>
          <div className="grid grid-cols-9 gap-0.5 rounded-2xl bg-muted/50 p-1.5">
            {ASPECT_RATIOS.map((opt) => {
              const selected = value.aspectRatio === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => handleRatioPick(opt.value)}
                  className={cn(
                    'flex flex-col items-center justify-center gap-1 rounded-xl py-2 text-[11px] transition-colors cursor-pointer',
                    selected
                      ? 'bg-background text-foreground'
                      : 'text-muted-foreground hover:bg-background/60 hover:text-foreground'
                  )}
                >
                  {opt.value === 'auto' ? (
                    <Maximize2 className="size-4" />
                  ) : (
                    <RatioIcon ratio={opt.ratio} />
                  )}
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 选择分辨率 */}
        <section className="space-y-2">
          <h4 className="text-xs text-muted-foreground">选择分辨率</h4>
          <div className="grid grid-cols-2 gap-1 rounded-2xl bg-muted/50 p-1">
            <button
              type="button"
              onClick={() => handleQualityPick('2K')}
              className={cn(
                'rounded-xl py-2.5 text-sm font-medium transition-colors cursor-pointer',
                quality === '2K'
                  ? 'bg-background text-foreground'
                  : 'text-muted-foreground hover:bg-background/60 hover:text-foreground'
              )}
            >
              高清 2K
            </button>
            <Tooltip>
              <TooltipTrigger
                render={
                  <span className="inline-flex items-center justify-center" />
                }
              >
                <button
                  type="button"
                  disabled
                  className={cn(
                    'inline-flex w-full items-center justify-center gap-1.5 rounded-xl py-2.5 text-sm font-medium opacity-60 cursor-not-allowed text-muted-foreground'
                  )}
                >
                  <span>超清 4K</span>
                  <Sparkles className="size-3.5 text-cyan-500" />
                </button>
              </TooltipTrigger>
              <TooltipContent>
                需 wan2.7-image-pro 模型，当前模型仅支持 2K
              </TooltipContent>
            </Tooltip>
          </div>
        </section>

        {/* 尺寸 */}
        <section className="space-y-2">
          <h4 className="text-xs text-muted-foreground">尺寸</h4>
          <div className="flex items-stretch gap-2">
            <label
              className={cn(
                'flex flex-1 items-center gap-2 rounded-2xl px-4 py-3 transition-colors',
                draftValidation.wInvalid
                  ? 'bg-destructive/10'
                  : 'bg-muted/50'
              )}
            >
              <span className="text-xs text-muted-foreground">W</span>
              <input
                type="number"
                inputMode="numeric"
                value={draftW}
                onChange={(e) => setDraftW(e.currentTarget.value)}
                onBlur={handleWBlur}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                }}
                aria-invalid={draftValidation.wInvalid || undefined}
                className={cn(
                  'w-full bg-transparent text-right text-sm font-medium outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none',
                  draftValidation.wInvalid && 'text-destructive'
                )}
              />
            </label>
            <button
              type="button"
              onClick={() => setLinked((v) => !v)}
              className="self-center rounded-full bg-muted/40 p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              aria-label={linked ? '解除比例锁定' : '锁定比例'}
            >
              {linked ? (
                <Link2 className="size-4" />
              ) : (
                <Link2Off className="size-4" />
              )}
            </button>
            <label
              className={cn(
                'flex flex-1 items-center gap-2 rounded-2xl px-4 py-3 transition-colors',
                draftValidation.hInvalid
                  ? 'bg-destructive/10'
                  : 'bg-muted/50'
              )}
            >
              <span className="text-xs text-muted-foreground">H</span>
              <input
                type="number"
                inputMode="numeric"
                value={draftH}
                onChange={(e) => setDraftH(e.currentTarget.value)}
                onBlur={handleHBlur}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                }}
                aria-invalid={draftValidation.hInvalid || undefined}
                className={cn(
                  'w-full bg-transparent text-right text-sm font-medium outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none',
                  draftValidation.hInvalid && 'text-destructive'
                )}
              />
            </label>
            <span className="self-center px-1 text-xs text-muted-foreground">
              PX
            </span>
          </div>
          <p
            className={cn(
              'text-[11px]',
              draftValidation.error
                ? 'text-destructive'
                : 'text-muted-foreground'
            )}
          >
            {draftValidation.error ?? '单边 768~2048，总像素 ≤ 2048²，比例 1:8 ~ 8:1'}
          </p>
        </section>
      </PopoverContent>
    </Popover>
  );
}
