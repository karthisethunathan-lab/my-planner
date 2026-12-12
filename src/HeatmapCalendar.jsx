import { useEffect, useRef, useState } from 'react';

// Last 12 months of check-ins. data: { "YYYY-MM-DD": { done, total } }
// done = habits checked that day, total = habits tracked that month.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const CELL = 12;
const GAP = 3;

const pad = (n) => String(n).padStart(2, '0');
const keyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function levelOf(entry) {
  if (!entry || !entry.done) return 0;
  const ratio = entry.total > 0 ? entry.done / entry.total : 1;
  if (ratio >= 0.999) return 4;
  if (ratio >= 0.66) return 3;
  if (ratio >= 0.33) return 2;
  return 1;
}

function buildWeeks() {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const start = new Date(today);
  start.setDate(start.getDate() - 364);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7)); // back to Monday
  const weeks = [];
  for (let d = new Date(start); d <= today; d.setDate(d.getDate() + 1)) {
    const row = (d.getDay() + 6) % 7; // Monday = 0
    if (row === 0) weeks.push(Array(7).fill(null));
    weeks[weeks.length - 1][row] = new Date(d);
  }
  return weeks;
}

const HeatmapCalendar = ({ data }) => {
  const [weeks] = useState(buildWeeks);
  const [picked, setPicked] = useState(null);
  const scrollRef = useRef(null);

  // Start at the latest weeks (they are on the right)
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, []);

  const monthLabels = [];
  weeks.forEach((week, i) => {
    const first = week.find((d) => d && d.getDate() === 1);
    if (first && i < weeks.length - 1) monthLabels.push({ i, label: MONTHS[first.getMonth()] });
  });

  let activeDays = 0; let fullDays = 0;
  Object.values(data || {}).forEach((e) => { if (e?.done) { activeDays++; if (levelOf(e) === 4) fullDays++; } });

  const pickedEntry = picked ? data?.[keyOf(picked)] : null;
  const width = weeks.length * (CELL + GAP);

  return (
    <div className="hm">
      <div className="hm-scroll" ref={scrollRef}>
        <div className="hm-inner" style={{ width: width + 30 }}>
          <div className="hm-months" style={{ marginLeft: 30 }}>
            {monthLabels.map((m) => (
              <span key={`${m.i}-${m.label}`} style={{ left: m.i * (CELL + GAP) }}>{m.label}</span>
            ))}
          </div>
          <div className="hm-body">
            <div className="hm-days" aria-hidden="true">
              <span>Mon</span><span /><span>Wed</span><span /><span>Fri</span><span /><span />
            </div>
            <div className="hm-grid" role="grid" aria-label="Check-ins over the last 12 months">
              {weeks.map((week, wi) => (
                <div className="hm-col" key={wi} role="row">
                  {week.map((date, ri) => {
                    if (!date) return <span key={ri} className="hm-cell is-empty" />;
                    const k = keyOf(date);
                    const entry = data?.[k];
                    const lvl = levelOf(entry);
                    const label = `${date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}: ${entry?.done || 0} of ${entry?.total || 0} habits`;
                    return (
                      <button
                        type="button"
                        key={ri}
                        role="gridcell"
                        className={`hm-cell lvl-${lvl} ${picked && keyOf(picked) === k ? 'is-picked' : ''}`}
                        title={label}
                        aria-label={label}
                        onClick={() => setPicked(date)}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="hm-foot">
        <p className="hm-detail" aria-live="polite">
          {picked
            ? <><strong>{picked.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</strong> · {pickedEntry?.done || 0} of {pickedEntry?.total || 0} habits done</>
            : <><strong>{activeDays}</strong> active days · <strong>{fullDays}</strong> perfect days</>}
        </p>
        <div className="hm-legend" aria-hidden="true">
          <span>Less</span>
          {[0, 1, 2, 3, 4].map((l) => <i key={l} className={`hm-cell lvl-${l}`} />)}
          <span>More</span>
        </div>
      </div>
    </div>
  );
};

export default HeatmapCalendar;
