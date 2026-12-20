import type { PaletteColors, TrackItem } from '../types/music';
import { getFallbackPalette, hexToRgb } from './colorPalette';
import { getProxiedImageUrl } from './mediaUrl';

export interface CdShelfCaptureOptions {
  year: number;
  curatorName: string;
  tracks: TrackItem[];
  isExpanded: boolean;
  selectedRank: number | null;
  sourceCanvas?: HTMLCanvasElement | null;
}

function getLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function blendHex(a: string, b: string, ratio: number): string {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  const c = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v)))
      .toString(16)
      .padStart(2, '0');
  return `#${c(r1 + (r2 - r1) * ratio)}${c(g1 + (g2 - g1) * ratio)}${c(b1 + (b2 - b1) * ratio)}`;
}

function loadCoverImage(url: string): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = getProxiedImageUrl(url);
  });
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function drawImageCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  scale = 1,
) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) return;
  const imgRatio = iw / ih;
  const boxRatio = w / h;
  let dw = w * scale;
  let dh = h * scale;
  if (imgRatio > boxRatio) {
    dh = h * scale;
    dw = dh * imgRatio;
  } else {
    dw = w * scale;
    dh = dw / imgRatio;
  }
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 0 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return out ? `${out}…` : '…';
}

function drawAcrylicCdCase(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  track: TrackItem,
  img: HTMLImageElement | null,
  palette: PaletteColors,
  compact: boolean,
  highlighted: boolean,
) {
  const radius = compact ? 7 : 10;

  // Ambient shadow + optional palette aura
  ctx.save();
  roundRectPath(ctx, x, y, w, h, radius);
  ctx.shadowColor = highlighted ? `${palette[3]}66` : 'rgba(0,0,0,0.72)';
  ctx.shadowBlur = highlighted ? 54 : 34;
  ctx.shadowOffsetY = 18;
  ctx.fillStyle = 'rgba(18, 20, 26, 0.9)';
  ctx.fill();
  ctx.restore();

  // Clip inner acrylic body
  ctx.save();
  roundRectPath(ctx, x, y, w, h, radius);
  ctx.clip();

  // Subtle base sheen
  const bodyGrad = ctx.createLinearGradient(x, y, x + w, y + h);
  bodyGrad.addColorStop(0, 'rgba(255,255,255,0.14)');
  bodyGrad.addColorStop(0.4, 'rgba(255,255,255,0.03)');
  bodyGrad.addColorStop(1, 'rgba(255,255,255,0.09)');
  ctx.fillStyle = bodyGrad;
  ctx.fillRect(x, y, w, h);

  // Left ribbed clear hinge spine
  const spineW = compact ? Math.max(18, Math.round(w * 0.088)) : Math.max(30, Math.round(w * 0.068));
  for (let sx = 0; sx < spineW; sx += 4) {
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.fillRect(x + sx, y, 1.5, h);
    ctx.fillStyle = 'rgba(16,18,24,0.62)';
    ctx.fillRect(x + sx + 1.5, y, 2.5, h);
  }
  // Hinge divider & left bright bevel
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.fillRect(x, y, 1.5, h);
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.fillRect(x + spineW - 1, y, 1, h);

  // Top & bottom hinge clasps
  const claspW = Math.round(spineW * 0.64);
  const claspH = compact ? 10 : 16;
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 1;
  ctx.fillRect(x + (spineW - claspW) / 2, y + 10, claspW, claspH);
  ctx.strokeRect(x + (spineW - claspW) / 2, y + 10, claspW, claspH);
  ctx.fillRect(x + (spineW - claspW) / 2, y + h - claspH - 10, claspW, claspH);
  ctx.strokeRect(x + (spineW - claspW) / 2, y + h - claspH - 10, claspW, claspH);

  // Vertical micro text on hinge spine
  ctx.save();
  ctx.translate(x + spineW / 2, y + h / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.font = `500 ${compact ? 8 : 11}px "JetBrains Mono", monospace`;
  ctx.fillStyle = 'rgba(255,255,255,0.58)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(compact ? 'CD' : 'COMPACT DISC', 0, 0);
  ctx.restore();

  // Right cover booklet compartment
  const cx = x + spineW;
  const cw = w - spineW;
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(cx, y, cw, h);

  if (img) {
    drawImageCover(ctx, img, cx, y, cw, h, 1);
  } else {
    const fb = ctx.createLinearGradient(cx, y, cx + cw, y + h);
    fb.addColorStop(0, palette[1]);
    fb.addColorStop(1, palette[2]);
    ctx.fillStyle = fb;
    ctx.fillRect(cx, y, cw, h);
    ctx.font = `600 ${Math.round(cw * 0.24)}px "Cormorant Garamond", Georgia, serif`;
    ctx.fillStyle = 'rgba(255,255,255,0.82)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(track.rank).padStart(2, '0'), cx + cw / 2, y + h / 2);
  }

  // Booklet inner left edge shadow
  const innerShadow = ctx.createLinearGradient(cx, y, cx + 14, y);
  innerShadow.addColorStop(0, 'rgba(0,0,0,0.46)');
  innerShadow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = innerShadow;
  ctx.fillRect(cx, y, 14, h);

  // Two tiny right-edge acrylic booklet retainer tabs
  const tabH = compact ? 16 : 26;
  const tabW = compact ? 4 : 6;
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 1;
  for (const ty of [y + h * 0.18, y + h * 0.82 - tabH]) {
    ctx.fillRect(x + w - tabW, ty, tabW, tabH);
    ctx.strokeRect(x + w - tabW, ty, tabW, tabH);
  }

  // Pure-alpha diagonal acrylic glass sheen
  const sheen = ctx.createLinearGradient(x + spineW, y, x + w, y + h);
  sheen.addColorStop(0, 'rgba(255,255,255,0.20)');
  sheen.addColorStop(0.26, 'rgba(255,255,255,0.03)');
  sheen.addColorStop(0.48, 'rgba(255,255,255,0)');
  sheen.addColorStop(0.76, 'rgba(255,255,255,0.07)');
  sheen.addColorStop(1, 'rgba(255,255,255,0.16)');
  ctx.fillStyle = sheen;
  ctx.fillRect(cx, y, cw, h);

  ctx.restore();

  // Outer crystalline bevel border
  ctx.save();
  roundRectPath(ctx, x + 0.5, y + 0.5, w - 1, h - 1, radius);
  ctx.strokeStyle = highlighted ? 'rgba(255,255,255,0.58)' : 'rgba(255,255,255,0.30)';
  ctx.lineWidth = highlighted ? 1.8 : 1.2;
  ctx.stroke();
  ctx.restore();
}

function drawCdSpine(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  track: TrackItem,
  img: HTMLImageElement | null,
  palette: PaletteColors,
  year: number,
  isCompressed: boolean,
) {
  const radius = Math.max(8, Math.round(w * 0.12));
  const capH = Math.round(h * 0.056);
  const variant = (track.rank - 1) % 4;
  const vividBg = blendHex(palette[2], palette[3], 0.45);

  let isLightBg = false;
  if (variant === 2) isLightBg = true;
  else if (variant === 0) isLightBg = getLuminance(palette[1]) > 148;
  else if (variant === 3) isLightBg = getLuminance(vividBg) > 148;

  const inkPrimary = isLightBg ? '#15161b' : '#f7f5f0';
  const inkMuted = isLightBg ? 'rgba(21,22,27,0.68)' : 'rgba(247,245,240,0.78)';
  const ruleColor = isLightBg ? 'rgba(21,22,27,0.22)' : 'rgba(255,255,255,0.28)';

  // Drop shadow
  ctx.save();
  roundRectPath(ctx, x, y, w, h, radius);
  ctx.shadowColor = 'rgba(0,0,0,0.68)';
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 16;
  ctx.fillStyle = 'rgba(18,20,26,0.9)';
  ctx.fill();
  ctx.restore();

  // Clip spine shell
  ctx.save();
  roundRectPath(ctx, x, y, w, h, radius);
  ctx.clip();

  // Paper insert area
  const px = x + 3;
  const pw = w - 6;
  const py = y + capH;
  const ph = h - capH * 2;

  const paperGrad = ctx.createLinearGradient(px, py, px, py + ph);
  if (variant === 0) {
    paperGrad.addColorStop(0, palette[1]);
    paperGrad.addColorStop(1, palette[0]);
    ctx.fillStyle = paperGrad;
  } else if (variant === 2) {
    paperGrad.addColorStop(0, '#efede6');
    paperGrad.addColorStop(1, '#dedbd0');
    ctx.fillStyle = paperGrad;
  } else if (variant === 3) {
    paperGrad.addColorStop(0, vividBg);
    paperGrad.addColorStop(1, palette[1]);
    ctx.fillStyle = paperGrad;
  } else {
    ctx.fillStyle = palette[0];
  }
  ctx.fillRect(px, py, pw, ph);

  let textTop = py + 18;
  if (variant === 0 && img) {
    const stripH = Math.round(ph * 0.15);
    ctx.save();
    ctx.beginPath();
    ctx.rect(px, py, pw, stripH);
    ctx.clip();
    drawImageCover(ctx, img, px, py, pw, stripH, 1);
    ctx.restore();
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(px, py + stripH - 1, pw, 1.5);
    textTop = py + stripH + 22;
  } else if (variant === 1) {
    if (img) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(px, py, pw, ph);
      ctx.clip();
      drawImageCover(ctx, img, px, py, pw, ph, 1.25);
      ctx.restore();
    }
    const scrim = ctx.createLinearGradient(px, py, px, py + ph);
    scrim.addColorStop(0, `${palette[0]}78`);
    scrim.addColorStop(0.52, `${palette[0]}c4`);
    scrim.addColorStop(1, `${palette[0]}ec`);
    ctx.fillStyle = scrim;
    ctx.fillRect(px, py, pw, ph);
  } else if (variant === 2) {
    const swW = Math.round(pw * 0.68);
    const swH = Math.max(14, Math.round(h * 0.028));
    ctx.fillStyle = palette[1];
    ctx.fillRect(px + (pw - swW) / 2, py + 18, swW, swH);
    textTop = py + 18 + swH + 22;
  } else if (variant === 3) {
    const barH = Math.max(10, Math.round(h * 0.02));
    ctx.fillStyle = `${palette[3]}cc`;
    ctx.fillRect(px, py, pw, barH);
    textTop = py + barH + 22;
  }

  // Bottom catalog / rank stamp
  const stampH = Math.round(ph * 0.145);
  const stampTop = py + ph - stampH;
  ctx.fillStyle = ruleColor;
  ctx.fillRect(px, stampTop, pw, 1);

  if (!isCompressed) {
    const ruleW = Math.round(pw * 0.56);
    const rx = px + (pw - ruleW) / 2;
    ctx.fillStyle = inkPrimary;
    ctx.globalAlpha = 0.58;
    ctx.fillRect(rx, stampTop + 14, ruleW, 1.5);
    ctx.fillRect(rx, stampTop + 19, ruleW, 1.5);
    ctx.globalAlpha = 1;
  }

  ctx.fillStyle = inkPrimary;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${isCompressed ? 16 : 20}px "JetBrains Mono", monospace`;
  ctx.fillText(String(track.rank).padStart(2, '0'), x + w / 2, stampTop + stampH * (isCompressed ? 0.54 : 0.5));

  if (!isCompressed) {
    ctx.globalAlpha = 0.62;
    ctx.font = `500 13px "JetBrains Mono", monospace`;
    ctx.fillText(String(year), x + w / 2, stampTop + stampH * 0.78);
    ctx.globalAlpha = 1;
  }

  // Vertical artist (top) and title (bottom) rotated clockwise like writing-mode: vertical-rl
  const textBottom = stampTop - 18;
  const availTextH = Math.max(60, textBottom - textTop);
  const centerX = x + w / 2;

  if (!isCompressed) {
    const artistMax = Math.round(availTextH * 0.39);
    ctx.save();
    ctx.font = `500 ${Math.round(w * 0.23)}px "Inter", "Noto Sans SC", sans-serif`;
    const artistStr = truncateText(ctx, track.artist, artistMax);
    ctx.translate(centerX, textTop);
    ctx.rotate(Math.PI / 2);
    ctx.fillStyle = inkMuted;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(artistStr, 0, 0);
    ctx.restore();
  }

  const titleMax = Math.round(availTextH * (isCompressed ? 0.92 : 0.55));
  ctx.save();
  ctx.font = `700 ${Math.round(w * (isCompressed ? 0.24 : 0.27))}px "Inter", "Noto Sans SC", sans-serif`;
  const titleStr = truncateText(ctx, track.title, titleMax);
  ctx.translate(centerX, textBottom);
  ctx.rotate(Math.PI / 2);
  ctx.fillStyle = inkPrimary;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText(titleStr, 0, 0);
  ctx.restore();

  // Top & Bottom molded clear polystyrene end-caps
  const drawEndCap = (cy: number, isTop: boolean) => {
    const capGrad = ctx.createLinearGradient(x, isTop ? cy : cy + capH, x, isTop ? cy + capH : cy);
    capGrad.addColorStop(0, 'rgba(255,255,255,0.46)');
    capGrad.addColorStop(0.48, 'rgba(210,216,228,0.20)');
    capGrad.addColorStop(1, 'rgba(15,17,22,0.62)');
    ctx.fillStyle = capGrad;
    ctx.fillRect(x, cy, w, capH);

    // Inner molded bar
    const slotW = Math.round(w * 0.8);
    const slotH = Math.round(capH * 0.5);
    const sx = x + (w - slotW) / 2;
    const sy = cy + (capH - slotH) / 2;
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.fillRect(sx, sy, slotW, slotH);
    ctx.fillStyle = 'rgba(255,255,255,0.34)';
    ctx.fillRect(sx, sy, slotW, 1);
    ctx.fillRect(sx, sy + slotH - 1, slotW, 1);

    // Side notches
    ctx.fillStyle = 'rgba(255,255,255,0.52)';
    ctx.fillRect(x, cy + capH * 0.42, 4, 7);
    ctx.fillStyle = 'rgba(255,255,255,0.42)';
    ctx.fillRect(x + w - 4, cy + capH * 0.42, 4, 7);

    // Inner edge line
    ctx.fillStyle = 'rgba(255,255,255,0.34)';
    ctx.fillRect(x, isTop ? cy + capH - 1 : cy, w, 1);
  };

  drawEndCap(y, true);
  drawEndCap(y + h - capH, false);

  // Full-height clear acrylic vertical glare overlay
  const glare = ctx.createLinearGradient(x, y, x + w, y);
  glare.addColorStop(0, 'rgba(255,255,255,0.32)');
  glare.addColorStop(0.18, 'rgba(255,255,255,0.06)');
  glare.addColorStop(0.46, 'rgba(255,255,255,0)');
  glare.addColorStop(0.82, 'rgba(0,0,0,0.14)');
  glare.addColorStop(1, 'rgba(255,255,255,0.22)');
  ctx.fillStyle = glare;
  ctx.fillRect(x, y, w, h);

  ctx.restore();

  // Outer crystal rim
  ctx.save();
  roundRectPath(ctx, x + 0.5, y + 0.5, w - 1, h - 1, radius);
  ctx.strokeStyle = 'rgba(255,255,255,0.32)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.restore();
}

export async function renderCdShelfCapture(
  options: CdShelfCaptureOptions,
): Promise<{ dataUrl: string; blob: Blob | null }> {
  const { year, curatorName, tracks, isExpanded, selectedRank, sourceCanvas } = options;

  try {
    await document.fonts?.ready;
  } catch {
    // ignore
  }

  const ordered = [...tracks].sort((a, b) => a.rank - b.rank).slice(0, 10);
  const images = await Promise.all(ordered.map((t) => loadCoverImage(t.coverUrl)));

  const width = isExpanded ? 1680 : 1440;
  const height = isExpanded ? 1080 : 1260;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('无法初始化截图画布');
  }

  // Deep obsidian backdrop (optionally sampling live WebGL canvas)
  ctx.fillStyle = '#060609';
  ctx.fillRect(0, 0, width, height);

  if (sourceCanvas && sourceCanvas.width > 0 && sourceCanvas.height > 0) {
    try {
      ctx.save();
      const sRatio = sourceCanvas.width / sourceCanvas.height;
      const dRatio = width / height;
      let dw = width;
      let dh = height;
      if (sRatio > dRatio) {
        dh = height;
        dw = dh * sRatio;
      } else {
        dw = width;
        dh = dw / sRatio;
      }
      ctx.globalAlpha = 0.88;
      (sourceCanvas as HTMLCanvasElement & { __renderSyncFrame?: () => void }).__renderSyncFrame?.();
      ctx.drawImage(sourceCanvas, (width - dw) / 2, (height - dh) / 2, dw, dh);
      ctx.restore();
    } catch {
      // Fallback to procedural obsidian silk gradient below
    }
  } else {
    const bgGlow = ctx.createRadialGradient(
      width * 0.5,
      height * 0.45,
      80,
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.72,
    );
    bgGlow.addColorStop(0, '#161822');
    bgGlow.addColorStop(1, '#060609');
    ctx.fillStyle = bgGlow;
    ctx.fillRect(0, 0, width, height);
  }

  // Soft gallery veil + vignette
  ctx.fillStyle = 'rgba(6, 6, 10, 0.28)';
  ctx.fillRect(0, 0, width, height);
  const vig = ctx.createRadialGradient(
    width / 2,
    height * 0.46,
    width * 0.16,
    width / 2,
    height * 0.5,
    width * 0.76,
  );
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(4,4,7,0.58)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, width, height);

  // Header: "2026 · WREN" + "Top 10"
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const metaText = `${year}  ·  ${(curatorName || '匿名乐迷').toUpperCase()}`;
  ctx.font = '500 22px "JetBrains Mono", monospace';
  ctx.fillStyle = 'rgba(255,255,255,0.68)';
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 18;
  ctx.fillText(metaText, width / 2, isExpanded ? 92 : 126);

  ctx.font = '500 84px "Cormorant Garamond", "Noto Serif SC", Georgia, serif';
  ctx.fillStyle = '#f5f3ee';
  ctx.fillText('Top 10', width / 2, isExpanded ? 162 : 202);
  ctx.restore();

  if (!isExpanded) {
    const hasSelection = selectedRank !== null && ordered.some((t) => t.rank === selectedRank);
    const rackH = 740;
    const rackTop = 304;

    if (!hasSelection) {
      const spineW = 86;
      const gap = 12;
      const totalW = spineW * 10 + gap * 9;
      const startX = Math.round((width - totalW) / 2);

      ordered.forEach((track, i) => {
        const pal = track.palette || getFallbackPalette(track.rank - 1);
        drawCdSpine(ctx, startX + i * (spineW + gap), rackTop, spineW, rackH, track, images[i], pal, year, false);
      });
    } else {
      const openCaseW = 604;
      const openCaseH = Math.round(openCaseW / 1.065);
      const otherSpineW = 64;
      const gap = 9;
      const totalW = openCaseW + otherSpineW * 9 + gap * 9;
      let cursorX = Math.round((width - totalW) / 2);

      ordered.forEach((track, i) => {
        const pal = track.palette || getFallbackPalette(track.rank - 1);
        if (track.rank === selectedRank) {
          const caseY = Math.round(rackTop + (rackH - openCaseH) / 2 - 14);
          drawAcrylicCdCase(ctx, cursorX, caseY, openCaseW, openCaseH, track, images[i], pal, false, true);
          cursorX += openCaseW + gap;
        } else {
          drawCdSpine(ctx, cursorX, rackTop, otherSpineW, rackH, track, images[i], pal, year, true);
          cursorX += otherSpineW + gap;
        }
      });
    }

    // Subtle glass shelf hairline & ambient glow
    const shelfY = rackTop + rackH + 28;
    const lineGrad = ctx.createLinearGradient(width * 0.08, shelfY, width * 0.92, shelfY);
    lineGrad.addColorStop(0, 'rgba(255,255,255,0)');
    lineGrad.addColorStop(0.5, 'rgba(255,255,255,0.28)');
    lineGrad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = lineGrad;
    ctx.fillRect(width * 0.08, shelfY, width * 0.84, 1.5);

    const glowGrad = ctx.createRadialGradient(width / 2, shelfY + 12, 20, width / 2, shelfY + 12, 460);
    glowGrad.addColorStop(0, 'rgba(255,255,255,0.06)');
    glowGrad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = glowGrad;
    ctx.fillRect(width * 0.1, shelfY + 2, width * 0.8, 32);

    // Optional caption when one CD is pulled out
    if (hasSelection) {
      const sel = ordered.find((t) => t.rank === selectedRank);
      if (sel) {
        const pal = sel.palette || getFallbackPalette(sel.rank - 1);
        const capY = shelfY + 62;
        ctx.save();
        ctx.font = '600 28px "Inter", "Noto Sans SC", sans-serif';
        const rankStr = String(sel.rank).padStart(2, '0');
        const label = `${rankStr}  ${sel.title}  —  ${sel.artist}`;
        const tw = ctx.measureText(label).width;
        ctx.fillStyle = pal[3];
        ctx.beginPath();
        ctx.arc(width / 2 - tw / 2 - 20, capY, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#f5f3ee';
        ctx.fillText(label, width / 2 + 4, capY);
        ctx.restore();
      }
    }
  } else {
    // Expanded 5 x 2 Acrylic CD Grid
    const cols = 5;
    const gap = 28;
    const marginX = 96;
    const gridW = width - marginX * 2;
    const cardW = Math.floor((gridW - gap * (cols - 1)) / cols);
    const pad = 16;
    const innerW = cardW - pad * 2;
    const caseH = Math.round(innerW / 1.065);
    const cardH = pad + caseH + 74;
    const startY = 238;

    ordered.forEach((track, idx) => {
      const row = Math.floor(idx / cols);
      const col = idx % cols;
      const cx = marginX + col * (cardW + gap);
      const cy = startY + row * (cardH + gap);
      const pal = track.palette || getFallbackPalette(track.rank - 1);
      const isSelected = selectedRank === track.rank;

      // Dark glass card container
      ctx.save();
      roundRectPath(ctx, cx, cy, cardW, cardH, 20);
      ctx.fillStyle = isSelected ? 'rgba(255,255,255,0.13)' : 'rgba(255,255,255,0.06)';
      ctx.fill();
      ctx.strokeStyle = isSelected ? 'rgba(255,255,255,0.52)' : 'rgba(255,255,255,0.14)';
      ctx.lineWidth = isSelected ? 2 : 1.2;
      ctx.stroke();
      ctx.restore();

      // Acrylic CD jewel case
      drawAcrylicCdCase(ctx, cx + pad, cy + pad, innerW, caseH, track, images[idx], pal, true, isSelected);

      // Rank badge inside cover top-left
      const bx = cx + pad + Math.max(24, Math.round(innerW * 0.11));
      const by = cy + pad + 10;
      ctx.save();
      roundRectPath(ctx, bx, by, 38, 24, 6);
      ctx.fillStyle = 'rgba(0,0,0,0.72)';
      ctx.fill();
      ctx.font = '600 13px "JetBrains Mono", monospace';
      ctx.fillStyle = '#f5f3ee';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(track.rank).padStart(2, '0'), bx + 19, by + 12.5);
      ctx.restore();

      // Title & artist below CD case
      const textMaxW = innerW;
      ctx.save();
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.font = '600 18px "Inter", "Noto Sans SC", sans-serif';
      ctx.fillStyle = '#f5f3ee';
      ctx.fillText(truncateText(ctx, track.title, textMaxW), cx + pad, cy + pad + caseH + 16);

      ctx.font = '400 15px "Inter", "Noto Sans SC", sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.58)';
      ctx.fillText(truncateText(ctx, track.artist, textMaxW), cx + pad, cy + pad + caseH + 42);
      ctx.restore();
    });
  }

  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((b) => resolve(b), 'image/png');
  });
  const dataUrl = canvas.toDataURL('image/png');

  return { dataUrl, blob };
}
