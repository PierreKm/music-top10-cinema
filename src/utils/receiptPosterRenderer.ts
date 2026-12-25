import '@fontsource/courier-prime/latin-400.css';
import '@fontsource/courier-prime/latin-700.css';
import '@fontsource/caveat/latin-600.css';
import '@fontsource/caveat/latin-700.css';
import QRCode from 'qrcode';
import type { Top10Report } from '../types/music';
import { getFallbackPalette } from './colorPalette';
import { getProxiedImageUrl } from './mediaUrl';

type QrModules = ReturnType<typeof QRCode.create>['modules'];

function createQrModules(url: string): QrModules | null {
  for (const errorCorrectionLevel of ['M', 'L'] as const) {
    try {
      return QRCode.create(url, { errorCorrectionLevel }).modules;
    } catch {
      // Try a lower error-correction level before giving up on the short link.
    }
  }
  return null;
}

/**
 * Draw QR modules straight onto the receipt canvas. Rendering through a
 * detached QR canvas (qrcode.toCanvas) has produced empty squares on some
 * mobile WebViews; direct pixel-aligned module drawing avoids that path.
 */
function drawQrModules(
  ctx: CanvasRenderingContext2D,
  modules: QrModules,
  x: number,
  y: number,
  size: number,
): void {
  const quietZone = 1;
  const totalModules = modules.size + quietZone * 2;
  const cell = Math.max(1, Math.floor(size / totalModules));
  const drawnSize = cell * totalModules;
  const offset = Math.floor((size - drawnSize) / 2);

  ctx.save();
  ctx.fillStyle = '#F0EAE0';
  ctx.fillRect(x, y, size, size);
  ctx.fillStyle = '#1B1A17';
  for (let row = 0; row < modules.size; row += 1) {
    for (let col = 0; col < modules.size; col += 1) {
      if (modules.data[row * modules.size + col]) {
        ctx.fillRect(
          x + offset + (col + quietZone) * cell,
          y + offset + (row + quietZone) * cell,
          cell,
          cell,
        );
      }
    }
  }
  ctx.restore();
}

function loadReceiptCover(url: string): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = getProxiedImageUrl(url);
  });
}

function drawRoundedRectPath(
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

function drawCoverThumb(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null,
  x: number,
  y: number,
  size: number,
  rank: number,
  fallbackPalette: [string, string, string, string],
) {
  ctx.save();
  drawRoundedRectPath(ctx, x, y, size, size, 3);
  ctx.clip();

  if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
    const iw = img.naturalWidth;
    const ih = img.naturalHeight;
    let sx = 0;
    let sy = 0;
    const sSize = Math.min(iw, ih);
    if (iw > ih) sx = (iw - sSize) / 2;
    else sy = (ih - sSize) / 2;
    ctx.drawImage(img, sx, sy, sSize, sSize, x, y, size, size);
  } else {
    const grad = ctx.createLinearGradient(x, y, x + size, y + size);
    grad.addColorStop(0, fallbackPalette[1]);
    grad.addColorStop(1, fallbackPalette[0]);
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, size, size);
    ctx.fillStyle = 'rgba(245, 243, 238, 0.85)';
    ctx.font = '700 18px "Courier Prime", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(rank).padStart(2, '0'), x + size / 2, y + size / 2 + 1);
  }
  ctx.restore();

  ctx.save();
  drawRoundedRectPath(ctx, x + 0.5, y + 0.5, size - 1, size - 1, 3);
  ctx.strokeStyle = 'rgba(28, 26, 23, 0.22)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

function truncateText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 0 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
}

function drawSpacedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  spacing: number,
  align: 'left' | 'center' | 'right' = 'left',
) {
  const chars = Array.from(text);
  const widths = chars.map((ch) => ctx.measureText(ch).width);
  const totalW =
    widths.reduce((acc, w) => acc + w, 0) + Math.max(0, chars.length - 1) * spacing;

  let curX = align === 'center' ? x - totalW / 2 : align === 'right' ? x - totalW : x;
  const prevAlign = ctx.textAlign;
  ctx.textAlign = 'left';
  chars.forEach((ch, idx) => {
    ctx.fillText(ch, curX, y);
    curX += widths[idx] + spacing;
  });
  ctx.textAlign = prevAlign;
}

