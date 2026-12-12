import { useEffect, useMemo, useRef, useState } from 'react';
import './HabitsHub.css';
import { pushBackHandler } from './services/backStack';
import { HABIT_CATEGORIES, HABIT_SUGGESTIONS_POOL, splitHabitName, isHabitAdded, describeFrequency } from './habitsData';

const normalize = (s) => (s || '').toLowerCase().trim();

const FREQ_OPTIONS = [
  { id: 'daily', label: 'Daily', hint: 'Every day' },
  { id: 'weekly', label: 'Weekly', hint: 'Times per week' },
  { id: 'monthly', label: 'Monthly', hint: 'Times per month' },
  { id: 'alternate', label: 'Alternate', hint: 'Every other day' },
];
const defaultValueFor = (type, daysInMonth) => (type === 'weekly' ? 5 : type === 'monthly' ? 20 : type === 'alternate' ? Math.ceil(daysInMonth / 2) : 1);

const Icon = ({ d, children, size = 20 }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {d ? <path d={d} /> : children}
  </svg>
);
const ICONS = {
  back: <Icon d="M15 18l-6-6 6-6" />,
  close: <Icon d="M18 6 6 18M6 6l12 12" />,
  search: <Icon><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></Icon>,
  plus: <Icon d="M12 5v14M5 12h14" />,
  check: <Icon d="M5 12l5 5 9-10" />,
  trash: <Icon><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" /></Icon>,
  warn: <Icon><path d="M12 3l10 18H2L12 3z" /><path d="M12 10v4M12 18h.01" /></Icon>,
  chevron: <Icon d="M9 18l6-6-6-6" size={18} />,
};

