import type { PaletteColors } from '../types/music';
import { getProxiedImageUrl } from './mediaUrl';

export const CURRENT_PALETTE_VERSION = 3;

const FALLBACK_PALETTES: PaletteColors[] = [
  ['#080b14', '#2e64d6', '#5a44c8', '#9bd2ff'],
  ['#13080b', '#c23f56', '#d97a54', '#ffc7bd'],
  ['#081210', '#1f9e76', '#2c68b8', '#9cead4'],
  ['#140c06', '#d67828', '#96424a', '#ffd5a2'],
  ['#0d0914', '#7252c4', '#b84c82', '#d7c4ff'],
  ['#071014', '#1696b4', '#2e66c2', '#a8ecfa'],
];

const paletteCache = new Map<string, PaletteColors>();

export function getFallbackPalette(seed = 0): PaletteColors {
  return FALLBACK_PALETTES[Math.abs(seed) % FALLBACK_PALETTES.length];
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function rgbToHex(r: number, g: number, b: number): string {
  return (
    '#' +
    [clamp(Math.round(r), 0, 255), clamp(Math.round(g), 0, 255), clamp(Math.round(b), 0, 255)]
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')
  );
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return [90, 120, 220];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [h / 6, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  if (s <= 0.0001) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    hue2rgb(p, q, h + 1 / 3) * 255,
    hue2rgb(p, q, h) * 255,
    hue2rgb(p, q, h - 1 / 3) * 255,
  ];
}

interface ClusterInfo {
  r: number;
  g: number;
  b: number;
  h: number;
  s: number;
  l: number;
  share: number;
}

/**
 * Deterministic 4-cluster RGB k-means palette extraction.
 * Preserves authentic cover saturation (monochrome stays neutral, cream stays warm)
 * and discards tiny stray accent colors (< 8% area share).
 */
export async function extractPaletteFromCover(
  coverUrl?: string,
  seed = 0,
): Promise<PaletteColors> {
  if (!coverUrl) return getFallbackPalette(seed);
  if (paletteCache.has(coverUrl)) return paletteCache.get(coverUrl)!;

  const proxied = getProxiedImageUrl(coverUrl);
  return new Promise<PaletteColors>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = setTimeout(() => {
      resolve(getFallbackPalette(seed));
    }, 6500);

    img.onload = () => {
      clearTimeout(timer);
      try {
        const size = 56;
        const margin = 2; // skip scan border lines
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return resolve(getFallbackPalette(seed));
        ctx.drawImage(img, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size).data;

        const pixels: Array<[number, number, number, number]> = []; // [r, g, b, lum]
        for (let y = margin; y < size - margin; y++) {
          for (let x = margin; x < size - margin; x++) {
            const idx = (y * size + x) * 4;
            const a = data[idx + 3];
            if (a < 180) continue;
            const r = data[idx];
            const g = data[idx + 1];
            const b = data[idx + 2];
            const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
            pixels.push([r, g, b, lum]);
          }
        }

        const totalCount = pixels.length;
        if (totalCount === 0) return resolve(getFallbackPalette(seed));

        // Sort by luminance to seed 4 deterministic centroids at quantiles 15/40/65/88%
        const sortedByLum = [...pixels].sort((a, b) => a[3] - b[3]);
        const quantiles = [0.15, 0.4, 0.65, 0.88];
        const centroids: Array<[number, number, number]> = quantiles.map((q) => {
          const p = sortedByLum[Math.min(totalCount - 1, Math.floor(totalCount * q))];
          return [p[0], p[1], p[2]];
        });

        const counts = new Int32Array(4);
        const sumR = new Float64Array(4);
        const sumG = new Float64Array(4);
        const sumB = new Float64Array(4);

        for (let iter = 0; iter < 10; iter++) {
          counts.fill(0);
          sumR.fill(0);
          sumG.fill(0);
          sumB.fill(0);

          for (let i = 0; i < totalCount; i++) {
            const [r, g, b] = pixels[i];
            let bestK = 0;
            let bestDist = Infinity;
            for (let k = 0; k < 4; k++) {
              const dr = r - centroids[k][0];
              const dg = g - centroids[k][1];
              const db = b - centroids[k][2];
              const dist = dr * dr + dg * dg + db * db;
              if (dist < bestDist) {
                bestDist = dist;
                bestK = k;
              }
            }
            counts[bestK]++;
            sumR[bestK] += r;
            sumG[bestK] += g;
            sumB[bestK] += b;
          }

          for (let k = 0; k < 4; k++) {
            if (counts[k] > 0) {
              centroids[k][0] = sumR[k] / counts[k];
              centroids[k][1] = sumG[k] / counts[k];
              centroids[k][2] = sumB[k] / counts[k];
            }
          }
        }

        const clusters: ClusterInfo[] = [];
        for (let k = 0; k < 4; k++) {
          if (counts[k] === 0) continue;
          const r = centroids[k][0];
          const g = centroids[k][1];
          const b = centroids[k][2];
          const [h, s, l] = rgbToHsl(r, g, b);
          clusters.push({
            r,
            g,
            b,
            h,
            s,
            l,
            share: counts[k] / totalCount,
          });
        }

        // Discard tiny stray accent colors (< 8% area share)
        const significant = clusters
          .filter((c) => c.share >= 0.08)
          .sort((a, b) => {
            const scoreA = a.share >= 0.14 ? a.share * (1 + Math.min(a.s, 0.5) * 0.35) : a.share;
            const scoreB = b.share >= 0.14 ? b.share * (1 + Math.min(b.s, 0.5) * 0.35) : b.share;
            return scoreB - scoreA;
          });

        const primary = significant[0] || clusters.sort((a, b) => b.share - a.share)[0];

        // True saturation curve: preserve grayscale as liquid mercury silk,
        // keep warm muted covers refined, and let rich chromatic covers shine.
        const computeSilkSat = (rawS: number) => {
          if (rawS < 0.07) return rawS;
          if (rawS < 0.25) return clamp(rawS * 1.18, 0.1, 0.36);
          return clamp(rawS * 1.12, 0.35, 0.9);
        };

        const sat1 = computeSilkSat(primary.s);

        // c0: deep velvet valley for dramatic silk fold contrast
        const deepRgb = hslToRgb(
          primary.h,
          sat1 * 0.72,
          clamp(primary.l * 0.18, 0.05, 0.11),
        );

        // c1: lush main silk ribbon of the cover's authentic hue
        const fluidRgb = hslToRgb(
          primary.h,
          sat1,
          clamp(Math.max(primary.l * 1.05, 0.42), 0.4, 0.56),
        );

        // c2: secondary silk ribbon from genuine >=12% cluster; else pure analogous tonal companion
        const secondaryCandidate = significant.find(
          (c) => c !== primary && c.share >= 0.12,
        );
        let glowRgb: [number, number, number];
        if (
          secondaryCandidate &&
          (Math.abs(secondaryCandidate.h - primary.h) > 0.025 ||
            Math.abs(secondaryCandidate.l - primary.l) > 0.12)
        ) {
          const sat2 = computeSilkSat(secondaryCandidate.s);
          glowRgb = hslToRgb(
            secondaryCandidate.h,
            sat2,
            clamp(Math.max(secondaryCandidate.l, 0.34), 0.34, 0.56),
          );
        } else {
          glowRgb = hslToRgb(
            sat1 >= 0.12 ? (primary.h + 0.035) % 1 : primary.h,
            sat1 * 0.88,
            0.34,
          );
        }

        // c3: luminous specular wave crest
        const brightCandidate =
          significant
            .filter((c) => c.share >= 0.1)
            .sort((a, b) => b.l - a.l)[0] || primary;
        const brightSat =
          brightCandidate.s < 0.07 ? brightCandidate.s : Math.min(0.92, sat1 * 1.05);
        const accentRgb = hslToRgb(
          brightCandidate.h,
          brightSat,
          clamp(Math.max(brightCandidate.l, 0.52) + 0.22, 0.68, 0.84),
        );

        const result: PaletteColors = [
          rgbToHex(...deepRgb),
          rgbToHex(...fluidRgb),
          rgbToHex(...glowRgb),
          rgbToHex(...accentRgb),
        ];
        paletteCache.set(coverUrl, result);
        resolve(result);
      } catch {
        resolve(getFallbackPalette(seed));
      }
    };

    img.onerror = () => {
      clearTimeout(timer);
      resolve(getFallbackPalette(seed));
    };

    img.src = proxied;
  });
}