function createPrng(seedInit: number) {
  let seed = seedInit;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

function hashCode(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function traceReceiptPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  toothW: number,
  toothH: number,
) {
  const count = Math.floor(w / toothW);
  const step = w / count;

  ctx.beginPath();
  ctx.moveTo(x, y + toothH);
  for (let i = 0; i < count; i++) {
    const px = x + i * step;
    ctx.lineTo(px + step * 0.5, y);
    ctx.lineTo(px + step, y + toothH);
  }
  ctx.lineTo(x + w, y + h - toothH);
  for (let i = count; i > 0; i--) {
    const px = x + i * step;
    ctx.lineTo(px - step * 0.5, y + h);
    ctx.lineTo(px - step, y + h - toothH);
  }
  ctx.closePath();
}

function drawFlatArchivalPaperSurface(
  ctx: CanvasRenderingContext2D,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  rand: () => number,
) {
  // 1. Clean flat warm archival thermal paper base (zero creases/folds)
  const baseGrad = ctx.createLinearGradient(rx, ry, rx, ry + rh);
  baseGrad.addColorStop(0, '#F2EDE3');
  baseGrad.addColorStop(0.55, '#F0EAE0');
  baseGrad.addColorStop(1, '#EEE8DC');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(rx, ry, rw, rh);

  // 2. Ultra-subtle fine paper grain speckles
  ctx.save();
  for (let i = 0; i < 3200; i++) {
    const gx = rx + rand() * rw;
    const gy = ry + rand() * rh;
    const a = 0.011 + rand() * 0.014;
    ctx.fillStyle = rand() > 0.48 ? `rgba(34, 29, 23, ${a})` : `rgba(255, 253, 248, ${a})`;
    ctx.fillRect(gx, gy, 1.3, 1.3);
  }
  ctx.restore();

  // 3. Delicate edge warmth shading along receipt borders
  const leftEdge = ctx.createLinearGradient(rx, 0, rx + 20, 0);
  leftEdge.addColorStop(0, 'rgba(30, 26, 20, 0.08)');
  leftEdge.addColorStop(1, 'rgba(30, 26, 20, 0)');
  ctx.fillStyle = leftEdge;
  ctx.fillRect(rx, ry, 20, rh);

  const rightEdge = ctx.createLinearGradient(rx + rw, 0, rx + rw - 20, 0);
  rightEdge.addColorStop(0, 'rgba(30, 26, 20, 0.08)');
  rightEdge.addColorStop(1, 'rgba(30, 26, 20, 0)');
  ctx.fillStyle = rightEdge;
  ctx.fillRect(rx + rw - 20, ry, 20, rh);
}

function drawDistressedRubberStamp(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  year: number,
  rand: () => number,
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((-13 * Math.PI) / 180);
  ctx.globalAlpha = 0.82;
  ctx.strokeStyle = '#B82924';
  ctx.fillStyle = '#B82924';

  ctx.lineWidth = 4.6;
  ctx.beginPath();
  ctx.arc(0, 0, 68, 0, Math.PI * 2);
  ctx.stroke();

  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(0, 0, 56, 0, Math.PI * 2);
  ctx.stroke();

  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-48, -20);
  ctx.lineTo(48, -20);
  ctx.moveTo(-48, 22);
  ctx.lineTo(48, 22);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 12px "Courier Prime", monospace';
  drawSpacedText(ctx, '★ ARCHIVE ★', 0, -36, 1.3, 'center');

  ctx.font = '700 29px "Courier Prime", monospace';
  drawSpacedText(ctx, 'TOP 10', 0, 2, 1.1, 'center');

  ctx.font = '700 14px "Courier Prime", monospace';
  drawSpacedText(ctx, String(year), 0, 38, 2.8, 'center');

  // Subtle paper-knockout distress flecks
  ctx.fillStyle = '#ECE5D8';
  for (let i = 0; i < 55; i++) {
    const fx = (rand() - 0.5) * 144;
    const fy = (rand() - 0.5) * 144;
    ctx.fillRect(fx, fy, 1.4 + rand() * 2.4, 1.1 + rand() * 2.0);
  }
  ctx.restore();
}

