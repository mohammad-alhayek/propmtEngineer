import type { HTMLAttributes } from 'react';

export function Card({ className = '', ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={`rounded-xl border border-line bg-panel/80 p-5 shadow-sm shadow-black/20 ${className}`}
      {...rest}
    />
  );
}
