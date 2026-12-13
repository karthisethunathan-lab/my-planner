import { useCallback, useEffect, useMemo, useState } from 'react';
import { adminApi } from '../adminApi';
import { ADMIN_CONFIG } from '../adminConfig';
import { fmtDate, copyText } from '../format';
import { IconRefresh, IconTrash, IconExternalLink } from '../icons';

const SITE = 'https://monthlyplanner.fireapps.in';
const PLAY = `https://play.google.com/store/apps/details?id=${ADMIN_CONFIG.packageName}`;
const GROUPS = ['Family', 'Friend', 'Colleague', 'Other'];

const DEFAULT_TEMPLATE = `Hi {name}! 👋

I built an app called *Monthly Planner*. It helps you track daily habits (gym, reading, water, prayer, anything) on a simple monthly grid, with streaks and badges. It's free.

I'd really love it if you try it and tell me what you think 🙏

{link}`;

const STATUS = {
  new: ['Not invited', ''], invited: ['Invited', 'is-trial'], installed: ['Installed', 'is-trial'],
  joined: ['Installed & signed in', 'is-ok'], web: ['Signed in on website', 'is-ok'], declined: ['Not interested', 'is-bad'],
};

const CHANNELS = [
  ['whatsapp_status', 'WhatsApp status', 'social'], ['instagram', 'Instagram bio / story', 'social'],
  ['facebook', 'Facebook', 'social'], ['linkedin', 'LinkedIn', 'social'], ['youtube', 'YouTube description', 'video'],
  ['telegram', 'Telegram groups', 'social'], ['reddit', 'Reddit', 'community'], ['email', 'Email signature', 'email'],
  ['fireapps', 'fireapps.in website', 'referral'],
];

const CAPTIONS = [
  ['Short (status / story)', 'Building better habits this month 💪 I made a free app for it: Monthly Planner. Track every habit on one monthly grid.\n\n{link}'],
  ['Personal story', 'I couldn\'t find a habit tracker that shows the whole month at a glance, so I built one. Monthly Planner is free on Android and the web. Tick off each day, keep streaks, earn badges. Feedback welcome!\n\n{link}'],
  ['New month', 'New month, fresh start 🗓️ Pick 3 habits and track them every day this month with Monthly Planner (free).\n\n{link}'],
];

const IDEAS = [
  ['Ask for a Play Store review', 'After a friend has used the app for a few days, ask for an honest rating. Ratings are the biggest factor in Play Store ranking.'],
  ['Post on the 1st of every month', 'People set goals at the start of a month. A "new month, new habits" post on the 1st gets the most interest.'],
  ['Use one link per channel', 'Growth → "Where users come from" then shows which channel actually brings installs.'],
  ['Share a screenshot of your own grid', 'A real month grid with streaks is more convincing than any description.'],
  ['Join habit and productivity communities', 'Reddit (r/getdisciplined, r/productivity, r/habits), Telegram and Facebook groups. Share when it helps someone, not as spam.'],
  ['Reply to every review', 'Answering reviews (Quality → Reviews) shows the app is alive and improves conversion.'],
  ['Ask friends to share onward', 'End your WhatsApp message by asking them to forward it to one person who would like it.'],
];

const inviteLink = (code) => `${SITE}/i/${code}`;
const trackedPlay = (source, medium) => `${PLAY}&referrer=${encodeURIComponent(`utm_source=${source}&utm_medium=${medium}&utm_campaign=promo`)}`;
const fill = (tpl, name, link) => tpl.replace(/\{name\}/g, name || 'there').replace(/\{link\}/g, link);
const firstName = (n) => String(n || '').trim().split(/\s+/)[0] || '';

function parseBulk(text) {
  return text.split('\n').map((l) => l.trim()).filter(Boolean).map((line) => {
    const parts = line.split(/[,;\t]/).map((s) => s.trim());
    const i = parts.findIndex((p) => /\d{6,}/.test(p.replace(/\D/g, '')));
    if (i === -1) return { line, name: '', phone: '' };
    return {
      line, phone: parts[i],
      name: parts.filter((_, j) => j !== i).find((p) => !GROUPS.some((g) => g.toLowerCase() === p.toLowerCase())) || '',
      group: GROUPS.find((g) => parts.some((p) => p.toLowerCase() === g.toLowerCase())) || 'Friend',
    };
  });
}

