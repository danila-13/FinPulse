export function PulseMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect width="32" height="32" rx="8" className="fill-elevated" />
      <path
        d="M4 17h5l2.2-6.5 3.4 13.2L18.5 11 21 17h7"
        className="stroke-accent"
        fill="none"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
