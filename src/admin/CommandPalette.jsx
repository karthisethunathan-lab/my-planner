import { useEffect, useMemo, useRef, useState } from 'react';
import { adminApi } from './adminApi';
import { IconSearch } from './icons';

/** Ctrl/⌘+K: jump to a page, an action or a person. People load the first time it opens. */
const PAGES = [
  ['Today', 'today'], ['Growth', 'growth'], ['Users', 'users'], ['Revenue', 'revenue'],
  ['Errors', 'quality', 'crashes'], ['Reviews', 'quality', 'reviews'], ['Versions', 'quality', 'versions'],
  ['Notifications', 'engage', 'notifications'], ['Promotion', 'engage', 'promotion'],
  ['Alerts & app', 'alerts'], ['Admin log', 'log'],
];
const ACTIONS = [
  ['Send a notification', 'engage', 'notifications'],
  ['Send an update reminder', 'engage', 'notifications', () => sessionStorage.setItem('ad_notify_kind', 'update')],
  ['Reply to reviews', 'quality', 'reviews'],
  ['Invite friends & family', 'engage', 'promotion'],
];

let usersCache = null;

export default function CommandPalette({ open, onClose, onGo, onOpenUser }) {
  const [q, setQ] = useState('');
  const [users, setUsers] = useState(usersCache);
  const [sel, setSel] = useState(0);
  const inputRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    if (!usersCache) adminApi.getAllUsers().then((u) => { usersCache = u; setUsers(u); }).catch(() => {});
  }, [open]);

  const items = useMemo(() => {
    const s = q.trim().toLowerCase();
    const hit = (t) => !s || t.toLowerCase().includes(s);
    const list = [
      ...PAGES.filter(([l]) => hit(l)).map(([label, sec, tab]) => ({ kind: 'Page', label, run: () => onGo(sec, tab) })),
      ...ACTIONS.filter(([l]) => hit(l)).map(([label, sec, tab, before]) => ({ kind: 'Action', label, run: () => { before?.(); onGo(sec, tab); } })),
    ];
    if (s.length >= 2 && users) {
      users.filter((u) => u.username.toLowerCase().includes(s) || u.email.toLowerCase().includes(s) || u.uid.toLowerCase() === s)
        .slice(0, 8)
        .forEach((u) => list.push({
          kind: 'Person', label: u.username, sub: u.email,
          run: () => onOpenUser(u),
        }));
    }
    return list.slice(0, 14);
  }, [q, users, onGo, onOpenUser]);

  if (!open) return null;

  const choose = (item) => { item.run(); setQ(''); setSel(0); onClose(); };
  const onKey = (e) => {
    if (e.key === 'Escape') { onClose(); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel((i) => Math.min(i + 1, items.length - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setSel((i) => Math.max(i - 1, 0)); }
    if (e.key === 'Enter' && items[sel]) { e.preventDefault(); choose(items[sel]); }
  };

  return (
    <div className="ad-modal-backdrop ad-cmd-backdrop" onClick={onClose}>
      <div className="ad-cmd" role="dialog" aria-modal="true" aria-label="Search the dashboard" onClick={(e) => e.stopPropagation()}>
        <label className="ad-cmd-input">
          <IconSearch width={17} height={17} />
          <input ref={inputRef} value={q} onChange={(e) => { setQ(e.target.value); setSel(0); }} onKeyDown={onKey}
            placeholder="Search pages, actions or people" aria-label="Search" role="combobox" aria-expanded="true" aria-controls="ad-cmd-list"
            aria-activedescendant={items[sel] ? `ad-cmd-${sel}` : undefined} />
          <kbd>Esc</kbd>
        </label>
        <ul className="ad-cmd-list" id="ad-cmd-list" role="listbox">
          {items.length === 0 && <li className="ad-cmd-empty">{q.trim().length >= 2 && !users ? 'Loading people…' : 'Nothing found.'}</li>}
          {items.map((it, i) => (
            <li key={`${it.kind}-${it.label}-${it.sub || ''}`} id={`ad-cmd-${i}`} role="option" aria-selected={i === sel}
              className={i === sel ? 'is-sel' : ''} onMouseEnter={() => setSel(i)} onClick={() => choose(it)}>
              <span className="ad-cmd-kind">{it.kind}</span>
              <span className="ad-cmd-label">{it.label}{it.sub && <em>{it.sub}</em>}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
