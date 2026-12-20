import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';

interface AppErrorBoundaryProps {
  children: ReactNode;
}

interface AppErrorBoundaryState {
  error: Error | null;
  autoReloading: boolean;
}

const CHUNK_RELOAD_KEY = 'music-top10:chunk-reload-at';
const CHUNK_RELOAD_COOLDOWN_MS = 30_000;

/**
 * A lazy route chunk can disappear after a fresh deployment or a flaky mobile
 * connection. Without a boundary this rejects React.lazy and unmounts the
 * entire app, leaving a black page. Catch it, try one guarded full reload so
 * stale tabs pick up the new index.html, and otherwise show a recovery panel.
 */
const CHUNK_ERROR_RE =
  /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Loading chunk [\w-]+ failed|ChunkLoadError/i;

export function isChunkLoadError(error: Error): boolean {
  return CHUNK_ERROR_RE.test(error.message || '');
}

function claimAutoReloadSlot(): boolean {
  try {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
    const lastAttempt = Number(window.sessionStorage.getItem(CHUNK_RELOAD_KEY) || '0');
    if (Number.isFinite(lastAttempt) && Date.now() - lastAttempt < CHUNK_RELOAD_COOLDOWN_MS) {
      return false;
    }
    window.sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
    return true;
  } catch {
    return false;
  }
}

function releaseAutoReloadSlot() {
  try {
    window.sessionStorage.removeItem(CHUNK_RELOAD_KEY);
  } catch {
    // storage may be unavailable; nothing to clean up
  }
}

export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = { error: null, autoReloading: false };
  private reloadTimer: number | null = null;

  static getDerivedStateFromError(error: unknown): Partial<AppErrorBoundaryState> {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    const normalized = error instanceof Error ? error : new Error(String(error));
    console.error('[AppErrorBoundary]', normalized, info.componentStack);

    if (!isChunkLoadError(normalized) || !claimAutoReloadSlot()) return;

    this.setState({ autoReloading: true });
    this.reloadTimer = window.setTimeout(() => {
      this.reloadTimer = null;
      window.location.reload();
    }, 120);
  }

  componentWillUnmount() {
    if (this.reloadTimer !== null) {
      window.clearTimeout(this.reloadTimer);
      this.reloadTimer = null;
    }
  }

  private handleReload = () => {
    releaseAutoReloadSlot();
    window.location.reload();
  };

  private handleHome = () => {
    releaseAutoReloadSlot();
    window.location.assign('/');
  };

  render() {
    const { error, autoReloading } = this.state;
    if (!error) return this.props.children;

    const chunkError = isChunkLoadError(error);

    return (
      <div
        data-app-error-boundary="true"
        role="alert"
        className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-[#0a0a0c] px-6 py-12 text-center text-[#f5f3ee]"
      >
        <p className="font-mono-num text-[11px] tracking-[0.32em] text-white/45 uppercase">
          TOP 10 · 2026
        </p>

        <div className="flex flex-col items-center gap-2.5">
          <h1 className="font-display text-3xl leading-tight font-medium sm:text-4xl">
            {chunkError ? '页面资源已更新' : '页面暂时无法显示'}
          </h1>
          <p className="max-w-md text-sm leading-6 text-white/60">
            {autoReloading
              ? '正在载入最新版本，请稍候…'
              : chunkError
                ? '应用刚刚更新了版本。重新载入一次，就能继续使用。'
                : '刚才的内容没有渲染完成。重新载入通常即可恢复。'}
          </p>
        </div>

        {autoReloading ? (
          <span className="flex items-center gap-2 text-xs tracking-[0.16em] text-white/55">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            正在自动重新载入
          </span>
        ) : (
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={this.handleReload}
              className="h-11 cursor-pointer rounded-full bg-[#f5f3ee] px-7 text-sm font-medium text-[#141413] transition hover:bg-white active:scale-[0.98]"
            >
              重新加载
            </button>
            <button
              type="button"
              onClick={this.handleHome}
              className="h-11 cursor-pointer rounded-full border border-white/20 px-7 text-sm text-white/85 transition hover:border-white/40 hover:bg-white/[0.06] active:scale-[0.98]"
            >
              返回首页
            </button>
          </div>
        )}

        <details className="w-full max-w-[min(92vw,540px)] text-left">
          <summary className="cursor-pointer text-center text-[11px] tracking-[0.12em] text-white/35 transition hover:text-white/60">
            查看错误信息
          </summary>
          <pre className="mt-3 max-h-40 overflow-auto rounded-xl border border-white/10 bg-white/[0.04] p-3 font-mono-num text-[11px] leading-5 break-words whitespace-pre-wrap text-white/45">
            {error.message || String(error)}
          </pre>
        </details>
      </div>
    );
  }
}
