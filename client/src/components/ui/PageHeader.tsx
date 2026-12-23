import type { ReactNode } from 'react';

export function PageHeader({
  title,
  description,
  badge,
}: {
  title: ReactNode;
  description: string;
  badge?: ReactNode;
}) {
  return (
    <header className="mb-8 border-b border-line pb-5">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight text-strong sm:text-3xl">{title}</h1>
        {badge}
      </div>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-subtle sm:text-base">{description}</p>
    </header>
  );
}
