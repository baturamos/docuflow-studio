import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Upload,
  Undo2,
  Redo2,
  ZoomIn,
  ZoomOut,
  ChevronLeft,
  ChevronRight,
  Download,
  RotateCcw,
  Loader2,
  FileText,
  Plus,
  Trash2,
  BookmarkPlus,
  LayoutGrid,
  ArrowLeft,
  X,
  Check,
  Image as ImageIcon,
  Eye,
  EyeOff,
  Layers,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import type { LoadedPdfDocument, PdfTextBlock, SavedTemplate, TemplateCategory } from '../../types';
import {
  buildEditedPdfBlob,
  drawEditedBlocksOnCanvas,
  exportEditedPdf,
  parseAndRenderPdf,
  parseImageAsPdfDocument,
  renderDataUrlThumbnail,
  renderFileThumbnail,
} from '../../utils/pdfEngine';
import { buildBlockFontFamily, getDefaultFontForLanguage } from '../../utils/fonts';
import { sampleBackgroundColor } from '../../utils/canvasSampling';
import {
  addTemplate,
  deleteTemplate,
  listTemplates,
  loadTemplateFile,
} from '../../utils/templateStore';
import { BulkTemplateUploadModal } from './BulkTemplateUploadModal';
import { ReferenceAnnotatorPane } from './ReferenceAnnotatorPane';

interface PdfEditorModeProps {
  onToast: (type: 'success' | 'info' | 'error', message: string) => void;
  homeSignal?: number;
  isAdmin?: boolean;
  adminPassword?: string | null;
  onAdminUnauthorized?: () => void;
}

interface PendingTemplateDraft {
  file: File;
  fileType: 'pdf' | 'image';
  thumbnailDataUrl: string;
  title: string;
  category: TemplateCategory;
}

interface HistoryState {
  past: PdfTextBlock[][];
  present: PdfTextBlock[];
  future: PdfTextBlock[][];
}

const MAX_HISTORY = 60;
const HIT_PAD_X = 5;
const HIT_PAD_Y = 3;

interface EditableTextBlockProps {
  block: PdfTextBlock;
  pageWidth: number;
  zoom: number;
  isActive: boolean;
  autoFocus: boolean;
  externalSyncVersion: number;
  onFocusBlock: (id: string) => void;
  onInputBlock: (id: string, text: string) => void;
  onBlurBlock: (id: string, text: string) => void;
}

const EditableTextBlock = React.memo<EditableTextBlockProps>(
  ({
    block,
    pageWidth,
    zoom,
    isActive,
    autoFocus,
    externalSyncVersion,
    onFocusBlock,
    onInputBlock,
    onBlurBlock,
  }) => {
    const ref = useRef<HTMLDivElement | null>(null);
    const latestTextRef = useRef(block.text);
    latestTextRef.current = block.text;

    useLayoutEffect(() => {
      if (ref.current) {
        ref.current.textContent = latestTextRef.current;
      }
    }, []);

    useEffect(() => {
      if (externalSyncVersion === 0) return;
      const el = ref.current;
      if (el && el.textContent !== latestTextRef.current) {
        el.textContent = latestTextRef.current;
      }
    }, [externalSyncVersion]);

    useEffect(() => {
      if (autoFocus && ref.current) {
        ref.current.focus();
      }
    }, [autoFocus]);

    const fontSizePx = Math.max(5, block.fontSize * zoom);
    const showHtmlText = isActive && (block.isEdited || block.isNew);
    const isRightAligned = block.textAlign === 'right';
    const fontFamilyStack = block.cssFontFamily || buildBlockFontFamily(block.fontFamily);
    const scaleX = block.fontFamily === 'Courier New' ? 1 : block.scaleX || 1;
    const topCoordPt =
      typeof block.baselineY === 'number' ? block.baselineY - block.fontSize * 0.82 : block.y;

    const positionStyle: React.CSSProperties = isRightAligned
      ? {
          right: `${(pageWidth - (block.originalX + block.originalWidth)) * zoom - HIT_PAD_X}px`,
          textAlign: 'right',
          transformOrigin: 'right top',
        }
      : {
          left: `${block.x * zoom - HIT_PAD_X}px`,
          textAlign: 'left',
          transformOrigin: 'left top',
        };

    return (
      <div
        ref={ref}
        contentEditable
        suppressContentEditableWarning
        spellCheck={false}
        onClick={(e) => {
          e.stopPropagation();
        }}
        onFocus={() => onFocusBlock(block.id)}
        onInput={(e) => {
          const val = (e.currentTarget.textContent ?? '').replace(/\r/g, '');
          latestTextRef.current = val;
          onInputBlock(block.id, val);
        }}
        onBlur={(e) => {
          const val = (e.currentTarget.textContent ?? '').replace(/\r/g, '');
          latestTextRef.current = val;
          onBlurBlock(block.id, val);
        }}
        style={{
          position: 'absolute',
          ...positionStyle,
          top: `${topCoordPt * zoom - HIT_PAD_Y}px`,
          minWidth: `${Math.max(24, block.width * zoom) + HIT_PAD_X * 2}px`,
          minHeight: `${Math.max(fontSizePx, block.height * zoom) + HIT_PAD_Y * 2}px`,
          padding: `${HIT_PAD_Y}px ${HIT_PAD_X}px`,
          fontFamily: fontFamilyStack,
          fontSize: `${fontSizePx}px`,
          lineHeight: 1,
          fontWeight: block.fontWeight || (block.bold ? 700 : 400),
          fontStyle: block.italic ? 'italic' : 'normal',
          transform: scaleX !== 1 ? `scaleX(${scaleX})` : undefined,
          color: showHtmlText ? block.color : 'transparent',
          caretColor: block.color,
          backgroundColor: 'transparent',
          whiteSpace: 'pre',
          pointerEvents: 'auto',
          zIndex: 30,
        }}
        className="pdf-inline-editable cursor-text select-text"
      />
    );
  },
  (prev, next) =>
    prev.block.id === next.block.id &&
    prev.block.isEdited === next.block.isEdited &&
    prev.block.isNew === next.block.isNew &&
    prev.block.x === next.block.x &&
    prev.block.y === next.block.y &&
    prev.block.width === next.block.width &&
    prev.block.height === next.block.height &&
    prev.block.fontSize === next.block.fontSize &&
    prev.block.fontWeight === next.block.fontWeight &&
    prev.block.cssFontFamily === next.block.cssFontFamily &&
    prev.block.scaleX === next.block.scaleX &&
    prev.block.color === next.block.color &&
    prev.block.textAlign === next.block.textAlign &&
    prev.pageWidth === next.pageWidth &&
    prev.zoom === next.zoom &&
    prev.isActive === next.isActive &&
    prev.autoFocus === next.autoFocus &&
    prev.externalSyncVersion === next.externalSyncVersion
);

