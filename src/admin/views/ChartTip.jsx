const fmtDay = (k) => new Date(k + 'T00:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

/** Hover tooltip for dashboard charts: label, a colour swatch per series, and the value. */
export default function ChartTip({ active, payload, label, labels, fmtLabel = fmtDay, fmtValue }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="ad-tip">
      <div className="ad-tip-title">{fmtLabel(label)}</div>
      {payload.map(p => (
        <div key={p.dataKey} className="ad-tip-row">
          <span className="ad-tip-swatch" style={{ background: p.color }} />
          <span>{labels?.[p.dataKey] || p.name}</span>
          <strong>{p.value === null || p.value === undefined ? '—' : fmtValue ? fmtValue(p.value) : p.value}</strong>
        </div>
      ))}
    </div>
  );
}

