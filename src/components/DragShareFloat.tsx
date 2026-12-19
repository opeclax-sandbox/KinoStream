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
      <rect width="320" height="360" fill="#000000"/>
      <rect x="40" y="32" width="240" height="240" fill="#ffffff"/>
      <text x="160" y="308" text-anchor="middle" fill="#ffffff" font-family="monospace" font-size="18" font-weight="bold">${payload.code}</text>
      <text x="160" y="334" text-anchor="middle" fill="#a1a1aa" font-family="sans-serif" font-size="12">MiTaMin.Live Mobile Share</text>
    </svg>`;
    const blob = new Blob([svgContent], {type: 'image/svg+xml'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `mitamin-live-${payload.code.toLowerCase()}.svg`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);

    setSavedCard(true);
    window.setTimeout(() => setSavedCard(false), 2000);
  };

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-16 z-[60] mx-auto flex max-w-[420px] justify-end px-3">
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
          const nextY = Math.max(-180, Math.min(40, e.clientY - dragStartY));
          setOffsetY(nextY);
        }}
        onPointerUp={() => setDragStartY(null)}
        onPointerCancel={() => setDragStartY(null)}
        className="pointer-events-auto flex items-center"
      >
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          aria-label={expanded ? 'Thu gọn thẻ chia sẻ QR' : 'Mở thẻ chia sẻ QR'}
          className="vercel-gloss flex min-h-[42px] min-w-[42px] items-center justify-center rounded-none border border-white/[0.18] text-zinc-200 transition-colors hover:border-white/40 hover:text-white focus-visible:outline-2 focus-visible:outline-white"
        >
          {expanded ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
        </button>

        {expanded && (
          <div className="drag-content vercel-gloss animate-modal-panel-in flex items-stretch gap-3 rounded-none border border-l-0 border-white/[0.18] p-3">
            <div className="drag-content2-left flex flex-col items-center justify-center gap-1.5 rounded-none bg-white p-2.5 text-black">
              <svg
                viewBox="0 0 13 13"
                className="drag-content2-left-qr h-20 w-20"
                role="img"
                aria-label={`Mã QR ${payload.code}`}
              >
                <rect width="13" height="13" fill="#ffffff" />
                {QR_MATRIX.map((row, y) =>
                  row.map((cell, x) =>
                    cell ? <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill="#000000" /> : null
                  )
                )}
              </svg>
              <div className="drag-content2-left-label text-[10px] font-medium text-zinc-700 text-center max-w-[92px] leading-tight">
                {payload.label}
              </div>
              <div className="drag-content2-left-code font-mono text-xs font-semibold tracking-wider text-black">
                {payload.code}
              </div>
            </div>

            <div className="drag-content2-right flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-zinc-300">Chia sẻ nhanh</span>
                <button
                  type="button"
                  onClick={onDismiss}
                  aria-label="Ẩn tiện ích chia sẻ"
                  className="drag-content2-right-close flex min-h-[34px] min-w-[34px] items-center justify-center rounded-none text-zinc-400 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="drag-content2-right-btns flex flex-col gap-2">
                <button
                  type="button"
                  onClick={handleShareCopy}
                  className="drag-content2-right-share inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-none bg-white px-3.5 py-2 text-xs font-semibold text-black transition-colors hover:bg-zinc-200 whitespace-nowrap"
                >
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Share2 className="h-3.5 w-3.5" />}
                  <span>{copied ? 'Đã sao chép' : 'Chia sẻ'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleSaveCard}
                  className="drag-content2-right-save inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-none border border-white/[0.18] bg-black px-3.5 py-2 text-xs font-medium text-white transition-colors hover:border-white/35 hover:bg-white/10 whitespace-nowrap"
                >
                  {savedCard ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Download className="h-3.5 w-3.5" />}
                  <span>{savedCard ? 'Đã tải mã' : 'Lưu mã'}</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
