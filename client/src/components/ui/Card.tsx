import type { HTMLAttributes } from 'react';

export function Card({ className = '', ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={`min-w-0 rounded-xl border border-line bg-panel p-4 shadow-sm sm:p-5 ${className}`} {...rest} />;
}
