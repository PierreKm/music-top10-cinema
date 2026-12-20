import { Component, type ErrorInfo, type ReactNode } from 'react';

interface AppErrorBoundaryProps {
  children: ReactNode;
}

interface AppErrorBoundaryState {
  error: Error | null;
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
  state: AppErrorBoundaryState = { error: null };
  private reloadTimer: number | null = null;

  static getDerivedStateFromError(error: unknown): Partial<AppErrorBoundaryState> {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    const normalized = error instanceof Error ? error : new Error(String(error));
    console.error('[AppErrorBoundary]', normalized, info.componentStack);

    if (!isChunkLoadError(normalized) || !claimAutoReloadSlot()) return;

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
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div
        data-app-error-boundary="true"
        role="alert"
        className="flex min-h-dvh flex-col items-center justify-center gap-7 bg-[#0a0a0c] px-6 py-12 text-center text-[#f5f3ee]"
      >
        <h1 className="font-display text-3xl leading-tight font-medium sm:text-4xl">
          {isChunkLoadError(error) ? '页面资源已更新' : '页面暂时无法显示'}
        </h1>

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
      </div>
    );
  }
}
