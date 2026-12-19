import * as pdfjsLib from 'pdfjs-dist';
import type { TextItem } from 'pdfjs-dist/types/src/display/api';
import { jsPDF } from 'jspdf';
import type { Language, LoadedPdfDocument, PdfPageMeta, PdfTextBlock } from '../types';
import { sampleBackgroundColor, sampleForegroundColor } from './canvasSampling';
import {
  buildBlockFontFamily,
  containsCJK,
  ensureGoogleFontLoaded,
  inferFontStyle,
} from './fonts';
import { runOcrOnCanvas } from './ocrEngine';

// Configure PDF.js worker locally from public/pdfjs/
pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs';

export const RENDER_SCALE = 2.5;

interface RawSpan {
  str: string;
  x: number;
  y: number;
  baselineY: number;
  width: number;
  height: number;
  fontSize: number;
  fontName: string;
  embeddedFontName?: string;
  embeddedLoadedName?: string;
  styleFontFamily?: string;
  exactColor?: string;
}

interface OperatorTextColorSample {
  x: number;
  baselineY: number;
  color: string;
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function toHexColor(r: number, g: number, b: number): string {
  const h = (v: number) => clampByte(v).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}

function parseRgbArgsToHex(args: unknown): string | null {
  if (!args) return null;

  // PDF.js v4 passes Uint8ClampedArray(3) [r, g, b] directly in 0..255 byte range
  if (args instanceof Uint8ClampedArray && args.length >= 3) {
    return toHexColor(args[0], args[1], args[2]);
  }

  const list = args as ArrayLike<unknown>;
  if (!list.length) return null;

  if (typeof list[0] === 'string' && list[0].startsWith('#')) {
    const raw = list[0].trim();
    if (/^#[0-9a-fA-F]{6}$/.test(raw)) return raw.toLowerCase();
    if (/^#[0-9a-fA-F]{3}$/.test(raw)) {
      return `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}`.toLowerCase();
    }
  }

  if (list[0] instanceof Uint8ClampedArray && list[0].length >= 3) {
    return toHexColor(list[0][0], list[0][1], list[0][2]);
  }

  let r: number;
  let g: number;
  let b: number;

  if (
    list[0] &&
    typeof list[0] === 'object' &&
    'length' in (list[0] as ArrayLike<number>) &&
    (list[0] as ArrayLike<number>).length >= 3
  ) {
    const arr = list[0] as ArrayLike<number>;
    r = Number(arr[0]);
    g = Number(arr[1]);
    b = Number(arr[2]);
  } else if (list.length >= 3) {
    r = Number(list[0]);
    g = Number(list[1]);
    b = Number(list[2]);
  } else {
    return null;
  }

  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return null;

  if (r <= 1 && g <= 1 && b <= 1 && !(r === 0 && g === 0 && b === 0)) {
    r *= 255;
    g *= 255;
    b *= 255;
  }

  return toHexColor(r, g, b);
}

function parseGrayArgsToHex(args: unknown[]): string | null {
  if (!args || args.length === 0) return null;
  let gray = Number(args[0]);
  if (Number.isNaN(gray)) return null;
  if (gray <= 1) gray *= 255;
  return toHexColor(gray, gray, gray);
}

function parseCmykArgsToHex(args: unknown[]): string | null {
  if (!args || args.length < 4) return null;
  const c = Number(args[0]);
  const m = Number(args[1]);
  const y = Number(args[2]);
  const k = Number(args[3]);
  if ([c, m, y, k].some((v) => Number.isNaN(v))) return null;
  const r = 255 * (1 - c) * (1 - k);
  const g = 255 * (1 - m) * (1 - k);
  const b = 255 * (1 - y) * (1 - k);
  return toHexColor(r, g, b);
}

/**
 * Walks PDF.js operator list (`page.getOperatorList()`) tracking graphics state stack
 * (save/restore/transform), text matrices, and fill color commands (RGB/Gray/CMYK)
 * to extract the exact PDF fill color of each text draw call in viewport coordinates.
 */
async function extractOperatorTextColors(
  page: pdfjsLib.PDFPageProxy,
  baseViewport: pdfjsLib.PageViewport
): Promise<OperatorTextColorSample[]> {
  const samples: OperatorTextColorSample[] = [];
  let opList: Awaited<ReturnType<pdfjsLib.PDFPageProxy['getOperatorList']>>;
  try {
    opList = await page.getOperatorList();
  } catch {
    return samples;
  }

  const OPS = pdfjsLib.OPS;
  let fillColor = '#000000';
  let ctm: number[] = [1, 0, 0, 1, 0, 0];
  let tm: number[] = [1, 0, 0, 1, 0, 0];
  let tlm: number[] = [1, 0, 0, 1, 0, 0];
  let leading = 0;

  const stateStack: Array<{ fillColor: string; ctm: number[] }> = [];

  for (let i = 0; i < opList.fnArray.length; i++) {
    const fn = opList.fnArray[i];
    const args = opList.argsArray[i] as unknown[];

    switch (fn) {
      case OPS.save:
        stateStack.push({ fillColor, ctm: [...ctm] });
        break;
      case OPS.restore: {
        const popped = stateStack.pop();
        if (popped) {
          fillColor = popped.fillColor;
          ctm = popped.ctm;
        }
        break;
      }
      case OPS.transform:
        if (Array.isArray(args) && args.length === 6) {
          ctm = pdfjsLib.Util.transform(ctm, args as number[]);
        }
        break;
      case OPS.setFillRGBColor: {
        const hex = parseRgbArgsToHex(args);
        if (hex) fillColor = hex;
        break;
      }
      case OPS.setFillGray: {
        const hex = parseGrayArgsToHex(args);
        if (hex) fillColor = hex;
        break;
      }
      case OPS.setFillCMYKColor: {
        const hex = parseCmykArgsToHex(args);
        if (hex) fillColor = hex;
        break;
      }
      case OPS.setFillColor:
      case OPS.setFillColorN: {
        if (Array.isArray(args)) {
          const hex =
            args.length === 1
              ? parseGrayArgsToHex(args)
              : args.length === 3
                ? parseRgbArgsToHex(args)
                : args.length >= 4
                  ? parseCmykArgsToHex(args)
                  : null;
          if (hex) fillColor = hex;
        }
        break;
      }
      case OPS.beginText:
        tm = [1, 0, 0, 1, 0, 0];
        tlm = [1, 0, 0, 1, 0, 0];
        break;
      case OPS.setTextMatrix:
        if (Array.isArray(args) && args.length === 6) {
          tm = [...(args as number[])];
          tlm = [...(args as number[])];
        }
        break;
      case OPS.moveText:
        if (Array.isArray(args) && args.length >= 2) {
          tlm = pdfjsLib.Util.transform(tlm, [1, 0, 0, 1, Number(args[0]) || 0, Number(args[1]) || 0]);
          tm = [...tlm];
        }
        break;
      case OPS.setLeading:
        if (Array.isArray(args) && args.length >= 1) {
          leading = -(Number(args[0]) || 0);
        }
        break;
      case OPS.setLeadingMoveText:
        if (Array.isArray(args) && args.length >= 2) {
          const tx = Number(args[0]) || 0;
          const ty = Number(args[1]) || 0;
          leading = ty;
          tlm = pdfjsLib.Util.transform(tlm, [1, 0, 0, 1, tx, ty]);
          tm = [...tlm];
        }
        break;
      case OPS.nextLine:
        tlm = pdfjsLib.Util.transform(tlm, [1, 0, 0, 1, 0, leading]);
        tm = [...tlm];
        break;
      case OPS.showText:
      case OPS.showSpacedText:
      case OPS.nextLineShowText:
      case OPS.nextLineSetSpacingShowText: {
        if (fn === OPS.nextLineShowText || fn === OPS.nextLineSetSpacingShowText) {
          tlm = pdfjsLib.Util.transform(tlm, [1, 0, 0, 1, 0, leading]);
          tm = [...tlm];
        }
        const combined = pdfjsLib.Util.transform(ctm, tm);
        const viewTx = pdfjsLib.Util.transform(baseViewport.transform, combined);
        samples.push({
          x: viewTx[4],
          baselineY: viewTx[5],
          color: fillColor,
        });
        break;
      }
      default:
        break;
    }
  }

  return samples;
}

function matchOperatorColor(
  x: number,
  baselineY: number,
  fontSize: number,
  samples: OperatorTextColorSample[]
): string | undefined {
  if (samples.length === 0) return undefined;
  const maxDy = Math.max(fontSize * 0.65, 6);
  const maxDx = Math.max(fontSize * 1.8, 18);

  let bestColor: string | undefined;
  let bestDist = Infinity;

  for (const s of samples) {
    const dy = Math.abs(s.baselineY - baselineY);
    if (dy > maxDy) continue;
    const dx = Math.abs(s.x - x);
    if (dx > maxDx) continue;
    const dist = dy * 2.5 + dx;
    if (dist < bestDist) {
      bestDist = dist;
      bestColor = s.color;
    }
  }

  return bestColor;
}

function resolveEmbeddedFontInfo(
  page: pdfjsLib.PDFPageProxy,
  fontName: string
): { embeddedName: string; loadedName: string } {
  if (!fontName) return { embeddedName: '', loadedName: '' };
  try {
    if (page.commonObjs.has(fontName)) {
      const fontObj = page.commonObjs.get(fontName) as
        | { name?: string; loadedName?: string }
        | undefined;
      if (fontObj) {
        const embeddedName = typeof fontObj.name === 'string' ? fontObj.name.trim() : '';
        const loadedName =
          typeof fontObj.loadedName === 'string' && fontObj.loadedName.trim().length > 0
            ? fontObj.loadedName.trim()
            : fontName;
        return { embeddedName, loadedName };
      }
    }
  } catch {
    // Font object may not be resolved in commonObjs; safely fall back to fontName handle
  }
  return { embeddedName: '', loadedName: fontName };
}

function detectTextAlignment(
  line: RawSpan,
  allLines: RawSpan[],
  pageWidth: number
): 'left' | 'right' {
  const rightEdge = line.x + line.width;
  let leftPeers = 0;
  let rightPeers = 0;

  for (const other of allLines) {
    if (other === line) continue;
    if (Math.abs(other.baselineY - line.baselineY) < Math.min(line.fontSize, other.fontSize) * 0.5) {
      continue;
    }
    const otherRight = other.x + other.width;
    if (Math.abs(other.x - line.x) <= 3.5) {
      leftPeers += 1;
    }
    if (Math.abs(otherRight - rightEdge) <= 3.5 && Math.abs(other.x - line.x) > 2.5) {
      rightPeers += 1;
    }
  }

  if (rightPeers >= 1 && rightPeers >= leftPeers && rightEdge > pageWidth * 0.45) {
    return 'right';
  }

  if (line.x > pageWidth * 0.6 && leftPeers === 0 && rightEdge > pageWidth * 0.72) {
    return 'right';
  }

  return 'left';
}

function shouldInsertSpaceBetween(prevText: string, nextText: string, gap: number, fontSize: number): boolean {
  if (!prevText || !nextText) return false;
  if (/\s$/.test(prevText) || /^\s/.test(nextText)) return false;

  const lastChar = prevText[prevText.length - 1];
  const firstChar = nextText[0];
  const bothCjk = containsCJK(lastChar) && containsCJK(firstChar);

  if (bothCjk) {
    return gap > fontSize * 0.55;
  }

  return gap > fontSize * 0.16;
}

function mergeSpansIntoLines(spans: RawSpan[]): RawSpan[] {
  if (spans.length === 0) return [];

  const sorted = [...spans].sort((a, b) => {
    const yTol = Math.min(a.fontSize, b.fontSize) * 0.38;
    if (Math.abs(a.baselineY - b.baselineY) <= yTol) {
      return a.x - b.x;
    }
    return a.baselineY - b.baselineY;
  });

  const lines: RawSpan[][] = [];
  for (const span of sorted) {
    let placed = false;
    for (let i = lines.length - 1; i >= Math.max(0, lines.length - 4); i--) {
      const line = lines[i];
      const ref = line[0];
      const yTol = Math.max(ref.fontSize, span.fontSize) * 0.42;
      if (Math.abs(ref.baselineY - span.baselineY) <= yTol) {
        line.push(span);
        placed = true;
        break;
      }
    }
    if (!placed) {
      lines.push([span]);
    }
  }

  const merged: RawSpan[] = [];

  for (const line of lines) {
    line.sort((a, b) => a.x - b.x);
    let current: RawSpan | null = null;

    for (const span of line) {
      if (!current) {
        current = { ...span };
        continue;
      }

      const currentRight = current.x + current.width;
      const gap = span.x - currentRight;
      const maxFont = Math.max(current.fontSize, span.fontSize);
      const fontRatioDiff = Math.abs(current.fontSize - span.fontSize) / maxFont;
      const sameColor =
        !current.exactColor || !span.exactColor || current.exactColor === span.exactColor;

      const canMerge =
        sameColor &&
        fontRatioDiff <= 0.25 &&
        gap >= -maxFont * 0.65 &&
        gap <= maxFont * 1.45;

      if (canMerge) {
        const prev: RawSpan = current;
        const space: string = shouldInsertSpaceBetween(prev.str, span.str, gap, maxFont) ? ' ' : '';
        const nextRight = Math.max(currentRight, span.x + span.width);
        const nextTop = Math.min(prev.y, span.y);
        const nextBottom = Math.max(prev.y + prev.height, span.y + span.height);
        current = {
          ...prev,
          str: `${prev.str}${space}${span.str}`,
          y: nextTop,
          width: Math.max(4, nextRight - prev.x),
          height: Math.max(prev.height, nextBottom - nextTop),
          fontSize: Math.max(prev.fontSize, span.fontSize),
          exactColor: prev.exactColor || span.exactColor,
        };
      } else {
        merged.push(current);
        current = { ...span };
      }
    }

    if (current) {
      merged.push(current);
    }
  }

  return merged;
}

/**
 * Calibrates horizontal glyph scaling (`scaleX`) by comparing PDF's reported text width
 * against browser Canvas `measureText` width so edited text matches original glyph density.
 */
function calibrateScaleX(
  ctx: CanvasRenderingContext2D,
  text: string,
  targetPdfWidth: number,
  fontSize: number,
  fontWeight: number,
  italic: boolean,
  cssFontFamily: string
): number {
  if (!text || text.trim().length < 2 || targetPdfWidth <= 2) return 1;
  ctx.save();
  ctx.font = `${italic ? 'italic ' : ''}${fontWeight} ${fontSize}px ${cssFontFamily}`;
  const measured = ctx.measureText(text).width;
  ctx.restore();

  if (!measured || measured <= 0) return 1;
  const ratio = targetPdfWidth / measured;

  // Ignore negligible differences (<1.5%) or extreme outliers (e.g. broken width metadata)
  if (Math.abs(1 - ratio) <= 0.015 || ratio < 0.78 || ratio > 1.24) {
    return 1;
  }

  // Clamp gently so glyphs stay crisp without visible distortion
  return Math.round(Math.max(0.88, Math.min(1.14, ratio)) * 1000) / 1000;
}

export interface ParsedPdfResult {
  document: LoadedPdfDocument;
  blocks: PdfTextBlock[];
  /** True when OCR was automatically executed (scanned PDF or direct image upload) */
  usedOcr: boolean;
  /** Call when replacing the PDF or unmounting so embedded document.fonts stay active during editing & export */
  destroy: () => Promise<void>;
}

export interface ParsePdfOptions {
  lang?: Language;
  onOcrProgress?: (percent: number) => void;
}

export async function parseAndRenderPdf(
  arrayBuffer: ArrayBuffer,
  fileName: string,
  options: ParsePdfOptions = {}
): Promise<ParsedPdfResult> {
  const { lang = 'tr', onOcrProgress } = options;
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(arrayBuffer),
    cMapUrl: '/pdfjs/cmaps/',
    cMapPacked: true,
    standardFontDataUrl: '/pdfjs/standard_fonts/',
    useSystemFonts: true,
  });

