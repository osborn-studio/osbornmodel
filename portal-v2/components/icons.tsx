export function BrandMark({ size = 30 }: { size?: number }) {
  return (
    <span className="grid place-items-center" style={{ width: size, height: size, borderRadius: 8, background: "linear-gradient(135deg,var(--navy),var(--navy2))", boxShadow: "inset 0 1px 0 rgba(255,255,255,.25)" }}>
      <svg width={size * 0.53} height={size * 0.53} viewBox="0 0 24 24" fill="none">
        <path d="M4 19V7l8-4 8 4v12" stroke="#fff" strokeWidth="1.7" strokeLinejoin="round" />
        <path d="M9 19v-6h6v6" stroke="#bcd3f2" strokeWidth="1.7" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

export function Arrow({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="transition-transform group-hover:translate-x-[3px]">
      <path d="M5 12h14M13 6l6 6-6 6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Recalc({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <path d="M4 12a8 8 0 1 1 2.34 5.66M4 12V7m0 5h5" stroke="#fff" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function WarnIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <path d="M12 9v4m0 4h.01M10.3 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.7 3.86a2 2 0 0 0-3.4 0Z" stroke="#b8860b" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Chevron({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <path d="M9 6l6 6-6 6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