/* ------------------------------------------------------------------------ */
/* Suggestion browser (used by the Add Habit sheet and the Habits page)      */
/* ------------------------------------------------------------------------ */
function SuggestionBrowser({ goals, onPick, compact = false }) {
  const [cat, setCat] = useState('all');
  const [query, setQuery] = useState('');
  const list = useMemo(() => {
    const q = normalize(query);
    return HABIT_SUGGESTIONS_POOL.filter(s => (cat === 'all' || s.cat === cat) && (!q || normalize(s.name).includes(q)));
  }, [cat, query]);

  return (
    <div className={`hh-suggest ${compact ? 'is-compact' : ''}`}>
      <label className="hh-search">
        {ICONS.search}
        <input type="search" placeholder="Search suggestions" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search suggested habits" />
      </label>
      <div className="hh-cats" role="tablist" aria-label="Habit categories">
        {HABIT_CATEGORIES.map(c => (
          <button key={c.id} type="button" role="tab" aria-selected={cat === c.id} className={`hh-cat ${cat === c.id ? 'is-active' : ''}`} onClick={() => setCat(c.id)}>
            {c.label}
          </button>
        ))}
      </div>
      {list.length === 0 ? (
        <p className="hh-empty-note">No suggestions match “{query}”. Type your own habit above instead.</p>
      ) : (
        <ul className="hh-suggest-list">
          {list.map(s => {
            const added = isHabitAdded(goals, s.name);
            const { emoji, text } = splitHabitName(s.name);
            return (
              <li key={s.name}>
                <button type="button" className={`hh-suggest-item ${added ? 'is-added' : ''}`} disabled={added} onClick={() => onPick(s)}>
                  <span className="hh-emoji" aria-hidden="true">{emoji || '•'}</span>
                  <span className="hh-suggest-text">
                    <span className="hh-suggest-name">{text}</span>
                    <span className="hh-suggest-meta">{added ? 'Already in your matrix' : `Suggested: ${describeFrequency(s.freqType, s.freqValue)}`}</span>
                  </span>
                  <span className="hh-suggest-action" aria-hidden="true">{added ? ICONS.check : ICONS.plus}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------------ */
/* Add Habit sheet: step 1 pick (type or choose), step 2 set frequency       */
/* ------------------------------------------------------------------------ */
export function AddHabitSheet({ open, onClose, isDarkMode, fullScreen, goals, daysInMonth, monthLabel, isMonthLocked, initialSuggestion, onAdd }) {
  // The parent mounts this fresh each time it opens, so initial state comes straight from the props
  const [step, setStep] = useState(initialSuggestion ? 'configure' : 'pick');
  const [name, setName] = useState(initialSuggestion?.name || '');
  const [freqType, setFreqType] = useState(initialSuggestion?.freqType || 'daily');
  const [freqValue, setFreqValue] = useState(initialSuggestion?.freqValue || 1);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);

  const pick = (s) => {
    setName(s.name);
    setFreqType(s.freqType || 'daily');
    setFreqValue(s.freqValue || 1);
    setError('');
    setStep('configure');
  };

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onCloseRef.current(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  // Android back: step 2 goes back to step 1 (unless it was opened from a suggestion), otherwise close
  const stepRef = useRef(step);
  useEffect(() => { stepRef.current = step; }, [step]);
  useEffect(() => {
    if (!open) return undefined;
    return pushBackHandler(() => {
      if (stepRef.current === 'configure' && !initialSuggestion) setStep('pick');
      else onCloseRef.current();
      return true;
    });
  }, [open, initialSuggestion]);

  if (!open) return null;

  const maxValue = freqType === 'weekly' ? 7 : daysInMonth;
  const setType = (t) => { setFreqType(t); setFreqValue(defaultValueFor(t, daysInMonth)); };
  const bump = (d) => setFreqValue(v => Math.min(maxValue, Math.max(1, Number(v) + d)));
  const { emoji, text } = splitHabitName(name);

  const continueWithCustom = (e) => {
    e.preventDefault();
    if (!name.trim()) { setError('Give your habit a name first.'); return; }
    if (isHabitAdded(goals, name)) { setError('That habit is already in your matrix.'); return; }
    setError('');
    setStep('configure');
  };

  const save = async (e) => {
    e.preventDefault();
    if (!name.trim()) { setStep('pick'); return; }
    if (isHabitAdded(goals, name)) { setError('That habit is already in your matrix.'); return; }
    setSaving(true);
    const ok = await onAdd(name.trim(), freqType, Number(freqValue));
    setSaving(false);
    if (ok === false) return;
  };

  const monthlyTarget = freqType === 'daily' ? daysInMonth : freqType === 'alternate' ? Math.ceil(daysInMonth / 2)
    : freqType === 'weekly' ? Math.round((Number(freqValue) * daysInMonth) / 7) : Number(freqValue);

  return (
    <div className={`hh-overlay ${fullScreen ? 'is-fullscreen' : ''} ${isDarkMode ? 'dark' : ''}`} onClick={onClose}>
      <div className="hh-sheet" role="dialog" aria-modal="true" aria-labelledby="hh-add-title" onClick={(e) => e.stopPropagation()}>
        <header className="hh-topbar">
          {step === 'configure' && !initialSuggestion ? (
            <button type="button" className="hh-icon-btn" onClick={() => setStep('pick')} aria-label="Back">{ICONS.back}</button>
          ) : (
            <button type="button" className="hh-icon-btn" onClick={onClose} aria-label="Close">{ICONS.close}</button>
          )}
          <h3 id="hh-add-title">{step === 'pick' ? 'Add a habit' : 'How often?'}</h3>
          <span className="hh-steps" aria-label={`Step ${step === 'pick' ? 1 : 2} of 2`}>
            <i className={step === 'pick' ? 'is-on' : ''} /><i className={step === 'configure' ? 'is-on' : ''} />
          </span>
        </header>

        {isMonthLocked ? (
          <div className="hh-body"><p className="hh-locked-note">{monthLabel} is marked as completed. Unlock the month on the matrix to add habits.</p></div>
        ) : step === 'pick' ? (
          <>
            <div className="hh-body">
              <form onSubmit={continueWithCustom} className="hh-custom">
                <label htmlFor="hh-name" className="hh-label">Create your own</label>
                <div className="hh-custom-row">
                  <input id="hh-name" type="text" placeholder="e.g. Morning walk, Read 15 mins" value={name} onChange={(e) => { setName(e.target.value); setError(''); }} autoComplete="off" maxLength={80} />
                  <button type="submit" className="hh-btn hh-btn-primary hh-btn-sm" disabled={!name.trim()}>Next</button>
                </div>
                {error && <p className="hh-error" role="alert">{error}</p>}
              </form>
              <div className="hh-divider"><span>or pick a suggestion</span></div>
              <SuggestionBrowser goals={goals} onPick={pick} />
            </div>
          </>
        ) : (
          <form onSubmit={save} className="hh-config">
            <div className="hh-body">
              <div className="hh-habit-preview">
                <span className="hh-emoji hh-emoji-lg" aria-hidden="true">{emoji || '✦'}</span>
                <div className="hh-habit-preview-text">
                  <label htmlFor="hh-name-2" className="hh-label">Habit</label>
                  <input id="hh-name-2" type="text" value={emoji ? text : name} maxLength={80}
                    onChange={(e) => { setName(emoji ? `${emoji} ${e.target.value}` : e.target.value); setError(''); }} />
                </div>
              </div>

              <div className="hh-label">Frequency</div>
              <div className="hh-freq-grid" role="radiogroup" aria-label="Frequency">
                {FREQ_OPTIONS.map(o => (
                  <button key={o.id} type="button" role="radio" aria-checked={freqType === o.id} className={`hh-freq ${freqType === o.id ? 'is-selected' : ''}`} onClick={() => setType(o.id)}>
                    <strong>{o.label}</strong><span>{o.hint}</span>
                  </button>
                ))}
              </div>

              {(freqType === 'weekly' || freqType === 'monthly') && (
                <div className="hh-stepper-row">
                  <span>{freqType === 'weekly' ? 'Times per week' : 'Times per month'}</span>
                  <div className="hh-stepper">
                    <button type="button" onClick={() => bump(-1)} disabled={freqValue <= 1} aria-label="Fewer">−</button>
                    <output aria-live="polite">{freqValue}</output>
                    <button type="button" onClick={() => bump(1)} disabled={freqValue >= maxValue} aria-label="More">+</button>
                  </div>
                </div>
              )}

              <div className="hh-summary">
                <strong>{describeFrequency(freqType, freqValue, daysInMonth)}</strong>
                <span>About {monthlyTarget} check-ins in {monthLabel}</span>
              </div>
              {error && <p className="hh-error" role="alert">{error}</p>}
            </div>
            <footer className="hh-actions">
              <button type="submit" className="hh-btn hh-btn-primary" disabled={saving || !name.trim()}>
                {saving ? 'Adding…' : 'Add to my matrix'}
              </button>
            </footer>
          </form>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------------ */
/* Habits page: current habits, suggestions, reset                           */
/* ------------------------------------------------------------------------ */
export function HabitsPage({ goals, progress, selectedYear, selectedMonth, daysInMonth, monthLabel, isPremium, isMonthLocked, freeLimit = 4, onAddCustom, onPickSuggestion, onDeleteHabit, onResetHabits, onBack }) {
  const [tab, setTab] = useState('mine');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [ack, setAck] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetScope, setResetScope] = useState('month');
  const safeGoals = (goals || []).filter(g => g && g.id);

  const statsFor = (goal) => {
    let done = 0;
    for (let d = 1; d <= daysInMonth; d++) if (progress?.[`${selectedYear}-${selectedMonth}-${goal.id}-${d}`]) done++;
    let target = daysInMonth;
    if (goal.frequencyType === 'monthly') target = goal.frequencyValue;
    else if (goal.frequencyType === 'alternate') target = Math.ceil(daysInMonth / 2);
    else if (goal.frequencyType === 'weekly') { target = 0; for (let dc = 1; dc <= daysInMonth; dc += 7) target += Math.min(goal.frequencyValue, Math.min(7, daysInMonth - dc + 1)); }
    return { done, target, pct: target ? Math.min(100, Math.round((done / target) * 100)) : 0 };
  };

  useEffect(() => {
    if (!confirmOpen) return undefined;
    return pushBackHandler(() => { if (!resetting) setConfirmOpen(false); return true; });
  }, [confirmOpen, resetting]);

  const doReset = async () => {
    setResetting(true);
    await onResetHabits(resetScope);
    setResetting(false); setConfirmOpen(false); setAck(false);
  };

  return (
    <div className="hh-page">
      <div className="hh-page-head">
        <div>
          <h2>My Habits</h2>
          <p>{safeGoals.length} habit{safeGoals.length === 1 ? '' : 's'} in {monthLabel}{!isPremium ? ` · Free plan: ${freeLimit} active` : ''}</p>
        </div>
        {onBack && <button type="button" className="hh-btn hh-btn-ghost hh-btn-sm hh-desktop-only" onClick={onBack}>← Matrix</button>}
      </div>

      <div className="hh-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'mine'} className={tab === 'mine' ? 'is-active' : ''} onClick={() => setTab('mine')}>My habits</button>
        <button type="button" role="tab" aria-selected={tab === 'ideas'} className={tab === 'ideas' ? 'is-active' : ''} onClick={() => setTab('ideas')}>Suggestions</button>
      </div>

      {tab === 'mine' ? (
        <>
          <button type="button" className="hh-btn hh-btn-primary hh-add-wide" onClick={onAddCustom} disabled={isMonthLocked}>
            {ICONS.plus}<span>Add a habit</span>
          </button>
          {isMonthLocked && <p className="hh-locked-note">{monthLabel} is marked as completed, so habits can't be changed.</p>}

          {safeGoals.length === 0 ? (
            <div className="hh-empty">
              <div className="hh-empty-emoji" aria-hidden="true">🌱</div>
              <strong>No habits yet</strong>
              <span>Add your own or start from a suggestion.</span>
              <button type="button" className="hh-btn hh-btn-ghost hh-btn-sm" onClick={() => setTab('ideas')}>Browse suggestions</button>
            </div>
          ) : (
            <ul className="hh-list">
              {safeGoals.map((g, i) => {
                const { emoji, text } = splitHabitName(g.name);
                const st = statsFor(g);
                const locked = !isPremium && i >= freeLimit;
                return (
                  <li key={g.id} className={`hh-habit ${locked ? 'is-locked' : ''}`}>
                    <span className="hh-emoji" aria-hidden="true">{emoji || text.charAt(0).toUpperCase() || '•'}</span>
                    <div className="hh-habit-main">
                      <div className="hh-habit-name">{text}</div>
                      <div className="hh-habit-meta">
                        <span>{locked ? '🔒 Locked on Free plan' : describeFrequency(g.frequencyType, g.frequencyValue, daysInMonth)}</span>
                        <span>{st.done}/{st.target} this month</span>
                      </div>
                      <div className="hh-bar"><div style={{ width: `${st.pct}%` }} /></div>
                    </div>
                    {!isMonthLocked && (
                      <button type="button" className="hh-icon-btn hh-danger-icon" onClick={() => onDeleteHabit(g)} aria-label={`Delete ${text}`}>{ICONS.trash}</button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          <section className="hh-danger-zone">
            <div>
              <h3>Reset habits</h3>
              <p>Clear habits and check marks for this month, this year, or everything, and start fresh.</p>
            </div>
            <button type="button" className="hh-btn hh-btn-danger hh-btn-sm" onClick={() => { setAck(false); setResetScope(isMonthLocked ? 'year' : 'month'); setConfirmOpen(true); }}>
              Reset
            </button>
          </section>
        </>
      ) : (
        <SuggestionBrowser goals={safeGoals} onPick={onPickSuggestion} compact />
      )}

      {confirmOpen && (
        <div className="hh-overlay hh-confirm-overlay" onClick={() => !resetting && setConfirmOpen(false)}>
          <div className="hh-confirm" role="alertdialog" aria-modal="true" aria-labelledby="hh-reset-title" aria-describedby="hh-reset-desc" onClick={(e) => e.stopPropagation()}>
            <div className="hh-confirm-icon">{ICONS.warn}</div>
            <h3 id="hh-reset-title">Reset habits</h3>
            <div className="hh-scope" role="radiogroup" aria-label="What to reset">
              {[
                { id: 'month', title: 'Current month', sub: monthLabel, disabled: isMonthLocked },
                { id: 'year', title: 'Current year', sub: `All of ${selectedYear}` },
                { id: 'all', title: 'Full reset', sub: 'Every month, start from scratch' },
              ].map(o => (
                <button key={o.id} type="button" role="radio" aria-checked={resetScope === o.id} disabled={o.disabled || resetting}
                  className={`hh-scope-option ${resetScope === o.id ? 'is-selected' : ''}`} onClick={() => { setResetScope(o.id); setAck(false); }}>
                  <span className="hh-scope-radio" aria-hidden="true" />
                  <span className="hh-scope-text"><strong>{o.title}</strong><span>{o.disabled ? 'Month is marked completed' : o.sub}</span></span>
                </button>
              ))}
            </div>
            <div id="hh-reset-desc" className="hh-confirm-text">
              {resetScope === 'month' && (
                <p>Removes all habits, check marks and missed-day notes from <strong>{monthLabel}</strong>. Later months with no check marks yet will also start empty. Earlier months stay as they are.</p>
              )}
              {resetScope === 'year' && (
                <p>Removes all habits, check marks and missed-day notes from <strong>every month of {selectedYear}</strong>, including months marked completed. Other years stay as they are.</p>
              )}
              {resetScope === 'all' && (
                <p>Removes <strong>all habits, check marks and notes from every month</strong> you have ever tracked. Your account, daily tasks and subscription are kept.</p>
              )}
              {resetScope === 'all'
                ? <p>Your <strong>XP and level go back to zero</strong>, so level badges are removed too.</p>
                : <p>The 10 XP earned for each removed check mark is taken back, so your level and badges may go down. XP from daily tasks is kept.</p>}
              <p className="hh-confirm-strong">This can't be undone.</p>
            </div>
            <label className="hh-ack">
              <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
              <span>I understand this can't be undone</span>
            </label>
            <div className="hh-confirm-actions">
              <button type="button" className="hh-btn hh-btn-ghost" onClick={() => setConfirmOpen(false)} disabled={resetting}>Cancel</button>
              <button type="button" className="hh-btn hh-btn-danger-solid" onClick={doReset} disabled={!ack || resetting}>
                {resetting ? 'Resetting…' : resetScope === 'all' ? 'Reset everything' : resetScope === 'year' ? `Reset ${selectedYear}` : 'Reset month'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
