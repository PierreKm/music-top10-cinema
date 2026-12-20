import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';

export interface InteractiveHoverButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'light' | 'dark';
  hoverIcon?: ReactNode;
}

export function InteractiveHoverButton({
  children,
  variant = 'light',
  hoverIcon = <ArrowRight className="h-4 w-4 shrink-0" />,
  className = '',
  type = 'button',
  ...props
}: InteractiveHoverButtonProps) {
  const isLight = variant === 'light';

  const containerTone = isLight
    ? 'border-white/25 bg-[#f5f3ee] text-[#111114] shadow-[0_18px_50px_rgba(0,0,0,0.5)] hover:border-white/55'
    : 'border-white/28 bg-[#101014]/65 text-[#f5f3ee] backdrop-blur-md hover:border-[#f5f3ee]';

  const dotTone = isLight ? 'bg-[#141417]' : 'bg-[#f5f3ee]';
  const overlayTone = isLight ? 'text-[#f5f3ee]' : 'text-[#111114]';

  return (
    <button
      type={type}
      className={`group relative inline-flex min-w-[172px] cursor-pointer items-center justify-center overflow-hidden rounded-full border px-7 py-3.5 text-sm font-semibold whitespace-nowrap transition-colors duration-300 active:scale-[0.98] ${containerTone} ${className}`}
      {...props}
    >
      <span className="relative z-0 flex items-center justify-center gap-2.5">
        <span
          aria-hidden="true"
          className={`h-2 w-2 shrink-0 rounded-full transition-transform duration-300 ease-out group-hover:scale-[100.8] ${dotTone}`}
        />
        <span className="inline-block transition-all duration-300 ease-out group-hover:translate-x-10 group-hover:opacity-0">
          {children}
        </span>
      </span>

      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 z-10 flex translate-x-10 items-center justify-center gap-2 opacity-0 transition-all duration-300 ease-out group-hover:translate-x-0 group-hover:opacity-100 ${overlayTone}`}
      >
        <span>{children}</span>
        {hoverIcon}
      </span>
    </button>
  );
}
