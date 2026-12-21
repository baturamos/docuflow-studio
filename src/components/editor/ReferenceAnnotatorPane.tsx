import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Square, Trash2, Undo2, X } from 'lucide-react';

interface RedBox {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  label?: string;
}

interface DraftBox {
  startX: number;
  startY: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface ReferenceAnnotatorPaneProps {
  imageDataUrl: string;
  pageNumber: number;
  pageCount: number;
  pageWidth: number;
  pageHeight: number;
  zoom: number;
  onClose: () => void;
}

export const ReferenceAnnotatorPane: React.FC<ReferenceAnnotatorPaneProps> = ({
  imageDataUrl,
  pageNumber,
  pageCount,
  pageWidth,
  pageHeight,
  zoom,
  onClose,
}) => {
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const [boxesByPage, setBoxesByPage] = useState<Record<number, RedBox[]>>({});
  const [selectedBoxId, setSelectedBoxId] = useState<string | null>(null);
  const [draftBox, setDraftBox] = useState<DraftBox | null>(null);
  const [fillMode, setFillMode] = useState<'tinted' | 'outline'>('tinted');

  const pageBoxes = boxesByPage[pageNumber] || [];

  const deleteBox = useCallback(
    (id: string) => {
      setBoxesByPage((prev) => ({
        ...prev,
        [pageNumber]: (prev[pageNumber] || []).filter((b) => b.id !== id),
      }));
      setSelectedBoxId((curr) => (curr === id ? null : curr));
    },
    [pageNumber]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!selectedBoxId) return;
      const target = e.target as HTMLElement | null;
      if (
        target?.isContentEditable ||
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement
      ) {
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        deleteBox(selectedBoxId);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [deleteBox, selectedBoxId]);

  const getRelativePoint = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = overlayRef.current!.getBoundingClientRect();
    const x = Math.min(100, Math.max(0, ((e.clientX - rect.left) / rect.width) * 100));
    const y = Math.min(100, Math.max(0, ((e.clientY - rect.top) / rect.height) * 100));
    return { x, y };
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 || e.target !== overlayRef.current) return;
    e.preventDefault();
    setSelectedBoxId(null);
    const { x, y } = getRelativePoint(e);
    setDraftBox({ startX: x, startY: y, x, y, w: 0, h: 0 });
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!draftBox || !overlayRef.current) return;
    const { x, y } = getRelativePoint(e);
    setDraftBox({
      ...draftBox,
      x: Math.min(draftBox.startX, x),
      y: Math.min(draftBox.startY, y),
      w: Math.abs(x - draftBox.startX),
      h: Math.abs(y - draftBox.startY),
    });
  };

  const finishDrawing = () => {
    if (!draftBox) return;
    if (draftBox.w >= 1 && draftBox.h >= 0.8) {
      const created: RedBox = {
        id: `refbox-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        x: draftBox.x,
        y: draftBox.y,
        w: draftBox.w,
        h: draftBox.h,
      };
      setBoxesByPage((prev) => ({
        ...prev,
        [pageNumber]: [...(prev[pageNumber] || []), created],
      }));
      setSelectedBoxId(created.id);
    }
    setDraftBox(null);
  };

  const handleUndoBox = () => {
    setBoxesByPage((prev) => {
      const current = prev[pageNumber] || [];
      if (current.length === 0) return prev;
      return { ...prev, [pageNumber]: current.slice(0, -1) };
    });
    setSelectedBoxId(null);
  };

  const handleClearBoxes = () => {
    setBoxesByPage((prev) => ({ ...prev, [pageNumber]: [] }));
    setSelectedBoxId(null);
  };

  const handleEditLabel = (box: RedBox) => {
    const next = window.prompt('Bu kırmızı işaret için kısa not (boş bırakabilirsin):', box.label || '');
    if (next === null) return;
    setBoxesByPage((prev) => ({
      ...prev,
      [pageNumber]: (prev[pageNumber] || []).map((b) =>
        b.id === box.id ? { ...b, label: next.trim() } : b
      ),
    }));
  };

  return (
    <div className="flex-1 min-w-0 flex flex-col overflow-hidden border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-950/60">
      <div className="h-10 shrink-0 px-3 bg-white/95 dark:bg-slate-900/95 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 overflow-x-auto">
        <div className="flex items-center gap-2 shrink-0">
          <span className="w-2 h-2 rounded-full bg-rose-600" />
          <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
            Orijinal Referans
          </span>
          {pageCount > 1 && (
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
              ({pageNumber}/{pageCount})
            </span>
          )}
          {pageBoxes.length > 0 && (
            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-700 dark:bg-rose-950/80 dark:text-rose-300">
              {pageBoxes.length} işaret
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setFillMode((m) => (m === 'tinted' ? 'outline' : 'tinted'))}
            title="Kutu dolgusunu değiştir"
            className="h-7 px-2 rounded-md border border-rose-200 dark:border-rose-900/70 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-[11px] font-semibold inline-flex items-center gap-1 hover:bg-rose-100 dark:hover:bg-rose-900/60 transition-colors"
          >
            <Square className="w-3 h-3" />
            <span>{fillMode === 'tinted' ? 'Dolgulu' : 'Çerçeve'}</span>
          </button>

          <button
            type="button"
            disabled={pageBoxes.length === 0}
            onClick={handleUndoBox}
            title="Son kırmızı kutuyu geri al"
            className="h-7 px-2 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 text-[11px] font-medium inline-flex items-center gap-1 transition-colors"
          >
            <Undo2 className="w-3 h-3" />
            <span className="hidden xl:inline">Geri Al</span>
          </button>

          <button
            type="button"
            disabled={pageBoxes.length === 0}
            onClick={handleClearBoxes}
            title="Bu sayfadaki tüm kutuları temizle"
            className="h-7 px-2 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-rose-600 hover:border-rose-300 dark:hover:text-rose-400 disabled:opacity-35 text-[11px] font-medium inline-flex items-center gap-1 transition-colors"
          >
            <Trash2 className="w-3 h-3" />
            <span className="hidden xl:inline">Temizle</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            title="Referans panelini kapat"
            className="w-7 h-7 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="flex-1 studio-canvas-bg overflow-auto flex justify-center items-start py-6 px-4 select-none">
        <div
          style={{
            width: `${pageWidth * zoom}px`,
            height: `${pageHeight * zoom}px`,
          }}
          className="relative bg-white shadow-paper rounded-[2px] shrink-0"
        >
          <img
            src={imageDataUrl}
            alt={`Orijinal Referans Sayfa ${pageNumber}`}
            draggable={false}
            className="w-full h-full block pointer-events-none select-none"
          />

          <div
            ref={overlayRef}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={finishDrawing}
            onMouseLeave={finishDrawing}
            className="absolute inset-0 z-20 cursor-crosshair"
          >
            {pageBoxes.map((box, index) => {
              const isSelected = selectedBoxId === box.id;
              return (
                <div
                  key={box.id}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedBoxId(box.id);
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    handleEditLabel(box);
                  }}
                  style={{
                    left: `${box.x}%`,
                    top: `${box.y}%`,
                    width: `${box.w}%`,
                    height: `${box.h}%`,
                  }}
                  className={`group absolute border-2 transition-colors ${
                    isSelected
                      ? 'border-red-600 ring-2 ring-red-400/60'
                      : 'border-red-500 hover:border-red-600'
                  } ${fillMode === 'tinted' ? 'bg-red-500/15' : 'bg-transparent'}`}
                >
                  <span className="absolute -top-5 left-0 flex items-center gap-1 bg-red-600 text-white text-[10px] font-bold px-1.5 py-0.5 rounded shadow-sm whitespace-nowrap pointer-events-none">
                    <span>{index + 1}</span>
                    {box.label && <span className="font-normal">• {box.label}</span>}
                  </span>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteBox(box.id);
                    }}
                    title="Kutuyu sil"
                    className="opacity-0 group-hover:opacity-100 absolute -top-2.5 -right-2.5 w-5 h-5 rounded-full bg-red-600 hover:bg-red-700 text-white flex items-center justify-center shadow transition-opacity"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              );
            })}

            {draftBox && (
              <div
                style={{
                  left: `${draftBox.x}%`,
                  top: `${draftBox.y}%`,
                  width: `${draftBox.w}%`,
                  height: `${draftBox.h}%`,
                }}
                className="absolute border-2 border-dashed border-red-600 bg-red-500/20 pointer-events-none"
              />
            )}
          </div>
        </div>
      </div>

      <div className="px-3 py-1.5 bg-white/90 dark:bg-slate-900/90 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2">
        <span>Sürükleyerek kırmızı kutucuk çiz • Çift tıklayıp not ekle</span>
        <span className="hidden sm:inline">Seçili kutuyu sil: Delete</span>
      </div>
    </div>
  );
};
