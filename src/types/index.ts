export type Language = 'tr' | 'zh';
export type Theme = 'light' | 'dark';

export type FontId =
  | 'Inter'
  | 'Roboto'
  | 'Times New Roman'
  | 'Courier New'
  | 'Noto Sans SC'
  | 'Noto Serif SC';

export interface FontOption {
  id: FontId;
  label: string;
  cssFamily: string;
  category: 'sans' | 'serif' | 'mono' | 'cjk';
  badge: string;
}

export interface PdfTextBlock {
  id: string;
  pageNumber: number;
  /** Current text content */
  text: string;
  /** Original extracted text (empty string for user-added blocks) */
  originalText: string;
  /** Position & dimensions in unscaled PDF points (top-left origin) */
  x: number;
  y: number;
  /** Exact PDF typographic baseline Y in unscaled PDF points (for text-based PDF blocks) */
  baselineY?: number;
  width: number;
  height: number;
  /** Original PDF bounding box to mask cleanly when text moves/changes/deletes */
  originalX: number;
  originalY: number;
  originalWidth: number;
  originalHeight: number;
  /** Styling in PDF points */
  fontSize: number;
  originalFontSize: number;
  fontFamily: FontId;
  originalFontFamily: FontId;
  /** Exact PDF.js loadedName registered in document.fonts (e.g. "g_d0_f1") */
  embeddedLoadedName?: string;
  /** Ready-to-use CSS/Canvas font-family stack with embedded loadedName first */
  cssFontFamily: string;
  /** Horizontal width calibration factor (close to 1.0) matching PDF item.width */
  scaleX: number;
  fontWeight: number;
  originalFontWeight: number;
  bold: boolean;
  originalBold: boolean;
  italic: boolean;
  originalItalic: boolean;
  textAlign: 'left' | 'right';
  color: string;
  originalColor: string;
  bgColor: string;
  originalBgColor: string;
  /** State flags */
  isNew: boolean;
  isEdited: boolean;
  isDeleted: boolean;
}

export interface PdfPageMeta {
  pageNumber: number;
  /** Unscaled PDF dimensions in points (72 DPI) */
  width: number;
  height: number;
  /** High-resolution rendered data URL for canvas & thumbnails */
  imageDataUrl: string;
  /** Render scale used when rasterizing page */
  renderScale: number;
}

export interface LoadedPdfDocument {
  fileName: string;
  pageCount: number;
  pages: PdfPageMeta[];
}

export type TemplateCategory = 'incoming' | 'outgoing';

export interface SavedTemplate {
  id: string;
  title: string;
  category: TemplateCategory;
  fileName: string;
  fileType: 'pdf' | 'image';
  mimeType: string;
  thumbnailUrl: string;
  createdAt: string;
  source: 'shared' | 'local';
  fileUrl?: string;
}

export interface ToastItem {
  id: string;
  type: 'success' | 'info' | 'error';
  message: string;
}