EditableTextBlock.displayName = 'EditableTextBlock';

export const PdfEditorMode: React.FC<PdfEditorModeProps> = ({
  onToast,
  homeSignal = 0,
  isAdmin = false,
  adminPassword = null,
  onAdminUnauthorized,
}) => {
  const { lang, t, format } = useI18n();

  const [pdfDoc, setPdfDoc] = useState<LoadedPdfDocument | null>(null);
  const [history, setHistory] = useState<HistoryState>({ past: [], present: [], future: [] });
  const [externalSyncVersion, setExternalSyncVersion] = useState<number>(0);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [zoom, setZoom] = useState<number>(1.0);
  const [activeEditingId, setActiveEditingId] = useState<string | null>(null);
  const [autoFocusId, setAutoFocusId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [ocrProgress, setOcrProgress] = useState<number | null>(null);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [isDraggingFile, setIsDraggingFile] = useState<boolean>(false);

  const [showReferencePane, setShowReferencePane] = useState<boolean>(true);
  const [referenceSessionKey, setReferenceSessionKey] = useState<number>(0);
  const [isBulkModalOpen, setIsBulkModalOpen] = useState<boolean>(false);

  const [templates, setTemplates] = useState<SavedTemplate[]>([]);
  const [activeCategory, setActiveCategory] = useState<TemplateCategory>('incoming');
  const incomingCount = templates.filter((item) => (item.category || 'incoming') === 'incoming').length;
  const outgoingCount = templates.filter((item) => item.category === 'outgoing').length;
  const filteredTemplates = templates.filter(
    (item) => (item.category || 'incoming') === activeCategory
  );
  const [isLoadingTemplates, setIsLoadingTemplates] = useState<boolean>(true);
  const [isPreparingTemplate, setIsPreparingTemplate] = useState<boolean>(false);
  const [pendingDraft, setPendingDraft] = useState<PendingTemplateDraft | null>(null);
  const [isSavingTemplate, setIsSavingTemplate] = useState<boolean>(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const templateFileInputRef = useRef<HTMLInputElement | null>(null);
  const sourceFileRef = useRef<File | null>(null);
  const pageContainerRef = useRef<HTMLDivElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sampleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const preEditSnapshotRef = useRef<PdfTextBlock[] | null>(null);
  const pdfCleanupRef = useRef<(() => Promise<void>) | null>(null);

  const blocks = history.present;

  const refreshTemplates = useCallback(async () => {
    setIsLoadingTemplates(true);
    try {
      const items = await listTemplates();
      setTemplates(items);
    } finally {
      setIsLoadingTemplates(false);
    }
  }, []);

  useEffect(() => {
    void refreshTemplates();
  }, [refreshTemplates]);

  useEffect(() => {
    if (!isAdmin) {
      setPendingDraft(null);
      setConfirmDeleteId(null);
      setIsBulkModalOpen(false);
    }
  }, [isAdmin]);

  const closeCurrentDocument = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    if (pdfCleanupRef.current) {
      void pdfCleanupRef.current();
      pdfCleanupRef.current = null;
    }
    sourceFileRef.current = null;
    setPdfDoc(null);
    setHistory({ past: [], present: [], future: [] });
    setExternalSyncVersion(0);
    setActiveEditingId(null);
    setAutoFocusId(null);
    setCurrentPage(1);
    setZoom(1.0);
    setConfirmDeleteId(null);
    setReferenceSessionKey((k) => k + 1);
    void refreshTemplates();
  }, [refreshTemplates]);

  useEffect(() => {
    if (homeSignal > 0) {
      closeCurrentDocument();
    }
  }, [closeCurrentDocument, homeSignal]);

  useEffect(() => {
    return () => {
      if (pdfCleanupRef.current) {
        void pdfCleanupRef.current();
        pdfCleanupRef.current = null;
      }
    };
  }, []);

  const activePageMeta = useMemo(
    () => pdfDoc?.pages.find((p) => p.pageNumber === currentPage) ?? null,
    [pdfDoc, currentPage]
  );

  const currentPageBlocks = useMemo(
    () => blocks.filter((b) => b.pageNumber === currentPage && !b.isDeleted),
    [blocks, currentPage]
  );

  const editedCount = useMemo(
    () => blocks.filter((b) => b.isEdited || (b.isNew && b.text.trim().length > 0)).length,
    [blocks]
  );

  useEffect(() => {
    const canvas = overlayCanvasRef.current;
    if (!canvas || !activePageMeta) return;
    const scale = activePageMeta.renderScale;
    const targetW = Math.round(activePageMeta.width * scale);
    const targetH = Math.round(activePageMeta.height * scale);

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, targetW, targetH);
    drawEditedBlocksOnCanvas(ctx, currentPageBlocks, scale, activeEditingId);
  }, [activePageMeta, currentPageBlocks, activeEditingId]);

  useEffect(() => {
    if (!activePageMeta) return;
    const img = new Image();
    img.onload = () => {
      const canvas = sampleCanvasRef.current ?? document.createElement('canvas');
      canvas.width = Math.round(activePageMeta.width * activePageMeta.renderScale);
      canvas.height = Math.round(activePageMeta.height * activePageMeta.renderScale);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      }
      sampleCanvasRef.current = canvas;
    };
    img.src = activePageMeta.imageDataUrl;
  }, [activePageMeta]);

  const commitHistory = useCallback((updater: (prev: PdfTextBlock[]) => PdfTextBlock[]) => {
    setHistory((prev) => {
      const nextPresent = updater(prev.present);
      if (nextPresent === prev.present) return prev;
      return {
        past: [...prev.past, prev.present].slice(-MAX_HISTORY),
        present: nextPresent,
        future: [],
      };
    });
  }, []);

  const updatePresentSilent = useCallback((updater: (prev: PdfTextBlock[]) => PdfTextBlock[]) => {
    setHistory((prev) => ({
      ...prev,
      present: updater(prev.present),
    }));
  }, []);

  const handleUndo = useCallback(() => {
    setAutoFocusId(null);
    setHistory((prev) => {
      if (prev.past.length === 0) return prev;
      const previous = prev.past[prev.past.length - 1];
      return {
        past: prev.past.slice(0, -1),
        present: previous,
        future: [prev.present, ...prev.future].slice(0, MAX_HISTORY),
      };
    });
    setExternalSyncVersion((v) => v + 1);
  }, []);

  const handleRedo = useCallback(() => {
    setAutoFocusId(null);
    setHistory((prev) => {
      if (prev.future.length === 0) return prev;
      const next = prev.future[0];
      return {
        past: [...prev.past, prev.present].slice(-MAX_HISTORY),
        present: next,
        future: prev.future.slice(1),
      };
    });
    setExternalSyncVersion((v) => v + 1);
  }, []);

  const loadPdfFromBuffer = useCallback(
    async (buffer: ArrayBuffer, fileName: string, successToast?: string) => {
      setIsLoading(true);
      setOcrProgress(null);
      setActiveEditingId(null);
      setAutoFocusId(null);
      try {
        if (pdfCleanupRef.current) {
          await pdfCleanupRef.current();
          pdfCleanupRef.current = null;
        }
        const result = await parseAndRenderPdf(buffer, fileName, {
          lang,
          onOcrProgress: (pct) => setOcrProgress(pct),
        });
        pdfCleanupRef.current = result.destroy;
        setPdfDoc(result.document);
        setHistory({ past: [], present: result.blocks, future: [] });
        setExternalSyncVersion(0);
        setCurrentPage(1);
        setZoom(1.0);
        setShowReferencePane(true);
        setReferenceSessionKey((k) => k + 1);
        if (successToast) {
          onToast('success', successToast);
        } else if (result.usedOcr) {
          onToast('success', format(t.editor.ocrDoneToast, { count: result.blocks.length }));
        }
      } catch (err) {
        console.error('Failed to parse PDF:', err);
        onToast('error', t.editor.loadError);
      } finally {
        setOcrProgress(null);
        setIsLoading(false);
      }
    },
    [format, lang, onToast, t.editor.loadError, t.editor.ocrDoneToast]
  );

  const loadImageFile = useCallback(
    async (file: File) => {
      setIsLoading(true);
      setOcrProgress(0);
      setActiveEditingId(null);
      setAutoFocusId(null);
      try {
        if (pdfCleanupRef.current) {
          await pdfCleanupRef.current();
          pdfCleanupRef.current = null;
        }
        const result = await parseImageAsPdfDocument(file, lang, (pct) => setOcrProgress(pct));
        pdfCleanupRef.current = result.destroy;
        setPdfDoc(result.document);
        setHistory({ past: [], present: result.blocks, future: [] });
        setExternalSyncVersion(0);
        setCurrentPage(1);
        setZoom(1.0);
        setShowReferencePane(true);
        setReferenceSessionKey((k) => k + 1);
        onToast('success', format(t.editor.ocrDoneToast, { count: result.blocks.length }));
      } catch (err) {
        console.error('Failed to load image with OCR:', err);
        onToast('error', t.editor.loadError);
      } finally {
        setOcrProgress(null);
        setIsLoading(false);
      }
    },
    [format, lang, onToast, t.editor.loadError, t.editor.ocrDoneToast]
  );

  const handleFileSelected = useCallback(
    async (file: File) => {
      const lower = file.name.toLowerCase();
      const isPdf = lower.endsWith('.pdf') || file.type === 'application/pdf';
      const isImage =
        /\.(jpe?g|png|webp)$/.test(lower) ||
        ['image/jpeg', 'image/png', 'image/webp'].includes(file.type);

      if (!isPdf && !isImage) {
        onToast('error', t.editor.emptyFileError);
        return;
      }

      if (isImage) {
        sourceFileRef.current = file;
        await loadImageFile(file);
        return;
      }

      sourceFileRef.current = file;
      const buffer = await file.arrayBuffer();
      await loadPdfFromBuffer(buffer, file.name);
    },
    [loadImageFile, loadPdfFromBuffer, onToast, t.editor.emptyFileError]
  );

  const handleTemplateFileChosen = useCallback(
    async (file: File) => {
      if (!isAdmin) return;
      const lower = file.name.toLowerCase();
      const isPdf = lower.endsWith('.pdf') || file.type === 'application/pdf';
      const isImage =
        /\.(jpe?g|png|webp)$/.test(lower) ||
        ['image/jpeg', 'image/png', 'image/webp'].includes(file.type);

      if (!isPdf && !isImage) {
        onToast('error', t.editor.emptyFileError);
        return;
      }

      setIsPreparingTemplate(true);
      try {
        const thumbnailDataUrl = await renderFileThumbnail(file, 420);
        const defaultTitle = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
        setPendingDraft({
          file,
          fileType: isPdf ? 'pdf' : 'image',
          thumbnailDataUrl,
          title: defaultTitle || file.name,
          category: activeCategory,
        });
      } catch (err) {
        console.error('Failed to prepare template thumbnail:', err);
        onToast('error', t.readyTemplates.addErrorToast);
      } finally {
        setIsPreparingTemplate(false);
      }
    },
    [activeCategory, isAdmin, onToast, t.editor.emptyFileError, t.readyTemplates.addErrorToast]
  );

  const handleSaveCurrentDocAsTemplate = useCallback(async () => {
    if (!pdfDoc || !isAdmin) return;
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }

    setIsPreparingTemplate(true);
    try {
      const defaultTitle = pdfDoc.fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();

      if (editedCount === 0 && sourceFileRef.current) {
        const srcFile = sourceFileRef.current;
        const lower = srcFile.name.toLowerCase();
        const isPdf = lower.endsWith('.pdf') || srcFile.type === 'application/pdf';
        const firstPageUrl = pdfDoc.pages[0]?.imageDataUrl;
        const thumbnailDataUrl = firstPageUrl
          ? await renderDataUrlThumbnail(firstPageUrl, 420)
          : await renderFileThumbnail(srcFile, 420);

        setPendingDraft({
          file: srcFile,
          fileType: isPdf ? 'pdf' : 'image',
          thumbnailDataUrl,
          title: defaultTitle || srcFile.name,
          category: activeCategory,
        });
      } else {
        const built = await buildEditedPdfBlob(pdfDoc, blocks);
        if (!built) {
          throw new Error('Could not build PDF blob');
        }
        const pdfName = pdfDoc.fileName.toLowerCase().endsWith('.pdf')
          ? pdfDoc.fileName
          : `${pdfDoc.fileName}.pdf`;
        const file = new File([built.blob], pdfName, { type: 'application/pdf' });
        setPendingDraft({
          file,
          fileType: 'pdf',
          thumbnailDataUrl: built.thumbnailDataUrl,
          title: defaultTitle || pdfName,
          category: activeCategory,
        });
      }
    } catch (err) {
      console.error('Failed to prepare current doc for template:', err);
      onToast('error', t.readyTemplates.addErrorToast);
    } finally {
      setIsPreparingTemplate(false);
    }
  }, [activeCategory, blocks, editedCount, isAdmin, onToast, pdfDoc, t.readyTemplates.addErrorToast]);

  const handleConfirmSaveTemplate = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!pendingDraft || isSavingTemplate || !isAdmin || !adminPassword) return;

      const trimmedTitle = pendingDraft.title.trim() || pendingDraft.file.name.replace(/\.[^.]+$/, '');
      setIsSavingTemplate(true);
      try {
        const saved = await addTemplate({
          file: pendingDraft.file,
          title: trimmedTitle,
          category: pendingDraft.category,
          thumbnailDataUrl: pendingDraft.thumbnailDataUrl,
          adminPassword,
        });
        setTemplates((prev) => [saved, ...prev.filter((item) => item.id !== saved.id)]);
        setActiveCategory(saved.category);
        setPendingDraft(null);
        onToast(
          'success',
          format(
            saved.source === 'shared'
              ? t.readyTemplates.addedSharedToast
              : t.readyTemplates.addedLocalToast,
            { title: saved.title }
          )
        );
      } catch (err) {
        if (err instanceof Error && err.message === 'UNAUTHORIZED') {
          setPendingDraft(null);
          onAdminUnauthorized?.();
          return;
        }
        console.error('Failed to save template:', err);
        onToast('error', t.readyTemplates.addErrorToast);
      } finally {
        setIsSavingTemplate(false);
      }
    },
    [
      adminPassword,
      format,
      isAdmin,
      isSavingTemplate,
      onAdminUnauthorized,
      onToast,
      pendingDraft,
      t.readyTemplates.addErrorToast,
      t.readyTemplates.addedLocalToast,
      t.readyTemplates.addedSharedToast,
    ]
  );

  const handleOpenTemplate = useCallback(
    async (template: SavedTemplate) => {
      setConfirmDeleteId(null);
      setIsLoading(true);
      try {
        const file = await loadTemplateFile(template);
        await handleFileSelected(file);
      } catch (err) {
        console.error('Failed to open template:', err);
        onToast('error', t.readyTemplates.openErrorToast);
        setIsLoading(false);
      }
    },
    [handleFileSelected, onToast, t.readyTemplates.openErrorToast]
  );

  const handleDeleteTemplate = useCallback(
    async (template: SavedTemplate) => {
      if (!isAdmin || !adminPassword) return;
      setDeletingId(template.id);
      try {
        await deleteTemplate(template, adminPassword);
        setTemplates((prev) => prev.filter((item) => item.id !== template.id));
        setConfirmDeleteId(null);
        onToast('info', format(t.readyTemplates.deletedToast, { title: template.title }));
      } catch (err) {
        if (err instanceof Error && err.message === 'UNAUTHORIZED') {
          setConfirmDeleteId(null);
          onAdminUnauthorized?.();
          return;
        }
        console.error('Failed to delete template:', err);
        onToast('error', t.readyTemplates.deleteErrorToast);
      } finally {
        setDeletingId(null);
      }
    },
    [
      adminPassword,
      format,
      isAdmin,
      onAdminUnauthorized,
      onToast,
      t.readyTemplates.deleteErrorToast,
      t.readyTemplates.deletedToast,
    ]
  );

  const handleFocusBlock = useCallback((id: string) => {
    setActiveEditingId(id);
    setHistory((prev) => {
      preEditSnapshotRef.current = prev.present;
      return prev;
    });
  }, []);

  const handleInputBlock = useCallback(
    (id: string, text: string) => {
      updatePresentSilent((prev) =>
        prev.map((b) => {
          if (b.id !== id) return b;
          const edited = b.isNew ? text.length > 0 : text !== b.originalText;
          return {
            ...b,
            text,
            isEdited: edited,
          };
        })
      );
    },
    [updatePresentSilent]
  );

  const handleBlurBlock = useCallback((id: string, text: string) => {
    setActiveEditingId((curr) => (curr === id ? null : curr));
    setAutoFocusId((curr) => (curr === id ? null : curr));

    setHistory((prev) => {
      const target = prev.present.find((b) => b.id === id);
      if (!target) return prev;

      if (target.isNew && text.trim().length === 0) {
        return {
          ...prev,
          present: prev.present.filter((b) => b.id !== id),
        };
      }

      const snapshot = preEditSnapshotRef.current;
      preEditSnapshotRef.current = null;
      if (snapshot) {
        const before = snapshot.find((b) => b.id === id);
        if (!before || before.text !== text) {
          return {
            past: [...prev.past, snapshot].slice(-MAX_HISTORY),
            present: prev.present,
            future: [],
          };
        }
      }
      return prev;
    });
  }, []);

  const handlePageEmptyClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!activePageMeta || !pageContainerRef.current) return;

      const rect = pageContainerRef.current.getBoundingClientRect();
      const clickX = (e.clientX - rect.left) / zoom;
      const clickY = (e.clientY - rect.top) / zoom;

      let fgColor = '#111827';
      if (sampleCanvasRef.current) {
        const ctx = sampleCanvasRef.current.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          const s = activePageMeta.renderScale;
          const bg = sampleBackgroundColor(ctx, clickX * s, clickY * s, 20 * s, 14 * s);
          const hex = bg.replace('#', '');
          const r = parseInt(hex.slice(0, 2), 16);
          const g = parseInt(hex.slice(2, 4), 16);
          const b = parseInt(hex.slice(4, 6), 16);
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          fgColor = lum < 128 ? '#ffffff' : '#111827';
        }
      }

      const defaultFont = getDefaultFontForLanguage(lang);
      const fontSize = 11.5;
      const newX = Math.max(4, Math.round(clickX));
      const newY = Math.max(4, Math.round(clickY - fontSize * 0.6));

      const newBlock: PdfTextBlock = {
        id: `free-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        pageNumber: currentPage,
        text: '',
        originalText: '',
        x: newX,
        y: newY,
        width: 80,
        height: 16,
        originalX: newX,
        originalY: newY,
        originalWidth: 80,
        originalHeight: 16,
        fontSize,
        originalFontSize: fontSize,
        fontFamily: defaultFont,
        originalFontFamily: defaultFont,
        cssFontFamily: buildBlockFontFamily(defaultFont),
        scaleX: 1,
        fontWeight: 400,
        originalFontWeight: 400,
        bold: false,
        originalBold: false,
        italic: false,
        originalItalic: false,
        textAlign: 'left',
        color: fgColor,
        originalColor: fgColor,
        bgColor: 'transparent',
        originalBgColor: 'transparent',
        isNew: true,
        isEdited: false,
        isDeleted: false,
      };

      setHistory((prev) => {
        preEditSnapshotRef.current = prev.present;
        return {
          ...prev,
          present: [...prev.present, newBlock],
        };
      });
      setAutoFocusId(newBlock.id);
    },
    [activePageMeta, currentPage, lang, zoom]
  );

  const handleResetAll = useCallback(() => {
    setAutoFocusId(null);
    commitHistory((prev) =>
      prev
        .filter((b) => !b.isNew)
        .map((b) => ({
          ...b,
          text: b.originalText,
          x: b.originalX,
          y: b.originalY,
          width: b.originalWidth,
          height: b.originalHeight,
          fontSize: b.originalFontSize,
          fontFamily: b.originalFontFamily,
          fontWeight: b.originalFontWeight,
          bold: b.originalBold,
          italic: b.originalItalic,
          color: b.originalColor,
          bgColor: b.originalBgColor,
          isEdited: false,
          isDeleted: false,
        }))
    );
    setExternalSyncVersion((v) => v + 1);
    onToast('info', t.editor.allResetToast);
  }, [commitHistory, onToast, t.editor.allResetToast]);

  useEffect(() => {
    const WEIGHT_CYCLE = [400, 500, 600, 700] as const;

    const onKeyDown = (e: KeyboardEvent) => {
      if (pendingDraft || isBulkModalOpen) {
        if (e.key === 'Escape' && pendingDraft && !isSavingTemplate) {
          setPendingDraft(null);
        }
        return;
      }

      const target = e.target as HTMLElement | null;
      const isContentEditable = Boolean(target?.isContentEditable);
      const isFormInput =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement;

      if (e.key === 'Escape' && document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
        return;
      }

      if (activeEditingId && isContentEditable && e.altKey && !e.ctrlKey && !e.metaKey) {
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          const delta = e.key === 'ArrowUp' ? 0.5 : -0.5;
          commitHistory((prev) =>
            prev.map((b) => {
              if (b.id !== activeEditingId) return b;
              const nextSize = Math.max(5, Math.min(120, Math.round((b.fontSize + delta) * 100) / 100));
              return { ...b, fontSize: nextSize, isEdited: true };
            })
          );
          return;
        }

        if (e.key.toLowerCase() === 'b') {
          e.preventDefault();
          commitHistory((prev) =>
            prev.map((b) => {
              if (b.id !== activeEditingId) return b;
              const currentWeight = b.fontWeight || (b.bold ? 700 : 400);
              const idx = WEIGHT_CYCLE.findIndex((w) => w >= currentWeight);
              const nextWeight = WEIGHT_CYCLE[(idx + 1) % WEIGHT_CYCLE.length];
              return {
                ...b,
                fontWeight: nextWeight,
                bold: nextWeight >= 600,
                isEdited: true,
              };
            })
          );
          return;
        }
      }

      if ((e.ctrlKey || e.metaKey) && !isContentEditable && !isFormInput) {
        if (e.key.toLowerCase() === 'z' && !e.shiftKey) {
          e.preventDefault();
          handleUndo();
        } else if (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey)) {
          e.preventDefault();
          handleRedo();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeEditingId,
    commitHistory,
    handleRedo,
    handleUndo,
    isBulkModalOpen,
    isSavingTemplate,
    pendingDraft,
  ]);

  const handleExport = useCallback(async () => {
    if (!pdfDoc) return;
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setIsExporting(true);
    try {
      await exportEditedPdf(pdfDoc, blocks);
      onToast('success', t.editor.exportSuccess);
    } catch (err) {
      console.error('Export PDF failed:', err);
      onToast('error', t.editor.exportError);
    } finally {
      setIsExporting(false);
    }
  }, [blocks, onToast, pdfDoc, t.editor.exportError, t.editor.exportSuccess]);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleFileSelected(file);
    }
  };

  const fileInputEl = (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf,image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            void handleFileSelected(file);
          }
          e.target.value = '';
        }}
      />
      <input
        ref={templateFileInputRef}
        type="file"
        accept="application/pdf,.pdf,image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            void handleTemplateFileChosen(file);
          }
          e.target.value = '';
        }}
      />
    </>
  );

  const bulkUploadModalEl = isAdmin ? (
    <BulkTemplateUploadModal
      isOpen={isBulkModalOpen}
      onClose={() => setIsBulkModalOpen(false)}
      defaultCategory={activeCategory}
      adminPassword={adminPassword}
      onTemplateAdded={(saved) =>
        setTemplates((prev) => [saved, ...prev.filter((item) => item.id !== saved.id)])
      }
      onCategorySwitch={(cat) => setActiveCategory(cat)}
      onUnauthorized={() => {
        setIsBulkModalOpen(false);
        onAdminUnauthorized?.();
      }}
      onToast={onToast}
    />
  ) : null;

  const saveTemplateModalEl = pendingDraft ? (
    <div
      className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => {
        if (!isSavingTemplate) setPendingDraft(null);
      }}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/80 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              <BookmarkPlus className="w-4 h-4" />
            </div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              {t.readyTemplates.modalTitle}
            </h2>
          </div>
          <button
            type="button"
            disabled={isSavingTemplate}
            onClick={() => setPendingDraft(null)}
            className="w-7 h-7 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition-colors disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleConfirmSaveTemplate(e)} className="p-5 space-y-4">
          <div className="flex items-start gap-4 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70">
            <div className="w-20 h-28 rounded-lg overflow-hidden bg-white border border-slate-200 dark:border-slate-700 shrink-0 shadow-sm flex items-center justify-center">
              {pendingDraft.thumbnailDataUrl ? (
                <img
                  src={pendingDraft.thumbnailDataUrl}
                  alt={pendingDraft.title}
                  className="w-full h-full object-cover object-top"
                />
              ) : pendingDraft.fileType === 'pdf' ? (
                <FileText className="w-7 h-7 text-rose-500" />
              ) : (
                <ImageIcon className="w-7 h-7 text-sky-500" />
              )}
            </div>
            <div className="min-w-0 flex-1 space-y-1.5 pt-1">
              <span
                className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold tracking-wide ${
                  pendingDraft.fileType === 'pdf'
                    ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300'
                    : 'bg-sky-100 text-sky-700 dark:bg-sky-950/70 dark:text-sky-300'
                }`}
              >
                {pendingDraft.fileType === 'pdf'
                  ? t.readyTemplates.badgePdf
                  : t.readyTemplates.badgeImg}
              </span>
              <p
                className="text-xs text-slate-500 dark:text-slate-400 truncate"
                title={pendingDraft.file.name}
              >
                {pendingDraft.file.name}
              </p>
            </div>
          </div>

          <div>
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
              Şablon Bölümü
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isSavingTemplate}
                onClick={() =>
                  setPendingDraft((prev) => (prev ? { ...prev, category: 'incoming' } : null))
                }
                className={`h-9 rounded-xl text-xs font-semibold border transition-colors ${
                  pendingDraft.category === 'incoming'
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
                }`}
              >
                Gelen
              </button>
              <button
                type="button"
                disabled={isSavingTemplate}
                onClick={() =>
                  setPendingDraft((prev) => (prev ? { ...prev, category: 'outgoing' } : null))
                }
                className={`h-9 rounded-xl text-xs font-semibold border transition-colors ${
                  pendingDraft.category === 'outgoing'
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
                }`}
              >
                Gönderilen
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="template-title-input"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5"
            >
              {t.readyTemplates.modalNameLabel}
            </label>
            <input
              id="template-title-input"
              type="text"
              autoFocus
              required
              maxLength={120}
              value={pendingDraft.title}
              onChange={(e) =>
                setPendingDraft((prev) => (prev ? { ...prev, title: e.target.value } : null))
              }
              placeholder={t.readyTemplates.modalNamePlaceholder}
              className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={isSavingTemplate}
              onClick={() => setPendingDraft(null)}
              className="h-9 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-40"
            >
              {t.readyTemplates.modalCancelButton}
            </button>
            <button
              type="submit"
              disabled={isSavingTemplate || pendingDraft.title.trim().length === 0}
              className="h-9 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold shadow-sm inline-flex items-center gap-1.5 transition-colors"
            >
              {isSavingTemplate ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{t.readyTemplates.modalSaving}</span>
                </>
              ) : (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>{t.readyTemplates.modalSaveButton}</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  ) : null;

  const preparingOverlayEl = isPreparingTemplate ? (
    <div className="fixed inset-0 z-50 bg-slate-950/35 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl px-6 py-5 shadow-studio flex items-center gap-3">
        <Loader2 className="w-5 h-5 text-indigo-600 dark:text-indigo-400 animate-spin" />
        <span className="text-sm font-semibold text-slate-800 dark:text-slate-100">
          {t.readyTemplates.preparingThumbnail}
        </span>
      </div>
    </div>
  ) : null;

  if (isLoading) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center studio-canvas-bg p-6">
        {fileInputEl}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl px-8 py-10 shadow-studio dark:shadow-studio-dark flex flex-col items-center gap-4 max-w-md w-full text-center">
          <div className="w-12 h-12 rounded-2xl bg-indigo-50 dark:bg-indigo-950/80 flex items-center justify-center">
            <Loader2 className="w-6 h-6 text-indigo-600 dark:text-indigo-400 animate-spin" />
          </div>
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
            {ocrProgress !== null
              ? format(t.editor.ocrScanning, { percent: ocrProgress })
              : t.editor.loadingPdf}
          </p>
          {ocrProgress !== null && (
            <div className="w-full max-w-xs h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                style={{ width: `${Math.max(4, Math.min(100, ocrProgress))}%` }}
                className="h-full rounded-full bg-indigo-600 transition-all duration-200"
              />
            </div>
          )}
        </div>
      </div>
    );
  }

  if (!pdfDoc) {
    return (
      <div
        className="flex-1 studio-canvas-bg overflow-y-auto relative"
        onClick={() => {
          if (confirmDeleteId) setConfirmDeleteId(null);
        }}
        onDragOver={(e) => {
          if (!isAdmin) return;
          e.preventDefault();
          setIsDraggingFile(true);
        }}
        onDragLeave={() => {
          if (isAdmin) setIsDraggingFile(false);
        }}
        onDrop={(e) => {
          if (!isAdmin) return;
          handleDrop(e);
        }}
      >
        {isAdmin && fileInputEl}
        {isAdmin && saveTemplateModalEl}
        {bulkUploadModalEl}
        {preparingOverlayEl}

        <div className="w-full max-w-5xl mx-auto px-4 sm:px-6 py-7 sm:py-10 space-y-6">
          <section className="space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <LayoutGrid className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white tracking-tight">
                    {t.readyTemplates.sectionTitle}
                  </h1>
                  {templates.length > 0 && (
                    <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/70">
                      {templates.length}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                  {t.readyTemplates.sectionSubtitle}
                </p>
              </div>

              {isAdmin && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold text-xs sm:text-sm border border-slate-200 dark:border-slate-700 shadow-sm transition-all"
                  >
                    <Upload className="w-4 h-4" />
                    <span>{t.editor.browseButton}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsBulkModalOpen(true)}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-900 font-semibold text-xs sm:text-sm shadow-sm transition-all"
                  >
                    <Layers className="w-4 h-4" />
                    <span>Toplu PDF Ekle</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => templateFileInputRef.current?.click()}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs sm:text-sm shadow-sm transition-all"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{t.readyTemplates.addNewButton.replace(/^\+\s*/, '')}</span>
                  </button>
                </div>
              )}
            </div>

            <div className="inline-flex p-1 rounded-2xl bg-slate-200/75 dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setActiveCategory('incoming')}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all ${
                  activeCategory === 'incoming'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <span>Gelen</span>
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 dark:bg-indigo-950/80 dark:text-indigo-300">
                  {incomingCount}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setActiveCategory('outgoing')}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all ${
                  activeCategory === 'outgoing'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <span>Gönderilen</span>
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-300">
                  {outgoingCount}
                </span>
              </button>
            </div>

            {isLoadingTemplates ? (
              <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white/80 dark:bg-slate-900/70 p-12 flex items-center justify-center gap-2.5 text-sm font-medium text-slate-500 dark:text-slate-400">
                <Loader2 className="w-5 h-5 animate-spin text-indigo-500" />
                <span>{t.readyTemplates.loadingList}</span>
              </div>
            ) : filteredTemplates.length === 0 ? (
              <div className="rounded-3xl border border-dashed border-slate-300 dark:border-slate-700/90 bg-white/80 dark:bg-slate-900/65 px-6 py-16 text-center shadow-sm">
                <div className="w-12 h-12 mx-auto mb-3.5 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 flex items-center justify-center">
                  <LayoutGrid className="w-6 h-6" />
                </div>
                <p className="text-base font-semibold text-slate-800 dark:text-slate-200">
                  {t.readyTemplates.emptyTitle}
                </p>
                <p className="mt-1.5 text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  {isAdmin ? t.readyTemplates.emptyAdminSubtitle : t.readyTemplates.emptySubtitle}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4 sm:gap-5">
                {filteredTemplates.map((tpl) => {
                  const isConfirming = isAdmin && confirmDeleteId === tpl.id;
                  const isDeleting = deletingId === tpl.id;

                  return (
                    <div
                      key={tpl.id}
                      role="button"
                      tabIndex={0}
                      title={t.readyTemplates.openTooltip}
                      onClick={() => void handleOpenTemplate(tpl)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          void handleOpenTemplate(tpl);
                        }
                      }}
                      className="group relative flex flex-col rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm hover:shadow-md hover:border-indigo-400 dark:hover:border-indigo-500/80 transition-all overflow-hidden cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                    >
                      <div className="relative aspect-[3/4] w-full bg-slate-100 dark:bg-slate-800/80 overflow-hidden border-b border-slate-100 dark:border-slate-800">
                        {tpl.thumbnailUrl ? (
                          <img
                            src={tpl.thumbnailUrl}
                            alt={tpl.title}
                            loading="lazy"
                            className="w-full h-full object-cover object-top group-hover:scale-[1.03] transition-transform duration-300"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-slate-400 dark:text-slate-500">
                            {tpl.fileType === 'pdf' ? (
                              <FileText className="w-10 h-10" />
                            ) : (
                              <ImageIcon className="w-10 h-10" />
                            )}
                          </div>
                        )}

                        <span
                          className={`absolute top-2 left-2 inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold tracking-wider shadow-sm ${
                            tpl.fileType === 'pdf'
                              ? 'bg-rose-600/95 text-white'
                              : 'bg-sky-600/95 text-white'
                          }`}
                        >
                          {tpl.fileType === 'pdf'
                            ? t.readyTemplates.badgePdf
                            : t.readyTemplates.badgeImg}
                        </span>

                        {isAdmin && (
                          <div
                            className="absolute top-2 right-2 z-10"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {isConfirming ? (
                              <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-white/95 dark:bg-slate-900/95 border border-rose-200 dark:border-rose-800 shadow-md">
                                <button
                                  type="button"
                                  disabled={isDeleting}
                                  onClick={() => void handleDeleteTemplate(tpl)}
                                  className="px-2 py-0.5 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                                >
                                  {isDeleting ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <span>{t.readyTemplates.confirmDelete}</span>
                                  )}
                                </button>
                                <button
                                  type="button"
                                  disabled={isDeleting}
                                  onClick={() => setConfirmDeleteId(null)}
                                  title={t.readyTemplates.cancelDelete}
                                  className="w-5 h-5 rounded-md text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                title={t.readyTemplates.deleteTooltip}
                                aria-label={t.readyTemplates.deleteTooltip}
                                onClick={() => setConfirmDeleteId(tpl.id)}
                                className="w-7 h-7 rounded-lg bg-white/90 dark:bg-slate-900/90 text-slate-500 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/80 border border-slate-200/80 dark:border-slate-700/80 shadow-sm flex items-center justify-center opacity-85 group-hover:opacity-100 transition-all"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="px-3 py-2.5 flex items-center justify-between gap-2 bg-white dark:bg-slate-900">
                        <p
                          className="text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 truncate group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors"
                          title={tpl.title}
                        >
                          {tpl.title}
                        </p>
                        {isAdmin && tpl.source === 'local' && (
                          <span className="shrink-0 text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                            {t.readyTemplates.badgeLocal}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {isAdmin && isDraggingFile && (
          <div className="fixed inset-0 z-40 bg-indigo-600/15 backdrop-blur-[2px] border-4 border-dashed border-indigo-500 flex items-center justify-center pointer-events-none">
            <div className="px-6 py-4 rounded-2xl bg-white dark:bg-slate-900 shadow-studio text-sm font-semibold text-indigo-600 dark:text-indigo-400">
              {t.editor.dropTitle}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className="flex-1 flex flex-col min-h-0 overflow-hidden relative"
      onDragOver={(e) => {
        if (!isAdmin) return;
        e.preventDefault();
        setIsDraggingFile(true);
      }}
      onDragLeave={() => {
        if (isAdmin) setIsDraggingFile(false);
      }}
      onDrop={(e) => {
        if (!isAdmin) return;
        handleDrop(e);
      }}
    >
      {isAdmin && fileInputEl}
      {isAdmin && saveTemplateModalEl}
      {bulkUploadModalEl}
      {preparingOverlayEl}

      <div className="h-12 shrink-0 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 sm:px-5 flex items-center justify-between gap-2 overflow-x-auto">
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={closeCurrentDocument}
            title={t.editor.backToHome}
            className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t.editor.backToHome}</span>
          </button>

          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 max-w-[160px] sm:max-w-[220px]">
            <FileText className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
            <span className="truncate" title={pdfDoc.fileName}>
              {pdfDoc.fileName}
            </span>
          </div>

          {isAdmin && (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
            >
              <Upload className="w-3.5 h-3.5" />
              <span className="hidden md:inline">{t.editor.uploadNew}</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5">
            <button
              type="button"
              onClick={handleUndo}
              disabled={history.past.length === 0}
              title={t.editor.undo}
              className="w-7 h-7 rounded-md flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 disabled:opacity-35 disabled:pointer-events-none"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={history.future.length === 0}
              title={t.editor.redo}
              className="w-7 h-7 rounded-md flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 disabled:opacity-35 disabled:pointer-events-none"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {pdfDoc.pageCount > 1 && (
            <div className="flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => {
                  setAutoFocusId(null);
                  setCurrentPage((p) => Math.max(1, p - 1));
                }}
                title={t.editor.prevPage}
                className="w-7 h-7 rounded-md flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 disabled:opacity-35"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="px-2 text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                {currentPage} / {pdfDoc.pageCount}
              </span>
              <button
                type="button"
                disabled={currentPage >= pdfDoc.pageCount}
                onClick={() => {
                  setAutoFocusId(null);
                  setCurrentPage((p) => Math.min(pdfDoc.pageCount, p + 1));
                }}
                title={t.editor.nextPage}
                className="w-7 h-7 rounded-md flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 disabled:opacity-35"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <div className="flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.5, Math.round((z - 0.15) * 100) / 100))}
              title={t.editor.zoomOut}
              className="w-7 h-7 rounded-md flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1.0)}
              title={t.editor.zoomReset}
              className="px-2 h-7 text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-200 hover:text-indigo-600 dark:hover:text-indigo-400"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2.0, Math.round((z + 0.15) * 100) / 100))}
              title={t.editor.zoomIn}
              className="w-7 h-7 rounded-md flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowReferencePane((prev) => !prev)}
            title={showReferencePane ? 'Orijinal referansı gizle' : 'Orijinal referansı göster'}
            className={`h-8 px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              showReferencePane
                ? 'border-rose-200 dark:border-rose-900/70 bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/60'
                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            {showReferencePane ? (
              <EyeOff className="w-3.5 h-3.5" />
            ) : (
              <Eye className="w-3.5 h-3.5" />
            )}
            <span className="hidden md:inline">Referans</span>
          </button>

          {isAdmin && (
            <button
              type="button"
              disabled={isPreparingTemplate}
              onClick={() => void handleSaveCurrentDocAsTemplate()}
              title={t.editor.saveAsTemplate}
              className="h-8 px-2.5 rounded-lg border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/70 dark:bg-indigo-950/50 text-xs font-medium text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 disabled:opacity-50 inline-flex items-center gap-1.5 transition-colors"
            >
              <BookmarkPlus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t.editor.saveAsTemplate}</span>
            </button>
          )}

          {editedCount > 0 && (
            <button
              type="button"
              onClick={handleResetAll}
              title={t.editor.resetAll}
              className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-amber-600 hover:border-amber-300 inline-flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">{t.editor.resetAll}</span>
            </button>
          )}

          <button
            type="button"
            disabled={isExporting}
            onClick={() => void handleExport()}
            className="h-8 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-semibold shadow-sm inline-flex items-center gap-1.5 transition-colors"
          >
            {isExporting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>{t.editor.exporting}</span>
              </>
            ) : (
              <>
                <Download className="w-3.5 h-3.5" />
                <span>{t.editor.exportPdf}</span>
              </>
            )}
          </button>
        </div>
      </div>

      <main className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
        <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
          {showReferencePane && (
            <div className="h-10 shrink-0 px-3 bg-white/95 dark:bg-slate-900/95 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-indigo-600" />
                <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                  Düzenlenebilir PDF
                </span>
                {editedCount > 0 && (
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 dark:bg-indigo-950/80 dark:text-indigo-300">
                    {editedCount} değişiklik
                  </span>
                )}
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 hidden sm:inline">
                Metinlere veya boş alana tıklayıp düzenle
              </span>
            </div>
          )}

          <div className="flex-1 studio-canvas-bg overflow-auto flex justify-center items-start py-6 px-4">
            {activePageMeta && (
              <div
                ref={pageContainerRef}
                onClick={handlePageEmptyClick}
                style={{
                  width: `${activePageMeta.width * zoom}px`,
                  height: `${activePageMeta.height * zoom}px`,
                }}
                className="relative bg-white shadow-paper rounded-[2px] shrink-0 cursor-text"
              >
                <img
                  src={activePageMeta.imageDataUrl}
                  alt={`PDF Page ${activePageMeta.pageNumber}`}
                  draggable={false}
                  className="w-full h-full block pointer-events-none select-none"
                />

                <canvas
                  ref={overlayCanvasRef}
                  style={{
                    position: 'absolute',
                    inset: 0,
                    width: '100%',
                    height: '100%',
                    pointerEvents: 'none',
                    zIndex: 15,
                  }}
                />

                {currentPageBlocks.map((block) => (
                  <EditableTextBlock
                    key={block.id}
                    block={block}
                    pageWidth={activePageMeta.width}
                    zoom={zoom}
                    isActive={activeEditingId === block.id}
                    autoFocus={autoFocusId === block.id}
                    externalSyncVersion={externalSyncVersion}
                    onFocusBlock={handleFocusBlock}
                    onInputBlock={handleInputBlock}
                    onBlurBlock={handleBlurBlock}
                  />
                ))}
              </div>
            )}
          </div>
        </div>

        {showReferencePane && activePageMeta && (
          <ReferenceAnnotatorPane
            key={referenceSessionKey}
            imageDataUrl={activePageMeta.imageDataUrl}
            pageNumber={activePageMeta.pageNumber}
            pageCount={pdfDoc.pageCount}
            pageWidth={activePageMeta.width}
            pageHeight={activePageMeta.height}
            zoom={zoom}
            onClose={() => setShowReferencePane(false)}
          />
        )}
      </main>

      {isAdmin && isDraggingFile && (
        <div className="absolute inset-0 z-50 bg-indigo-600/15 backdrop-blur-[2px] border-4 border-dashed border-indigo-500 flex items-center justify-center pointer-events-none">
          <div className="px-6 py-4 rounded-2xl bg-white dark:bg-slate-900 shadow-studio text-sm font-semibold text-indigo-600 dark:text-indigo-400">
            {t.editor.dropTitle}
          </div>
        </div>
      )}
    </div>
  );
};
