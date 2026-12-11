import { useCallback, useEffect, useState } from 'react';
import { adminApi } from '../adminApi';
import { canPrompt, isInstalled, isIos, onInstallChange, promptInstall } from '../installApp';
import { IconBell, IconDownload, IconCheck } from '../icons';

function Toggle({ on, onChange, label, disabled }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className={`ad-switch ${on ? 'is-on' : ''}`} onClick={() => onChange(!on)} disabled={disabled}>
      <span />
    </button>
  );
}

function InstallCard() {
  const [, force] = useState(0);
  const [done, setDone] = useState(false);
  useEffect(() => onInstallChange(() => force((n) => n + 1)), []);

  let body;
  if (isInstalled() || done) {
    body = <p className="ad-notice ad-notice-ok ad-m0"><IconCheck width={15} height={15} />You're using the installed app.</p>;
  } else if (canPrompt()) {
    body = <button className="ad-btn ad-btn-primary" onClick={async () => setDone(await promptInstall())}><IconDownload width={14} height={14} />Install MP Admin</button>;
  } else if (isIos()) {
    body = <p className="ad-muted ad-m0">In Safari, tap Share, then <strong>Add to Home Screen</strong>.</p>;
  } else {
    body = <p className="ad-muted ad-m0">Open your browser menu and choose <strong>Install app</strong> or <strong>Add to Home screen</strong>. On a computer, look for the install icon in the address bar.</p>;
  }
  return (
    <section className="ad-card">
      <div className="ad-card-head"><h3>Dashboard on your home screen</h3></div>
      <p className="ad-muted">Opens straight to the dashboard in its own window, as "MP Admin", separate from the planner.</p>
      {body}
    </section>
  );
}

export default function AlertsView() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');

  const load = useCallback(() => adminApi.getAlertSettings()
    .then((d) => { setData(d); setError(''); })
    .catch((e) => setError(e.message || 'Could not load alert settings.')), []);
  useEffect(() => { load(); }, [load]);

  const toggle = async (id, on) => {
    const kinds = Object.fromEntries(data.kinds.map((k) => [k.id, k.id === id ? on : k.on]));
    setData((d) => ({ ...d, kinds: d.kinds.map((k) => (k.id === id ? { ...k, on } : k)) }));
    setSaving(true); setNotice('');
    try { setData(await adminApi.saveAlertSettings(kinds)); }
    catch (e) { setError(`Not saved: ${e.message}`); load(); }
    finally { setSaving(false); }
  };

  const test = async () => {
    setNotice(''); setError('');
    try {
      const { sent } = await adminApi.sendTestAlert();
      setNotice(sent ? 'Test alert sent. It should arrive on your phone in a few seconds.' : 'Not sent: no phone found for your account.');
    } catch (e) { setError(e.message); }
  };

  return (
    <div className="ad-stack">
      {error && <div className="ad-notice ad-notice-error" role="alert"><span>{error}</span></div>}
      {notice && <div className="ad-notice ad-notice-ok" role="status"><span>{notice}</span></div>}

      <section className="ad-card">
        <div className="ad-card-head"><h3>Phone alerts</h3><IconBell width={16} height={16} /></div>
        {!data ? <div className="ad-loading">Loading…</div> : (
          <>
            {!data.hasPhone && <p className="ad-notice ad-notice-error ad-m0">No phone linked: sign in to the Monthly Planner Android app with this Google account and allow notifications.</p>}
            <ul className="ad-settings">
              {data.kinds.map((k) => (
                <li key={k.id}>
                  <span>{k.label}</span>
                  <Toggle on={k.on} label={k.label} disabled={saving} onChange={(on) => toggle(k.id, on)} />
                </li>
              ))}
            </ul>
            <div className="ad-card-foot">
              <span className="ad-muted ad-small">Sent to the Monthly Planner app on your phone. Payment errors at most every 30 min, error spikes (5+ in an hour) every 2 h.</span>
              <button className="ad-btn" onClick={test} disabled={!data.hasPhone}>Send a test</button>
            </div>
          </>
        )}
      </section>

      <InstallCard />

      <section className="ad-card">
        <div className="ad-card-head"><h3>Shortcuts</h3></div>
        <p className="ad-muted ad-m0">Press <kbd>Ctrl</kbd> + <kbd>K</kbd> (<kbd>⌘</kbd> + <kbd>K</kbd> on Mac) anywhere in the dashboard to find a person or jump to a page.</p>
      </section>
    </div>
  );
}