  const pdfDoc = await loadingTask.promise;
  const pages: PdfPageMeta[] = [];
  const allBlocks: PdfTextBlock[] = [];
  let usedOcr = false;

  for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
    const page = await pdfDoc.getPage(pageNum);
    const baseViewport = page.getViewport({ scale: 1 });
    const renderViewport = page.getViewport({ scale: RENDER_SCALE });

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(renderViewport.width);
    canvas.height = Math.round(renderViewport.height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('Could not initialize 2D canvas context');
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({
      canvasContext: ctx,
      viewport: renderViewport,
    }).promise;

    const imageDataUrl = canvas.toDataURL('image/png');

    pages.push({
      pageNumber: pageNum,
      width: baseViewport.width,
      height: baseViewport.height,
      imageDataUrl,
      renderScale: RENDER_SCALE,
    });

    // Extract exact PDF fill colors from operator list alongside text content
    const [textContent, operatorColorSamples] = await Promise.all([
      page.getTextContent(),
      extractOperatorTextColors(page, baseViewport),
    ]);

    const rawSpans: RawSpan[] = [];

    for (const rawItem of textContent.items) {
      if (!('str' in rawItem)) continue;
      const item = rawItem as TextItem;
      if (!item.str || item.str.trim().length === 0) continue;

      const tx = pdfjsLib.Util.transform(baseViewport.transform, item.transform);
      const rawFontSize = Math.hypot(tx[2], tx[3]) || Math.hypot(tx[0], tx[1]) || item.height || 12;
      const fontSize = Math.max(5, Math.round(rawFontSize * 100) / 100);
      const x = tx[4];
      const baselineY = tx[5];
      const topY = baselineY - fontSize * 0.84;
      const estimatedWidth =
        item.width && item.width > 0
          ? item.width
          : fontSize * (containsCJK(item.str) ? 1.0 : 0.56) * item.str.length;
      const height = Math.max(fontSize * 1.12, item.height || fontSize);

      const styleEntry = textContent.styles?.[item.fontName];
      const { embeddedName, loadedName } = resolveEmbeddedFontInfo(page, item.fontName || '');
      const exactColor = matchOperatorColor(x, baselineY, fontSize, operatorColorSamples);

      rawSpans.push({
        str: item.str,
        x,
        y: topY,
        baselineY,
        width: Math.max(4, estimatedWidth),
        height,
        fontSize,
        fontName: item.fontName || '',
        embeddedFontName: embeddedName,
        embeddedLoadedName: loadedName,
        styleFontFamily: styleEntry?.fontFamily,
        exactColor,
      });
    }

    if (rawSpans.length === 0) {
      // Scanned / image-only PDF page detected -> automatically run client-side OCR
      usedOcr = true;
      const ocrBlocks = await runOcrOnCanvas(
        canvas,
        pageNum,
        RENDER_SCALE,
        baseViewport.width,
        lang,
        (pct) => {
          const overall = Math.round(((pageNum - 1) * 100 + pct) / pdfDoc.numPages);
          onOcrProgress?.(overall);
        }
      );
      allBlocks.push(...ocrBlocks);
      continue;
    }

    const mergedLines = mergeSpansIntoLines(rawSpans);

    // Pre-infer font styles and dynamically load any matched Google Fonts before width calibration
    const inferredList = mergedLines.map((line) =>
      inferFontStyle(line.fontName, line.embeddedFontName, line.styleFontFamily, line.str)
    );

    const fontLoadTasks: Promise<void>[] = [];
    const seenFontLoads = new Set<string>();
    for (const inf of inferredList) {
      if (inf.googleFontFamily) {
        const key = `${inf.googleFontFamily}|${inf.fontWeight}|${inf.italic}`;
        if (!seenFontLoads.has(key)) {
          seenFontLoads.add(key);
          fontLoadTasks.push(ensureGoogleFontLoaded(inf.googleFontFamily, inf.fontWeight, inf.italic));
        }
      }
    }
    if (fontLoadTasks.length > 0) {
      await Promise.all(fontLoadTasks);
    }

    mergedLines.forEach((line, idx) => {
      const scaledX = line.x * RENDER_SCALE;
      const scaledY = line.y * RENDER_SCALE;
      const scaledW = line.width * RENDER_SCALE;
      const scaledH = line.height * RENDER_SCALE;

      const bgColor = sampleBackgroundColor(ctx, scaledX, scaledY, scaledW, scaledH);
      // Always prefer exact PDF operator-list fill color; fall back to 10% core pixel sampling only when missing
      const fgColor =
        line.exactColor ?? sampleForegroundColor(ctx, scaledX, scaledY, scaledW, scaledH, bgColor);

      const inferred = inferredList[idx];
      // Single consistent font stack (NO PDF subset loadedName prefix so edited & original chars never mix)
      const cssFontFamily = buildBlockFontFamily(inferred.fontFamily, inferred.matchedCssFamily);
      // Disable scaleX calibration for Monospace fonts so fixed-width columns stay 100% uniform
      const scaleX =
        inferred.fontFamily === 'Courier New'
          ? 1
          : calibrateScaleX(
              ctx,
              line.str,
              line.width,
              line.fontSize,
              inferred.fontWeight,
              inferred.italic,
              cssFontFamily
            );
      const textAlign = detectTextAlignment(line, mergedLines, baseViewport.width);

      allBlocks.push({
        id: `p${pageNum}-b${idx}-${Math.random().toString(36).slice(2, 7)}`,
        pageNumber: pageNum,
        text: line.str,
        originalText: line.str,
        x: line.x,
        y: line.y,
        baselineY: line.baselineY,
        width: line.width,
        height: line.height,
        originalX: line.x,
        originalY: line.y,
        originalWidth: line.width,
        originalHeight: line.height,
        fontSize: line.fontSize,
        originalFontSize: line.fontSize,
        fontFamily: inferred.fontFamily,
        originalFontFamily: inferred.fontFamily,
        cssFontFamily,
        scaleX,
        fontWeight: inferred.fontWeight,
        originalFontWeight: inferred.fontWeight,
        bold: inferred.bold,
        originalBold: inferred.bold,
        italic: inferred.italic,
        originalItalic: inferred.italic,
        textAlign,
        color: fgColor,
        originalColor: fgColor,
        bgColor,
        originalBgColor: bgColor,
        isNew: false,
        isEdited: false,
        isDeleted: false,
      });
    });
  }

