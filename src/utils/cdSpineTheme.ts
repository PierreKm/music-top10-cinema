import type { PaletteColors } from '../types/music';
import { hexToRgb } from './colorPalette';

export interface CdSpineInk {
  primary: string;
  muted: string;
}

export interface CdSpineTheme {
  variant: 0 | 1 | 2 | 3;
  topBg: string;
  bottomBg: string;
  vividBg: string;
  artistInk: CdSpineInk;
  titleInk: CdSpineInk;
  stampInk: CdSpineInk;
  ruleColor: string;
}

const LIGHT_INK: CdSpineInk = {
  primary: '#f7f5f0',
  muted: 'rgba(247, 245, 240, 0.84)',
};

const DARK_INK: CdSpineInk = {
  primary: '#15161b',
  muted: 'rgba(21, 22, 27, 0.76)',
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function blendHex(a: string, b: string, ratio: number): string {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  const c = (v: number) =>
    clamp(Math.round(v), 0, 255)
      .toString(16)
      .padStart(2, '0');
  return `#${c(r1 + (r2 - r1) * ratio)}${c(g1 + (g2 - g1) * ratio)}${c(b1 + (b2 - b1) * ratio)}`;
}

function channelToLinear(value: number): number {
  const srgb = value / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return (
    0.2126 * channelToLinear(r) +
    0.7152 * channelToLinear(g) +
    0.0722 * channelToLinear(b)
  );
}

function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Pick the ink that keeps the best worst-case readability across a vertical
 * text column. Spine text is narrow and rotates down the gradient, so each
 * glyph can sit on a different background tone; selecting ink from a single
 * palette slot makes the lower characters fade into the paper.
 */
function pickInkForRange(startBg: string, endBg: string): CdSpineInk {
  const samples = [startBg, blendHex(startBg, endBg, 0.5), endBg];
  const worstContrast = (ink: string) =>
    Math.min(...samples.map((bg) => contrastRatio(ink, bg)));
  return worstContrast(LIGHT_INK.primary) >= worstContrast(DARK_INK.primary)
    ? LIGHT_INK
    : DARK_INK;
}

/**
 * Shared CD-spine palette and ink selection for the live rack and the PNG
 * screenshot exporter. Keeps the two render paths visually identical.
 */
export function getCdSpineTheme(
  palette: PaletteColors,
  rank: number,
  hasCover: boolean,
): CdSpineTheme {
  const variant = (((rank - 1) % 4 + 4) % 4) as 0 | 1 | 2 | 3;
  const vividBg = blendHex(palette[2], palette[3], 0.45);

  if (variant === 2) {
    // Fixed cream paper insert.
    return {
      variant,
      topBg: '#efede6',
      bottomBg: '#dedbd0',
      vividBg,
      artistInk: DARK_INK,
      titleInk: DARK_INK,
      stampInk: DARK_INK,
      ruleColor: 'rgba(21, 22, 27, 0.22)',
    };
  }

  if (variant === 1) {
    // The cover image is covered by a deep-palette scrim; treat the text bed
    // as the darkened base color so the ink never flips midway through a word.
    const scrimBase = blendHex(palette[0], '#000000', 0.12);
    const ink = pickInkForRange(scrimBase, palette[0]);
    return {
      variant,
      topBg: scrimBase,
      bottomBg: palette[0],
      vividBg,
      artistInk: ink,
      titleInk: ink,
      stampInk: ink,
      ruleColor:
        ink === LIGHT_INK ? 'rgba(255, 255, 255, 0.28)' : 'rgba(21, 22, 27, 0.22)',
    };
  }

  const topBg = variant === 0 ? palette[1] : vividBg;
  const bottomBg = variant === 0 ? palette[0] : palette[1];

  // Vertical zones used by the live insert: optional cover strip (variant 0),
  // a little padding, artist column, title column, and the bottom rank stamp.
  const topStrip = variant === 0 && hasCover ? 0.15 : 0;
  const at = (fraction: number) => blendHex(topBg, bottomBg, clamp(fraction, 0, 1));
  const artistStart = clamp(topStrip + 0.048, 0, 0.72);
  const artistEnd = clamp(artistStart + 0.28, 0, 0.82);
  const titleEnd = 0.78;

  const artistInk = pickInkForRange(at(artistStart), at(artistEnd));
  const titleInk = pickInkForRange(at(artistEnd), at(titleEnd));
  const stampInk = pickInkForRange(bottomBg, bottomBg);

  const stampIsLight = stampInk === LIGHT_INK;
  return {
    variant,
    topBg,
    bottomBg,
    vividBg,
    artistInk,
    titleInk,
    stampInk,
    ruleColor: stampIsLight
      ? 'rgba(255, 255, 255, 0.28)'
      : 'rgba(21, 22, 27, 0.22)',
  };
}
