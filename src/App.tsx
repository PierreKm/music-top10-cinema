import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Loader2, Play } from 'lucide-react';
import { FluidSoundCanvas } from './components/cinema/FluidSoundCanvas';
import { StoryScreeningHall } from './components/cinema/StoryScreeningHall';
import { InteractiveHoverButton } from './components/ui/InteractiveHoverButton';
import { KineticText } from './components/ui/KineticText';
import { DEMO_REPORT_ID, getInitialDemoReport, hydrateDemoReport } from './data/demoReport';
import type { PaletteColors, Top10Report } from './types/music';
import { buildShareUrl, extractHashPayload } from './utils/shareCodec';

const loadCreatorStudio = () => import('./components/studio/CreatorStudio');
const CreatorStudio = lazy(() =>
  loadCreatorStudio().then((m) => ({ default: m.CreatorStudio })),
);

type RouteState =
  | { view: 'home' }
  | { view: 'create' }
  | { view: 'demo' }
  | { view: 'report'; id: string };

const LANDING_PALETTE: PaletteColors = ['#080a12', '#3b5bdb', '#be4bdb', '#a5f3fc'];

function parseRoute(): RouteState {
  const path = window.location.pathname;
  if (path === '/create') return { view: 'create' };
  if (path === '/demo' || path === `/s/${DEMO_REPORT_ID}`) return { view: 'demo' };
  const match = path.match(/^\/s\/([^/]+)$/);
  if (match) return { view: 'report', id: decodeURIComponent(match[1]) };
  return { view: 'home' };
}

