import type { FontId, FontOption, Language } from '../types';

export const FONT_OPTIONS: FontOption[] = [
  {
    id: 'Inter',
    label: 'Inter',
    cssFamily: '"Open Sans", "Segoe UI", "Inter", "Roboto", Arial, "Noto Sans SC", sans-serif',
    category: 'sans',
    badge: 'TR / Latin',
  },
  {
    id: 'Roboto',
    label: 'Roboto',
    cssFamily: '"Roboto", "Open Sans", "Segoe UI", "Inter", Arial, "Noto Sans SC", sans-serif',
    category: 'sans',
    badge: 'TR / Latin',
  },
  {
    id: 'Times New Roman',
    label: 'Times New Roman',
    cssFamily: '"Times New Roman", Georgia, "Noto Serif SC", serif',
    category: 'serif',
    badge: 'TR / Serif',
  },
  {
    id: 'Courier New',
    label: 'Courier New',
    cssFamily: "'Courier New', Courier, monospace",
    category: 'mono',
    badge: 'Mono',
  },
  {
    id: 'Noto Sans SC',
    label: 'Noto Sans SC (思源黑体)',
    cssFamily: '"Noto Sans SC", "PingFang SC", "Microsoft YaHei", "Open Sans", "Segoe UI", "Inter", sans-serif',
    category: 'cjk',
    badge: '简体中文',
  },
  {
    id: 'Noto Serif SC',
    label: 'Noto Serif SC (思源宋体)',
    cssFamily: '"Noto Serif SC", "Songti SC", "SimSun", "Times New Roman", serif',
    category: 'cjk',
    badge: '简体中文',
  },
];

const CJK_REGEX = /[\u3400-\u9FFF\uF900-\uFAFF\u3000-\u303F\uFF00-\uFFEF]/;

export function containsCJK(text: string): boolean {
  return CJK_REGEX.test(text);
}

export function getFontCssFamily(fontId: FontId): string {
  const found = FONT_OPTIONS.find((f) => f.id === fontId);
  return found ? found.cssFamily : FONT_OPTIONS[0].cssFamily;
}

export function getDefaultFontForLanguage(lang: Language): FontId {
  return lang === 'zh' ? 'Noto Sans SC' : 'Inter';
}

interface RealFontMatch {
  primaryCss: string;
  googleFontFamily?: string;
  category: 'sans' | 'serif' | 'mono';
}

interface FontAliasRule {
  match: RegExp;
  primaryCss: string;
  googleFontFamily?: string;
  category: 'sans' | 'serif' | 'mono';
}

const FONT_ALIAS_RULES: FontAliasRule[] = [
  { match: /open[\s_-]?sans/i, primaryCss: '"Open Sans"', googleFontFamily: 'Open Sans', category: 'sans' },
  { match: /roboto[\s_-]?condensed/i, primaryCss: '"Roboto Condensed", "Roboto"', googleFontFamily: 'Roboto Condensed', category: 'sans' },
  { match: /roboto[\s_-]?slab/i, primaryCss: '"Roboto Slab"', googleFontFamily: 'Roboto Slab', category: 'serif' },
  { match: /roboto/i, primaryCss: '"Roboto"', googleFontFamily: 'Roboto', category: 'sans' },
  { match: /montserrat/i, primaryCss: '"Montserrat"', googleFontFamily: 'Montserrat', category: 'sans' },
  { match: /ubuntu/i, primaryCss: '"Ubuntu"', googleFontFamily: 'Ubuntu', category: 'sans' },
  { match: /lato/i, primaryCss: '"Lato"', googleFontFamily: 'Lato', category: 'sans' },
  { match: /poppins/i, primaryCss: '"Poppins"', googleFontFamily: 'Poppins', category: 'sans' },
  { match: /nunito/i, primaryCss: '"Nunito"', googleFontFamily: 'Nunito', category: 'sans' },
  { match: /source[\s_-]?sans/i, primaryCss: '"Source Sans 3", "Open Sans"', googleFontFamily: 'Source Sans 3', category: 'sans' },
  { match: /pt[\s_-]?sans/i, primaryCss: '"PT Sans"', googleFontFamily: 'PT Sans', category: 'sans' },
  { match: /raleway/i, primaryCss: '"Raleway"', googleFontFamily: 'Raleway', category: 'sans' },
  { match: /work[\s_-]?sans/i, primaryCss: '"Work Sans"', googleFontFamily: 'Work Sans', category: 'sans' },
  { match: /dm[\s_-]?sans/i, primaryCss: '"DM Sans"', googleFontFamily: 'DM Sans', category: 'sans' },
  { match: /plus[\s_-]?jakarta/i, primaryCss: '"Plus Jakarta Sans"', googleFontFamily: 'Plus Jakarta Sans', category: 'sans' },
  { match: /fira[\s_-]?sans/i, primaryCss: '"Fira Sans"', googleFontFamily: 'Fira Sans', category: 'sans' },
  { match: /noto[\s_-]?sans(?!.*sc)/i, primaryCss: '"Noto Sans"', googleFontFamily: 'Noto Sans', category: 'sans' },
  { match: /inter/i, primaryCss: '"Inter"', googleFontFamily: 'Inter', category: 'sans' },
  { match: /calibri|carlito/i, primaryCss: '"Calibri", "Carlito", "Open Sans"', googleFontFamily: 'Carlito', category: 'sans' },
  { match: /segoe/i, primaryCss: '"Segoe UI", "Open Sans"', category: 'sans' },
  { match: /arial|helvetica|liberation[\s_-]?sans|nimbus[\s_-]?sans|arimo/i, primaryCss: '"Arial", "Helvetica Neue", "Arimo"', googleFontFamily: 'Arimo', category: 'sans' },
  { match: /tahoma/i, primaryCss: '"Tahoma", "Segoe UI"', category: 'sans' },
  { match: /verdana/i, primaryCss: '"Verdana", "Segoe UI"', category: 'sans' },
  { match: /merriweather/i, primaryCss: '"Merriweather"', googleFontFamily: 'Merriweather', category: 'serif' },
  { match: /playfair/i, primaryCss: '"Playfair Display"', googleFontFamily: 'Playfair Display', category: 'serif' },
  { match: /lora/i, primaryCss: '"Lora"', googleFontFamily: 'Lora', category: 'serif' },
  { match: /pt[\s_-]?serif/i, primaryCss: '"PT Serif"', googleFontFamily: 'PT Serif', category: 'serif' },
  { match: /garamond/i, primaryCss: '"EB Garamond", "Garamond"', googleFontFamily: 'EB Garamond', category: 'serif' },
  { match: /cambria|caladea/i, primaryCss: '"Cambria", "Caladea", Georgia', googleFontFamily: 'Caladea', category: 'serif' },
  { match: /georgia/i, primaryCss: 'Georgia, "Times New Roman"', category: 'serif' },
  { match: /times|liberation[\s_-]?serif|tinos|minion/i, primaryCss: '"Times New Roman", "Tinos", Georgia', googleFontFamily: 'Tinos', category: 'serif' },
  { match: /consolas|courier|mono|fixed|jetbrains|fira[\s_-]?code|source[\s_-]?code/i, primaryCss: "'Courier New', Courier, monospace", category: 'mono' },
];

