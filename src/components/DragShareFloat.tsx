import {useEffect, useState} from 'react';
import {Check, ChevronLeft, ChevronRight, Download, Share2, X} from 'lucide-react';
import {formatSharePayload} from '../utils/mediaCatalog';

interface DragShareFloatProps {
  activeVideoId?: string;
  isOpen: boolean;
  expandSignal?: number;
  onDismiss: () => void;
}

const QR_MATRIX = [
  [1, 1, 1, 1, 1, 0, 1, 0, 1, 1, 1, 1, 1],
  [1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 1],
  [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1],
  [1, 0, 0, 0, 1, 0, 1, 1, 1, 0, 0, 0, 1],
  [1, 1, 1, 1, 1, 0, 1, 0, 1, 1, 1, 1, 1],
  [0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0],
  [1, 0, 1, 1, 0, 1, 1, 0, 1, 0, 1, 1, 0],
  [0, 1, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 1],
  [1, 1, 1, 1, 1, 0, 1, 0, 1, 1, 0, 1, 1],
  [1, 0, 0, 0, 1, 0, 1, 1, 0, 0, 1, 0, 0],
  [1, 0, 1, 0, 1, 0, 0, 1, 1, 1, 0, 1, 1],
  [1, 0, 0, 0, 1, 0, 1, 0, 0, 1, 1, 0, 0],
  [1, 1, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1],
];

export function DragShareFloat({
  activeVideoId,
  isOpen,
  expandSignal = 0,
  onDismiss,
}: DragShareFloatProps) {
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const [savedCard, setSavedCard] = useState(false);
  const [offsetY, setOffsetY] = useState(0);
  const [dragStartY, setDragStartY] = useState<number | null>(null);

  useEffect(() => {
    if (expandSignal > 0) {
      setExpanded(true);
    }
  }, [expandSignal]);

  if (!isOpen) {
    return null;
  }

  const payload = formatSharePayload('KINO-8829', activeVideoId);

  const handleShareCopy = async () => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(payload.url);
      }
    } catch {
      // Clipboard fallback silently completes UI feedback
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  const handleSaveCard = () => {
    const svgContent = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="360" viewBox="0 0 320 360">
      <rect width="320" height="360" rx="20" fill="#161618"/>
      <rect x="40" y="32" width="240" height="240" rx="12" fill="#ffffff"/>
      <text x="160" y="308" text-anchor="middle" fill="#f4f4f5" font-family="sans-serif" font-size="18" font-weight="bold">${payload.code}</text>
      <text x="160" y="334" text-anchor="middle" fill="#a1a1aa" font-family="sans-serif" font-size="12">KinoStream Mobile Share</text>
    </svg>`;
    const blob = new Blob([svgContent], {type: 'image/svg+xml'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `kinostream-${payload.code.toLowerCase()}.svg`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);

    setSavedCard(true);
    window.setTimeout(() => setSavedCard(false), 2000);
  };

  return (
    <aside
      id="drag-share-float"
      aria-label="Tiện ích chia sẻ mã QR"
      style={{transform: `translateY(${offsetY}px)`}}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('button')) return;
        setDragStartY(e.clientY - offsetY);
      }}
      onPointerMove={(e) => {
        if (dragStartY === null) return;
        const nextY = Math.max(-180, Math.min(80, e.clientY - dragStartY));
        setOffsetY(nextY);
      }}
      onPointerUp={() => setDragStartY(null)}
      onPointerCancel={() => setDragStartY(null)}
      className="fixed bottom-24 right-3 z-[60] flex items-center lg:bottom-8 lg:right-6"
    >
      {/* Arrow toggle tab matching .drag-arrow */}
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        aria-label={expanded ? 'Thu gọn thẻ chia sẻ QR' : 'Mở thẻ chia sẻ QR'}
        className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-none border border-r-0 border-white/15 bg-[#1F1F25]/95 text-zinc-200 shadow-lg backdrop-blur-md transition-colors hover:bg-[#2A2A32] hover:text-white focus-visible:outline-2 focus-visible:outline-rose-500"
      >
        {expanded ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
      </button>

      {expanded && (
        <div className="drag-content animate-modal-panel-in flex items-stretch gap-3 rounded-r-2xl rounded-tl-none border border-white/15 bg-[#1F1F25]/95 p-3 shadow-2xl backdrop-blur-md">
          {/* Left: QR + Label + Code */}
          <div className="drag-content2-left flex flex-col items-center justify-center gap-1.5 rounded-xl bg-white p-2.5 text-zinc-900">
            <svg
              viewBox="0 0 13 13"
              className="drag-content2-left-qr h-20 w-20"
              role="img"
              aria-label={`Mã QR ${payload.code}`}
            >
              <rect width="13" height="13" fill="#ffffff" />
              {QR_MATRIX.map((row, y) =>
                row.map((cell, x) =>
                  cell ? <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill="#161618" /> : null
                )
              )}
            </svg>
            <div className="drag-content2-left-label text-[10px] font-medium text-zinc-600 text-center max-w-[92px] leading-tight">
              {payload.label}
            </div>
            <div className="drag-content2-left-code font-mono text-xs font-semibold tracking-wider text-zinc-950">
              {payload.code}
            </div>
          </div>

          {/* Right: Close + Share + Save buttons */}
          <div className="drag-content2-right flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-zinc-300">Chia sẻ nhanh</span>
              <button
                type="button"
                onClick={onDismiss}
                aria-label="Ẩn tiện ích chia sẻ"
                className="drag-content2-right-close flex min-h-[36px] min-w-[36px] items-center justify-center rounded-none text-zinc-400 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-rose-500"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="drag-content2-right-btns flex flex-col gap-2">
              <button
                type="button"
                onClick={handleShareCopy}
                className="drag-content2-right-share inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-none bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-rose-500 whitespace-nowrap"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Share2 className="h-3.5 w-3.5" />}
                <span>{copied ? 'Đã sao chép' : 'Chia sẻ'}</span>
              </button>

              <button
                type="button"
                onClick={handleSaveCard}
                className="drag-content2-right-save inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-none border border-white/15 bg-white/8 px-3.5 py-2 text-xs font-medium text-zinc-100 transition-colors hover:bg-white/15 whitespace-nowrap"
              >
                {savedCard ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Download className="h-3.5 w-3.5" />}
                <span>{savedCard ? 'Đã tải mã' : 'Lưu mã'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
