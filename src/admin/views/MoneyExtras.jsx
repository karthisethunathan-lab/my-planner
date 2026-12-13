import { useState } from 'react';
import { adminApi } from '../adminApi';
import { timeAgo } from '../format';

import { inr } from '../money';

// ── Break-even and tax ──

export function BreakEvenTaxCard({ data }) {
  const b = data.breakEven || {};
  const t = data.tax || {};
  return (
    <div className="ad-two">
      <section className="ad-card" aria-labelledby="ad-be-title">
        <div className="ad-card-head"><h3 id="ad-be-title">Break-even</h3><span className="ad-muted">{b.monthsAveraged ? `average of last ${b.monthsAveraged} full months` : 'not enough data yet'}</span></div>
        {b.fixedMonthlyInr > 0 ? (
          <>
            <p className="ad-big-line">
              Your fixed costs are <strong>{inr(b.fixedMonthlyInr)}</strong> a month. You need about <strong>{b.salesNeeded} Lifetime sale{b.salesNeeded === 1 ? '' : 's'}</strong> a month to cover them.
            </p>
            <div className="ad-meter" role="img" aria-label={`Recent earnings cover ${b.coveredPct}% of fixed costs`}>
              <span style={{ width: `${Math.min(100, b.coveredPct || 0)}%` }} className={b.coveredPct >= 100 ? 'is-ok' : ''} />
            </div>
            <dl className="ad-facts">
              <div><dt>Earned a month</dt><dd>{inr(b.avgEarnedInr)}</dd></div>
              <div><dt>Fixed costs covered</dt><dd>{b.coveredPct ?? 0}%</dd></div>
              <div><dt>Kept per ₹299 sale</dt><dd>{inr(b.netPerSaleInr)}</dd></div>
              <div><dt>Spent a month (all)</dt><dd>{inr(b.avgSpentInr)}</dd></div>
            </dl>
          </>
        ) : (
          <p className="ad-muted">Add your repeating costs (set <em>Repeats</em> to every month or every year) and the break-even point shows here.</p>
        )}
      </section>

      <section className="ad-card" aria-labelledby="ad-tax-title">
        <div className="ad-card-head"><h3 id="ad-tax-title">Tax to set aside</h3><span className="ad-muted">FY {t.fy} (April to March)</span></div>
        <dl className="ad-facts">
          <div><dt>Profit so far</dt><dd>{inr(t.profitInr)}</dd></div>
          <div><dt>GST on website sales</dt><dd>{t.gstRegistered ? inr(t.gstInr) : 'not registered'}</dd></div>
          <div><dt>Income tax at {t.incomeTaxPct || 0}%</dt><dd>{inr(t.incomeTaxInr)}</dd></div>
          <div><dt>Set aside in total</dt><dd><strong>{inr((t.gstInr || 0) + (t.incomeTaxInr || 0))}</strong></dd></div>
        </dl>
        <p className="ad-footnote">
          A rough guide to keep money aside, not tax advice. GST is {data.gstRate}% included in website prices when you are registered
          {t.gstRegistered ? '' : ' (registration is needed once yearly sales pass ₹20 lakh, website sales this year: ' + inr(t.websiteSalesInr) + ')'}.
          Set your income tax share in Money settings and confirm the figures with your accountant.
        </p>
      </section>
    </div>
  );
}

// ── Settings and connections ──

const STATE_TEXT = { ok: 'Connected', error: 'Problem', off: 'Not set up' };

