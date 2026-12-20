import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Check, Copy, Download, Loader2, RotateCcw, X } from 'lucide-react';
import type { Top10Report } from '../../types/music';
import { copyTextToClipboard } from '../../utils/clipboard';
import { renderReceiptPoster } from '../../utils/receiptPosterRenderer';
import { ShimmerButton } from '../ui/ShimmerButton';

interface PosterExportModalProps {
  open: boolean;
  onClose: () => void;
  report: Top10Report;
  shareUrl: string;
}

export function PosterExportModal({ open, onClose, report, shareUrl }: PosterExportModalProps) {
  const [loading, setLoading] = useState(false);
  const [dataUrl, setDataUrl] = useState<string>('');
  const [paperPreviewUrl, setPaperPreviewUrl] = useState<string>('');
  const [blob, setBlob] = useState<Blob | null>(null);
  const [error, setError] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [tearing, setTearing] = useState(false);
  const [isTorn, setIsTorn] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [printRunKey, setPrintRunKey] = useState(0);
  const printTimerRef = useRef<number | null>(null);
  const tearTimerRef = useRef<number | null>(null);

  const clearTimers = () => {
    if (printTimerRef.current !== null) {
      window.clearTimeout(printTimerRef.current);
      printTimerRef.current = null;
    }
    if (tearTimerRef.current !== null) {
      window.clearTimeout(tearTimerRef.current);
      tearTimerRef.current = null;
    }
  };

  const startPrintCycle = () => {
    clearTimers();
    const reduced = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    setReducedMotion(reduced);
    setIsTorn(false);
    setTearing(false);
    setPrintRunKey((k) => k + 1);
    if (reduced) {
      setPrinting(false);
      return;
    }
    setPrinting(true);
    printTimerRef.current = window.setTimeout(() => {
      setPrinting(false);
      printTimerRef.current = null;
    }, 1980);
  };

  useEffect(() => {
    return () => {
      clearTimers();
    };
  }, []);

  useEffect(() => {
    if (!open) {
      setPrinting(false);
      setTearing(false);
      setIsTorn(false);
      clearTimers();
      return;
    }
    let active = true;
    setLoading(true);
    setError('');
    setPrinting(false);
    setTearing(false);
    setIsTorn(false);
    renderReceiptPoster(report, shareUrl)
      .then((res) => {
        if (!active) return;
        setDataUrl(res.dataUrl);
        setPaperPreviewUrl(res.paperPreviewUrl);
        setBlob(res.blob);
        startPrintCycle();
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : '海报生成失败');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, report, shareUrl]);

  const handleDownload = () => {
    if (!blob && !dataUrl) return;
    const url = blob ? URL.createObjectURL(blob) : dataUrl;
    const a = document.createElement('a');
    a.href = url;
    a.download = `${report.year}-top10-${report.curatorName.replace(/\s+/g, '-')}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    if (blob) {
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    }

    if (!isTorn && !tearing) {
      clearTimers();
      setPrinting(false);
      if (reducedMotion) {
        setIsTorn(true);
        return;
      }
      setTearing(true);
      tearTimerRef.current = window.setTimeout(() => {
        setTearing(false);
        setIsTorn(true);
        tearTimerRef.current = null;
      }, 240);
    }
  };

  const handleCopy = async () => {
    const ok = await copyTextToClipboard(shareUrl);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          data-no-ripple="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 12 }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="relative flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#121215]/95 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
              <div>
                <h3 className="text-sm font-medium tracking-wide text-[#f5f3ee]">
                  音乐小票
                </h3>
                <p className="text-[11px] text-white/45">
                  {printing ? '出票中…' : isTorn ? '已撕下 · PNG 已保存' : 'PNG · 含放映厅二维码'}
                </p>
              </div>
              <div className="flex items-center gap-1">
                {dataUrl && !loading && (
                  <button
                    type="button"
                    onClick={startPrintCycle}
                    className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-white/55 transition hover:bg-white/10 hover:text-white"
                    aria-label="重新出票"
                    title="重新播放出票动画"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  onClick={onClose}
                  className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-white/60 transition hover:bg-white/10 hover:text-white"
                  aria-label="关闭"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="thin-scroll flex flex-1 flex-col items-center overflow-y-auto bg-[#0a0a0c] px-5 pt-5 pb-4">
              {/* Ultra-Minimalist Recessed Printer Exit Slit */}
              <div
                data-receipt-printer-slot="true"
                aria-hidden="true"
                className="relative z-30 h-[10px] w-[min(78vw,calc(50dvh*0.5276+42px),272px)] shrink-0 rounded-full border-b border-white/16 bg-[#030305] shadow-[inset_0_3px_8px_rgba(0,0,0,0.98),0_1px_0_rgba(255,255,255,0.08)]"
              />

              {loading ? (
                <div className="flex flex-col items-center gap-3 py-16 text-white/60">
                  <Loader2 className="h-6 w-6 animate-spin" />
                  <span className="text-xs tracking-wider">出票准备中…</span>
                </div>
              ) : error ? (
                <div className="py-12 text-center text-sm text-rose-300">{error}</div>
              ) : paperPreviewUrl ? (
                <div className="relative -mt-[5px] flex w-[min(88vw,310px)] justify-center overflow-hidden px-6 pt-0 pb-11">
                  {/* Center column matches exact rendered paper width so stub, bridge, tear line & paper align 1:1 */}
                  <div className="relative flex w-[min(64vw,calc(50dvh*0.5276),226px)] shrink-0 justify-center">
                    {/* Soft cast shadow inside the slit lip */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute top-0 right-0 left-0 z-20 h-4 bg-gradient-to-b from-black/72 via-black/24 to-transparent"
                    />

                    {/* Matching Serrated Paper Stub Remaining in the Slit */}
                    <div
                      data-receipt-stub="true"
                      aria-hidden="true"
                      className={`pointer-events-none absolute top-0 right-0 left-0 z-10 transition-opacity duration-150 ${
                        isTorn ? 'opacity-100' : 'opacity-0'
                      }`}
                    >
                      <div className="h-[7px] w-full bg-gradient-to-b from-[#DFD8CA] to-[#F2EDE3]" />
                      <svg
                        viewBox="0 0 268 7"
                        preserveAspectRatio="none"
                        className="block h-[7px] w-full drop-shadow-[0_2px_4px_rgba(0,0,0,0.5)]"
                      >
                        <path
                          d="M0,0 L268,0 L268,1 L262.64,7 L257.28,1 L251.92,7 L246.56,1 L241.2,7 L235.84,1 L230.48,7 L225.12,1 L219.76,7 L214.4,1 L209.04,7 L203.68,1 L198.32,7 L192.96,1 L187.6,7 L182.24,1 L176.88,7 L171.52,1 L166.16,7 L160.8,1 L155.44,7 L150.08,1 L144.72,7 L139.36,1 L134,7 L128.64,1 L123.28,7 L117.92,1 L112.56,7 L107.2,1 L101.84,7 L96.48,1 L91.12,7 L85.76,1 L80.4,7 L75.04,1 L69.68,7 L64.32,1 L58.96,7 L53.6,1 L48.24,7 L42.88,1 L37.52,7 L32.16,1 L26.8,7 L21.44,1 L16.08,7 L10.72,1 L5.36,7 L0,1 Z"
                          fill="#F2EDE3"
                        />
                      </svg>
                    </div>

                    {/* Left-to-right perforation tear sweep */}
                    {tearing && (
                      <motion.div
                        aria-hidden="true"
                        initial={{ scaleX: 0, opacity: 1 }}
                        animate={{ scaleX: 1, opacity: [1, 1, 0.2] }}
                        transition={{ duration: 0.24, ease: 'easeInOut' }}
                        className="pointer-events-none absolute top-[11px] right-0 left-0 z-30 h-[2px] origin-left bg-gradient-to-r from-white/95 via-[#f5f3ee] to-amber-100/80 shadow-[0_0_8px_rgba(255,255,255,0.85)]"
                      />
                    )}

                    {/* Outer layer: Stepper-motor printer extrusion */}
                    <motion.div
                      key={printRunKey}
                      data-receipt-printing={printing ? 'true' : 'false'}
                      data-receipt-paper="true"
                      initial={reducedMotion ? { y: '0%', rotate: 0 } : { y: '-100%', rotate: 0 }}
                      animate={
                        reducedMotion || isTorn || tearing
                          ? { y: '0%', rotate: 0 }
                          : {
                              y: [
                                '-100%',
                                '-91%',
                                '-90.2%',
                                '-79%',
                                '-78.1%',
                                '-66%',
                                '-65.1%',
                                '-52.5%',
                                '-51.6%',
                                '-39%',
                                '-38.1%',
                                '-25%',
                                '-24.1%',
                                '-11%',
                                '-10.2%',
                                '0%',
                                '1.1%',
                                '-0.3%',
                                '0%',
                              ],
                              rotate: [
                                0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, -0.3, 0.12, 0,
                              ],
                            }
                      }
                      transition={
                        reducedMotion || isTorn || tearing
                          ? { duration: 0.08 }
                          : {
                              duration: 1.95,
                              ease: 'linear',
                              times: [
                                0, 0.07, 0.1, 0.17, 0.2, 0.27, 0.3, 0.37, 0.4, 0.47, 0.5,
                                0.58, 0.61, 0.69, 0.72, 0.81, 0.88, 0.94, 1,
                              ],
                            }
                      }
                      className="w-full origin-top will-change-transform"
                    >
                      {/* Inner layer: Hand-tear detachment & settle */}
                      <motion.div
                        data-receipt-torn={isTorn ? 'true' : 'false'}
                        animate={
                          isTorn
                            ? {
                                y: reducedMotion ? 24 : [0, 30, 24],
                                x: reducedMotion ? 2 : [0, 5, 2],
                                rotate: reducedMotion ? -1.05 : [0, -1.9, -1.05],
                              }
                            : { y: 0, x: 0, rotate: 0 }
                        }
                        transition={
                          isTorn
                            ? {
                                duration: reducedMotion ? 0 : 0.48,
                                times: [0, 0.58, 1],
                                ease: [0.22, 1, 0.36, 1],
                              }
                            : { duration: 0 }
                        }
                        className="relative flex w-full origin-top flex-col items-center pt-[8px] will-change-transform"
                      >
                        {/* Seamless Continuous Paper Bridge Connecting Receipt Into the Exit Slit */}
                        <div
                          data-receipt-bridge="true"
                          aria-hidden="true"
                          className={`pointer-events-none absolute top-0 right-0 left-0 z-10 flex h-[16px] flex-col justify-between bg-gradient-to-b from-[#EBE4D6] via-[#F0EAE0] to-[#F2EDE3] transition-opacity duration-150 ${
                            isTorn ? 'opacity-0' : 'opacity-100'
                          }`}
                        >
                          <div className="mt-[10px] w-full border-b border-dashed border-[#1e1d1b]/18" />
                        </div>

                        <img
                          src={paperPreviewUrl}
                          alt="年度 Top 10 音乐小票"
                          className="block h-auto w-full drop-shadow-[0_18px_36px_rgba(0,0,0,0.68)]"
                        />
                      </motion.div>
                    </motion.div>
                  </div>
                </div>
              ) : null}
            </div>

            <div className="flex items-center gap-2.5 border-t border-white/10 bg-[#121215] px-5 py-4">
              <ShimmerButton
                onClick={handleDownload}
                disabled={loading || !dataUrl}
                className="flex-1 gap-2 px-4 py-2.5 text-sm font-medium text-[#f5f3ee]"
              >
                <Download className="h-4 w-4" />
                保存小票
              </ShimmerButton>
              <button
                onClick={handleCopy}
                className="flex items-center justify-center gap-1.5 rounded-full border border-white/20 px-4 py-2.5 text-sm text-white/85 transition hover:border-white/40 hover:bg-white/10"
              >
                {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
                {copied ? '已复制' : '复制链接'}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