export const GEOMETRIC_SANS_CSS =
  '"Montserrat", "Poppins", "Inter", "Noto Sans SC", sans-serif';

const loadedGoogleFonts = new Set<string>([
  'Inter',
  'Roboto',
  'Open Sans',
  'Montserrat',
  'Poppins',
  'Noto Sans SC',
  'Noto Serif SC',
]);

/**
 * Dynamically injects a Google Fonts stylesheet if a matched PDF font is not yet loaded
 * and awaits `document.fonts.load` with a short timeout so offline environments never block.
 */
export async function ensureGoogleFontLoaded(
  googleFontFamily: string | undefined,
  weight: number,
  italic: boolean
): Promise<void> {
  if (!googleFontFamily || typeof document === 'undefined') return;

  if (!loadedGoogleFonts.has(googleFontFamily)) {
    loadedGoogleFonts.add(googleFontFamily);
    const encoded = encodeURIComponent(googleFontFamily).replace(/%20/g, '+');
    const href = `https://fonts.googleapis.com/css2?family=${encoded}:ital,wght@0,400;0,500;0,600;0,700;1,400;1,700&display=swap`;
    const linkId = `df-gfont-${googleFontFamily.toLowerCase().replace(/\s+/g, '-')}`;
    if (!document.getElementById(linkId)) {
      const link = document.createElement('link');
      link.id = linkId;
      link.rel = 'stylesheet';
      link.href = href;
      document.head.appendChild(link);
    }
  }

  if (document.fonts && typeof document.fonts.load === 'function') {
    const descriptor = `${italic ? 'italic ' : ''}${weight} 16px "${googleFontFamily}"`;
    await Promise.race([
      document.fonts.load(descriptor).catch(() => []),
      new Promise((resolve) => setTimeout(resolve, 650)),
    ]);
  }
}

export interface InferredFontStyle {
  fontFamily: FontId;
  matchedCssFamily?: string;
  googleFontFamily?: string;
  fontWeight: number;
  bold: boolean;
  italic: boolean;
}

/**
 * Strips PDF embedded subset prefixes like "ABCDEF+OpenSans-Bold" -> "OpenSans-Bold"
 * and ignores opaque PDF.js internal handles like "g_d0_f1" or "f1".
 */
export function stripSubsetPrefix(raw: string | undefined): string {
  if (!raw) return '';
  const stripped = raw.replace(/^[A-Z]{6}\+/, '').trim();
  if (/^(g_d\d+_f\d+|g_font_\d+|f\d+)$/i.test(stripped)) {
    return '';
  }
  return stripped;
}

function isExplicitSerifName(nameLower: string): boolean {
  if (!nameLower) return false;
  const withoutSansSerif = nameLower.replace(/sans[\s-]?serif/g, '');
  return (
    withoutSansSerif.includes('serif') ||
    withoutSansSerif.includes('times') ||
    withoutSansSerif.includes('georgia') ||
    withoutSansSerif.includes('garamond') ||
    withoutSansSerif.includes('cambria') ||
    withoutSansSerif.includes('minion')
  );
}

