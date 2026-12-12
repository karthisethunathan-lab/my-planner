// Small building blocks for the Personal Growth dashboard

// A plain SVG progress ring: no tooltips, no focus boxes, crisp at any size
export function ProgressRing({ pct, size = 120, stroke = 12, color = '#207585', track, className = '', children, label }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const shown = Math.max(0, Math.min(100, pct || 0));
  return (
    <div className={`pr ${className}`} style={{ width: size, height: size }} role="img" aria-label={label || `${Math.round(shown)}%`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track || 'var(--pr-track)'} strokeWidth={stroke} />
        {shown > 0 && (
          <circle
            cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round"
            strokeDasharray={`${(shown / 100) * c} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`}
            className="pr-arc"
          />
        )}
      </svg>
      <div className="pr-center">{children}</div>
    </div>
  );
}
