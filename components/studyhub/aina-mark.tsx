/** A folded capital A, shared by the assistant and its navigation entry. */
export function AinaMark({ size = 40, className }: { size?: number; className?: string }) {
  return (
    <svg
      viewBox="0 0 48 48"
      width={size}
      height={size}
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <rect width="48" height="48" rx="15" fill="#41449c" />
      <path
        d="M25 8.5c-2 0-3.6 1.2-4.5 3.2L10.8 34c-.5 1.2.4 2.5 1.7 2.5h5.2L29.3 11.6A4.7 4.7 0 0 0 25 8.5Z"
        fill="#fff"
      />
      <path d="m25.9 18.9 3.4-7.3 8.1 22.7c.4 1.1-.4 2.2-1.6 2.2h-5.2l-4.7-17.6Z" fill="#babffa" />
      <path
        d="M18.9 33.9c4.5-.9 8.1-3.3 10.2-6.1l-1.8-5.3c-1.5 3.3-4 5.9-6.3 7.1l-2.1 4.3Z"
        fill="#e4e5ff"
      />
    </svg>
  );
}