  return {
    document: {
      fileName,
      pageCount: pages.length,
      pages,
    },
    blocks: allBlocks,
    usedOcr,
    destroy: async () => {
      try {
        await pdfDoc.destroy();
      } catch {
        // ignore cleanup errors
      }
    },
  };
}

/**
 * Loads a direct image file (JPG / PNG / WebP), renders it onto a crisp 2.5x A4-proportioned
 * page canvas, and runs automatic client-side OCR (`tesseract.js`) so the image can be
 * edited inline and exported as a high-resolution PDF just like a native PDF page.
 */
export async function parseImageAsPdfDocument(
  file: File,
  lang: Language,
  onOcrProgress?: (percent: number) => void
): Promise<ParsedPdfResult> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(objectUrl);
    const naturalW = img.naturalWidth || img.width || 1200;
    const naturalH = img.naturalHeight || img.height || 1600;
    const isLandscape = naturalW > naturalH;

    // Normalize logical page dimensions to standard PDF points (72 DPI A4 width)
    const pageWidth = isLandscape ? 841.89 : 595.28;
    const pageHeight = Math.max(120, Math.round((naturalH / naturalW) * pageWidth * 100) / 100);

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(pageWidth * RENDER_SCALE);
    canvas.height = Math.round(pageHeight * RENDER_SCALE);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('Could not initialize 2D canvas context for image');
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const imageDataUrl = canvas.toDataURL('image/png');
    const ocrBlocks = await runOcrOnCanvas(
      canvas,
      1,
      RENDER_SCALE,
      pageWidth,
      lang,
      onOcrProgress
    );

    return {
      document: {
        fileName: file.name.replace(/\.(jpe?g|png|webp)$/i, '.pdf'),
        pageCount: 1,
        pages: [
          {
            pageNumber: 1,
            width: pageWidth,
            height: pageHeight,
            imageDataUrl,
            renderScale: RENDER_SCALE,
          },
        ],
      },
      blocks: ocrBlocks,
      usedOcr: true,
      destroy: async () => {},
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Shared 2.5x Canvas 2D renderer used by BOTH the live overlay Canvas (eliminating ClearType mismatch
 * after blur) AND `exportEditedPdf` so screen display and exported PDF match pixel-for-pixel.
 */
export function drawEditedBlocksOnCanvas(
  ctx: CanvasRenderingContext2D,
  pageBlocks: PdfTextBlock[],
  scale: number,
  activeEditingBlockId?: string | null
): void {
  // 1. Silently mask original PDF bounding boxes for modified or deleted blocks
  for (const block of pageBlocks) {
    if (!block.isNew && (block.isEdited || block.isDeleted)) {
      const padX = 1.8;
      const padY = 1.6;
      ctx.fillStyle = block.bgColor === 'transparent' ? '#ffffff' : block.bgColor;
      ctx.fillRect(
        (block.originalX - padX) * scale,
        (block.originalY - padY) * scale,
        (block.originalWidth + padX * 2) * scale,
        (block.originalHeight + padY * 2) * scale
      );
    }
  }

  // 2. Render committed edited / newly added text directly on Canvas with exact font & scaleX
  for (const block of pageBlocks) {
    if (block.isDeleted) continue;
    if (!block.isEdited && !block.isNew) continue;
    if (block.text.length === 0) continue;
    // While actively focused in contentEditable, let the live HTML caret handle display
    if (activeEditingBlockId && block.id === activeEditingBlockId) continue;

    const lines = block.text.split('\n');
    const fontPx = block.fontSize * scale;
    const lineHeightPx = fontPx;
    const weight = block.fontWeight || (block.bold ? 700 : 400);
    const fontFamilyStack = block.cssFontFamily || buildBlockFontFamily(block.fontFamily);
    const scaleX = block.fontFamily === 'Courier New' ? 1 : block.scaleX || 1;
    const useAlphabeticBaseline = typeof block.baselineY === 'number';
    const drawY = useAlphabeticBaseline ? (block.baselineY as number) * scale : block.y * scale;

    ctx.save();
    ctx.font = `${block.italic ? 'italic ' : ''}${weight} ${fontPx}px ${fontFamilyStack}`;
    ctx.textBaseline = useAlphabeticBaseline ? 'alphabetic' : 'top';
    ctx.fillStyle = block.color;

    if (block.textAlign === 'right') {
      ctx.textAlign = 'right';
      const anchorRightX = (block.originalX + block.originalWidth) * scale;
      ctx.translate(anchorRightX, drawY);
      if (scaleX !== 1) ctx.scale(scaleX, 1);
      lines.forEach((lineText, lineIdx) => {
        ctx.fillText(lineText, 0, lineIdx * lineHeightPx);
      });
    } else {
      ctx.textAlign = 'left';
      ctx.translate(block.x * scale, drawY);
      if (scaleX !== 1) ctx.scale(scaleX, 1);
      lines.forEach((lineText, lineIdx) => {
        ctx.fillText(lineText, 0, lineIdx * lineHeightPx);
      });
    }

    ctx.restore();
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

function canvasToThumbDataUrl(sourceCanvas: HTMLCanvasElement, maxWidth = 420): string {
  const scale = sourceCanvas.width > maxWidth ? maxWidth / sourceCanvas.width : 1;
  const targetW = Math.max(1, Math.round(sourceCanvas.width * scale));
  const targetH = Math.max(1, Math.round(sourceCanvas.height * scale));
  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = targetW;
  thumbCanvas.height = targetH;
  const tCtx = thumbCanvas.getContext('2d');
  if (!tCtx) return sourceCanvas.toDataURL('image/jpeg', 0.82);
  tCtx.fillStyle = '#ffffff';
  tCtx.fillRect(0, 0, targetW, targetH);
  tCtx.imageSmoothingEnabled = true;
  tCtx.imageSmoothingQuality = 'high';
  tCtx.drawImage(sourceCanvas, 0, 0, targetW, targetH);
  return thumbCanvas.toDataURL('image/jpeg', 0.84);
}

/**
 * Generates a lightweight JPEG thumbnail data URL from an already-rendered page data URL.
 */
export async function renderDataUrlThumbnail(
  imageDataUrl: string,
  maxWidth = 420
): Promise<string> {
  const img = await loadImage(imageDataUrl);
  const naturalW = img.naturalWidth || img.width || 420;
  const naturalH = img.naturalHeight || img.height || 594;
  const scale = naturalW > maxWidth ? maxWidth / naturalW : 1;
  const targetW = Math.max(1, Math.round(naturalW * scale));
  const targetH = Math.max(1, Math.round(naturalH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return imageDataUrl;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, targetW, targetH);
  return canvas.toDataURL('image/jpeg', 0.84);
}

/**
 * Renders the first page of a PDF file or downscales an image file to a JPEG thumbnail data URL.
 */
export async function renderFileThumbnail(file: File, maxWidth = 420): Promise<string> {
  const lower = file.name.toLowerCase();
  const isPdf = lower.endsWith('.pdf') || file.type === 'application/pdf';

  if (isPdf) {
    const buffer = await file.arrayBuffer();
    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(buffer),
      cMapUrl: '/pdfjs/cmaps/',
      cMapPacked: true,
      standardFontDataUrl: '/pdfjs/standard_fonts/',
      useSystemFonts: true,
    });
    const pdfDoc = await loadingTask.promise;
    try {
      const page = await pdfDoc.getPage(1);
      const baseViewport = page.getViewport({ scale: 1 });
      const thumbScale = Math.max(0.25, Math.min(1.5, maxWidth / Math.max(1, baseViewport.width)));
      const renderViewport = page.getViewport({ scale: thumbScale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(renderViewport.width));
      canvas.height = Math.max(1, Math.round(renderViewport.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Could not initialize 2D canvas context for thumbnail');
      }

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({
        canvasContext: ctx,
        viewport: renderViewport,
      }).promise;

      return canvas.toDataURL('image/jpeg', 0.84);
    } finally {
      try {
        await pdfDoc.destroy();
      } catch {
        // ignore cleanup errors
      }
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    return await renderDataUrlThumbnail(objectUrl, maxWidth);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function composeEditedPdf(
  doc: LoadedPdfDocument,
  blocks: PdfTextBlock[]
): Promise<{ pdf: jsPDF; firstPageThumbnail: string } | null> {
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }

  let pdf: jsPDF | null = null;
  let firstPageThumbnail = '';

  for (let i = 0; i < doc.pages.length; i++) {
    const page = doc.pages[i];
    const scale = page.renderScale;

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(page.width * scale);
    canvas.height = Math.round(page.height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas context unavailable during PDF export');

    // 1. Draw base high-resolution PDF page
    const baseImg = await loadImage(page.imageDataUrl);
    ctx.drawImage(baseImg, 0, 0, canvas.width, canvas.height);

    // 2. Draw background masks and edited text layers using the shared Canvas renderer
    const pageBlocks = blocks.filter((b) => b.pageNumber === page.pageNumber);
    drawEditedBlocksOnCanvas(ctx, pageBlocks, scale, null);

    if (i === 0) {
      firstPageThumbnail = canvasToThumbDataUrl(canvas, 420);
    }

    const orientation = page.width > page.height ? 'landscape' : 'portrait';
    if (!pdf) {
      pdf = new jsPDF({
        orientation,
        unit: 'pt',
        format: [page.width, page.height],
        compress: true,
      });
    } else {
      pdf.addPage([page.width, page.height], orientation);
    }

    const pageImgData = canvas.toDataURL('image/jpeg', 0.96);
    pdf.addImage(pageImgData, 'JPEG', 0, 0, page.width, page.height, undefined, 'FAST');
  }

  if (!pdf) return null;
  return { pdf, firstPageThumbnail };
}

/**
 * Exports all pages of the edited PDF by compositing original high-DPI page canvases
 * with background mask patches and crisp Unicode (Turkish + CJK) Canvas 2D text layers,
 * then embedding each page at exact PDF point dimensions into jsPDF.
 */
export async function exportEditedPdf(
  doc: LoadedPdfDocument,
  blocks: PdfTextBlock[]
): Promise<void> {
  const result = await composeEditedPdf(doc, blocks);
  if (!result) return;

  const baseName = doc.fileName.replace(/\.pdf$/i, '');
  result.pdf.save(`${baseName}_edited.pdf`);
}

/**
 * Builds an in-memory PDF Blob and first-page thumbnail for saving an edited document as a template.
 */
export async function buildEditedPdfBlob(
  doc: LoadedPdfDocument,
  blocks: PdfTextBlock[]
): Promise<{ blob: Blob; thumbnailDataUrl: string } | null> {
  const result = await composeEditedPdf(doc, blocks);
  if (!result) return null;

  return {
    blob: result.pdf.output('blob'),
    thumbnailDataUrl: result.firstPageThumbnail,
  };
}
