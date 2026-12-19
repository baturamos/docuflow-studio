/**
 * Smart canvas pixel sampling utilities for:
 * 1) Automatic background color masking behind edited PDF text
 * 2) Automatic foreground text color inference from rendered PDF ink
 */

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (v: number) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function hexToRgb(hex: string): [number, number, number] {
  const cleaned = hex.replace('#', '');
  const num = parseInt(cleaned.length === 3
    ? cleaned.split('').map((c) => c + c).join('')
    : cleaned, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function colorDistance(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number
): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

/**
 * Samples the dominant background color around the perimeter of a text block
 * on the rendered PDF canvas. Using quantized RGB buckets on the outer border
 * avoids picking up text ink pixels and cleanly captures colored banners,
 * table header shading, tinted callouts, or white paper.
 */
export function sampleBackgroundColor(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number
): string {
  const canvasW = ctx.canvas.width;
  const canvasH = ctx.canvas.height;

  const pad = 3;
  const rx = clamp(Math.floor(x - pad), 0, canvasW - 1);
  const ry = clamp(Math.floor(y - pad), 0, canvasH - 1);
  const rw = clamp(Math.ceil(width + pad * 2), 1, canvasW - rx);
  const rh = clamp(Math.ceil(height + pad * 2), 1, canvasH - ry);

  let imageData: ImageData;
  try {
    imageData = ctx.getImageData(rx, ry, rw, rh);
  } catch {
    return '#ffffff';
  }

  const data = imageData.data;
  const buckets = new Map<string, { count: number; rSum: number; gSum: number; bSum: number }>();

  const recordPixel = (px: number, py: number) => {
    const idx = (py * rw + px) * 4;
    const a = data[idx + 3];
    if (a < 30) return;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    // Quantize to 8-step buckets to group anti-aliased near-identical background pixels
    const key = `${r >> 3},${g >> 3},${b >> 3}`;
    const existing = buckets.get(key);
    if (existing) {
      existing.count += 1;
      existing.rSum += r;
      existing.gSum += g;
      existing.bSum += b;
    } else {
      buckets.set(key, { count: 1, rSum: r, gSum: g, bSum: b });
    }
  };

  // Sample top & bottom perimeter rows (2px thick)
  const borderDepth = Math.min(2, Math.floor(rh / 2));
  for (let py = 0; py < borderDepth; py++) {
    for (let px = 0; px < rw; px += 2) {
      recordPixel(px, py);
      recordPixel(px, rh - 1 - py);
    }
  }

  // Sample left & right perimeter columns (2px thick)
  const sideDepth = Math.min(2, Math.floor(rw / 2));
  for (let py = 0; py < rh; py += 2) {
    for (let px = 0; px < sideDepth; px++) {
      recordPixel(px, py);
      recordPixel(rw - 1 - px, py);
    }
  }

  if (buckets.size === 0) return '#ffffff';

  let best = { count: -1, rSum: 255, gSum: 255, bSum: 255 };
  for (const bucket of buckets.values()) {
    if (bucket.count > best.count) {
      best = bucket;
    }
  }

  return rgbToHex(best.rSum / best.count, best.gSum / best.count, best.bSum / best.count);
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Estimates the foreground ink color of text inside the bounding box using the
 * per-channel MEDIAN of the core darkest (or lightest on dark backgrounds) ink pixels.
 * Preserves dark navy / charcoal / colored inks without snapping to pure black or pale gray.
 */
export function sampleForegroundColor(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  bgHex: string
): string {
  const canvasW = ctx.canvas.width;
  const canvasH = ctx.canvas.height;
  const [bgR, bgG, bgB] = hexToRgb(bgHex);
  const bgLum = 0.299 * bgR + 0.587 * bgG + 0.114 * bgB;
  const isDarkBg = bgLum < 128;

  const rx = clamp(Math.floor(x), 0, canvasW - 1);
  const ry = clamp(Math.floor(y), 0, canvasH - 1);
  const rw = clamp(Math.ceil(width), 1, canvasW - rx);
  const rh = clamp(Math.ceil(height), 1, canvasH - ry);

  let imageData: ImageData;
  try {
    imageData = ctx.getImageData(rx, ry, rw, rh);
  } catch {
    return isDarkBg ? '#ffffff' : '#1e293b';
  }

  const data = imageData.data;
  const candidates: Array<{ r: number; g: number; b: number; lum: number; dist: number }> = [];

  const stepX = Math.max(1, Math.floor(rw / 80));
  const stepY = Math.max(1, Math.floor(rh / 32));

  for (let py = 0; py < rh; py += stepY) {
    for (let px = 0; px < rw; px += stepX) {
      const idx = (py * rw + px) * 4;
      const a = data[idx + 3];
      if (a < 80) continue;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const dist = colorDistance(r, g, b, bgR, bgG, bgB);
      if (dist > 36) {
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        candidates.push({ r, g, b, lum, dist });
      }
    }
  }

  if (candidates.length === 0) {
    return isDarkBg ? '#ffffff' : '#1e293b';
  }

  // On light paper: isolate the darkest core ink pixels (lowest luminance)
  // On dark banners: isolate the lightest / strongest contrasting ink pixels
  if (isDarkBg) {
    candidates.sort((a, b) => b.lum - a.lum);
  } else {
    candidates.sort((a, b) => a.lum - b.lum);
  }

  // Take the darkest (or lightest on dark bg) 10% core ink cluster so thin-stroke fonts
  // like Courier New aren't washed out into pale gray by anti-aliasing halos
  const coreCount = Math.max(2, Math.floor(candidates.length * 0.1));
  const core = candidates.slice(0, Math.min(coreCount, candidates.length));

  let medR = median(core.map((c) => c.r));
  let medG = median(core.map((c) => c.g));
  let medB = median(core.map((c) => c.b));

  // If sampled ink on light paper is achromatic dark gray (R,G,B < 90 and channels close),
  // deepen cleanly toward crisp black/anthracite so thin strokes don't render faded
  if (!isDarkBg && medR < 90 && medG < 90 && medB < 90) {
    const spread = Math.max(medR, medG, medB) - Math.min(medR, medG, medB);
    if (spread <= 20) {
      const avg = (medR + medG + medB) / 3;
      const deepened = avg < 55 ? Math.round(avg * 0.25) : Math.round(avg * 0.4);
      medR = deepened;
      medG = deepened;
      medB = deepened;
    }
  }

  return rgbToHex(medR, medG, medB);
}

function isGenuineInkPixel(
  r: number,
  g: number,
  b: number,
  bgR: number,
  bgG: number,
  bgB: number,
  fgR: number,
  fgG: number,
  fgB: number,
  fgToBgDist: number
): boolean {
  const bgDist = colorDistance(r, g, b, bgR, bgG, bgB);
  const fgDist = colorDistance(r, g, b, fgR, fgG, fgB);
  const minContrast = Math.max(42, fgToBgDist * 0.42);
  const maxFgSpread = Math.max(80, fgToBgDist * 0.58);
  return bgDist >= minContrast && fgDist <= maxFgSpread;
}

/**
 * Measures the exact tight vertical and horizontal ink bounds inside an OCR bbox
 * with ZERO padding outside the box, counting ONLY pixels matching the foreground text color
 * (ignoring light gray separator lines or background borders).
 */
export function measureTightInkBounds(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  bgHex: string,
  fgHex: string
): {
  topPx: number;
  heightPx: number;
  tightWidthPx: number;
  inkDensity: number;
} {
  const canvasW = ctx.canvas.width;
  const canvasH = ctx.canvas.height;
  const [bgR, bgG, bgB] = hexToRgb(bgHex);
  const [fgR, fgG, fgB] = hexToRgb(fgHex);
  const fgToBgDist = colorDistance(fgR, fgG, fgB, bgR, bgG, bgB);

  const rx = clamp(Math.floor(x), 0, canvasW - 1);
  const ry = clamp(Math.floor(y), 0, canvasH - 1);
  const rw = clamp(Math.ceil(width), 1, canvasW - rx);
  const rh = clamp(Math.ceil(height), 1, canvasH - ry);

  let imageData: ImageData;
  try {
    imageData = ctx.getImageData(rx, ry, rw, rh);
  } catch {
    return { topPx: y, heightPx: height, tightWidthPx: width, inkDensity: 0.25 };
  }

  const data = imageData.data;
  const inkMask = new Uint8Array(rw * rh);

  let minX = rw;
  let maxX = -1;
  let minY = rh;
  let maxY = -1;

  for (let py = 0; py < rh; py++) {
    let rowInkCount = 0;
    const rowOffset = py * rw;
    for (let px = 0; px < rw; px++) {
      const idx = (rowOffset + px) * 4;
      if (data[idx + 3] < 80) continue;
      if (
        isGenuineInkPixel(
          data[idx],
          data[idx + 1],
          data[idx + 2],
          bgR,
          bgG,
          bgB,
          fgR,
          fgG,
          fgB,
          fgToBgDist
        )
      ) {
        inkMask[rowOffset + px] = 1;
        rowInkCount += 1;
      }
    }

    // Skip solid horizontal separator / border rules spanning nearly the full box width
    if (rw >= 24 && rowInkCount > rw * 0.92) {
      for (let px = 0; px < rw; px++) {
        inkMask[rowOffset + px] = 0;
      }
      continue;
    }

    if (rowInkCount > 0) {
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
      for (let px = 0; px < rw; px++) {
        if (inkMask[rowOffset + px]) {
          if (px < minX) minX = px;
          if (px > maxX) maxX = px;
        }
      }
    }
  }

  if (maxY < minY || maxX < minX) {
    return { topPx: y, heightPx: height, tightWidthPx: width, inkDensity: 0.22 };
  }

  const tightW = maxX - minX + 1;
  const tightH = maxY - minY + 1;
  let tightInkPixels = 0;

  for (let py = minY; py <= maxY; py++) {
    const rowOffset = py * rw;
    for (let px = minX; px <= maxX; px++) {
      if (inkMask[rowOffset + px]) {
        tightInkPixels += 1;
      }
    }
  }

  const tightArea = Math.max(1, tightW * tightH);
  return {
    topPx: ry + minY,
    heightPx: Math.max(4, tightH),
    tightWidthPx: Math.max(4, tightW),
    inkDensity: tightInkPixels / tightArea,
  };
}

/**
 * Estimates OCR font weight (400 / 500 / 600 / 700) strictly from ink pixel density
 * inside the tight ink sub-region (`minX..maxX`, `minY..maxY`), calibrated for crisp
 * mobile app screenshots and documents.
 */
export function estimateFontWeightFromCanvas(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  bgHex: string,
  fgHex?: string
): number {
  const resolvedFg = fgHex ?? sampleForegroundColor(ctx, x, y, width, height, bgHex);
  const { inkDensity } = measureTightInkBounds(ctx, x, y, width, height, bgHex, resolvedFg);

  if (inkDensity >= 0.34) return 700;
  if (inkDensity >= 0.25) return 600;
  if (inkDensity >= 0.19) return 500;
  return 400;
}
