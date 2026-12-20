import React, { useCallback, useEffect, useImperativeHandle, useRef, type ButtonHTMLAttributes } from 'react';
import { flushSync } from 'react-dom';
import { Sparkles, Waves } from 'lucide-react';
import type { BackgroundVisualMode } from '../cinema/FluidSoundCanvas';

export interface AnimatedBgTogglerProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onChange'> {
  bgMode: BackgroundVisualMode;
  onSwitchMode: (nextMode: BackgroundVisualMode, syncSnap: boolean) => void;
  duration?: number;
}

function getCircleClipPaths(
  cx: number,
  cy: number,
  maxRadius: number,
  viewportWidth: number,
  viewportHeight: number,
): [string, string] {
  const toX = (x: number) => `${(x / viewportWidth) * 100}%`;
  const toY = (y: number) => `${(y / viewportHeight) * 100}%`;
  // circle() percentage radii resolve against hypot(w, h) / sqrt(2) of the reference box.
  const toRadius = (r: number) =>
    `${(r / (Math.hypot(viewportWidth, viewportHeight) / Math.SQRT2)) * 100}%`;
  const center = `${toX(cx)} ${toY(cy)}`;
  return [`circle(0% at ${center})`, `circle(${toRadius(maxRadius)} at ${center})`];
}

export const AnimatedBgToggler = React.forwardRef<HTMLButtonElement, AnimatedBgTogglerProps>(
  ({ bgMode, onSwitchMode, duration = 520, className = '', onClick, ...props }, ref) => {
    const buttonRef = useRef<HTMLButtonElement | null>(null);
    const isTransitioningRef = useRef(false);
    const activeAnimRef = useRef<Animation | null>(null);

    useImperativeHandle(ref, () => buttonRef.current as HTMLButtonElement);

    const cancelAnim = useCallback(() => {
      activeAnimRef.current?.cancel();
      activeAnimRef.current = null;
    }, []);

    useEffect(() => {
      return () => {
        cancelAnim();
        if (!isTransitioningRef.current) return;
        isTransitioningRef.current = false;
        const root = document.documentElement;
        if (root.dataset.magicuiThemeVt !== 'active') return;
        delete root.dataset.magicuiThemeVt;
        root.style.removeProperty('--magicui-theme-toggle-vt-duration');
        root.style.removeProperty('--magicui-theme-vt-clip-from');
      };
    }, [cancelAnim]);

    const toggleMode = useCallback(() => {
      const button = buttonRef.current;
      const root = document.documentElement;
      if (!button || isTransitioningRef.current || root.dataset.magicuiThemeVt === 'active') {
        return;
      }

      const nextMode: BackgroundVisualMode = bgMode === 'fluid' ? 'apple-blur' : 'fluid';

      let applied = false;
      const applyChange = (syncSnap: boolean) => {
        if (applied) return;
        applied = true;
        onSwitchMode(nextMode, syncSnap);
      };

      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;

      if (
        prefersReducedMotion ||
        typeof document.startViewTransition !== 'function' ||
        viewportWidth <= 0 ||
        viewportHeight <= 0
      ) {
        applyChange(false);
        return;
      }

      const { top, left, width, height } = button.getBoundingClientRect();
      const x = left + width / 2;
      const y = top + height / 2;
      const maxRadius = Math.hypot(
        Math.max(x, viewportWidth - x),
        Math.max(y, viewportHeight - y),
      );
      const clipPath = getCircleClipPaths(x, y, maxRadius, viewportWidth, viewportHeight);

      root.dataset.magicuiThemeVt = 'active';
      root.style.setProperty('--magicui-theme-toggle-vt-duration', `${duration}ms`);
      root.style.setProperty('--magicui-theme-vt-clip-from', clipPath[0]);

      const cleanup = () => {
        isTransitioningRef.current = false;
        delete root.dataset.magicuiThemeVt;
        root.style.removeProperty('--magicui-theme-toggle-vt-duration');
        root.style.removeProperty('--magicui-theme-vt-clip-from');
        cancelAnim();
      };

      isTransitioningRef.current = true;
      (
        document.querySelector('canvas[data-gl-inits]') as
          | (HTMLCanvasElement & { __renderSyncFrame?: () => void })
          | null
      )?.__renderSyncFrame?.();
      let transition: ReturnType<Document['startViewTransition']>;
      try {
        transition = document.startViewTransition(() => {
          flushSync(() => applyChange(true));
        });
      } catch {
        cleanup();
        applyChange(false);
        return;
      }

      if (typeof transition?.finished?.finally === 'function') {
        transition.finished.finally(cleanup).catch(() => {});
      } else {
        cleanup();
      }

      const ready = transition?.ready;
      if (ready && typeof ready.then === 'function') {
        ready
          .then(() => {
            if (!isTransitioningRef.current) return;
            const anim = document.documentElement.animate(
              { clipPath },
              {
                duration,
                easing: 'ease-in-out',
                fill: 'forwards',
                pseudoElement: '::view-transition-new(root)',
              },
            );
            activeAnimRef.current = anim;
          })
          .catch(() => {});
      }
    }, [bgMode, onSwitchMode, duration, cancelAnim]);

    const handleClick = useCallback(
      (event: React.MouseEvent<HTMLButtonElement>) => {
        onClick?.(event);
        if (event.defaultPrevented) return;
        toggleMode();
      },
      [onClick, toggleMode],
    );

    const isAppleBlur = bgMode === 'apple-blur';

    return (
      <button
        {...props}
        ref={buttonRef}
        type="button"
        data-bg-toggle="true"
        aria-pressed={isAppleBlur}
        aria-label={isAppleBlur ? '切换至丝绸流体背景' : '切换至模糊肌理背景'}
        title="切换背景：丝绸流体 / Apple Music 模糊肌理 (B)"
        onClick={handleClick}
        className={`flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full transition ${
          isAppleBlur
            ? 'bg-white/20 text-white shadow-inner'
            : 'text-white/75 hover:bg-white/12 hover:text-white'
        } ${className}`}
      >
        {isAppleBlur ? (
          <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
        ) : (
          <Waves className="h-4 w-4 shrink-0" aria-hidden="true" />
        )}
        <span className="sr-only">切换背景</span>
      </button>
    );
  },
);

AnimatedBgToggler.displayName = 'AnimatedBgToggler';
