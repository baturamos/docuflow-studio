import { createWorker, OEM, type Bbox, type LoggerMessage } from 'tesseract.js';
import type { FontId, Language, PdfTextBlock } from '../types';
import {
  measureTightInkBounds,
  sampleBackgroundColor,
  sampleForegroundColor,
} from './canvasSampling';
import { buildBlockFontFamily, containsCJK, GEOMETRIC_SANS_CSS } from './fonts';

interface OcrSegment {
  text: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const PROBE_FONT_SIZE = 100;

function mapLoggerProgress(msg: LoggerMessage): number | null {
  const p = typeof msg.progress === 'number' ? Math.max(0, Math.min(1, msg.progress)) : 0;
  const status = (msg.status || '').toLowerCase();

  if (status.includes('loading tesseract core')) {
    return Math.round(5 + p * 12);
  }
  if (status.includes('initializing tesseract')) {
    return Math.round(17 + p * 8);
  }
  if (status.includes('loading language traineddata')) {
    return Math.round(25 + p * 20);
  }
  if (status.includes('initializing api')) {
    return Math.round(45 + p * 8);
  }
  if (status.includes('recognizing text')) {
    return Math.round(53 + p * 47);
  }
  return null;
}

function shouldInsertSpace(prev: string, next: string): boolean {
  if (!prev || !next) return false;
  const lastChar = prev[prev.length - 1];
  const firstChar = next[0];
  if (containsCJK(lastChar) && containsCJK(firstChar)) {
    return false;
  }
  return true;
}

function weightFromTightDensity(density: number): number {
  if (density >= 0.34) return 700;
  if (density >= 0.25) return 600;
  if (density >= 0.19) return 500;
  return 400;
}

/**
 * Solves CSS font size (1x scale) from true 1x CSS ink height (`targetInkCssHeight`)
 * using `actualBoundingBoxAscent + actualBoundingBoxDescent`, strictly clamped to
 * `[0.75 * bboxHeightCss, 1.35 * bboxHeightCss]` so font size can never inflate.
 */
function calibrateFontSizeByInkHeight(
  ctx: CanvasRenderingContext2D,
  text: string,
  targetInkCssHeight: number,
  bboxHeightCss: number,
  fontWeight: number,
  cssFontFamily: string
): { fontSize: number; topAdjustPt: number } {
  ctx.save();
  ctx.font = `${fontWeight} ${PROBE_FONT_SIZE}px ${cssFontFamily}`;
  ctx.textBaseline = 'alphabetic';
  const alphaMetrics = ctx.measureText(text);
  const measuredInkHeight =
    (alphaMetrics.actualBoundingBoxAscent || 0) + (alphaMetrics.actualBoundingBoxDescent || 0);

  const rawSize =
    measuredInkHeight > 10
      ? targetInkCssHeight * (PROBE_FONT_SIZE / measuredInkHeight)
      : bboxHeightCss;

  // Hard safety clamp relative to 1x OCR bbox CSS height
  const minAllowed = bboxHeightCss * 0.75;
  const maxAllowed = bboxHeightCss * 1.35;
  const clamped = Math.max(minAllowed, Math.min(maxAllowed, rawSize));
  const fontSize = Math.max(5.5, Math.min(120, Math.round(clamped * 100) / 100));

  ctx.font = `${fontWeight} ${fontSize}px ${cssFontFamily}`;
  ctx.textBaseline = 'top';
  const topMetrics = ctx.measureText(text);
  const rawAscent =
    typeof topMetrics.actualBoundingBoxAscent === 'number'
      ? topMetrics.actualBoundingBoxAscent
      : 0;
  const topAdjustPt = Math.max(-fontSize * 0.3, Math.min(fontSize * 0.2, rawAscent));

  ctx.restore();
  return { fontSize, topAdjustPt };
}

function measureTopAdjust(
  ctx: CanvasRenderingContext2D,
  text: string,
  fontSize: number,
  fontWeight: number,
  cssFontFamily: string
): number {
  ctx.save();
  ctx.font = `${fontWeight} ${fontSize}px ${cssFontFamily}`;
  ctx.textBaseline = 'top';
  const topMetrics = ctx.measureText(text);
  const rawAscent =
    typeof topMetrics.actualBoundingBoxAscent === 'number'
      ? topMetrics.actualBoundingBoxAscent
      : 0;
  ctx.restore();
  return Math.max(-fontSize * 0.3, Math.min(fontSize * 0.2, rawAscent));
}

function measureTextWidthPt(
  ctx: CanvasRenderingContext2D,
  text: string,
  fontSize: number,
  fontWeight: number,
  cssFontFamily: string
): number {
  ctx.save();
  ctx.font = `${fontWeight} ${fontSize}px ${cssFontFamily}`;
  const width = ctx.measureText(text).width;
  ctx.restore();
  return width;
}

/**
 * Gentle horizontal scale calibration clamped strictly to [0.92, 1.08]
 * so glyph proportions remain natural without distortion.
 */
function calibrateOcrScaleX(
  ctx: CanvasRenderingContext2D,
  text: string,
  targetPdfWidth: number,
  fontSize: number,
  fontWeight: number,
  cssFontFamily: string
): number {
  if (!text || text.trim().length < 2 || targetPdfWidth <= 2) return 1;
  const measured = measureTextWidthPt(ctx, text, fontSize, fontWeight, cssFontFamily);
  if (!measured || measured <= 0) return 1;

  const ratio = targetPdfWidth / measured;
  if (Math.abs(1 - ratio) <= 0.015 || ratio < 0.75 || ratio > 1.3) {
    return 1;
  }
  return Math.round(Math.max(0.92, Math.min(1.08, ratio)) * 1000) / 1000;
}

function medianNumber(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function detectOcrTextAlign(
  seg: { x: number; y: number; width: number; fontSize: number },
  all: Array<{ x: number; y: number; width: number; fontSize: number }>,
  pageWidthPt: number
): 'left' | 'right' {
  const rightEdge = seg.x + seg.width;
  let leftPeers = 0;
  let rightPeers = 0;

  for (const other of all) {
    if (other === seg) continue;
    if (Math.abs(other.y - seg.y) < Math.min(seg.fontSize, other.fontSize) * 0.5) continue;
    const otherRight = other.x + other.width;
    if (Math.abs(other.x - seg.x) <= 5) leftPeers += 1;
    if (Math.abs(otherRight - rightEdge) <= 5 && Math.abs(other.x - seg.x) > 3) rightPeers += 1;
  }

  if (rightPeers >= 1 && rightPeers >= leftPeers && rightEdge > pageWidthPt * 0.45) {
    return 'right';
  }
  if (seg.x > pageWidthPt * 0.6 && leftPeers === 0 && rightEdge > pageWidthPt * 0.72) {
    return 'right';
  }
  return 'left';
}

/**
 * Runs client-side OCR (`tesseract.js`) on a 2.5x rendered page canvas:
 * - Converts 2.5x canvas ink bounds strictly to 1x CSS height before solving fontSize
 * - Hard-clamps fontSize to [0.75x, 1.35x] of 1x OCR bbox height
 * - Harmonizes sibling lines within 15% bbox height to a consistent median size
 * - Uses tight-ink density thresholds (0.19 -> 500, 0.25 -> 600, 0.34 -> 700)
 * - Defaults to Montserrat / Poppins / Inter with gentle [0.92, 1.08] scaleX calibration
 */
export async function runOcrOnCanvas(
  canvas: HTMLCanvasElement,
  pageNumber: number,
  renderScale: number,
  pageWidthPt: number,
  lang: Language,
  onProgress?: (percent: number) => void
): Promise<PdfTextBlock[]> {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [];

  if (typeof document !== 'undefined' && document.fonts && document.fonts.ready) {
    await Promise.race([
      document.fonts.ready,
      new Promise((resolve) => setTimeout(resolve, 600)),
    ]);
  }

  const ocrLangs = lang === 'zh' ? 'tur+eng+chi_sim' : 'tur+eng';
  let lastReported = 0;
  const report = (pct: number) => {
    const clamped = Math.max(lastReported, Math.min(99, Math.round(pct)));
    if (clamped !== lastReported) {
      lastReported = clamped;
      onProgress?.(clamped);
    }
  };

  report(3);

  const worker = await createWorker(ocrLangs, OEM.DEFAULT, {
    logger: (msg) => {
      const mapped = mapLoggerProgress(msg);
      if (mapped !== null) {
        report(mapped);
      }
    },
  });

  try {
    const result = await worker.recognize(canvas, {}, { blocks: true });
    onProgress?.(100);

    const segments: OcrSegment[] = [];
    const blocks = result.data.blocks ?? [];

    for (const block of blocks) {
      for (const paragraph of block.paragraphs ?? []) {
        for (const line of paragraph.lines ?? []) {
          const lineHeightPx = Math.max(8, line.bbox ? line.bbox.y1 - line.bbox.y0 : 16);

          const validWords = (line.words ?? []).filter((w) => {
            const cleaned = (w.text || '').trim();
            if (!cleaned) return false;
            if (w.confidence < 32 && cleaned.length <= 1) return false;
            if (w.confidence < 18) return false;
            const bw = w.bbox.x1 - w.bbox.x0;
            const bh = w.bbox.y1 - w.bbox.y0;
            if (bw < 3 || bh < 5) return false;
            return true;
          });

          if (validWords.length === 0) {
            const fallbackText = (line.text || '').trim();
            if (fallbackText && line.confidence >= 35 && line.bbox) {
              const bh = line.bbox.y1 - line.bbox.y0;
              const bw = line.bbox.x1 - line.bbox.x0;
              if (bw >= 4 && bh >= 6) {
                segments.push({
                  text: fallbackText,
                  x0: line.bbox.x0,
                  y0: line.bbox.y0,
                  x1: line.bbox.x1,
                  y1: line.bbox.y1,
                });
              }
            }
            continue;
          }

          let curr: { text: string; bbox: Bbox } | null = null;
          const colSplitThreshold = Math.max(lineHeightPx * 1.45, 22);

          for (const word of validWords) {
            const wText = word.text.trim();
            if (!curr) {
              curr = { text: wText, bbox: { ...word.bbox } };
              continue;
            }
            const gap = word.bbox.x0 - curr.bbox.x1;
            if (gap <= colSplitThreshold && gap >= -lineHeightPx * 0.5) {
              const prev: { text: string; bbox: Bbox } = curr;
              const sep: string = shouldInsertSpace(prev.text, wText) ? ' ' : '';
              curr = {
                text: `${prev.text}${sep}${wText}`,
                bbox: {
                  x0: Math.min(prev.bbox.x0, word.bbox.x0),
                  y0: Math.min(prev.bbox.y0, word.bbox.y0),
                  x1: Math.max(prev.bbox.x1, word.bbox.x1),
                  y1: Math.max(prev.bbox.y1, word.bbox.y1),
                },
              };
            } else {
              segments.push({
                text: curr.text,
                x0: curr.bbox.x0,
                y0: curr.bbox.y0,
                x1: curr.bbox.x1,
                y1: curr.bbox.y1,
              });
              curr = { text: wText, bbox: { ...word.bbox } };
            }
          }

          if (curr) {
            segments.push({
              text: curr.text,
              x0: curr.bbox.x0,
              y0: curr.bbox.y0,
              x1: curr.bbox.x1,
              y1: curr.bbox.y1,
            });
          }
        }
      }
    }

    // Pass 1: Measure tight ink bounds (in 2.5x canvas px), convert strictly to 1x CSS px,
    // compute weight from tight-ink density, and solve clamped fontSize.
    const calibratedItems = segments.map((seg) => {
      const wPx = Math.max(1, seg.x1 - seg.x0);
      const hPx = Math.max(1, seg.y1 - seg.y0);

      const bgColor = sampleBackgroundColor(ctx, seg.x0, seg.y0, wPx, hPx);
      const fgColor = sampleForegroundColor(ctx, seg.x0, seg.y0, wPx, hPx, bgColor);
      const tightInk = measureTightInkBounds(ctx, seg.x0, seg.y0, wPx, hPx, bgColor, fgColor);
      const fontWeight = weightFromTightDensity(tightInk.inkDensity);

      // Strictly divide 2.5x canvas pixel measurements by renderScale to get 1x CSS dimensions
      const x = seg.x0 / renderScale;
      const origY = seg.y0 / renderScale;
      const width = Math.max(6, wPx / renderScale);
      const bboxHeightCss = Math.max(5, hPx / renderScale);
      const tightTopCss = tightInk.topPx / renderScale;
      const targetInkCssHeight = Math.max(4, tightInk.heightPx / renderScale);

      const isCjk = containsCJK(seg.text);
      const fontFamily: FontId = isCjk ? 'Noto Sans SC' : 'Inter';
      // Default to Montserrat / Poppins / Inter for non-CJK OCR text
      const cssFontFamily = isCjk ? buildBlockFontFamily('Noto Sans SC') : GEOMETRIC_SANS_CSS;

      const { fontSize, topAdjustPt } = calibrateFontSizeByInkHeight(
        ctx,
        seg.text,
        targetInkCssHeight,
        bboxHeightCss,
        fontWeight,
        cssFontFamily
      );

      return {
        seg,
        x,
        y: Math.max(0, tightTopCss + topAdjustPt),
        origY,
        tightTopCss,
        width,
        height: bboxHeightCss,
        bboxHeightCss,
        fontSize,
        fontFamily,
        cssFontFamily,
        fontWeight,
        bgColor,
        fgColor,
      };
    });

    // Pass 2: Harmonize sibling lines whose bboxHeightCss is within 15% of each other
    // so lines of the same visual scale share consistent fontSize without abrupt jumps.
    const harmonizedSizes = calibratedItems.map((item) => {
      const peers = calibratedItems.filter(
        (other) =>
          Math.abs(other.bboxHeightCss - item.bboxHeightCss) /
            Math.max(other.bboxHeightCss, item.bboxHeightCss) <=
          0.15
      );
      if (peers.length < 2) return item.fontSize;

      const clusterMedian = medianNumber(peers.map((p) => p.fontSize));
      const minAllowed = item.bboxHeightCss * 0.75;
      const maxAllowed = item.bboxHeightCss * 1.35;
      // Blend toward cluster median while respecting strict safety bounds
      const blended = item.fontSize * 0.35 + clusterMedian * 0.65;
      return Math.max(
        5.5,
        Math.min(120, Math.round(Math.max(minAllowed, Math.min(maxAllowed, blended)) * 100) / 100)
      );
    });

    // Pass 3: Recompute top alignment and gentle [0.92, 1.08] scaleX with harmonized fontSize
    const finalItems = calibratedItems.map((item, idx) => {
      const fontSize = harmonizedSizes[idx];
      const topAdjustPt = measureTopAdjust(
        ctx,
        item.seg.text,
        fontSize,
        item.fontWeight,
        item.cssFontFamily
      );
      const scaleX = calibrateOcrScaleX(
        ctx,
        item.seg.text,
        item.width,
        fontSize,
        item.fontWeight,
        item.cssFontFamily
      );
      return {
        ...item,
        fontSize,
        y: Math.max(0, item.tightTopCss + topAdjustPt),
        scaleX,
      };
    });

    return finalItems.map((item, idx) => {
      const textAlign = detectOcrTextAlign(item, finalItems, pageWidthPt);
      const bold = item.fontWeight >= 600;

      return {
        id: `ocr-p${pageNumber}-b${idx}-${Math.random().toString(36).slice(2, 7)}`,
        pageNumber,
        text: item.seg.text,
        originalText: item.seg.text,
        x: item.x,
        y: item.y,
        width: item.width,
        height: item.height,
        originalX: item.x,
        originalY: item.origY,
        originalWidth: item.width,
        originalHeight: item.height,
        fontSize: item.fontSize,
        originalFontSize: item.fontSize,
        fontFamily: item.fontFamily,
        originalFontFamily: item.fontFamily,
        cssFontFamily: item.cssFontFamily,
        scaleX: item.scaleX,
        fontWeight: item.fontWeight,
        originalFontWeight: item.fontWeight,
        bold,
        originalBold: bold,
        italic: false,
        originalItalic: false,
        textAlign,
        color: item.fgColor,
        originalColor: item.fgColor,
        bgColor: item.bgColor,
        originalBgColor: item.bgColor,
        isNew: false,
        isEdited: false,
        isDeleted: false,
      };
    });
  } finally {
    await worker.terminate().catch(() => {});
  }
}
