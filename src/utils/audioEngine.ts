import { getProxiedAudioUrl } from './mediaUrl';

export interface FrequencyMetrics {
  bins: Float32Array; // 128 normalized [0..1] frequency magnitudes
  bass: number;       // 0..1 low-end punch
  mid: number;        // 0..1 mid energy
  high: number;       // 0..1 sparkle
  energy: number;     // 0..1 overall energy
  isLive: boolean;    // true when driven by real Web Audio analyser
}

interface PlayCallbacks {
  onEnded?: () => void;
  onTimeUpdate?: (currentTime: number, duration: number) => void;
  onPlayStateChange?: (playing: boolean) => void;
  onError?: () => void;
  /** Browser autoplay policy blocked playback (user gesture required) - NOT a broken track */
  onBlocked?: () => void;
}

/**
 * Pure passthrough Web Audio engine:
 * MediaElementAudioSource -> AnalyserNode -> GainNode (crossfade only) -> destination.
 * No filters, pitch shifters, distortion, or spatial modulation nodes are ever inserted.
 */
class AudioEngine {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private gainNode: GainNode | null = null;
  private audioEl: HTMLAudioElement | null = null;
  private sourceNode: MediaElementAudioSourceNode | null = null;
  private freqBytes: Uint8Array<ArrayBuffer> | null = null;
  private normalizedBins = new Float32Array(128);
  private currentUrl = '';
  private muted = false;
  private targetVolume = 0.88;
  private callbacks: PlayCallbacks = {};
  private playToken = 0;
  private isPlaying = false;
  private hasRealSource = false;
  private pauseTimer: number | null = null;
  private tailMonitorTimer: number | null = null;
  private tailFading = false;
  private blobCache = new Map<string, string>();
  private inflightPrefetch = new Map<string, Promise<boolean>>();
  private readonly maxCacheEntries = 12;

  public isCached(rawUrl?: string): boolean {
    if (!rawUrl || typeof window === 'undefined') return false;
    return this.blobCache.has(getProxiedAudioUrl(rawUrl));
  }

  public prefetchTrack(rawUrl?: string, timeoutMs = 4500): Promise<boolean> {
    if (!rawUrl || typeof window === 'undefined') return Promise.resolve(false);
    const proxied = getProxiedAudioUrl(rawUrl);
    if (this.blobCache.has(proxied)) return Promise.resolve(true);

    const existing = this.inflightPrefetch.get(proxied);
    if (existing) return existing;

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);

    const promise = (async () => {
      try {
        const res = await fetch(proxied, { signal: controller.signal });
        if (!res.ok) return false;
        const blob = await res.blob();
        if (!blob || blob.size === 0) return false;
        const objectUrl = URL.createObjectURL(blob);

        // Bounded FIFO cache eviction (never revoking active playing track)
        if (this.blobCache.size >= this.maxCacheEntries) {
          for (const [k, v] of this.blobCache.entries()) {
            if (k !== this.currentUrl) {
              this.blobCache.delete(k);
              URL.revokeObjectURL(v);
              break;
            }
          }
        }
        this.blobCache.set(proxied, objectUrl);
        return true;
      } catch {
        return false;
      } finally {
        window.clearTimeout(timer);
        this.inflightPrefetch.delete(proxied);
      }
    })();