function drawDashedRule(
  ctx: CanvasRenderingContext2D,
  x1: number,
  x2: number,
  y: number,
  dash = [7, 6],
  width = 2,
  alpha = 0.56,
) {
  ctx.save();
  ctx.strokeStyle = `rgba(30, 29, 27, ${alpha})`;
  ctx.lineWidth = width;
  ctx.setLineDash(dash);
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x2, y);
  ctx.stroke();
  ctx.restore();
}

/**
 * Renders the streamlined minimalist crumpled cotton/thermal Music Receipt poster (1080 × 1880 PNG):
 * clean typography-led track rows (NO -> TITLE ...... ARTIST), serrated tear edges, soft crumpled paper,
 * tilted vermilion rubber stamp, Code-128 barcode, handwritten red "Thank You!", and paper-blended QR code.
 */
export async function renderReceiptPoster(
  report: Top10Report,
  shareUrl: string,
): Promise<{ dataUrl: string; blob: Blob; paperPreviewUrl: string }> {
  if (typeof document !== 'undefined' && document.fonts) {
    let fontTimer: number | null = null;
    try {
      await Promise.race([
        Promise.allSettled([
          document.fonts.load('400 24px "Courier Prime"'),
          document.fonts.load('700 48px "Courier Prime"'),
          document.fonts.load('700 58px "Caveat"'),
          document.fonts.load('400 22px "Noto Serif SC"'),
          document.fonts.load('700 26px "Noto Serif SC"'),
          document.fonts.ready,
        ]),
        new Promise<void>((resolve) => {
          fontTimer = window.setTimeout(resolve, 1500);
        }),
      ]);
    } catch {
      // Proceed with fallback metrics if font loader fails
    } finally {
      if (fontTimer !== null) window.clearTimeout(fontTimer);
    }
  }

  const W = 1080;
  const H = 1880;
  const RX = 82;
  const RY = 72;
  const RW = 916;
  const RH = 1736;
  const PAD_L = RX + 68;
  const PAD_R = RX + RW - 68;
  const INNER_W = PAD_R - PAD_L;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const posterCtx = canvas.getContext('2d');
  if (!posterCtx) throw new Error('Canvas 2D context unavailable');

  // Offscreen transparent paper-only canvas for seamless printer extrusion & hand-tear preview
  const paperCanvas = document.createElement('canvas');
  paperCanvas.width = RW;
  paperCanvas.height = RH;
  const ctx = paperCanvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D paper context unavailable');

  const rand = createPrng(hashCode(`${report.id}-${report.year}`) || 2026);
  const sortedTracks = [...report.tracks].sort((a, b) => a.rank - b.rank).slice(0, 10);
  const coverImages = await Promise.all(sortedTracks.map((t) => loadReceiptCover(t.coverUrl)));

  // Clip strictly inside serrated zig-zag receipt edges on transparent paper canvas
  ctx.save();
  traceReceiptPath(ctx, 0, 0, RW, RH, 18, 14);
  ctx.clip();
  ctx.translate(-RX, -RY);

  // 2. Clean flat warm archival thermal paper surface (no creases/folds)
  drawFlatArchivalPaperSurface(ctx, RX, RY, RW, RH, rand);

  // Subtle ink warmth shadow
  ctx.shadowColor = 'rgba(28, 26, 23, 0.12)';
  ctx.shadowBlur = 0.7;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;

  // 3. Minimal Header: Vermilion RECEIPT + NO. {year}
  ctx.textBaseline = 'alphabetic';
  ctx.font = '700 26px "Courier Prime", monospace';
  ctx.fillStyle = '#B82924';
  drawSpacedText(ctx, 'RECEIPT', PAD_L, 166, 2.2, 'left');

  ctx.fillStyle = '#1E1D1B';
  drawSpacedText(ctx, `NO. ${report.year}`, PAD_R, 166, 1.4, 'right');

  // Centered Masthead
  ctx.fillStyle = '#1B1A17';
  ctx.font = '700 62px "Courier Prime", monospace';
  drawSpacedText(ctx, 'ANNUAL TOP 10', W / 2, 250, 3.2, 'center');

  const created = new Date(report.createdAt || Date.now());
  const datePart = `${created.getFullYear()}.${String(created.getMonth() + 1).padStart(2, '0')}.${String(created.getDate()).padStart(2, '0')}`;
  ctx.fillStyle = '#4E4A42';
  ctx.font = '400 22px "Courier Prime", "Noto Serif SC", serif';
  const subHeader = truncateText(
    ctx,
    `${report.curatorName.toUpperCase()}  ·  ${datePart}`,
    INNER_W,
  );
  drawSpacedText(ctx, subHeader, W / 2, 298, 2.0, 'center');

  drawDashedRule(ctx, PAD_L, PAD_R, 336, [8, 6], 2, 0.56);

  // Clean Column Labels: NO | TRACK | ARTIST
  const COVER_X = PAD_L + 46;
  const COVER_SIZE = 52;
  const TITLE_X = COVER_X + COVER_SIZE + 20;

  ctx.fillStyle = '#555149';
  ctx.font = '700 18px "Courier Prime", monospace';
  ctx.textAlign = 'left';
  ctx.fillText('NO', PAD_L, 370);
  ctx.fillText('TRACK', TITLE_X, 370);
  ctx.textAlign = 'right';
  ctx.fillText('ARTIST', PAD_R, 370);

  drawDashedRule(ctx, PAD_L, PAD_R, 390, [4, 5], 1.4, 0.44);

  // 4. 10 Track Rows with Mini Square Album Covers (01 [cover] TITLE ...... ARTIST)
  const ROW_START = 408;
  const ROW_H = 90;
  const AVAIL_W = PAD_R - TITLE_X;

  sortedTracks.forEach((track, i) => {
    const cy = ROW_START + i * ROW_H + ROW_H / 2;
    const rankStr = String(i + 1).padStart(2, '0');
    const pal = track.palette || getFallbackPalette(i);

    // Rank number
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = i === 0 ? '#181715' : '#4B4740';
    ctx.font = i === 0 ? '700 24px "Courier Prime", monospace' : '400 22px "Courier Prime", monospace';
    ctx.fillText(rankStr, PAD_L, cy);

    // Mini square album cover thumbnail
    drawCoverThumb(ctx, coverImages[i], COVER_X, cy - COVER_SIZE / 2, COVER_SIZE, i + 1, pal);

    // Measure dynamically so Title always keeps generous priority while never colliding with Artist
    ctx.font = '400 20px "Courier Prime", "Noto Serif SC", serif';
    const maxArtistW = Math.round(AVAIL_W * 0.36);
    const artistTxt = truncateText(ctx, track.artist, maxArtistW);
    const artistW = ctx.measureText(artistTxt).width;

    ctx.font = '700 24px "Courier Prime", "Noto Serif SC", serif';
    const maxTitleW = AVAIL_W - artistW - 38;
    const titleTxt = truncateText(ctx, track.title, maxTitleW);
    const titleW = ctx.measureText(titleTxt).width;

    // Title
    ctx.textAlign = 'left';
    ctx.fillStyle = '#1B1A17';
    ctx.fillText(titleTxt, TITLE_X, cy);

    // Artist (right-aligned)
    ctx.textAlign = 'right';
    ctx.fillStyle = '#4B4740';
    ctx.font = '400 20px "Courier Prime", "Noto Serif SC", serif';
    ctx.fillText(artistTxt, PAD_R, cy + 1);

    // Delicate dotted leader between Title and Artist
    const dotStartX = TITLE_X + titleW + 12;
    const dotEndX = PAD_R - artistW - 12;
    if (dotEndX - dotStartX > 16) {
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(42, 39, 34, 0.34)';
      ctx.font = '400 16px "Courier Prime", monospace';
      let dx = dotStartX;
      while (dx < dotEndX) {
        ctx.fillText('.', dx, cy + 2);
        dx += 10;
      }
    }
  });

  // 5. Minimal Summary Block + Tilted Vermilion Circular Stamp
  const SUM_TOP = 1324;
  drawDashedRule(ctx, PAD_L, PAD_R, SUM_TOP, [8, 6], 2, 0.58);

  ctx.textBaseline = 'middle';
  ctx.font = '700 24px "Courier Prime", monospace';
  ctx.fillStyle = '#1B1A17';
  ctx.textAlign = 'left';
  ctx.fillText('TOTAL', PAD_L, SUM_TOP + 54);
  ctx.textAlign = 'right';
  ctx.fillText('10 TRACKS', PAD_R - 168, SUM_TOP + 54);

  // Tilted distressed vermilion circular rubber stamp on right side of summary
  drawDistressedRubberStamp(ctx, PAD_R - 74, SUM_TOP + 56, report.year, rand);

  drawDashedRule(ctx, PAD_L, PAD_R, SUM_TOP + 114, [6, 6], 1.6, 0.5);

  // 6. Clean Footer (NO barcode): Red Script "Thank You!" + Archive Caption | Paper-Blended QR Code
  const qrSize = 156;
  const FOOTER_Y = 1492;
  const qrX = PAD_R - qrSize;
  // Keep the printed QR on the canonical short report link. The copied share
  // link may add a #d= snapshot fallback, but that payload makes the QR far too
  // dense to scan reliably at the receipt's 156px size.
  const qrUrl = shareUrl.split('#')[0];
  const qrModules = createQrModules(qrUrl);
  if (!qrModules) {
    throw new Error('无法生成放映厅二维码');
  }
  drawQrModules(ctx, qrModules, qrX, FOOTER_Y, qrSize);
  ctx.strokeStyle = 'rgba(28, 26, 23, 0.24)';
  ctx.lineWidth = 1.2;
  ctx.strokeRect(qrX - 4, FOOTER_Y - 4, qrSize + 8, qrSize + 8);

  // Handwritten vermilion "Thank You!" script + subtle archive line
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#B82924';
  ctx.font = '700 74px "Caveat", cursive';
  ctx.fillText('Thank You!', PAD_L + 2, FOOTER_Y + 96);

  ctx.fillStyle = '#524E47';
  ctx.font = '700 14px "Courier Prime", monospace';
  drawSpacedText(ctx, `${report.year} · TOP 10 ARCHIVE`, PAD_L + 6, FOOTER_Y + 136, 1.5, 'left');

  ctx.textAlign = 'right';
  ctx.fillStyle = '#524E47';
  ctx.font = '700 13px "Courier Prime", monospace';
  drawSpacedText(ctx, 'SCAN TO PLAY', qrX + qrSize, FOOTER_Y + 186, 1.4, 'right');

  ctx.restore(); // End serrated clip on paperCanvas

  // Subtle razor-thin outer paper highlight along serrated silhouette
  ctx.save();
  traceReceiptPath(ctx, 0, 0, RW, RH, 18, 14);
  ctx.strokeStyle = 'rgba(255, 252, 244, 0.22)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();

  const paperPreviewUrl = paperCanvas.toDataURL('image/png', 1.0);

  // Composite paper onto the 1080 × 1880 matte dark studio poster for download
  const bg = posterCtx.createRadialGradient(W * 0.5, H * 0.44, 80, W * 0.5, H * 0.5, H * 0.72);
  bg.addColorStop(0, '#1C1C22');
  bg.addColorStop(1, '#0C0C0F');
  posterCtx.fillStyle = bg;
  posterCtx.fillRect(0, 0, W, H);

  posterCtx.save();
  traceReceiptPath(posterCtx, RX, RY, RW, RH, 18, 14);
  posterCtx.shadowColor = 'rgba(0, 0, 0, 0.72)';
  posterCtx.shadowBlur = 48;
  posterCtx.shadowOffsetX = 0;
  posterCtx.shadowOffsetY = 22;
  posterCtx.fillStyle = '#ECE6DA';
  posterCtx.fill();
  posterCtx.restore();

  posterCtx.drawImage(paperCanvas, RX, RY);

  const dataUrl = canvas.toDataURL('image/png', 1.0);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else reject(new Error('Failed to export PNG blob'));
      },
      'image/png',
      1.0,
    );
  });

  return { dataUrl, blob, paperPreviewUrl };
}