function isExplicitMonoName(nameLower: string): boolean {
  if (!nameLower) return false;
  return (
    nameLower.includes('mono') ||
    nameLower.includes('courier') ||
    nameLower.includes('consolas') ||
    nameLower.includes('fixed')
  );
}

function matchRealFontAlias(cleanName: string): RealFontMatch | null {
  if (!cleanName) return null;
  for (const rule of FONT_ALIAS_RULES) {
    if (rule.match.test(cleanName)) {
      return {
        primaryCss: rule.primaryCss,
        googleFontFamily: rule.googleFontFamily,
        category: rule.category,
      };
    }
  }
  return null;
}

/**
 * Builds a single consistent CSS / Canvas font-family stack from the matched real font
 * WITHOUT prepending PDF subset `loadedName` handles (preventing mixed-font/size glyphs
 * on the same line when newly typed characters are missing from the PDF subset).
 */
export function buildBlockFontFamily(
  fontId: FontId,
  matchedCssFamily?: string
): string {
  if (fontId === 'Courier New') {
    return "'Courier New', Courier, monospace";
  }
  const fallback = getFontCssFamily(fontId);
  if (matchedCssFamily) {
    return `${matchedCssFamily}, ${fallback}`;
  }
  return fallback;
}

/**
 * Infers font family, matched real font, exact weight (400/500/600/700),
 * bold, and italic attributes from PDF.js embedded font metadata.
 */
export function inferFontStyle(
  pdfFontName: string,
  embeddedFontName: string | undefined,
  styleFontFamily: string | undefined,
  text: string
): InferredFontStyle {
  const realEmbedded = stripSubsetPrefix(embeddedFontName);
  const realPdfName = stripSubsetPrefix(pdfFontName);
  const cleanPrimary = realEmbedded || realPdfName;
  const primaryLower = cleanPrimary.toLowerCase();
  const weightSource = `${realEmbedded} ${realPdfName} ${styleFontFamily || ''}`.toLowerCase();

  let fontWeight = 400;
  if (
    weightSource.includes('extrabold') ||
    weightSource.includes('ultrabold') ||
    weightSource.includes('black') ||
    weightSource.includes('heavy') ||
    /(?:^|[-_\s,])bold(?:$|[-_\s,]|mt|it|oblique)/i.test(weightSource) ||
    weightSource.includes('bold') ||
    /\b[7-9]00\b/.test(weightSource)
  ) {
    fontWeight = 700;
  } else if (
    weightSource.includes('semibold') ||
    weightSource.includes('demibold') ||
    weightSource.includes('demi') ||
    /\b600\b/.test(weightSource)
  ) {
    fontWeight = 600;
  } else if (weightSource.includes('medium') || /\b500\b/.test(weightSource)) {
    fontWeight = 500;
  }

  const bold = fontWeight >= 600;
  const italic =
    primaryLower.includes('italic') ||
    primaryLower.includes('oblique') ||
    primaryLower.includes('slant') ||
    /(?:^|[-_\s])it(?:$|[-_\s])/.test(primaryLower);

  const alias = matchRealFontAlias(cleanPrimary);

  if (containsCJK(text)) {
    const isSerifCjk =
      alias?.category === 'serif' ||
      isExplicitSerifName(primaryLower) ||
      primaryLower.includes('song') ||
      primaryLower.includes('simsun') ||
      primaryLower.includes('ming') ||
      primaryLower.includes('fangsong') ||
      primaryLower.includes('kai');
    return {
      fontFamily: isSerifCjk ? 'Noto Serif SC' : 'Noto Sans SC',
      matchedCssFamily: alias?.primaryCss,
      googleFontFamily: alias?.googleFontFamily,
      fontWeight,
      bold,
      italic,
    };
  }

  if (alias?.category === 'mono' || isExplicitMonoName(primaryLower)) {
    return {
      fontFamily: 'Courier New',
      matchedCssFamily: alias?.primaryCss,
      googleFontFamily: alias?.googleFontFamily,
      fontWeight,
      bold,
      italic,
    };
  }

  if (alias?.category === 'serif' || isExplicitSerifName(primaryLower)) {
    return {
      fontFamily: 'Times New Roman',
      matchedCssFamily: alias?.primaryCss,
      googleFontFamily: alias?.googleFontFamily,
      fontWeight,
      bold,
      italic,
    };
  }

  if (primaryLower.includes('roboto')) {
    return {
      fontFamily: 'Roboto',
      matchedCssFamily: alias?.primaryCss,
      googleFontFamily: alias?.googleFontFamily,
      fontWeight,
      bold,
      italic,
    };
  }

  return {
    fontFamily: 'Inter',
    matchedCssFamily: alias?.primaryCss,
    googleFontFamily: alias?.googleFontFamily,
    fontWeight,
    bold,
    italic,
  };
}