    this.inflightPrefetch.set(proxied, promise);
    return promise;
  }

  public async prefetchBatch(
    rawUrls: Array<string | undefined>,
    onProgress?: (done: number, total: number) => void,
    timeoutMs = 3500,
  ): Promise<void> {
    const unique = Array.from(new Set(rawUrls.filter((u): u is string => Boolean(u && u.trim()))));
    if (unique.length === 0) {
      onProgress?.(1, 1);
      return;
    }
    let done = 0;
    await Promise.all(
      unique.map(async (url) => {
        await this.prefetchTrack(url, timeoutMs);
        done += 1;
        onProgress?.(done, unique.length);
      }),
    );
  }

  private clearPauseTimer() {
    if (this.pauseTimer !== null) {
      window.clearTimeout(this.pauseTimer);
      this.pauseTimer = null;
    }
  }

  private checkTailFade() {
    const el = this.audioEl;
    if (!el || el.paused || el.ended || this.muted || this.tailFading) return;
    const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;
    if (dur < 5) return;
    const remaining = dur - el.currentTime;
    if (remaining > 0.05 && remaining <= 2.55) {
      this.tailFading = true;
      this.fadeCurveTo(0, Math.max(0.18, remaining - 0.04), 'out');
    }
  }

  private startTailMonitor() {
    this.stopTailMonitor();
    this.tailMonitorTimer = window.setInterval(() => {
      this.checkTailFade();
    }, 100);
  }

  private stopTailMonitor() {
    if (this.tailMonitorTimer !== null) {
      window.clearInterval(this.tailMonitorTimer);
      this.tailMonitorTimer = null;
    }
  }

  private ensureContext() {
    if (typeof window === 'undefined') return;
    if (!this.audioEl) {
      const el = new Audio();
      el.crossOrigin = 'anonymous';
      el.preload = 'auto';
      el.addEventListener('ended', () => {
        this.isPlaying = false;
        this.tailFading = false;
        this.stopTailMonitor();
        this.callbacks.onPlayStateChange?.(false);
        this.callbacks.onEnded?.();
      });
      el.addEventListener('timeupdate', () => {
        this.checkTailFade();
        const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 30;
        this.callbacks.onTimeUpdate?.(el.currentTime, dur);
      });
      el.addEventListener('play', () => {
        this.isPlaying = true;
        this.startTailMonitor();
        this.callbacks.onPlayStateChange?.(true);
      });
      el.addEventListener('pause', () => {
        this.isPlaying = false;
        this.stopTailMonitor();
        this.callbacks.onPlayStateChange?.(false);
      });
      el.addEventListener('error', () => {
        this.hasRealSource = false;
        this.tailFading = false;
        this.stopTailMonitor();
        this.callbacks.onError?.();
      });
      this.audioEl = el;
    }

    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.82;
      this.gainNode = this.ctx.createGain();
      this.gainNode.gain.value = this.muted ? 0 : this.targetVolume;
      this.sourceNode = this.ctx.createMediaElementSource(this.audioEl);
      // Strict pure passthrough topology
      this.sourceNode.connect(this.analyser);
      this.analyser.connect(this.gainNode);
      this.gainNode.connect(this.ctx.destination);
      this.freqBytes = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public unlock() {
    this.ensureContext();
  }

  public async playTrack(rawUrl?: string, callbacks: PlayCallbacks = {}): Promise<boolean> {
    this.callbacks = callbacks;
    this.clearPauseTimer();
    this.stopTailMonitor();
    this.tailFading = false;
    const token = ++this.playToken;
    this.ensureContext();

    if (!rawUrl || !this.audioEl || !this.gainNode || !this.ctx) {
      this.hasRealSource = false;
      this.fadeCurveTo(0, 0.35, 'out');
      this.pauseTimer = window.setTimeout(() => {
        if (token === this.playToken) {
          this.audioEl?.pause();
        }
      }, 360);
      this.currentUrl = '';
      this.isPlaying = false;
      callbacks.onPlayStateChange?.(false);
      return false;
    }

    const proxied = getProxiedAudioUrl(rawUrl);
    const playableSrc = this.blobCache.get(proxied) || proxied;

    // Crisp perceptual fade-out before switching source (0.18s)
    if (this.isPlaying && this.currentUrl && this.currentUrl !== proxied) {
      this.fadeCurveTo(0, 0.18, 'out');
      await new Promise((r) => setTimeout(r, 185));
      if (token !== this.playToken) return false;
    }

    try {
      if (this.currentUrl !== proxied) {
        this.audioEl.src = playableSrc;
        this.audioEl.currentTime = 0;
        this.currentUrl = proxied;
      }
      this.tailFading = false;
      this.gainNode.gain.cancelScheduledValues(this.ctx.currentTime);
      this.gainNode.gain.setValueAtTime(0.0001, this.ctx.currentTime);

      await this.audioEl.play();
      if (token !== this.playToken) return false;

      this.hasRealSource = true;
      this.isPlaying = true;
      this.fadeCurveTo(this.muted ? 0 : this.targetVolume, 0.22, 'in');
      this.startTailMonitor();
      callbacks.onPlayStateChange?.(true);
      return true;
    } catch (err) {
      if (token !== this.playToken) return false;
      const errName = (err as { name?: string } | null)?.name;
      if (errName === 'AbortError') return false;
      this.isPlaying = false;
      this.stopTailMonitor();
      callbacks.onPlayStateChange?.(false);
      if (errName === 'NotAllowedError') {
        callbacks.onBlocked?.();
        return false;
      }
      this.hasRealSource = false;
      callbacks.onError?.();
      return false;
    }
  }

  public async togglePlay(): Promise<boolean> {
    this.ensureContext();
    if (!this.audioEl || !this.currentUrl) return false;
    if (this.audioEl.paused) {
      this.clearPauseTimer();
      const token = ++this.playToken;
      try {
        await this.audioEl.play();
        if (token !== this.playToken) return false;
        const dur = Number.isFinite(this.audioEl.duration) && this.audioEl.duration > 0 ? this.audioEl.duration : 30;
        const remaining = dur - this.audioEl.currentTime;
        if (remaining > 2.6) {
          this.tailFading = false;
          this.fadeCurveTo(this.muted ? 0 : this.targetVolume, 0.28, 'in');
        }
        this.startTailMonitor();
        return true;
      } catch {
        return false;
      }
    } else {
      this.clearPauseTimer();
      this.stopTailMonitor();
      const pauseToken = ++this.playToken;
      this.fadeCurveTo(0, 0.45, 'out');
      this.pauseTimer = window.setTimeout(() => {
        if (pauseToken === this.playToken && this.audioEl && !this.audioEl.paused) {
          this.audioEl.pause();
        }
      }, 460);
      return false;
    }
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
    this.fadeCurveTo(muted ? 0 : this.targetVolume, muted ? 0.45 : 0.3, muted ? 'out' : 'in');
  }

  public getMuted(): boolean {
    return this.muted;
  }

  public getPlaying(): boolean {
    return this.isPlaying;
  }

  public getPlaybackState(): { currentTime: number; duration: number; isPlaying: boolean } {
    const el = this.audioEl;
    if (!el) return { currentTime: 0, duration: 30, isPlaying: false };
    const duration = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 30;
    return {
      currentTime: Number.isFinite(el.currentTime) ? el.currentTime : 0,
      duration,
      isPlaying: !el.paused && !el.ended,
    };
  }

  public stop() {
    this.clearPauseTimer();
    this.stopTailMonitor();
    this.tailFading = false;
    const stopToken = ++this.playToken;
    this.fadeCurveTo(0, 0.45, 'out');
    this.pauseTimer = window.setTimeout(() => {
      if (stopToken === this.playToken) {
        this.audioEl?.pause();
      }
    }, 460);
    this.isPlaying = false;
    this.hasRealSource = false;
  }

  private fadeCurveTo(value: number, durationSec: number, mode: 'out' | 'in' = 'out') {
    if (!this.gainNode || !this.ctx) return;
    const now = this.ctx.currentTime;
    const dur = Math.max(0.02, durationSec);
    const param = this.gainNode.gain as AudioParam & { cancelAndHoldAtTime?: (t: number) => AudioParam };
    const startVal = Math.max(0, Number.isFinite(param.value) ? param.value : 0);
    const endVal = Math.max(0, value);

    try {
      if (typeof param.cancelAndHoldAtTime === 'function') {
        param.cancelAndHoldAtTime(now);
      } else {
        param.cancelScheduledValues(now);
        param.setValueAtTime(startVal, now);
      }
    } catch {
      param.cancelScheduledValues(now);
      param.setValueAtTime(startVal, now);
    }

    const samples = 32;
    const curve = new Float32Array(samples);
    const exp = mode === 'out' ? 2.35 : 2.0;
    for (let i = 0; i < samples; i++) {
      const t = i / (samples - 1);
      const shaped = 1 - Math.pow(1 - t, exp);
      curve[i] = Math.max(0, startVal + (endVal - startVal) * shaped);
    }

    try {
      param.setValueCurveAtTime(curve, now, dur);
    } catch {
      param.linearRampToValueAtTime(endVal, now + dur);
    }
  }

  public getFrequencyMetrics(timeSec: number): FrequencyMetrics {
    const len = this.normalizedBins.length;
    if (this.analyser && this.freqBytes && this.isPlaying && this.hasRealSource && !this.muted) {
      this.analyser.getByteFrequencyData(this.freqBytes);
      let bassSum = 0;
      let midSum = 0;
      let highSum = 0;
      let sum = 0;

      for (let i = 0; i < len; i++) {
        const v = (this.freqBytes[i] ?? 0) / 255;
        this.normalizedBins[i] = this.normalizedBins[i] * 0.35 + v * 0.65;
        sum += this.normalizedBins[i];
        if (i < 10) bassSum += this.normalizedBins[i];
        else if (i < 42) midSum += this.normalizedBins[i];
        else highSum += this.normalizedBins[i];
      }

      const energy = sum / len;
      if (energy > 0.015) {
        return {
          bins: this.normalizedBins,
          bass: Math.min(1, bassSum / 10),
          mid: Math.min(1, midSum / 32),
          high: Math.min(1, highSum / (len - 42)),
          energy: Math.min(1, energy * 1.4),
          isLive: true,
        };
      }
    }

    // Gentle organic idle pulse when muted, paused, or track has no preview
    const bpmPulse = Math.pow(0.5 + 0.5 * Math.sin(timeSec * 2.1), 2.5);
    const slowBreath = 0.5 + 0.5 * Math.sin(timeSec * 0.72);
    for (let i = 0; i < len; i++) {
      const ratio = i / len;
      const wave =
        Math.sin(ratio * 10 - timeSec * 1.9) * 0.5 +
        Math.cos(ratio * 22 + timeSec * 1.2) * 0.3 +
        0.5;
      const envelope = Math.exp(-ratio * 2.6);
      const target = Math.max(0.03, (0.08 + wave * 0.16 + bpmPulse * 0.12) * envelope);
      this.normalizedBins[i] = this.normalizedBins[i] * 0.85 + target * 0.15;
    }

    return {
      bins: this.normalizedBins,
      bass: 0.14 + bpmPulse * 0.22,
      mid: 0.12 + slowBreath * 0.14,
      high: 0.08 + (0.5 + 0.5 * Math.sin(timeSec * 3.1)) * 0.08,
      energy: 0.15 + bpmPulse * 0.16,
      isLive: false,
    };
  }
}

export const audioEngine = new AudioEngine();