function People({ contacts, setContacts, template, countryCode, onFlash, onError, onCheck, checking }) {
  const [form, setForm] = useState({ name: '', phone: '', group: 'Friend', note: '' });
  const [bulk, setBulk] = useState(null); // null = single form; string = paste box
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);

  const stats = useMemo(() => {
    const invited = contacts.filter((c) => c.status !== 'new').length;
    const joined = contacts.filter((c) => c.status === 'joined' || c.status === 'web').length;
    const installedOnly = contacts.filter((c) => c.status === 'installed').length;
    return { total: contacts.length, invited, joined, installedOnly, rate: invited ? Math.round((joined / invited) * 100) : 0 };
  }, [contacts]);

  const visible = useMemo(() => {
    const s = search.trim().toLowerCase();
    const digits = s.replace(/\D/g, '');
    return contacts
      .filter((c) => filter === 'all' || c.status === filter)
      .filter((c) => !s || c.name.toLowerCase().includes(s) || (digits && c.phone.includes(digits)))
      .sort((a, b) => (a.status === 'new' ? -1 : 0) - (b.status === 'new' ? -1 : 0) || String(b.createdAt).localeCompare(String(a.createdAt)));
  }, [contacts, filter, search]);

  const add = async (entries) => {
    setBusy(true); onError('');
    try {
      const { added, failed } = await adminApi.addPromoContacts(entries, countryCode);
      setContacts((prev) => [...added, ...prev]);
      return { added, failed };
    } catch (e) {
      onError(e.message);
      return null;
    } finally {
      setBusy(false);
    }
  };

  const addOne = async (e) => {
    e.preventDefault();
    const r = await add([form]);
    if (!r) return;
    if (r.failed.length) onError(`${form.name || 'This person'}: ${r.failed[0].reason}.`);
    else { onFlash(`${r.added[0].name} added`); setForm((f) => ({ ...f, name: '', phone: '', note: '' })); }
  };

  const addBulk = async () => {
    const rows = parseBulk(bulk);
    const r = await add(rows.map(({ name, phone, group }) => ({ name, phone, group })));
    if (!r) return;
    const failedLines = r.failed.map((f) => rows.find((x) => x.phone === f.entry.phone && x.name === f.entry.name)?.line).filter(Boolean);
    setBulk(failedLines.length ? failedLines.join('\n') : null);
    if (failedLines.length) onError(`${r.added.length} added. ${failedLines.length} line(s) left in the box: check the name and number.`);
    else onFlash(`${r.added.length} added`);
  };

  const patch = async (c, change) => {
    onError('');
    try {
      const updated = await adminApi.updatePromoContact(c.code, change);
      setContacts((prev) => prev.map((p) => (p.code === c.code ? { ...p, ...updated } : p)));
    } catch (e) { onError(`Could not save: ${e.message}`); }
  };

  const sendWhatsApp = (c) => {
    const text = fill(template, firstName(c.name), inviteLink(c.code));
    window.open(`https://wa.me/${c.phone}?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
    patch(c, { inviteSent: true });
  };

  const remove = async (c) => {
    if (!window.confirm(`Remove ${c.name} from the list?`)) return;
    try { await adminApi.deletePromoContact(c.code); setContacts((prev) => prev.filter((p) => p.code !== c.code)); }
    catch (e) { onError(`Could not remove: ${e.message}`); }
  };

  return (
    <>
      <section className="ad-kpis" aria-label="Invites">
        <div className="ad-kpi"><span className="ad-kpi-label">People</span><span className="ad-kpi-value">{stats.total}</span><span className="ad-kpi-sub">in your list</span></div>
        <div className="ad-kpi"><span className="ad-kpi-label">Invited</span><span className="ad-kpi-value">{stats.invited}</span><span className="ad-kpi-sub">{stats.total - stats.invited} not yet</span></div>
        <div className="ad-kpi"><span className="ad-kpi-label">Signed in</span><span className="ad-kpi-value">{stats.joined}</span><span className="ad-kpi-sub">{stats.rate}% of invited{stats.installedOnly ? ` · ${stats.installedOnly} installed, not signed in` : ''}</span></div>
      </section>

      <section className="ad-card">
        <div className="ad-card-head">
          <h3>Add people</h3>
          <button className="ad-btn ad-btn-sm" onClick={() => setBulk((b) => (b === null ? '' : null))}>{bulk === null ? 'Paste a list' : 'Add one by one'}</button>
        </div>
        {bulk === null ? (
          <form className="ad-form-row ad-wrap" onSubmit={addOne}>
            <input className="ad-input" placeholder="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required aria-label="Name" />
            <input className="ad-input" placeholder={`WhatsApp number (+${countryCode})`} inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} required aria-label="WhatsApp number" />
            <select className="ad-input ad-input-sm" value={form.group} onChange={(e) => setForm({ ...form, group: e.target.value })} aria-label="Group">{GROUPS.map((g) => <option key={g}>{g}</option>)}</select>
            <input className="ad-input" placeholder="Note (optional)" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} aria-label="Note" />
            <button className="ad-btn ad-btn-primary" disabled={busy}>Add</button>
          </form>
        ) : (
          <div className="ad-form">
            <p className="ad-muted ad-small">One person per line: Name, number (optionally , Family). Numbers without a country code get +{countryCode}.</p>
            <textarea className="ad-input" rows={5} value={bulk} onChange={(e) => setBulk(e.target.value)} placeholder={'Amma, 98765 43210, Family\nRavi Kumar, +65 9123 4567'} aria-label="List of people" />
            <div className="ad-form-row"><button className="ad-btn ad-btn-primary" onClick={addBulk} disabled={busy || !bulk.trim()}>Add all</button></div>
          </div>
        )}
      </section>

      <section className="ad-card ad-card-flush">
        <div className="ad-toolbar ad-pad">
          <input className="ad-input" type="search" placeholder="Search name or number" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search people" />
          <select className="ad-input ad-input-sm" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Status">
            <option value="all">Everyone</option>
            {Object.entries(STATUS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <button className="ad-btn" onClick={onCheck} disabled={checking}><IconRefresh width={14} height={14} className={checking ? 'animate-spin' : ''} />{checking ? 'Checking…' : 'Check who joined'}</button>
        </div>
        {visible.length === 0 ? <p className="ad-empty">{contacts.length ? 'Nobody matches.' : 'Add your first person above.'}</p> : (
          <ul className="ad-plist">
            {visible.map((c) => (
              <li key={c.code}>
                <div className="ad-plist-main">
                  <strong>{c.name}</strong> <span className="ad-chip">{c.group}</span>
                  <span className="ad-muted ad-small">
                    +{c.phone}
                    {c.invitesSent > 0 && ` · sent ${c.invitesSent}×${c.lastInvitedAt ? ` · last ${fmtDate(c.lastInvitedAt, false)}` : ''}`}
                    {c.installedAt && ` · installed ${fmtDate(c.installedAt, false)}`}
                    {(c.status === 'joined' || c.status === 'web') && c.joinedAt && ` · signed in ${fmtDate(c.joinedAt, false)}`}
                    {c.existingUser && ' · already had an account'}
                    {c.note && ` · ${c.note}`}
                  </span>
                </div>
                <select className={`ad-status ${STATUS[c.status]?.[1] || ''}`} value={c.status} onChange={(e) => patch(c, { status: e.target.value })} aria-label={`Status for ${c.name}`}>
                  {Object.entries(STATUS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}
                </select>
                <div className="ad-form-row">
                  <button className="ad-btn ad-btn-sm ad-btn-wa" onClick={() => sendWhatsApp(c)}>{c.invitesSent ? 'Send again' : 'Send on WhatsApp'}</button>
                  <button className="ad-icon-btn" onClick={async () => onFlash((await copyText(inviteLink(c.code))) ? 'Link copied' : inviteLink(c.code))} aria-label={`Copy ${c.name}'s link`} title="Copy personal link"><IconExternalLink width={15} height={15} /></button>
                  <button className="ad-icon-btn" onClick={() => remove(c)} aria-label={`Remove ${c.name}`} title="Remove"><IconTrash width={15} height={15} /></button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      <p className="ad-footnote">Each person gets a personal link. Android phones go to Google Play; iPhones and computers open the website. Once they sign in, "Check who joined" marks them automatically.</p>
    </>
  );
}

