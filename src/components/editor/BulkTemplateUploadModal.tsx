import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  FileText,
  Image as ImageIcon,
  Loader2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { SavedTemplate, TemplateCategory } from '../../types';
import { renderFileThumbnail } from '../../utils/pdfEngine';
import { addTemplate } from '../../utils/templateStore';

interface QueueItem {
  id: string;
  file: File;
  fileType: 'pdf' | 'image';
  title: string;
  status: 'pending' | 'uploading' | 'done' | 'error';
  errorMessage?: string;
}

interface BulkTemplateUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultCategory: TemplateCategory;
  adminPassword: string | null;
  onTemplateAdded: (template: SavedTemplate) => void;
  onCategorySwitch: (category: TemplateCategory) => void;
  onUnauthorized: () => void;
  onToast: (type: 'success' | 'info' | 'error', message: string) => void;
}

export const BulkTemplateUploadModal: React.FC<BulkTemplateUploadModalProps> = ({
  isOpen,
  onClose,
  defaultCategory,
  adminPassword,
  onTemplateAdded,
  onCategorySwitch,
  onUnauthorized,
  onToast,
}) => {
  const [category, setCategory] = useState<TemplateCategory>(defaultCategory);
  const [items, setItems] = useState<QueueItem[]>([]);
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setCategory(defaultCategory);
    }
  }, [defaultCategory, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isUploading) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isUploading, onClose]);

  if (!isOpen) return null;

  const appendFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;

    const validItems: QueueItem[] = [];
    let skippedCount = 0;

    Array.from(fileList).forEach((file) => {
      const lower = file.name.toLowerCase();
      const isPdf = lower.endsWith('.pdf') || file.type === 'application/pdf';
      const isImage =
        /\.(jpe?g|png|webp)$/.test(lower) ||
        ['image/jpeg', 'image/png', 'image/webp'].includes(file.type);

      if (!isPdf && !isImage) {
        skippedCount += 1;
        return;
      }

      const defaultTitle = file.name
        .replace(/\.[^.]+$/, '')
        .replace(/[_-]+/g, ' ')
        .trim();

      validItems.push({
        id: `${file.name}-${file.size}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        file,
        fileType: isPdf ? 'pdf' : 'image',
        title: defaultTitle || file.name,
        status: 'pending',
      });
    });

    if (skippedCount > 0) {
      onToast('info', `${skippedCount} desteklenmeyen dosya atlandı (yalnızca PDF veya görsel).`);
    }

    if (validItems.length > 0) {
      setItems((prev) => [...prev, ...validItems]);
    }
  };

  const updateTitle = (id: string, title: string) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, title } : it)));
  };

  const removeItem = (id: string) => {
    setItems((prev) => prev.filter((it) => it.id !== id));
  };

  const handleClose = () => {
    if (isUploading) return;
    setItems([]);
    onClose();
  };

  const handleStartUpload = async () => {
    if (isUploading || items.length === 0 || !adminPassword) return;

    const pendingItems = items.filter((item) => item.status !== 'done');
    if (pendingItems.length === 0) return;

    setIsUploading(true);
    let successCount = 0;
    let errorCount = 0;

    for (const item of pendingItems) {
      setItems((prev) =>
        prev.map((it) =>
          it.id === item.id ? { ...it, status: 'uploading', errorMessage: undefined } : it
        )
      );

      try {
        const thumbnailDataUrl = await renderFileThumbnail(item.file, 420);
        const trimmedTitle = item.title.trim() || item.file.name.replace(/\.[^.]+$/, '');

        const saved = await addTemplate({
          file: item.file,
          title: trimmedTitle,
          category,
          thumbnailDataUrl,
          adminPassword,
        });

        onTemplateAdded(saved);
        successCount += 1;

        setItems((prev) =>
          prev.map((it) => (it.id === item.id ? { ...it, status: 'done' } : it))
        );
      } catch (err: unknown) {
        if (err instanceof Error && err.message === 'UNAUTHORIZED') {
          setIsUploading(false);
          onUnauthorized();
          return;
        }

        errorCount += 1;
        const message = err instanceof Error ? err.message : 'Yükleme başarısız';
        setItems((prev) =>
          prev.map((it) =>
            it.id === item.id ? { ...it, status: 'error', errorMessage: message } : it
          )
        );
      }
    }

    setIsUploading(false);

    if (successCount > 0) {
      onCategorySwitch(category);
      onToast(
        'success',
        errorCount > 0
          ? `${successCount} şablon yüklendi, ${errorCount} dosyada hata oluştu.`
          : `${successCount} şablon başarıyla yüklendi.`
      );
    } else if (errorCount > 0) {
      onToast('error', 'Şablonlar yüklenirken hata oluştu.');
    }
  };

  const doneCount = items.filter((item) => item.status === 'done').length;
  const remainingCount = items.filter((item) => item.status !== 'done').length;
  const progress = items.length > 0 ? Math.round((doneCount / items.length) * 100) : 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={handleClose}
    >
      <div
        className="w-full max-w-2xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/80 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              <Upload className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Toplu PDF / Şablon Ekle
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Birden fazla PDF seç, başlıklarını düzenle ve tek seferde yükle
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isUploading}
            onClick={handleClose}
            className="w-7 h-7 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition-colors disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto flex-1">
          <div>
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
              Hedef Şablon Bölümü
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isUploading}
                onClick={() => setCategory('incoming')}
                className={`h-9 rounded-xl text-xs font-semibold border transition-colors ${
                  category === 'incoming'
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
                }`}
              >
                Gelen
              </button>
              <button
                type="button"
                disabled={isUploading}
                onClick={() => setCategory('outgoing')}
                className={`h-9 rounded-xl text-xs font-semibold border transition-colors ${
                  category === 'outgoing'
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
                }`}
              >
                Gönderilen
              </button>
            </div>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (!isUploading) setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              if (!isUploading) appendFiles(e.dataTransfer.files);
            }}
            onClick={() => !isUploading && fileInputRef.current?.click()}
            className={`rounded-2xl border-2 border-dashed p-6 text-center cursor-pointer transition-colors ${
              isDragging
                ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40'
                : 'border-slate-300 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/40 hover:border-indigo-400 dark:hover:border-indigo-500'
            } ${isUploading ? 'opacity-50 pointer-events-none' : ''}`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf,.pdf,image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
              multiple
              className="hidden"
              onChange={(e) => {
                appendFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <Upload className="w-6 h-6 mx-auto mb-2 text-indigo-500" />
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
              PDF dosyalarını buraya sürükle veya toplu seçmek için tıkla
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Ctrl veya Shift ile aynı anda birden fazla PDF / görsel seçebilirsin
            </p>
          </div>

          {items.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-700 dark:text-slate-200">
                  Seçilen Dosyalar ({items.length})
                </span>
                <span className="font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                  {doneCount} / {items.length} yüklendi (%{progress})
                </span>
              </div>

              <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  style={{ width: `${progress}%` }}
                  className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                />
              </div>

              <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden max-h-64 overflow-y-auto">
                {items.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center gap-2.5 px-3 py-2.5 bg-white dark:bg-slate-900"
                  >
                    <div
                      className={`w-7 h-7 rounded-lg shrink-0 flex items-center justify-center ${
                        item.fileType === 'pdf'
                          ? 'bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400'
                          : 'bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-400'
                      }`}
                    >
                      {item.fileType === 'pdf' ? (
                        <FileText className="w-3.5 h-3.5" />
                      ) : (
                        <ImageIcon className="w-3.5 h-3.5" />
                      )}
                    </div>

                    <input
                      type="text"
                      value={item.title}
                      disabled={isUploading || item.status === 'done'}
                      onChange={(e) => updateTitle(item.id, e.target.value)}
                      className="flex-1 min-w-0 h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800 text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/40 disabled:opacity-60"
                    />

                    <div className="shrink-0 w-24 text-right text-[11px] font-semibold">
                      {item.status === 'pending' && (
                        <span className="text-slate-400">Bekliyor</span>
                      )}
                      {item.status === 'uploading' && (
                        <span className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400">
                          <Loader2 className="w-3 h-3 animate-spin" />
                          <span>Yükleniyor</span>
                        </span>
                      )}
                      {item.status === 'done' && (
                        <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                          <Check className="w-3.5 h-3.5" />
                          <span>Yüklendi</span>
                        </span>
                      )}
                      {item.status === 'error' && (
                        <span
                          className="text-rose-600 dark:text-rose-400 cursor-help"
                          title={item.errorMessage}
                        >
                          Hata
                        </span>
                      )}
                    </div>

                    {!isUploading && item.status !== 'done' && (
                      <button
                        type="button"
                        onClick={() => removeItem(item.id)}
                        title="Listeden kaldır"
                        className="w-7 h-7 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/60 flex items-center justify-center transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/90 flex items-center justify-between gap-2">
          {items.length > 0 && !isUploading ? (
            <button
              type="button"
              onClick={() => setItems([])}
              className="text-xs font-medium text-slate-500 hover:text-rose-600 transition-colors"
            >
              Listeyi Temizle
            </button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isUploading}
              onClick={handleClose}
              className="h-9 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-40"
            >
              Kapat
            </button>
            <button
              type="button"
              disabled={isUploading || remainingCount === 0}
              onClick={() => void handleStartUpload()}
              className="h-9 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold shadow-sm inline-flex items-center gap-1.5 transition-colors"
            >
              {isUploading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Yükleniyor...</span>
                </>
              ) : (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>
                    {remainingCount > 0 ? `${remainingCount} Dosyayı Yükle` : 'Tamamlandı'}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
