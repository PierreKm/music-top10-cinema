import React, { type ComponentPropsWithoutRef, type CSSProperties } from 'react';

export interface ShimmerButtonProps extends ComponentPropsWithoutRef<'button'> {
  shimmerColor?: string;
  shimmerSize?: string;
  borderRadius?: string;
  shimmerDuration?: string;
  background?: string;
  className?: string;
  children?: React.ReactNode;
}

export const ShimmerButton = React.forwardRef<HTMLButtonElement, ShimmerButtonProps>(
  (
    {
      shimmerColor = '#f5f3ee',
      shimmerSize = '0.09em',
      shimmerDuration = '2.8s',
      borderRadius = '9999px',
      background = 'rgba(18, 18, 23, 0.94)',
      className = '',
      children,
      disabled,
      type = 'button',
      style,
      ...props
    },
    ref,
  ) => {
    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled}
        style={
          {
            '--spread': '90deg',
            '--shimmer-color': shimmerColor,
            '--radius': borderRadius,
            '--speed': shimmerDuration,
            '--cut': shimmerSize,
            '--bg': background,
            ...style,
          } as CSSProperties
        }
        className={`group relative z-0 inline-flex cursor-pointer items-center justify-center overflow-hidden [border-radius:var(--radius)] border border-white/15 whitespace-nowrap text-[#f5f3ee] [background:var(--bg)] transform-gpu transition-transform duration-300 ease-in-out hover:scale-[1.02] active:translate-y-px active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:scale-100 ${className}`}
        {...props}
      >
        {/* orbiting shimmer spark */}
        {!disabled && (
          <div
            aria-hidden="true"
            className="shimmer-cq pointer-events-none absolute inset-0 -z-30 overflow-visible blur-[2px] motion-reduce:hidden"
          >
            <div className="animate-shimmer-slide absolute inset-0 aspect-square h-[100cqh] rounded-none">
              <div className="animate-spin-around absolute -inset-full w-auto [translate:0_0] rotate-0 [background:conic-gradient(from_calc(270deg-(var(--spread)*0.5)),transparent_0,var(--shimmer-color)_var(--spread),transparent_var(--spread))]" />
            </div>
          </div>
        )}

        {children}

        {/* inner glossy highlight */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 size-full [border-radius:var(--radius)] shadow-[inset_0_-8px_10px_#ffffff1f] transform-gpu transition-all duration-300 ease-in-out group-hover:shadow-[inset_0_-6px_12px_#ffffff44] group-active:shadow-[inset_0_-10px_12px_#ffffff44]"
        />

        {/* solid backdrop inset inside the shimmer border */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-[var(--cut)] -z-20 [border-radius:var(--radius)] [background:var(--bg)]"
        />
      </button>
    );
  },
);

ShimmerButton.displayName = 'ShimmerButton';
