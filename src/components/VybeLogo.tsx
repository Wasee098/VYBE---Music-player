interface VybeLogoProps {
  compact?: boolean;
}

export function VybeLogo({ compact = false }: VybeLogoProps) {
  return (
    <span className="inline-flex items-center gap-2.5 select-none whitespace-nowrap shrink-0">
      <svg
        width={compact ? 26 : 30}
        height={compact ? 26 : 30}
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect width="32" height="32" rx="9" fill="var(--vybe-accent)" />
        <path
          d="M9 11L16 22L23 11"
          stroke="var(--vybe-accent-fg)"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="16" cy="9.5" r="2" fill="var(--vybe-accent-fg)" />
      </svg>
      {!compact && (
        <span className="font-display text-xl font-extrabold tracking-tight text-[var(--vybe-text)]">
          VYBE
        </span>
      )}
    </span>
  );
}