function Message({ template, countryCode, onSaved, onError }) {
  const [text, setText] = useState(template);
  const [cc, setCc] = useState(countryCode);
  const [busy, setBusy] = useState(false);
  const dirty = text !== template || cc !== countryCode;
  const save = async () => {
    setBusy(true); onError('');
    try { const cfg = await adminApi.savePromoConfig(text, cc); onSaved(cfg); }
    catch (e) { onError(e.message); }
    finally { setBusy(false); }
  };
  return (
    <div className="ad-two">
      <section className="ad-card">
        <div className="ad-card-head"><h3>WhatsApp invite message</h3></div>
        <div className="ad-form">
          <textarea className="ad-input" rows={9} value={text} onChange={(e) => setText(e.target.value)} aria-label="Invite message" />
          <p className="ad-muted ad-small">{'{name}'} becomes their first name and {'{link}'} their personal link. *text* is bold in WhatsApp.</p>
          <label className="ad-field"><span>Default country code</span><input className="ad-input ad-input-sm" value={cc} onChange={(e) => setCc(e.target.value.replace(/\D/g, '').slice(0, 4))} /></label>
          <div className="ad-form-row">
            <button className="ad-btn ad-btn-primary" onClick={save} disabled={busy || !dirty}>{busy ? 'Saving…' : 'Save'}</button>
            <button className="ad-btn" onClick={() => setText(DEFAULT_TEMPLATE)}>Reset to default</button>
          </div>
        </div>
      </section>
      <section className="ad-card">
        <div className="ad-card-head"><h3>Preview</h3></div>
        <pre className="ad-wa-preview">{fill(text, 'Ravi', `${SITE}/i/AB12CD`)}</pre>
      </section>
    </div>
  );
}

