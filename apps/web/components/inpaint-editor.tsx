'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import {
  X,
  Paintbrush,
  Eraser,
  Hand,
  Undo2,
  Redo2,
  ZoomIn,
  ZoomOut,
  Wand2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

interface InpaintEditorProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  imageUrl: string;
  imageId: string;
  onSubmit: (params: {
    prompt: string;
    maskBase64: string;
    imageId: string;
    imageUrl: string;
  }) => void;
}

type Tool = 'brush' | 'eraser' | 'hand';

const MAX_HISTORY = 20;
const MASK_OPACITY = 0.55;

export function InpaintEditor({
  open,
  onOpenChange,
  imageUrl,
  imageId,
  onSubmit,
}: InpaintEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const viewCanvasRef = useRef<HTMLCanvasElement>(null);
  const maskCanvasRef = useRef<HTMLCanvasElement>(null);

  const [tool, setTool] = useState<Tool>('brush');
  const [brushSize, setBrushSize] = useState(30);
  const [scale, setScale] = useState(1);
  const [imgSize, setImgSize] = useState<{ w: number; h: number } | null>(null);
  const [imageLoaded, setImageLoaded] = useState(false);
  const [imageError, setImageError] = useState(false);
  const [isDrawing, setIsDrawing] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [prompt, setPrompt] = useState('');

  const [history, setHistory] = useState<ImageData[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);

  const panStartRef = useRef({ x: 0, y: 0 });
  const hasDrawnRef = useRef(false);

  // Initialize canvases when image loads
  useEffect(() => {
    if (!open || !imageUrl) return;

    setImageLoaded(false);
    setImageError(false);
    setImgSize(null);
    setHistory([]);
    setHistoryIndex(-1);
    setScale(1);
    setPrompt('');
    hasDrawnRef.current = false;

    const img = new Image();
    // 不设 crossOrigin: aliyun OSS 的 DashScope URL 默认无 CORS 头,设了会让历史图 onerror。
    // 这里只用 naturalWidth/Height,不读像素,所以不需要 CORS。
    img.onload = () => {
      const w = img.naturalWidth;
      const h = img.naturalHeight;

      const viewCanvas = viewCanvasRef.current;
      const maskCanvas = maskCanvasRef.current;
      if (!viewCanvas || !maskCanvas) return;

      viewCanvas.width = w;
      viewCanvas.height = h;
      maskCanvas.width = w;
      maskCanvas.height = h;

      // View canvas: semi-transparent black overlay
      const vctx = viewCanvas.getContext('2d');
      if (vctx) {
        vctx.clearRect(0, 0, w, h);
        vctx.fillStyle = `rgba(0, 0, 0, ${MASK_OPACITY})`;
        vctx.fillRect(0, 0, w, h);
      }

      // Mask canvas: black = keep, white = edit
      const mctx = maskCanvas.getContext('2d');
      if (mctx) {
        mctx.fillStyle = '#000000';
        mctx.fillRect(0, 0, w, h);
        const initial = mctx.getImageData(0, 0, w, h);
        setHistory([initial]);
        setHistoryIndex(0);
      }

      setImgSize({ w, h });

      // Compute fit scale synchronously so the first paint already shows the
      // image at its final size — avoids a flash at scale=1 (2048×2048).
      const container = containerRef.current;
      if (container) {
        const padding = 48;
        const availW = Math.max(container.clientWidth - padding, 100);
        const availH = Math.max(container.clientHeight - padding, 100);
        const fitScale = Math.min(1, availW / w, availH / h);
        setScale(fitScale);
      }

      setImageLoaded(true);
    };
    img.onerror = () => {
      setImageLoaded(false);
      setImageError(true);
    };
    img.src = imageUrl;
  }, [open, imageUrl]);

  const getCanvasCoords = useCallback(
    (e: React.MouseEvent | MouseEvent) => {
      const canvas = viewCanvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
      const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
      return { x, y };
    },
    []
  );

  const draw = useCallback(
    (x: number, y: number) => {
      const viewCanvas = viewCanvasRef.current;
      const maskCanvas = maskCanvasRef.current;
      if (!viewCanvas || !maskCanvas) return;

      const vctx = viewCanvas.getContext('2d');
      const mctx = maskCanvas.getContext('2d');
      if (!vctx || !mctx) return;

      const radius = brushSize / 2;

      if (tool === 'brush') {
        // Mask: white = edit area
        mctx.beginPath();
        mctx.arc(x, y, radius, 0, Math.PI * 2);
        mctx.fillStyle = '#ffffff';
        mctx.fill();

        // View: erase overlay (transparent)
        vctx.globalCompositeOperation = 'destination-out';
        vctx.beginPath();
        vctx.arc(x, y, radius, 0, Math.PI * 2);
        vctx.fill();
        vctx.globalCompositeOperation = 'source-over';
      } else {
        // Eraser
        // Mask: black = keep area
        mctx.beginPath();
        mctx.arc(x, y, radius, 0, Math.PI * 2);
        mctx.fillStyle = '#000000';
        mctx.fill();

        // View: restore overlay
        vctx.globalCompositeOperation = 'source-over';
        vctx.beginPath();
        vctx.arc(x, y, radius, 0, Math.PI * 2);
        vctx.fillStyle = `rgba(0, 0, 0, ${MASK_OPACITY})`;
        vctx.fill();
      }

      hasDrawnRef.current = true;
    },
    [tool, brushSize]
  );

  const saveHistory = useCallback(() => {
    const maskCanvas = maskCanvasRef.current;
    if (!maskCanvas) return;
    const mctx = maskCanvas.getContext('2d');
    if (!mctx) return;

    const imageData = mctx.getImageData(0, 0, maskCanvas.width, maskCanvas.height);
    setHistory((prev) => {
      const next = prev.slice(0, historyIndex + 1);
      next.push(imageData);
      if (next.length > MAX_HISTORY) next.shift();
      return next;
    });
    setHistoryIndex((prev) => {
      const nextIndex = Math.min(prev + 1, MAX_HISTORY - 1);
      return nextIndex;
    });
  }, [historyIndex]);

  const restoreHistory = useCallback(
    (index: number) => {
      const maskCanvas = maskCanvasRef.current;
      const viewCanvas = viewCanvasRef.current;
      if (!maskCanvas || !viewCanvas) return;

      const data = history[index];
      if (!data) return;

      const mctx = maskCanvas.getContext('2d');
      const vctx = viewCanvas.getContext('2d');
      if (!mctx || !vctx) return;

      mctx.putImageData(data, 0, 0);

      // Rebuild view canvas from mask
      vctx.clearRect(0, 0, viewCanvas.width, viewCanvas.height);
      vctx.fillStyle = `rgba(0, 0, 0, ${MASK_OPACITY})`;
      vctx.fillRect(0, 0, viewCanvas.width, viewCanvas.height);

      // Where mask is white, erase overlay
      vctx.globalCompositeOperation = 'destination-out';
      const imgData = mctx.getImageData(0, 0, maskCanvas.width, maskCanvas.height);
      const pixels = imgData.data;
      const w = maskCanvas.width;
      const h = maskCanvas.height;

      // Create a temporary canvas for white pixels
      const tempCanvas = document.createElement('canvas');
      tempCanvas.width = w;
      tempCanvas.height = h;
      const tctx = tempCanvas.getContext('2d');
      if (!tctx) return;

      const tempImg = tctx.createImageData(w, h);
      for (let i = 0; i < pixels.length; i += 4) {
        const isWhite = pixels[i] > 128;
        tempImg.data[i] = 0;
        tempImg.data[i + 1] = 0;
        tempImg.data[i + 2] = 0;
        tempImg.data[i + 3] = isWhite ? 255 : 0;
      }
      tctx.putImageData(tempImg, 0, 0);
      vctx.drawImage(tempCanvas, 0, 0);
      vctx.globalCompositeOperation = 'source-over';
    },
    [history]
  );

  const undo = useCallback(() => {
    if (historyIndex <= 0) return;
    const nextIndex = historyIndex - 1;
    restoreHistory(nextIndex);
    setHistoryIndex(nextIndex);
  }, [historyIndex, restoreHistory]);

  const redo = useCallback(() => {
    if (historyIndex >= history.length - 1) return;
    const nextIndex = historyIndex + 1;
    restoreHistory(nextIndex);
    setHistoryIndex(nextIndex);
  }, [historyIndex, history.length, restoreHistory]);

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (!imageLoaded) return;
      e.preventDefault();

      if (tool === 'hand') {
        setIsPanning(true);
        panStartRef.current = { x: e.clientX, y: e.clientY };
        return;
      }

      setIsDrawing(true);
      const coords = getCanvasCoords(e);
      if (coords) draw(coords.x, coords.y);
    },
    [imageLoaded, tool, getCanvasCoords, draw]
  );

  const handleMouseMove = useCallback(
    (e: React.MouseEvent) => {
      if (!imageLoaded) return;

      if (isPanning && containerRef.current) {
        const dx = e.clientX - panStartRef.current.x;
        const dy = e.clientY - panStartRef.current.y;
        containerRef.current.scrollLeft -= dx;
        containerRef.current.scrollTop -= dy;
        panStartRef.current = { x: e.clientX, y: e.clientY };
        return;
      }

      if (!isDrawing) return;
      const coords = getCanvasCoords(e);
      if (coords) draw(coords.x, coords.y);
    },
    [imageLoaded, isPanning, isDrawing, getCanvasCoords, draw]
  );

  const handleMouseUp = useCallback(() => {
    if (isPanning) {
      setIsPanning(false);
      return;
    }
    if (!isDrawing) return;
    setIsDrawing(false);
    saveHistory();
  }, [isPanning, isDrawing, saveHistory]);

  const handleMouseLeave = useCallback(() => {
    if (isDrawing) {
      setIsDrawing(false);
      saveHistory();
    }
    if (isPanning) setIsPanning(false);
  }, [isDrawing, isPanning, saveHistory]);

  const handleSubmit = useCallback(() => {
    if (!hasDrawnRef.current) {
      alert('请先涂抹要重绘的区域');
      return;
    }
    const trimmed = prompt.trim();
    if (!trimmed) {
      alert('请描述要在选区出现的内容');
      return;
    }

    const maskCanvas = maskCanvasRef.current;
    if (!maskCanvas) return;
    const srcCtx = maskCanvas.getContext('2d');
    if (!srcCtx) return;

    // DashScope description_edit_with_mask 要求 mask 像素严格 RGB[0,0,0] 或 [255,255,255],
    // 否则"无法正确识别"。但 canvas arc()+fill() 默认抗锯齿,圆边缘会产生灰色过渡像素。
    // 这里把 mask 像素逐点二值化(R>127→255,否则→0),写到临时 canvas 导出,
    // 不破坏原 maskCanvas 让用户能继续编辑。
    const w = maskCanvas.width;
    const h = maskCanvas.height;
    const imgData = srcCtx.getImageData(0, 0, w, h);
    const px = imgData.data;
    for (let i = 0; i < px.length; i += 4) {
      const v = px[i] > 127 ? 255 : 0;
      px[i] = v;
      px[i + 1] = v;
      px[i + 2] = v;
      px[i + 3] = 255;
    }
    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = w;
    exportCanvas.height = h;
    const exportCtx = exportCanvas.getContext('2d');
    if (!exportCtx) return;
    exportCtx.putImageData(imgData, 0, 0);

    const maskBase64 = exportCanvas.toDataURL('image/png');
    onSubmit({
      prompt: trimmed,
      maskBase64,
      imageId,
      imageUrl,
    });
    onOpenChange(false);
  }, [prompt, imageId, imageUrl, onSubmit, onOpenChange]);

  const cursor =
    tool === 'hand'
      ? isPanning
        ? 'grabbing'
        : 'grab'
      : tool === 'brush'
        ? 'crosshair'
        : 'cell';

  // 让 dialog 宽度随图像比例自适应：可用画布高度 (90vh - header/toolbar/prompt/padding ≈ 218px) × aspect + 内边距 48，clamp 到 [640px, 92vw]。
  const dialogWidth = imgSize
    ? `clamp(640px, calc((90vh - 218px) * ${imgSize.w / imgSize.h} + 48px), 92vw)`
    : 'min(800px, 92vw)';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="p-0 gap-0 overflow-hidden flex flex-col h-[90vh]"
        style={{ width: dialogWidth, maxWidth: 'none' }}
      >
        <DialogTitle className="sr-only">局部重绘</DialogTitle>

        {/* Header */}
        <div className="flex h-14 items-center justify-between border-b px-4 shrink-0">
          <div className="flex items-center gap-2">
            <Wand2 className="size-4" />
            <span className="text-sm font-medium">局部重绘</span>
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => onOpenChange(false)}
          >
            <X className="size-4" />
          </Button>
        </div>

        {/* Canvas Area */}
        <div
          ref={containerRef}
          className="flex-1 bg-muted overflow-auto relative"
          style={{ cursor }}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseLeave}
        >
          {!imageLoaded && (
            <div className="absolute inset-0 flex items-center justify-center">
              {imageError ? (
                <div className="text-sm text-muted-foreground">
                  图片加载失败，链接可能已过期
                </div>
              ) : (
                <div className="h-6 w-6 animate-spin rounded-full border-2 border-muted-foreground border-t-transparent" />
              )}
            </div>
          )}
          <div className="min-h-full flex items-center justify-center p-6">
            <div
              className="relative shrink-0 rounded-xl overflow-hidden bg-muted"
              style={{
                width: imgSize ? imgSize.w * scale : 0,
                height: imgSize ? imgSize.h * scale : 0,
              }}
              onMouseDown={handleMouseDown}
            >
              {/* Base image */}
              <img
                ref={imgRef}
                src={imageUrl}
                alt="编辑原图"
                className="block h-full w-full scale-[1.02]"
                draggable={false}
                style={{
                  visibility: imageLoaded ? 'visible' : 'hidden',
                  maxWidth: 'none',
                }}
              />
              {/* Mask overlay */}
              <canvas
                ref={viewCanvasRef}
                className="absolute inset-0 h-full w-full pointer-events-none scale-[1.02]"
                style={{
                  visibility: imageLoaded ? 'visible' : 'hidden',
                }}
              />
              {/* Hidden mask canvas */}
              <canvas
                ref={maskCanvasRef}
                className="hidden"
              />
            </div>
          </div>
        </div>

        {/* Toolbar */}
        <div className="shrink-0 border-t bg-background px-4 py-2.5">
          <div className="flex items-center gap-3 flex-wrap">
            {/* Tools */}
            <div className="flex items-center gap-1">
              <Button
                variant={tool === 'brush' ? 'secondary' : 'ghost'}
                size="icon-sm"
                onClick={() => setTool('brush')}
                title="画笔"
              >
                <Paintbrush className="size-4" />
              </Button>
              <Button
                variant={tool === 'eraser' ? 'secondary' : 'ghost'}
                size="icon-sm"
                onClick={() => setTool('eraser')}
                title="橡皮擦"
              >
                <Eraser className="size-4" />
              </Button>
              <Button
                variant={tool === 'hand' ? 'secondary' : 'ghost'}
                size="icon-sm"
                onClick={() => setTool('hand')}
                title="拖拽"
              >
                <Hand className="size-4" />
              </Button>
            </div>

            <div className="h-5 w-px bg-border" />

            {/* Brush Size */}
            <div className="flex items-center gap-2 w-28">
              <span className="text-xs text-muted-foreground w-8 text-right tabular-nums">
                {brushSize}
              </span>
              <Slider
                value={[brushSize]}
                min={5}
                max={100}
                step={1}
                onValueChange={([v]) => setBrushSize(v)}
              />
            </div>

            <div className="h-5 w-px bg-border" />

            {/* History */}
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={undo}
                disabled={historyIndex <= 0}
                title="撤销"
              >
                <Undo2 className="size-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={redo}
                disabled={historyIndex >= history.length - 1}
                title="重做"
              >
                <Redo2 className="size-4" />
              </Button>
            </div>

            {/* Zoom */}
            <div className="flex items-center gap-1 ml-auto">
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => setScale((s) => Math.max(0.3, s - 0.1))}
              >
                <ZoomOut className="size-4" />
              </Button>
              <span className="text-xs text-muted-foreground w-10 text-center tabular-nums">
                {Math.round(scale * 100)}%
              </span>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => setScale((s) => Math.min(3, s + 0.1))}
              >
                <ZoomIn className="size-4" />
              </Button>
            </div>
          </div>
        </div>

        {/* Prompt + Submit */}
        <div className="shrink-0 border-t px-4 py-3">
          <p className="text-xs text-muted-foreground mb-1.5">
            描述你希望选区出现什么（也可以直接写「换成…」「删掉…」之类的指令）
          </p>
          <div className="flex items-center gap-2">
            <input
              type="text"
              placeholder="例：一个棕色钱包 / 删掉这个人 / 戴帽子的猫"
              className="flex-1 rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none transition-colors placeholder:text-muted-foreground focus:border-foreground/20 focus:ring-0"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmit();
                }
              }}
            />
            <Button
              onClick={handleSubmit}
              disabled={!imageLoaded || !prompt.trim()}
              className="shrink-0"
            >
              <Wand2 className="size-4 mr-1.5" />
              生成
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
