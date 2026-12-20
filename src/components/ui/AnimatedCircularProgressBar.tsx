import type { CSSProperties } from 'react';

export interface AnimatedCircularProgressBarProps {
  max?: number;
  min?: number;
  value?: number;
  gaugePrimaryColor?: string;
  gaugeSecondaryColor?: string;
  strokeWidth?: number;
  showPercentSymbol?: boolean;
  className?: string;
}

/**
 * Magic UI Animated Circular Progress Bar adapted for dark velvet cinema UI.
 * Uses dual counter-rotated SVG arcs with a crisp gap and smooth GPU dash transitions.
 */
export function AnimatedCircularProgressBar({
  max = 100,
  min = 0,
  value = 0,
  gaugePrimaryColor = '#f5f3ee',
  gaugeSecondaryColor = 'rgba(255, 255, 255, 0.14)',
  strokeWidth = 8,
  showPercentSymbol = true,
  className = '',
}: AnimatedCircularProgressBarProps) {
  const circumference = 2 * Math.PI * 45;
  const percentPx = circumference / 100;
  const clamped = Math.max(min, Math.min(max, value));
  const currentPercent = Math.round(((clamped - min) / Math.max(1, max - min)) * 100);

  return (
    <div
      role="progressbar"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(clamped)}
      className={`relative size-32 font-semibold ${className}`}
      style={
        {
          '--circle-size': '100px',
          '--circumference': `${circumference}`,
          '--percent-to-px': `${percentPx}px`,
          '--gap-percent': '5',
          '--offset-factor': '0',
          '--transition-length': '0.45s',
          '--transition-step': '160ms',
          '--delay': '0s',
          '--percent-to-deg': '3.6deg',
          transform: 'translateZ(0)',
        } as CSSProperties
      }
    >
      <svg
        fill="none"
        className="size-full"
        strokeWidth="2"
        viewBox="0 0 100 100"
      >
        {currentPercent <= 90 && currentPercent >= 0 && (
          <circle
            cx="50"
            cy="50"
            r="45"
            strokeWidth={strokeWidth}
            strokeDashoffset="0"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="opacity-100"
            style={
              {
                stroke: gaugeSecondaryColor,
                '--stroke-percent': 90 - currentPercent,
                '--offset-factor-secondary': 'calc(1 - var(--offset-factor))',
                strokeDasharray:
                  'calc(var(--stroke-percent) * var(--percent-to-px)) var(--circumference)',
                transform:
                  'rotate(calc(1turn - 90deg - (var(--gap-percent) * var(--percent-to-deg) * var(--offset-factor-secondary)))) scaleY(-1)',
                transition: 'all var(--transition-length) ease var(--delay)',
                transformOrigin:
                  'calc(var(--circle-size) / 2) calc(var(--circle-size) / 2)',
              } as CSSProperties
            }
          />
        )}
        <circle
          cx="50"
          cy="50"
          r="45"
          strokeWidth={strokeWidth}
          strokeDashoffset="0"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="opacity-100"
          style={
            {
              stroke: gaugePrimaryColor,
              '--stroke-percent': currentPercent,
              strokeDasharray:
                'calc(var(--stroke-percent) * var(--percent-to-px)) var(--circumference)',
              transition:
                'var(--transition-length) ease var(--delay), stroke var(--transition-length) ease var(--delay)',
              transitionProperty: 'stroke-dasharray, transform',
              transform:
                'rotate(calc(-90deg + var(--gap-percent) * var(--offset-factor) * var(--percent-to-deg)))',
              transformOrigin:
                'calc(var(--circle-size) / 2) calc(var(--circle-size) / 2)',
            } as CSSProperties
          }
        />
      </svg>

      <span
        data-current-value={currentPercent}
        className="font-mono-num absolute inset-0 m-auto flex size-fit items-baseline justify-center text-[#f5f3ee]"
      >
        <span>{currentPercent}</span>
        {showPercentSymbol && (
          <span className="ml-[1px] text-[0.5em] font-normal text-white/55">%</span>
        )}
      </span>
    </div>
  );
}
