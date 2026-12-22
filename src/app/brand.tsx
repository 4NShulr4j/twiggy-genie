/** The wordmark: a twig with two leaves. */
export function Brand() {
  return (
    <span className="brand">
      <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true">
        <rect width="32" height="32" rx="9" fill="var(--accent)" />
        <path d="M9 24 22 10" stroke="var(--accent-ink)" strokeWidth="2.4" strokeLinecap="round" />
        <path d="M14 18.5c-4.5.5-7-2-6.5-6.5 4.5-.5 7 2 6.5 6.5Z" fill="var(--accent-ink)" />
        <path d="M18 14.500c-.5-4.500 2-7 6.500-6.500.5 4.500-2 7-6.500 6.500Z" fill="var(--accent-ink)" />
      </svg>
      Twiggy <em>Genie</em>
    </span>
  );
}