function Links({ onFlash }) {
  const copy = async (text, label) => onFlash((await copyText(text)) ? `${label} copied` : 'Copy failed');
  return (
    <>
      <section className="ad-card ad-card-flush">
        <div className="ad-card-head ad-pad"><h3>Tracked links</h3><span className="ad-muted">one per channel</span></div>
        <ul className="ad-plist">
          {CHANNELS.map(([id, label, medium]) => (
            <li key={id}>
              <div className="ad-plist-main"><strong>{label}</strong></div>
              <div className="ad-form-row">
                <button className="ad-btn ad-btn-sm" onClick={() => copy(trackedPlay(id, medium), `${label} Play link`)}>Copy Play link</button>
                <button className="ad-btn ad-btn-sm" onClick={() => copy(`${SITE}/?utm_source=${id}&utm_medium=${medium}&utm_campaign=promo`, `${label} website link`)}>Copy website link</button>
              </div>
            </li>
          ))}
        </ul>
      </section>
      <section className="ad-card">
        <div className="ad-card-head"><h3>Ready-made posts</h3></div>
        <div className="ad-captions">
          {CAPTIONS.map(([title, t]) => {
            const text = fill(t, '', trackedPlay('whatsapp_status', 'social'));
            return (
              <div key={title} className="ad-caption">
                <div className="ad-row-between"><strong>{title}</strong><button className="ad-btn ad-btn-sm" onClick={() => copy(text, 'Post')}>Copy</button></div>
                <pre className="ad-wa-preview">{text}</pre>
              </div>
            );
          })}
        </div>
      </section>
      <section className="ad-card">
        <div className="ad-card-head"><h3>Ideas for more downloads</h3></div>
        <ol className="ad-ideas">{IDEAS.map(([t, d]) => <li key={t}><strong>{t}</strong><span className="ad-muted">{d}</span></li>)}</ol>
      </section>
    </>
  );
}

export default function PromotionPage() {
  const [view, setView] = useState('people');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [flash, setFlash] = useState('');
  const [checking, setChecking] = useState(false);

  const showFlash = useCallback((m) => { setFlash(m); setTimeout(() => setFlash(''), 2500); }, []);

  const fetchPromo = useCallback((sync) => adminApi.getPromo(sync)
    .then((d) => {
      setData(d); setError('');
      if (d.newlyJoined) showFlash(`${d.newlyJoined} ${d.newlyJoined === 1 ? 'person has' : 'people have'} joined since last check 🎉`);
    })
    .catch((e) => setError(e.message || 'Could not load contacts.'))
    .finally(() => setChecking(false)), [showFlash]);
  useEffect(() => { fetchPromo(true); }, [fetchPromo]);

  if (error && !data) return <div className="ad-notice ad-notice-error" role="alert"><span>{error}</span><button className="ad-btn" onClick={() => fetchPromo(true)}>Retry</button></div>;
  if (!data) return <div className="ad-loading">Loading…</div>;

  const template = data.config.inviteTemplate || DEFAULT_TEMPLATE;
  const setContacts = (fn) => setData((d) => ({ ...d, contacts: fn(d.contacts) }));

  return (
    <div className="ad-stack">
      <div className="ad-tabs ad-tabs-inline" role="tablist" aria-label="Promotion">
        {[['people', 'Friends & family'], ['message', 'Invite message'], ['links', 'Links & ideas']].map(([id, l]) => (
          <button key={id} role="tab" aria-selected={view === id} className={`ad-tab ${view === id ? 'is-active' : ''}`} onClick={() => setView(id)}>{l}</button>
        ))}
      </div>
      {error && <div className="ad-notice ad-notice-error" role="alert"><span>{error}</span></div>}
      {flash && <div className="ad-notice ad-notice-ok" role="status"><span>{flash}</span></div>}

      {view === 'people' && (
        <People contacts={data.contacts} setContacts={setContacts} template={template} countryCode={data.config.countryCode}
          onFlash={showFlash} onError={setError} checking={checking} onCheck={() => { setChecking(true); fetchPromo(true); }} />
      )}
      {view === 'message' && (
        <Message template={template} countryCode={data.config.countryCode} onError={setError}
          onSaved={(cfg) => { setData((d) => ({ ...d, config: cfg })); showFlash('Message saved'); }} />
      )}
      {view === 'links' && <Links onFlash={showFlash} />}
    </div>
  );
}
