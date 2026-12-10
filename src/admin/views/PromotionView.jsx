import { useEffect, useMemo, useState } from 'react';
import { collection, getDocs, doc, getDoc, setDoc, updateDoc, deleteDoc, query, where } from 'firebase/firestore';
import { db } from '../../firebase';
import { ADMIN_CONFIG } from '../adminConfig';
import { IconUsers, IconSend, IconCheck, IconTrash, IconRefresh, IconSparkles, IconExternalLink, IconActivity } from '../icons';
import './PromotionView.css';

const SITE = 'https://monthlyplanner.fireapps.in';
const PLAY = `https://play.google.com/store/apps/details?id=${ADMIN_CONFIG.packageName}`;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const GROUPS = ['Family', 'Friend', 'Colleague', 'Other'];

const DEFAULT_TEMPLATE = `Hi {name}! 👋

I built an app called *Monthly Planner*. It helps you track daily habits (gym, reading, water, prayer, anything) on a simple monthly grid, with streaks and badges. It's free.

I'd really love it if you try it and tell me what you think 🙏

{link}`;

const STATUS = {
  new: { label: 'Not invited', cls: 'is-new' },
  invited: { label: 'Invited', cls: 'is-invited' },
  joined: { label: 'Installed app', cls: 'is-joined' },
  web: { label: 'Using website', cls: 'is-web' },
  declined: { label: 'Not interested', cls: 'is-declined' },
};

const CHANNELS = [
  { id: 'whatsapp_status', label: 'WhatsApp status', medium: 'social' },
  { id: 'instagram', label: 'Instagram bio / story', medium: 'social' },
  { id: 'facebook', label: 'Facebook', medium: 'social' },
  { id: 'linkedin', label: 'LinkedIn', medium: 'social' },
  { id: 'youtube', label: 'YouTube description', medium: 'video' },
  { id: 'telegram', label: 'Telegram groups', medium: 'social' },
  { id: 'reddit', label: 'Reddit', medium: 'community' },
  { id: 'email', label: 'Email signature', medium: 'email' },
];

const CAPTIONS = [
  { title: 'Short (status / story)', text: `Building better habits this month 💪 I made a free app for it: Monthly Planner. Track every habit on one monthly grid.\n\n{link}` },
  { title: 'Personal story', text: `I couldn't find a habit tracker that shows the whole month at a glance, so I built one. Monthly Planner is free on Android and the web. Tick off each day, keep streaks, earn badges. Feedback welcome!\n\n{link}` },
  { title: 'New month', text: `New month, fresh start 🗓️ Pick 3 habits and track them every day this month with Monthly Planner (free).\n\n{link}` },
];

const ideaList = [
  ['Ask for a Play Store review', 'After a friend has used the app for a few days, ask them for an honest rating. Reviews and ratings are the biggest factor in Play Store ranking.'],
  ['Post on the 1st of every month', 'People set goals at the start of a month. A “new month, new habits” post on WhatsApp status / Instagram on the 1st gets the most interest.'],
  ['Use one link per channel', 'Use the tracked links below so the Results tab shows which channel actually brings installs, then spend more time there.'],
  ['Share a screenshot of your own grid', 'A real month grid with streaks is more convincing than any description. Post it with the link.'],
  ['Join habit and productivity communities', 'Reddit (r/getdisciplined, r/productivity, r/habits), Telegram and Facebook groups. Share when it helps someone, not as spam.'],
  ['Reply to every review', 'Answering reviews in Play Console (Reviews tab here) shows the app is alive and improves conversion.'],
  ['Improve the store listing', 'Clear screenshots with captions (“See your whole month at a glance”), a short video, and a title like “Monthly Planner: Habit Tracker”.'],
  ['Ask friends to share onward', 'End your WhatsApp message by asking them to forward it to one person who would like it.'],
];

const randomCode = () => Array.from({ length: 6 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
const inviteLink = (code) => `${SITE}/i/${code}`;
const fill = (tpl, name, link) => tpl.replace(/\{name\}/g, name || 'there').replace(/\{link\}/g, link);
const firstName = (n) => String(n || '').trim().split(/\s+/)[0] || '';
const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '');

function normalizePhone(raw, countryCode) {
  let digits = String(raw || '').replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) return digits.slice(1).replace(/\D/g, '');
  digits = digits.replace(/\D/g, '');
  if (digits.startsWith('00')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length <= 10) return `${countryCode}${digits}`;
  return digits;
}

