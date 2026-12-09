import { useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { ADMIN_CONFIG } from '../admin/adminConfig';
import { LEGAL_META, LEGAL_PAGES } from './legalContent';
import './InfoPage.css';

// Renders **bold** inside plain text.
function RichText({ text }) {
  const parts = String(text).split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, i) =>
    part.startsWith('**') && part.endsWith('**')
      ? <strong key={i}>{part.slice(2, -2)}</strong>
      : <span key={i}>{part}</span>
  );
}

function Block({ block }) {
  if (block.type === 'list') {
    return (
      <ul className="info-list">
        {block.items.map((item, i) => <li key={i}><RichText text={item} /></li>)}
      </ul>
    );
  }
  if (block.type === 'table') {
    return (
      <div className="info-table-wrap">
        <table className="info-table">
          <thead><tr>{block.head.map(h => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>
            {block.rows.map((row, i) => (
              <tr key={i}>{row.map((cell, j) => <td key={j}>{cell}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return <p className="info-p"><RichText text={block.text} /></p>;
}

function LegalDocument({ page, scrollRef }) {
  const jumpTo = (id) => {
    const el = document.getElementById(`info-${page.id}-${id}`);
    if (el && scrollRef.current) {
      scrollRef.current.scrollTo({ top: el.offsetTop - 72, behavior: 'smooth' });
    }
  };
  return (
    <>
      <nav className="info-toc" aria-label="On this page">
        {page.sections.map((s, i) => (
          <button type="button" key={s.id} className="info-toc-chip" onClick={() => jumpTo(s.id)}>
            <span className="info-toc-num">{i + 1}</span>{s.title}
          </button>
        ))}
      </nav>
      {page.sections.map((s, i) => (
        <section key={s.id} id={`info-${page.id}-${s.id}`} className="info-section">
          <h2 className="info-h2"><span className="info-h2-num">{i + 1}</span>{s.title}</h2>
          {s.blocks.map((b, j) => <Block key={j} block={b} />)}
        </section>
      ))}
    </>
  );
}

function HelpCenter() {
  const [query, setQuery] = useState('');
  const [openKey, setOpenKey] = useState(null);
  const q = query.trim().toLowerCase();

  const categories = useMemo(() => LEGAL_PAGES.help.categories
    .map(c => ({
      ...c,
      faqs: q ? c.faqs.filter(f => `${f.q} ${f.a}`.toLowerCase().includes(q)) : c.faqs,
    }))
    .filter(c => c.faqs.length > 0), [q]);

  return (
    <>
      <div className="help-search">
        <span className="help-search-icon" aria-hidden="true">🔍</span>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search help, e.g. cancel, widget, refund"
          aria-label="Search help articles"
        />
      </div>

      {!q && (
        <div className="help-category-grid">
          {LEGAL_PAGES.help.categories.map(c => (
            <a key={c.id} href={`#help-${c.id}`} className="help-category-tile" onClick={(e) => {
              e.preventDefault();
              document.getElementById(`help-${c.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}>
              <span className="help-category-icon">{c.icon}</span>
              <span className="help-category-title">{c.title}</span>
              <span className="help-category-count">{c.faqs.length} articles</span>
            </a>
          ))}
        </div>
      )}

      {categories.length === 0 && (
        <p className="help-empty">No answers match “{query}”. Try another word, or contact us below.</p>
      )}

      {categories.map(c => (
        <section key={c.id} id={`help-${c.id}`} className="info-section">
          <h2 className="info-h2"><span className="help-h2-icon">{c.icon}</span>{c.title}</h2>
          <div className="faq-list">
            {c.faqs.map((f, i) => {
              const key = `${c.id}-${i}`;
              const open = openKey === key || !!q;
              return (
                <div key={key} className={`faq-item ${open ? 'open' : ''}`}>
                  <button type="button" className="faq-q" aria-expanded={open} onClick={() => setOpenKey(open && !q ? null : key)}>
                    <span>{f.q}</span>
                    <span className="faq-chevron" aria-hidden="true">›</span>
                  </button>
                  {open && <div className="faq-a"><RichText text={f.a} /></div>}
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </>
  );
}

function AboutView() {
  const about = LEGAL_PAGES.about;
  const [version, setVersion] = useState({ name: ADMIN_CONFIG.appVersion, build: ADMIN_CONFIG.appBuildCode });

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    CapApp.getInfo()
      .then(info => setVersion({ name: info.version, build: info.build }))
      .catch(() => { /* keep the bundled version */ });
  }, []);

  const platform = Capacitor.isNativePlatform() ? 'Android app' : 'Web app';

  return (
    <>
      <div className="about-app-card">
        <img src="/logo.png" alt="" className="about-logo" />
        <div className="about-app-name">{LEGAL_META.appName}</div>
        <div className="about-version">Version {version.name} ({version.build}) · {platform}</div>
      </div>

      <section className="info-section">
        <h2 className="info-h2"><span className="help-h2-icon">✨</span>What you can do</h2>
        <div className="about-feature-grid">
          {about.features.map(f => (
            <div key={f.title} className="about-feature">
              <span className="about-feature-icon" aria-hidden="true">{f.icon}</span>
              <div>
                <div className="about-feature-title">{f.title}</div>
                <div className="about-feature-text">{f.text}</div>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="info-section">
        <h2 className="info-h2"><span className="help-h2-icon">🔥</span>Made by {LEGAL_META.company}</h2>
        <p className="info-p"><RichText text={about.maker} /></p>
        <div className="about-links">
          <a href={LEGAL_META.website} target="_blank" rel="noopener noreferrer" className="about-link">🌐 {LEGAL_META.website.replace('https://', '')}</a>
          <a href={`https://play.google.com/store/apps/details?id=${ADMIN_CONFIG.packageName}`} target="_blank" rel="noopener noreferrer" className="about-link">▶ Rate us on Google Play</a>
        </div>
      </section>
    </>
  );
}

/**
 * Full-screen page for the Privacy Policy, Terms & Conditions or Help Center.
 * page: 'privacy' | 'terms' | 'help' | null
 */
export default function InfoPage({ page, onClose, onNavigate, isDarkMode }) {
  const scrollRef = useRef(null);
  const onCloseRef = useRef(onClose);
  const data = page ? LEGAL_PAGES[page] : null;

  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);

  useEffect(() => {
    if (!page) return undefined;
    scrollRef.current?.scrollTo({ top: 0 });
    const onKey = (e) => { if (e.key === 'Escape') onCloseRef.current(); };
    window.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [page]);

  if (!data) return null;

  const others = Object.values(LEGAL_PAGES).filter(p => p.id !== page);

  return (
    <div className={`info-page ${isDarkMode ? 'dark' : ''}`} role="dialog" aria-modal="true" aria-labelledby="info-page-title">
      <header className="info-topbar">
        <button type="button" className="info-back" onClick={onClose} aria-label="Back">
          <span aria-hidden="true">←</span>
        </button>
        <span className="info-topbar-title">{data.title}</span>
      </header>

      <div className="info-scroll" ref={scrollRef}>
        <div className="info-container">
          <div className="info-hero">
            <span className="info-hero-badge">{page === 'help' ? '💬 Support' : page === 'about' ? 'ℹ️ About' : '📄 Legal'}</span>
            <h1 id="info-page-title" className="info-h1">{data.title}</h1>
            {(page === 'privacy' || page === 'terms') && <p className="info-updated">Last updated {LEGAL_META.lastUpdated}</p>}
            <p className="info-intro">{data.intro}</p>
          </div>

          {page === 'help' ? <HelpCenter /> : page === 'about' ? <AboutView /> : <LegalDocument page={data} scrollRef={scrollRef} />}

          <div className="info-contact-card">
            <div>
              <div className="info-contact-title">Still need help?</div>
              <div className="info-contact-sub">Write to us and we will get back to you by email.</div>
            </div>
            <a className="info-contact-btn" href={`mailto:${LEGAL_META.supportEmail}?subject=${encodeURIComponent('Monthly Planner support')}`}>
              ✉️ Email {LEGAL_META.supportEmail}
            </a>
          </div>

          <div className="info-footer-links">
            {others.map(o => (
              <button type="button" key={o.id} className="info-footer-link" onClick={() => onNavigate(o.id)}>{o.title}</button>
            ))}
          </div>
          <p className="info-copyright">© {new Date().getFullYear()} {LEGAL_META.company} · {LEGAL_META.appName}</p>
        </div>
      </div>
    </div>
  );
}
