'use client';

interface ImageWidgetProps {
  url: string;
  prompt?: string;
  imageId?: string;
  parentId?: string | null;
  onEdit?: (imageId: string, prompt: string) => void;
}

export function ImageWidget({ url, prompt, imageId, parentId, onEdit }: ImageWidgetProps) {
  return (
    <div className="rounded-xl overflow-hidden bg-neutral-100 border border-neutral-200 max-w-sm">
      <img
        src={url}
        alt={prompt || '生成的图像'}
        className="w-full h-auto object-cover"
        loading="lazy"
      />
      <div className="p-3 space-y-2">
        {prompt && (
          <p className="text-sm text-neutral-600 line-clamp-2">{prompt}</p>
        )}
        {imageId && onEdit && (
          <div className="flex gap-2 flex-wrap">
            <button
              onClick={() => onEdit(imageId, '把风格改成动漫')}
              className="text-xs px-2 py-1 rounded-full bg-blue-100 text-blue-700 hover:bg-blue-200 transition"
            >
              改动漫风
            </button>
            <button
              onClick={() => onEdit(imageId, '把色调改成暖色')}
              className="text-xs px-2 py-1 rounded-full bg-orange-100 text-orange-700 hover:bg-orange-200 transition"
            >
              改暖色调
            </button>
            <button
              onClick={() => onEdit(imageId, '提高分辨率')}
              className="text-xs px-2 py-1 rounded-full bg-green-100 text-green-700 hover:bg-green-200 transition"
            >
              高清重绘
            </button>
          </div>
        )}
        {parentId && (
          <span className="text-xs text-neutral-400">编辑版本</span>
        )}
      </div>
    </div>
  );
}
