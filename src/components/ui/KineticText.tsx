import type { HTMLAttributes } from 'react';

type KineticTag = 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6' | 'p' | 'span';

export interface KineticTextProps extends HTMLAttributes<HTMLElement> {
  text: string;
  as?: KineticTag;
}

export function KineticText({
  text,
  as: Tag = 'h1',
  className = '',
  style,
  ...rest
}: KineticTextProps) {
  const chars = Array.from(text);

  return (
    <Tag
      {...rest}
      className={`kinetic-text inline-flex flex-nowrap items-baseline whitespace-nowrap ${className}`}
      style={style}
    >
      {chars.map((letter, i) => {
        const isSpace = letter === ' ';

        return (
          <span
            key={`${i}-${letter}`}
            aria-hidden="true"
            className={`kinetic-char select-none ${isSpace ? 'w-[0.26em]' : ''}`}
          >
            {isSpace ? '\u00A0' : letter}
          </span>
        );
      })}
      <span className="sr-only">{text}</span>
    </Tag>
  );
}
