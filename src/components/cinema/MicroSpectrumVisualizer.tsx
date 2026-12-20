import { useEffect, useRef } from 'react';
import { audioEngine } from '../../utils/audioEngine';

interface MicroSpectrumVisualizerProps {
  accentColor: string;
  className?: string;
}

const BAR_COUNT = 24;
const CSS_WIDTH = 124;
const CSS_HEIGHT = 24;

// Precompute 24 log-spaced FFT bin indices spanning bins [1..84]
const LOG_BIN_INDICES = Array.from({ length: BAR_COUNT }, (_, i) => {
  const ratio = i / (BAR_COUNT - 1);
  return Math.round(1 * Math.pow(84, ratio));
});

/**
 * Precision 24-bar hairline geometric equalizer driven directly via rAF + Canvas.
 * Throttles to ~30fps on mobile and skips redundant redraws once settled at rest.
 */
export function MicroSpectrumVisualizer({
  accentColor,
  className = '',
}: MicroSpectrumVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const accentRef = useRef(accentColor);
  const dirtyRef = useRef(true);

  useEffect(() => {
    accentRef.current = accentColor;
    dirtyRef.current = true;
  }, [accentColor]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const barHeights = new Float32Array(BAR_COUNT);
    barHeights.fill(2.5);

    const applySize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const nextW = Math.round(CSS_WIDTH * dpr);
      const nextH = Math.round(CSS_HEIGHT * dpr);
      if (canvas.width !== nextW || canvas.height !== nextH) {
        canvas.width = nextW;
        canvas.height = nextH;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      dirtyRef.current = true;
    };

    applySize();
    window.addEventListener('resize', applySize);

    let rafId = 0;
    const startAt = performance.now();
    let lastDrawAt = 0;
    let settled = false;
    let cachedGrad: CanvasGradient | null = null;
    let cachedAccent = '';
    const barW = 1.75;
    const gap = (CSS_WIDTH - BAR_COUNT * barW) / (BAR_COUNT - 1);

    const ensureGradient = (accent: string) => {
      if (cachedGrad && cachedAccent === accent) return cachedGrad;
      cachedAccent = accent;
      const grad = ctx.createLinearGradient(0, 2, 0, CSS_HEIGHT - 2);
      grad.addColorStop(0, accent);
      grad.addColorStop(0.55, 'rgba(245, 243, 238, 0.72)');
      grad.addColorStop(1, 'rgba(245, 243, 238, 0.44)');
      cachedGrad = grad;
      return grad;
    };

    const appendRoundedPill = (x: number, y: number, w: number, h: number) => {
      const r = Math.min(w * 0.5, h * 0.5);
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(x, y, w, h, r);
        return;
      }
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + w - r, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + r);
      ctx.lineTo(x + w, y + h - r);
      ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      ctx.lineTo(x + r, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - r);
      ctx.lineTo(x, y + r);
      ctx.quadraticCurveTo(x, y, x + r, y);
      ctx.closePath();
    };

    const drawBars = () => {
      ctx.clearRect(0, 0, CSS_WIDTH, CSS_HEIGHT);
      ctx.fillStyle = ensureGradient(accentRef.current);
      ctx.beginPath();
      for (let i = 0; i < BAR_COUNT; i++) {
        const h = barHeights[i];
        const x = i * (barW + gap);
        const y = (CSS_HEIGHT - h) * 0.5;
        appendRoundedPill(x, y, barW, h);
      }
      ctx.fill();
    };

    const render = (now: number) => {
      const playback = audioEngine.getPlaybackState();
      const isNarrow = window.innerWidth < 768;

      if (playback.isPlaying) {
        settled = false;
        const minInterval = isNarrow ? 32 : 16;
        if (now - lastDrawAt < minInterval) {
          rafId = requestAnimationFrame(render);
          return;
        }
        lastDrawAt = now;
        const t = (now - startAt) * 0.001;
        const metrics = audioEngine.getFrequencyMetrics(t);

        for (let i = 0; i < BAR_COUNT; i++) {
          const binIdx = LOG_BIN_INDICES[i];
          const prevBin = metrics.bins[Math.max(1, binIdx - 1)] ?? 0;
          const curBin = metrics.bins[binIdx] ?? 0;
          const nextBin = metrics.bins[Math.min(127, binIdx + 1)] ?? 0;
          const val = prevBin * 0.2 + curBin * 0.6 + nextBin * 0.2;
          const tiltBoost = 1 + (i / BAR_COUNT) * 0.42;
          const norm = Math.min(1, Math.pow(val * tiltBoost, 0.88));
          const targetH = 3 + norm * 18;
          barHeights[i] += (targetH - barHeights[i]) * 0.24;
        }

        drawBars();
        dirtyRef.current = false;
      } else if (!settled || dirtyRef.current) {
        if (now - lastDrawAt < 16 && !dirtyRef.current) {
          rafId = requestAnimationFrame(render);
          return;
        }
        lastDrawAt = now;
        let maxDelta = 0;
        for (let i = 0; i < BAR_COUNT; i++) {
          const delta = 2.5 - barHeights[i];
          barHeights[i] += delta * 0.24;
          const abs = Math.abs(delta);
          if (abs > maxDelta) maxDelta = abs;
        }
        if (maxDelta < 0.03) {
          barHeights.fill(2.5);
          settled = true;
        }
        drawBars();
        dirtyRef.current = false;
      }

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', applySize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      data-micro-spectrum="true"
      aria-hidden="true"
      style={{ width: `${CSS_WIDTH}px`, height: `${CSS_HEIGHT}px` }}
      className={`block shrink-0 ${className}`}
    />
  );
}