export function App() {
  const [route, setRoute] = useState<RouteState>(parseRoute);
  const [activeReport, setActiveReport] = useState<Top10Report | null>(null);
  const [loadingReport, setLoadingReport] = useState(false);
  const [reportError, setReportError] = useState('');

  const navigate = useCallback((path: string) => {
    window.history.pushState({}, '', path);
    setRoute(parseRoute());
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);

  useEffect(() => {
    const onPop = () => setRoute(parseRoute());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Keep browser tab title synchronized with active route & curator report
  useEffect(() => {
    if (route.view === 'create') {
      document.title = '制作我的年度音乐 Top 10';
    } else if ((route.view === 'demo' || route.view === 'report') && activeReport) {
      document.title = `${activeReport.year} 年度音乐 Top 10 · ${activeReport.curatorName}`;
    } else {
      document.title = '2026 年度音乐 Top 10';
    }
  }, [route.view, activeReport?.year, activeReport?.curatorName]);

  // Load report when visiting /demo or /s/:id
  useEffect(() => {
    let cancelled = false;
    setReportError('');

    if (route.view === 'demo') {
      // Show initial immediately while hydrating real covers & 30s previews
      const initial = getInitialDemoReport();
      setActiveReport(initial);
      setLoadingReport(false);
      hydrateDemoReport().then((hydrated) => {
        if (!cancelled) setActiveReport(hydrated);
      });
      return () => {
        cancelled = true;
      };
    }

    if (route.view === 'report') {
      // If we already just created this exact report in memory, use it
      if (activeReport && activeReport.id === route.id) {
        return;
      }

      setLoadingReport(true);
      const hashFallback = extractHashPayload(window.location.hash);

      const hydrateHashFallback = async (base: Top10Report) => {
        const missing = base.tracks.filter((track) => !track.previewUrl);
        if (missing.length === 0) return;
        try {
          const resolveRes = await fetch('/api/audio/resolve', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              tracks: missing.map((track) => ({
                id: track.id,
                title: track.title,
                artist: track.artist,
                album: track.album,
                coverUrl: track.coverUrl,
                sourcePlatform: track.sourcePlatform,
              })),
            }),
          });
          if (!resolveRes.ok || cancelled) return;
          const data = (await resolveRes.json()) as {
            results?: Array<{ id?: string; previewUrl?: string; coverUrl?: string }>;
          };
          const byId = new Map((data.results || []).map((r) => [r.id, r]));
          setActiveReport((prev) => {
            if (!prev || prev.id !== base.id) return prev;
            let changed = false;
            const tracks = prev.tracks.map((track) => {
              if (track.previewUrl) return track;
              const hit = byId.get(track.id);
              const previewUrl = track.previewUrl || hit?.previewUrl;
              const coverUrl = track.coverUrl || hit?.coverUrl || '';
              if (previewUrl === track.previewUrl && coverUrl === track.coverUrl) return track;
              changed = true;
              return { ...track, previewUrl, coverUrl };
            });
            return changed ? { ...prev, tracks } : prev;
          });
        } catch {
          // Keep the hash fallback report playable as-is if audio resolve fails.
        }
      };

      const hydrateStoredReport = async (base: Top10Report) => {
        if (!base.tracks.some((track) => !track.previewUrl)) return;
        try {
          const hydrateRes = await fetch(
            `/api/reports/${encodeURIComponent(route.id)}?hydrate=1`,
          );
          if (!hydrateRes.ok || cancelled) return;
          const hydrated = (await hydrateRes.json()) as { report?: Top10Report };
          if (!hydrated.report || cancelled) return;
          const hydratedReport = hydrated.report;
          setActiveReport((prev) => {
            if (!prev || prev.id !== base.id) return prev;
            const byRank = new Map(hydratedReport.tracks.map((t) => [t.rank, t]));
            let changed = false;
            const tracks = prev.tracks.map((track) => {
              const hit = byRank.get(track.rank);
              if (!hit) return track;
              const previewUrl = track.previewUrl || hit.previewUrl;
              const coverUrl = track.coverUrl || hit.coverUrl || '';
              if (previewUrl === track.previewUrl && coverUrl === track.coverUrl) return track;
              changed = true;
              return { ...track, previewUrl, coverUrl };
            });
            return changed ? { ...prev, tracks } : prev;
          });
        } catch {
          // Keep the base report if the one-time background preview hydration is unavailable.
        }
      };

      const loadReport = async (): Promise<{ report: Top10Report; fromHash: boolean }> => {
        try {
          const res = await fetch(`/api/reports/${encodeURIComponent(route.id)}`);
          if (!res.ok) {
            if (hashFallback) return { report: hashFallback, fromHash: true };
            throw new Error('未找到该年度放映厅，可能链接已失效');
          }
          const data = (await res.json()) as { report: Top10Report };
          return { report: data.report, fromHash: false };
        } catch (err) {
          if (hashFallback) return { report: hashFallback, fromHash: true };
          throw err;
        }
      };

      void loadReport()
        .then(({ report, fromHash }) => {
          if (cancelled) return;
          // Render immediately so short links open in <200ms while missing previews hydrate asynchronously.
          setActiveReport(report);
          setLoadingReport(false);
          if (fromHash) {
            void hydrateHashFallback(report);
          } else {
            void hydrateStoredReport(report);
          }
        })
        .catch((err) => {
          if (cancelled) return;
          setReportError(err instanceof Error ? err.message : '加载失败');
          setLoadingReport(false);
        });

      return () => {
        cancelled = true;
      };
    }
  }, [route.view, route.view === 'report' ? route.id : '']);

  const handleReportCreated = (report: Top10Report) => {
    setActiveReport(report);
    const shareUrl = buildShareUrl(report, true);
    const parsed = new URL(shareUrl, window.location.origin);
    window.history.pushState({}, '', `${parsed.pathname}${parsed.hash}`);
    setRoute({ view: 'report', id: report.id });
  };

  if (route.view === 'create') {
    return (
      <Suspense
        fallback={
          <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-[#0a0a0c] text-white/70">
            <Loader2 className="h-6 w-6 animate-spin" />
            <span className="text-xs tracking-[0.2em]">正在加载选歌工作台…</span>
          </div>
        }
      >
        <CreatorStudio
          onBackHome={() => navigate('/')}
          onReportCreated={handleReportCreated}
        />
      </Suspense>
    );
  }

  if (route.view === 'demo' || route.view === 'report') {
    if (loadingReport && !activeReport) {
      return (
        <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-[#0a0a0c] text-white/70">
          <Loader2 className="h-6 w-6 animate-spin" />
          <span className="text-xs tracking-[0.2em]">正在开启年度放映厅…</span>
        </div>
      );
    }

    if (reportError && !activeReport) {
      return (
        <div className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-[#0a0a0c] px-6 text-center">
          <p className="font-display text-3xl text-white">未找到该放映厅</p>
          <p className="text-sm text-white/55">{reportError}</p>
          <div className="flex gap-3">
            <button
              onClick={() => navigate('/create')}
              className="rounded-full bg-[#f5f3ee] px-6 py-2.5 text-sm font-medium text-[#141413]"
            >
              制作我的 Top 10
            </button>
            <button
              onClick={() => navigate('/')}
              className="rounded-full border border-white/20 px-6 py-2.5 text-sm text-white"
            >
              返回首页
            </button>
          </div>
        </div>
      );
    }

    if (activeReport) {
      return (
        <StoryScreeningHall
          initialReport={activeReport}
          isDemo={route.view === 'demo'}
          onNavigateHome={() => navigate('/')}
          onNavigateCreate={() => navigate('/create')}
        />
      );
    }
  }

  // HOME / LANDING VIEW
  return (
    <div className="relative min-h-dvh w-full overflow-hidden bg-[#0a0a0c] text-[#f5f3ee]">
      <FluidSoundCanvas palette={LANDING_PALETTE} intensity={0.78} interactive={true} />

      <div className="relative z-10 flex min-h-dvh flex-col justify-between px-6 py-6 sm:px-12 sm:py-8">
        <header className="flex items-center justify-between">
          <span className="font-mono-num text-[11px] tracking-[0.28em] text-white/65 uppercase">
            TOP 10 · 2026
          </span>
        </header>

        <main className="mx-auto flex w-full max-w-4xl flex-col items-center text-center">
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.75, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
            data-no-ripple="true"
            className="w-full"
          >
            <KineticText
              as="h1"
              text="年度音乐 Top 10"
              className="justify-center text-[clamp(1.85rem,9vw,2.55rem)] leading-[1.12] tracking-[0.03em] text-[#f5f3ee] sm:text-6xl sm:tracking-[0.04em] lg:text-[4.5rem]"
            />
          </motion.div>

          <motion.p
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.18 }}
            className="mt-4 max-w-xl text-sm tracking-[0.16em] text-white/62 sm:mt-5 sm:text-[15px]"
          >
            记录你这一年的十首歌
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.28 }}
            data-no-ripple="true"
            className="mt-9 flex flex-wrap items-center justify-center gap-3.5 sm:mt-10"
          >
            <InteractiveHoverButton
              variant="light"
              onMouseEnter={() => {
                void loadCreatorStudio();
              }}
              onFocus={() => {
                void loadCreatorStudio();
              }}
              onClick={() => navigate('/create')}
            >
              制作我的 Top 10
            </InteractiveHoverButton>
            <InteractiveHoverButton
              variant="dark"
              hoverIcon={<Play className="h-3.5 w-3.5 shrink-0 fill-current" />}
              onClick={() => navigate('/demo')}
            >
              示例放映厅
            </InteractiveHoverButton>
          </motion.div>
        </main>

        <footer className="flex items-center justify-center text-[11px] tracking-[0.2em] text-white/42">
          <span>网易云 · QQ 音乐 · Apple Music</span>
        </footer>
      </div>
    </div>
  );
}

export default App;