export function MoneySettingsCard({ data, onSaved }) {
  const s = data.settings || {};
  const status = data.imports?.status || {};
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(() => ({
    monthlySpendLimitInr: s.monthlySpendLimitInr || '', gstRegistered: !!s.gstRegistered, incomeTaxPct: s.incomeTaxPct || '',
    playReportsBucket: s.playReportsBucket || '', billingTable: s.billingTable || '', metaAdAccountId: s.metaAdAccountId || '', metaToken: '',
  }));
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null);
  const set = (p) => setForm((f) => ({ ...f, ...p }));

  const save = async (ev) => {
    ev.preventDefault();
    setBusy('save');
    setMsg(null);
    try {
      const payload = { ...form, monthlySpendLimitInr: Number(form.monthlySpendLimitInr) || 0, incomeTaxPct: Number(form.incomeTaxPct) || 0 };
      if (!form.metaToken) delete payload.metaToken;
      await adminApi.saveFinanceSettings(payload);
      set({ metaToken: '' });
      setMsg({ ok: true, text: 'Saved.' });
      await onSaved();
    } catch (e) {
      setMsg({ ok: false, text: e.message || 'Could not save.' });
    } finally {
      setBusy('');
    }
  };
  const removeToken = async () => {
    if (!window.confirm('Remove the saved Meta access token? Meta ad spend stops importing.')) return;
    setBusy('token');
    try { await adminApi.saveFinanceSettings({ ...form, monthlySpendLimitInr: Number(form.monthlySpendLimitInr) || 0, incomeTaxPct: Number(form.incomeTaxPct) || 0, metaToken: '' }); await onSaved(); setMsg({ ok: true, text: 'Token removed.' }); }
    catch (e) { setMsg({ ok: false, text: e.message || 'Could not remove the token.' }); }
    finally { setBusy(''); }
  };
  const sync = async () => {
    setBusy('sync');
    setMsg(null);
    try {
      const r = await adminApi.syncFinance();
      const errs = Object.entries(r.status || {}).filter(([, v]) => v.state === 'error');
      setMsg(errs.length ? { ok: false, text: `Synced with problems: ${errs.map(([k, v]) => `${k} — ${v.message}`).join(' · ')}` } : { ok: true, text: 'Synced.' });
      await onSaved();
    } catch (e) {
      setMsg({ ok: false, text: e.message || 'Sync failed.' });
    } finally {
      setBusy('');
    }
  };
  const testSummary = async () => {
    setBusy('test');
    try {
      const r = await adminApi.sendFinanceSummaryTest();
      setMsg(r.sent ? { ok: true, text: 'Sent last month\'s summary to your phone.' } : { ok: false, text: 'Nothing sent: turn on "Money" on the Alerts page and open the admin app on your phone once.' });
    } catch (e) {
      setMsg({ ok: false, text: e.message || 'Could not send.' });
    } finally {
      setBusy('');
    }
  };

  const sources = [
    { id: 'play', name: 'Google Play earnings', hint: 'exact Play money instead of estimates' },
    { id: 'cloud', name: 'Google Cloud bill', hint: 'Firebase & Cloud costs each month' },
    { id: 'meta', name: 'Instagram & Facebook ads', hint: 'ad spend per campaign' },
  ];

  return (
    <section className="ad-card" aria-labelledby="ad-msettings-title">
      <div className="ad-card-head">
        <h3 id="ad-msettings-title">Money settings & connections</h3>
        <button type="button" className="ad-btn ad-btn-sm" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? 'Close' : 'Open'}</button>
      </div>
      <ul className="ad-conn">
        {sources.map((x) => {
          const st = status[x.id] || { state: 'off' };
          return (
            <li key={x.id}>
              <span className={`ad-conn-dot is-${st.state}`} aria-hidden="true" />
              <span className="ad-conn-name">{x.name}<em>{st.state === 'error' && st.message ? st.message : x.hint}</em></span>
              <span className="ad-conn-state">{STATE_TEXT[st.state] || st.state}{st.at ? ` · ${timeAgo(st.at)}` : ''}</span>
            </li>
          );
        })}
      </ul>
      {open && (
        <form className="ad-form" onSubmit={save} style={{ marginTop: 14 }}>
          <div className="ad-expense-grid">
            <label className="ad-field"><span>Monthly spending limit (₹) <em className="ad-muted">0 = off</em></span><input className="ad-input" type="number" min="0" step="1" value={form.monthlySpendLimitInr} onChange={(e) => set({ monthlySpendLimitInr: e.target.value })} placeholder="e.g. 5000" /></label>
            <label className="ad-field"><span>Income tax share (%)</span><input className="ad-input" type="number" min="0" max="50" step="0.5" value={form.incomeTaxPct} onChange={(e) => set({ incomeTaxPct: e.target.value })} placeholder="e.g. 10" /></label>
            <label className="ad-field ad-check"><input type="checkbox" checked={form.gstRegistered} onChange={(e) => set({ gstRegistered: e.target.checked })} /><span>GST registered</span></label>
          </div>
          <h4 className="ad-subhead">Google Play earnings</h4>
          <p className="ad-help">Play Console → <b>Download reports → Financial</b>: copy the <b>Cloud Storage URI</b>. Then in <b>Users and permissions</b>, give the service account <b>View financial data</b>.</p>
          <input className="ad-input" value={form.playReportsBucket} onChange={(e) => set({ playReportsBucket: e.target.value.trim() })} placeholder="gs://pubsite_prod_1234567890" aria-label="Play reports Cloud Storage URI" />
          <h4 className="ad-subhead">Google Cloud bill</h4>
          <p className="ad-help">Google Cloud console → <b>Billing → Billing export → BigQuery export</b>: turn on <b>Standard usage cost</b> into a dataset in this project. The first data arrives within a day. Paste the table name it creates.</p>
          <input className="ad-input" value={form.billingTable} onChange={(e) => set({ billingTable: e.target.value.trim() })} placeholder="my-monthly-planner-ab3ab.billing.gcp_billing_export_v1_XXXXXX" aria-label="BigQuery billing table" />
          <h4 className="ad-subhead">Instagram & Facebook ads</h4>
          <p className="ad-help">Meta Business settings → <b>System users</b>: add one, give it your ad account, and generate a token with only <b>ads_read</b>. Name each Meta campaign like its utm_campaign tag so sales match up. Once connected, stop adding Instagram & Facebook ads by hand, or they count twice.</p>
          <div className="ad-expense-grid">
            <label className="ad-field"><span>Ad account ID</span><input className="ad-input" value={form.metaAdAccountId} onChange={(e) => set({ metaAdAccountId: e.target.value.trim() })} placeholder="act_1234567890" /></label>
            <label className="ad-field ad-expense-note"><span>Access token {s.metaTokenSaved && <em className="ad-muted">saved, ends …{s.metaTokenEnd}</em>}</span>
              <input className="ad-input" type="password" autoComplete="off" value={form.metaToken} onChange={(e) => set({ metaToken: e.target.value.trim() })} placeholder={s.metaTokenSaved ? 'Leave empty to keep the saved token' : 'Paste the token'} />
            </label>
          </div>
          {msg && <p className={msg.ok ? 'ad-form-ok' : 'ad-form-error'} role="status">{msg.text}</p>}
          <div className="ad-form-row">
            <button type="submit" className="ad-btn ad-btn-primary" disabled={!!busy}>{busy === 'save' ? 'Saving…' : 'Save settings'}</button>
            <button type="button" className="ad-btn" onClick={sync} disabled={!!busy}>{busy === 'sync' ? 'Syncing…' : 'Sync now'}</button>
            <button type="button" className="ad-btn" onClick={testSummary} disabled={!!busy}>{busy === 'test' ? 'Sending…' : 'Send test summary'}</button>
            {s.metaTokenSaved && <button type="button" className="ad-btn ad-btn-danger-ghost" onClick={removeToken} disabled={!!busy}>Remove Meta token</button>}
          </div>
          <p className="ad-footnote">Imports also run every morning at 8:00. Phone alerts (spending limit, and last month's profit on the 1st) go to admins who turn on <b>Money</b> on the Alerts page. Google Ads spend is added by hand for now: its API needs a developer token that Google approves separately.</p>
        </form>
      )}
      {!open && msg && <p className={msg.ok ? 'ad-form-ok' : 'ad-form-error'} role="status">{msg.text}</p>}
    </section>
  );
}
