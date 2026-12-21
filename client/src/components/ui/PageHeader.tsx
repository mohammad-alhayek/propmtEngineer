import type { ReactNode } from 'react';

export function PageHeader({
  title,
  description,
  badge,
}: {
  title: string;
  description: string;
  badge?: ReactNode;
}) {
  return (
    <header className="mb-8">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">{title}</h1>
        {badge}
      </div>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-zinc-400 sm:text-base">
        {description}
      </p>
    </header>
  );
}
