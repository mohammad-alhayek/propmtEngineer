import type { ButtonHTMLAttributes } from 'react';
import { Link, type LinkProps } from 'react-router';

type Variant = 'primary' | 'secondary' | 'ghost';
type Size = 'sm' | 'md';

const base =
  'inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50';
const variants: Record<Variant, string> = {
  primary: 'bg-accent-strong text-white shadow-sm hover:bg-accent-strong/90',
  secondary: 'border border-field/60 bg-panel text-fg hover:border-accent hover:bg-panel-2',
  ghost: 'text-muted hover:bg-hover hover:text-strong',
};
const sizes: Record<Size, string> = { sm: 'min-h-8 px-3 py-1.5 text-sm', md: 'min-h-10 px-4 py-2 text-sm' };

function classes(variant: Variant, size: Size, extra?: string) {
  return [base, variants[variant], sizes[size], extra].filter(Boolean).join(' ');
}

interface Common {
  variant?: Variant;
  size?: Size;
}

export function Button({
  variant = 'primary',
  size = 'md',
  className,
  type = 'button',
  ...rest
}: Common & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type={type} className={classes(variant, size, className)} {...rest} />;
}

export function ButtonLink({
  variant = 'primary',
  size = 'md',
  className,
  ...rest
}: Common & LinkProps) {
  return <Link className={classes(variant, size, className)} {...rest} />;
}