function trackedPlayLink(source, medium) {
  const ref = `utm_source=${source}&utm_medium=${medium}&utm_campaign=promo`;
  return `${PLAY}&referrer=${encodeURIComponent(ref)}`;
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

export default function PromotionView() {
  const [tab, setTab] = useState('family');
  const [contacts, setContacts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [template, setTemplate] = useState(DEFAULT_TEMPLATE);
  const [templateDirty, setTemplateDirty] = useState(false);
  const [showTemplate, setShowTemplate] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '', group: 'Friend', note: '' });
  const [countryCode, setCountryCode] = useState('91');
  const [bulkText, setBulkText] = useState('');
  const [showBulk, setShowBulk] = useState(false);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [users, setUsers] = useState(null);

  const flash = (msg) => { setNotice(msg); setTimeout(() => setNotice(''), 2500); };

  // A contact's invite code is saved on the profile of whoever signs in after opening their link.
  // Android (installed from the Play link) counts as "Installed app"; anything else (iPhone or a
  // computer, which open the website) is "Using website". An account made before the invite is
  // flagged as an existing user. Statuses you set by hand are left alone, except "Invited".
  const syncJoined = async (list) => {
    const checkable = list.filter(c => c.statusSource === 'auto' || c.status === 'new' || c.status === 'invited');
    const codes = checkable.map(c => c.code);
    const found = {};
    for (let i = 0; i < codes.length; i += 30) {
      const chunk = codes.slice(i, i + 30);
      if (!chunk.length) continue;
      const snap = await getDocs(query(collection(db, 'users'), where('referral.code', 'in', chunk)));
      snap.forEach(u => {
        const d = u.data();
        found[d.referral.code] = {
          uid: u.id,
          platform: d.referral.platform || d.platform || 'web',
          at: d.referral.capturedAt || new Date().toISOString(),
          accountCreated: d.firstSignUpDate || d.createdAt || null,
        };
      });
    }
    const updates = [];
    let newlyJoined = 0;
    const next = list.map(c => {
      const hit = found[c.code];
      if (!hit || !checkable.includes(c)) return c;
      const status = hit.platform === 'android' ? 'joined' : 'web';
      const since = c.invitedAt || c.createdAt;
      const existingUser = !!(hit.accountCreated && since && hit.accountCreated < since);
      const patch = { status, statusSource: 'auto', joinedAt: hit.at, joinedUserId: hit.uid, joinedPlatform: hit.platform, existingUser };
      const changed = Object.keys(patch).some(k => c[k] !== patch[k]);
      if (!changed) return c;
      if (c.status !== status) newlyJoined++;
      updates.push(updateDoc(doc(db, 'promo_contacts', c.id), patch));
      return { ...c, ...patch };
    });
    await Promise.all(updates);
    return { next, newlyJoined };
  };

  const load = async (withSync = true) => {
    setError('');
    try {
      const [snap, cfg] = await Promise.all([
        getDocs(collection(db, 'promo_contacts')),
        getDoc(doc(db, 'admin_config', 'promotion')),
      ]);
      let list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      if (cfg.exists() && cfg.data().inviteTemplate && !templateDirty) setTemplate(cfg.data().inviteTemplate);
      if (cfg.exists() && cfg.data().countryCode) setCountryCode(cfg.data().countryCode);
      if (withSync && list.length) {
        setSyncing(true);
        const { next, newlyJoined } = await syncJoined(list);
        list = next;
        if (newlyJoined) flash(`${newlyJoined} contact${newlyJoined === 1 ? '' : 's'} updated since last check 🎉`);
      }
      setContacts(list);
    } catch (e) {
      console.error(e);
      setError(e?.code === 'permission-denied'
        ? 'No permission to read promotion data. Deploy the latest Firestore rules (firebase deploy --only firestore:rules).'
        : `Could not load contacts: ${e?.message || e}`);
    } finally {
      setLoading(false); setSyncing(false);
    }
  };

  const loadUsers = async () => {
    try {
      const snap = await getDocs(collection(db, 'users'));
      setUsers(snap.docs.map(d => d.data()));
    } catch (e) {
      setError(`Could not load users: ${e?.message || e}`);
    }
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data load
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load once when the tab is opened
    if (tab === 'results' && users === null) loadUsers();
  }, [tab, users]);

  const uniqueCode = async () => {
    for (let i = 0; i < 8; i++) {
      const code = randomCode();
      if (contacts.some(c => c.code === code)) continue;
      const existing = await getDoc(doc(db, 'promo_contacts', code));
      if (!existing.exists()) return code;
    }
    throw new Error('Could not create a unique invite code. Try again.');
  };

  const addContact = async (entry, existing = contacts) => {
    const name = entry.name.trim();
    const phone = normalizePhone(entry.phone, countryCode);
    if (!name) throw new Error('Enter a name.');
    if (phone.length < 8 || phone.length > 15) throw new Error(`“${entry.phone}” doesn't look like a WhatsApp number.`);
    if (existing.some(c => c.phone === phone)) throw new Error(`${name}'s number is already in the list.`);
    const code = await uniqueCode();
    const record = { code, name, phone, group: entry.group || 'Friend', note: (entry.note || '').trim(), status: 'new', statusSource: 'manual', invitesSent: 0, createdAt: new Date().toISOString() };
    await setDoc(doc(db, 'promo_contacts', code), record);
    return { id: code, ...record };
  };

  const handleAdd = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const c = await addContact(form);
      setContacts(prev => [c, ...prev]);
      setForm(f => ({ ...f, name: '', phone: '', note: '' }));
      flash(`${c.name} added`);
    } catch (err) { setError(err.message); }
  };

  const handleBulkAdd = async () => {
    setError('');
    const lines = bulkText.split('\n').map(l => l.trim()).filter(Boolean);
    const added = []; const failed = [];
    const known = [...contacts];
    for (const line of lines) {
      const parts = line.split(/[,;\t]/).map(s => s.trim());
      const phoneIdx = parts.findIndex(p => /\d{6,}/.test(p.replace(/\D/g, '')));
      if (phoneIdx === -1) { failed.push(line); continue; }
      const phone = parts[phoneIdx];
      const name = parts.filter((_, i) => i !== phoneIdx)[0] || '';
      const group = GROUPS.find(g => parts.some(p => p.toLowerCase() === g.toLowerCase())) || 'Friend';
      try {
        const c = await addContact({ name, phone, group, note: '' }, known);
        added.push(c); known.push(c);
      } catch { failed.push(line); }
    }
    setContacts(prev => [...added, ...prev.filter(p => !added.some(a => a.id === p.id))]);
    setBulkText(failed.join('\n'));
    if (failed.length) setError(`${added.length} added. ${failed.length} line${failed.length === 1 ? '' : 's'} could not be added (left in the box): check the name and number.`);
    else { flash(`${added.length} contacts added`); setShowBulk(false); }
  };

  const patchContact = async (c, patch) => {
    setContacts(prev => prev.map(p => (p.id === c.id ? { ...p, ...patch } : p)));
    try { await updateDoc(doc(db, 'promo_contacts', c.id), patch); } catch (err) { setError(`Could not save: ${err.message}`); }
  };

  const sendWhatsApp = (c) => {
    const text = fill(template, firstName(c.name), inviteLink(c.code));
    window.open(`https://wa.me/${c.phone}?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
    const patch = { invitesSent: (c.invitesSent || 0) + 1, lastInvitedAt: new Date().toISOString() };
    if (c.status === 'new') { patch.status = 'invited'; patch.statusSource = 'manual'; patch.invitedAt = patch.lastInvitedAt; }
    patchContact(c, patch);
  };

  const removeContact = async (c) => {
    if (!window.confirm(`Remove ${c.name} from the list?`)) return;
    setContacts(prev => prev.filter(p => p.id !== c.id));
    try { await deleteDoc(doc(db, 'promo_contacts', c.id)); } catch (err) { setError(`Could not delete: ${err.message}`); }
  };

  const saveTemplate = async () => {
    try {
      await setDoc(doc(db, 'admin_config', 'promotion'), { inviteTemplate: template, countryCode, updatedAt: new Date().toISOString() }, { merge: true });
      setTemplateDirty(false); flash('Message saved');
    } catch (err) { setError(`Could not save message: ${err.message}`); }
  };

  const stats = useMemo(() => {
    const total = contacts.length;
    const invited = contacts.filter(c => c.status !== 'new').length;
    const joined = contacts.filter(c => c.status === 'joined').length;
    const web = contacts.filter(c => c.status === 'web').length;
    return { total, invited, joined, web, rate: invited ? Math.round((joined / invited) * 100) : 0 };
  }, [contacts]);

  const visible = useMemo(() => {
    const s = search.trim().toLowerCase();
    return contacts
      .filter(c => filter === 'all' || c.status === filter)
      .filter(c => !s || c.name.toLowerCase().includes(s) || c.phone.includes(s.replace(/\D/g, '') || '~'))
      .sort((a, b) => (a.status === 'new' ? -1 : 0) - (b.status === 'new' ? -1 : 0) || String(b.createdAt).localeCompare(String(a.createdAt)));
  }, [contacts, filter, search]);

  const sourceRows = useMemo(() => {
    if (!users) return [];
    const map = {};
    users.forEach(u => {
      const r = u.referral;
      let key = 'Unknown (before tracking)';
      if (r?.code) key = 'Friends & family invite';
      else if (r?.source === 'google-play' && r?.medium === 'organic') key = 'Google Play search / browse';
      else if (r?.source) key = `${r.source}${r.medium ? ` / ${r.medium}` : ''}`;
      else if (r) key = u.platform === 'web' ? 'Website (direct)' : 'Unknown';
      map[key] = map[key] || { key, users: 0, premium: 0, android: 0, web: 0 };
      map[key].users++;
      if (u.isPremium) map[key].premium++;
      if (u.platform === 'android') map[key].android++; else if (u.platform === 'web') map[key].web++;
    });
    return Object.values(map).sort((a, b) => b.users - a.users);
  }, [users]);

  if (loading) return <div className="admin-skeleton card-skeleton" style={{ height: 240 }} />;

  return (
    <div className="promo-view">
      <div className="promo-tabs" role="tablist">
        {[['family', 'Friends & family'], ['links', 'Share links & posts'], ['results', 'Results'], ['ideas', 'Ideas']].map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'is-active' : ''} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>

      {error && <div className="promo-alert is-error">{error}</div>}
      {notice && <div className="promo-alert is-ok">{notice}</div>}

      {tab === 'family' && (
        <>
          <div className="promo-kpis">
            <div className="kpi-card"><div className="kpi-header"><span className="kpi-label">Contacts</span><span className="kpi-icon-wrapper"><IconUsers width={16} height={16} /></span></div><div className="kpi-value">{stats.total}</div></div>
            <div className="kpi-card"><div className="kpi-header"><span className="kpi-label">Invited</span><span className="kpi-icon-wrapper"><IconSend width={16} height={16} /></span></div><div className="kpi-value">{stats.invited}</div></div>
            <div className="kpi-card"><div className="kpi-header"><span className="kpi-label">Installed app</span><span className="kpi-icon-wrapper"><IconCheck width={16} height={16} /></span></div><div className="kpi-value">{stats.joined}</div><div className="kpi-sub text-muted">{stats.rate}% of invited{stats.web ? ` · ${stats.web} using website` : ''}</div></div>
          </div>

          <section className="promo-card">
            <div className="promo-card-head">
              <h3>Add a person</h3>
              <button type="button" className="admin-btn admin-btn-secondary" onClick={() => setShowBulk(v => !v)}>{showBulk ? 'Add one by one' : 'Paste a list'}</button>
            </div>
            {!showBulk ? (
              <form className="promo-add-form" onSubmit={handleAdd}>
                <input placeholder="Name" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} required />
                <div className="promo-phone">
                  <span>+</span>
                  <input className="promo-cc" value={countryCode} onChange={e => setCountryCode(e.target.value.replace(/\D/g, '').slice(0, 4))} aria-label="Country code" />
                  <input placeholder="WhatsApp number" inputMode="tel" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} required />
                </div>
                <select value={form.group} onChange={e => setForm({ ...form, group: e.target.value })}>{GROUPS.map(g => <option key={g}>{g}</option>)}</select>
                <input placeholder="Note (optional)" value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} />
                <button type="submit" className="admin-btn admin-btn-primary">Add</button>
              </form>
            ) : (
              <div className="promo-bulk">
                <p>One person per line: <code>Name, number</code> (optionally <code>, Family</code>). Numbers without a country code get +{countryCode}.</p>
                <textarea rows={6} value={bulkText} onChange={e => setBulkText(e.target.value)} placeholder={'Amma, 98765 43210, Family\nRavi Kumar, +65 9123 4567'} />
                <button type="button" className="admin-btn admin-btn-primary" onClick={handleBulkAdd} disabled={!bulkText.trim()}>Add all</button>
              </div>
            )}
          </section>

          <section className="promo-card">
            <div className="promo-card-head">
              <h3>WhatsApp message</h3>
              <button type="button" className="admin-btn admin-btn-secondary" onClick={() => setShowTemplate(v => !v)}>{showTemplate ? 'Hide' : 'Edit message'}</button>
            </div>
            {showTemplate ? (
              <div className="promo-template">
                <textarea rows={8} value={template} onChange={e => { setTemplate(e.target.value); setTemplateDirty(true); }} />
                <p className="promo-hint"><code>{'{name}'}</code> becomes their first name and <code>{'{link}'}</code> their personal invite link. *text* is bold in WhatsApp.</p>
                <div className="promo-row">
                  <button type="button" className="admin-btn admin-btn-primary" onClick={saveTemplate} disabled={!templateDirty}>Save message</button>
                  <button type="button" className="admin-btn admin-btn-secondary" onClick={() => { setTemplate(DEFAULT_TEMPLATE); setTemplateDirty(true); }}>Reset to default</button>
                </div>
              </div>
            ) : (
              <pre className="promo-preview">{fill(template, 'Ravi', `${SITE}/i/AB12CD`)}</pre>
            )}
          </section>

          <section className="promo-card">
            <div className="promo-card-head">
              <h3>People</h3>
              <div className="promo-row">
                <input className="promo-search" placeholder="Search name or number" value={search} onChange={e => setSearch(e.target.value)} />
                <select value={filter} onChange={e => setFilter(e.target.value)}>
                  <option value="all">All</option>
                  {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                </select>
                <button type="button" className="admin-btn admin-btn-secondary" onClick={() => load(true)} disabled={syncing} title="Check who has signed in to the app">
                  <IconRefresh width={14} height={14} /> {syncing ? 'Checking…' : 'Check joins'}
                </button>
              </div>
            </div>
            <p className="promo-hint">Each person gets a personal link. Android phones go to Google Play; iPhones and computers open the website (there is no iPhone app). Once they sign in, the status changes on its own: <strong>Installed app</strong> for Android (app 1.0.14 or later) or <strong>Using website</strong>. People who already had an account are marked. You can also change the status yourself.</p>

            {visible.length === 0 ? (
              <div className="promo-empty">{contacts.length ? 'Nobody matches this filter.' : 'Add your first contact above.'}</div>
            ) : (
              <ul className="promo-list">
                {visible.map(c => (
                  <li key={c.id} className="promo-person">
                    <div className="promo-person-main">
                      <div className="promo-person-name">{c.name} <span className="promo-group">{c.group}</span></div>
                      <div className="promo-person-meta">
                        <span>+{c.phone}</span>
                        {c.invitesSent > 0 && <span>Sent {c.invitesSent}× · last {fmtDate(c.lastInvitedAt)}</span>}
                        {(c.status === 'joined' || c.status === 'web') && c.joinedAt && <span>{c.status === 'joined' ? 'Installed' : 'Opened website'} {fmtDate(c.joinedAt)}{c.joinedPlatform ? ` · ${c.joinedPlatform}` : ''}{c.statusSource === 'auto' ? ' · detected' : ''}</span>}
                        {c.existingUser && <span className="promo-existing">Already had an account</span>}
                        {c.note && <span>{c.note}</span>}
                      </div>
                    </div>
                    <select className={`promo-status ${STATUS[c.status]?.cls || ''}`} value={c.status} onChange={e => patchContact(c, { status: e.target.value, statusSource: 'manual', ...(e.target.value === 'joined' && !c.joinedAt ? { joinedAt: new Date().toISOString() } : {}) })} aria-label={`Status of ${c.name}`}>
                      {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                    </select>
                    <div className="promo-actions">
                      <button type="button" className="promo-wa-btn" onClick={() => sendWhatsApp(c)}>
                        <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.9 11.9 0 0 0 4.6 4c1.7.7 2.4.8 3.2.7.5-.1 1.5-.6 1.7-1.2s.2-1.1.2-1.2-.2-.2-.4-.3z" /></svg>
                        {c.invitesSent ? 'Send again' : 'Send invite'}
                      </button>
                      <button type="button" className="promo-icon-btn" onClick={async () => flash((await copyText(inviteLink(c.code))) ? 'Link copied' : inviteLink(c.code))} title="Copy personal link"><IconExternalLink width={15} height={15} /></button>
                      <button type="button" className="promo-icon-btn is-danger" onClick={() => removeContact(c)} title="Remove"><IconTrash width={15} height={15} /></button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      {tab === 'links' && (
        <>
          <section className="promo-card">
            <h3>Tracked links</h3>
            <p className="promo-hint">Use a different link on each channel. Installs from the Play Store link show up in the Results tab by channel (app 1.0.14 and later).</p>
            <div className="promo-links">
              {CHANNELS.map(ch => {
                const play = trackedPlayLink(ch.id, ch.medium);
                const web = `${SITE}/?utm_source=${ch.id}&utm_medium=${ch.medium}&utm_campaign=promo`;
                return (
                  <div key={ch.id} className="promo-link-row">
                    <strong>{ch.label}</strong>
                    <button type="button" className="admin-btn admin-btn-secondary" onClick={async () => flash((await copyText(play)) ? `${ch.label}: Play Store link copied` : play)}>Copy Play Store link</button>
                    <button type="button" className="admin-btn admin-btn-secondary" onClick={async () => flash((await copyText(web)) ? `${ch.label}: website link copied` : web)}>Copy website link</button>
                  </div>
                );
              })}
            </div>
          </section>
          <section className="promo-card">
            <h3>Ready-made posts</h3>
            <div className="promo-captions">
              {CAPTIONS.map(cap => {
                const text = fill(cap.text, '', trackedPlayLink('whatsapp_status', 'social'));
                return (
                  <div key={cap.title} className="promo-caption">
                    <div className="promo-caption-head"><strong>{cap.title}</strong>
                      <button type="button" className="admin-btn admin-btn-secondary" onClick={async () => flash((await copyText(text)) ? 'Post copied' : 'Copy failed')}>Copy</button>
                    </div>
                    <pre className="promo-preview">{text}</pre>
                  </div>
                );
              })}
            </div>
          </section>
        </>
      )}

      {tab === 'results' && (
        <section className="promo-card">
          <div className="promo-card-head">
            <h3>Where users come from</h3>
            <button type="button" className="admin-btn admin-btn-secondary" onClick={() => { setUsers(null); }}><IconRefresh width={14} height={14} /> Refresh</button>
          </div>
          <p className="promo-hint">Based on the install referrer saved at sign-in. Users from before tracking started show as “Unknown”.</p>
          {users === null ? <div className="admin-skeleton card-skeleton" style={{ height: 160 }} /> : (
            <table className="promo-table">
              <thead><tr><th>Source</th><th>Users</th><th>Android</th><th>Web</th><th>Premium</th></tr></thead>
              <tbody>
                {sourceRows.map(r => (
                  <tr key={r.key}><td>{r.key}</td><td>{r.users}</td><td>{r.android}</td><td>{r.web}</td><td>{r.premium}</td></tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      {tab === 'ideas' && (
        <section className="promo-card">
          <h3><IconSparkles width={16} height={16} /> Ways to get more downloads</h3>
          <ol className="promo-ideas">
            {ideaList.map(([t, d]) => <li key={t}><strong>{t}</strong><span>{d}</span></li>)}
          </ol>
          <p className="promo-hint"><IconActivity width={13} height={13} /> Track what works in the Results tab and do more of it.</p>
        </section>
      )}
    </div>
  );
}
