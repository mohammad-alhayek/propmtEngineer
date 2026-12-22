const PATHS = {
  home: 'M3 10.5 12 3l9 7.5M5 9.5V20h5v-5h4v5h5V9.5',
  builder: 'M12 3 3 8l9 5 9-5-9-5ZM3 12l9 5 9-5M3 16l9 5 9-5',
  analyzer: 'M4 20V10M10 20V4M16 20v-8M22 20H2',
  playground: 'M8 5v14l11-7L8 5Z',
  comparison: 'M4 5h6v14H4zM14 5h6v14h-6z',
  library: 'M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3V4ZM5 17a3 3 0 0 1 3-3h11',
  key: 'M15 7a4 4 0 1 1-3.5 5.9L4 20.5V17h3v-3h3l1.9-1.9A4 4 0 0 1 15 7Z',
  menu: 'M4 6h16M4 12h16M4 18h16',
  close: 'M6 6l12 12M18 6 6 18',
  bolt: 'M13 2 4 14h7l-1 8 9-12h-7l1-8Z',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, className = 'h-5 w-5' }: { name: IconName; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
