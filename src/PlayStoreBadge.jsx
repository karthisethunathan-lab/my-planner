import { PLAY_STORE_URL } from './appLinks';
import './PlayStoreBadge.css';

// "Get it on Google Play" button for the website (the app itself never shows it).
export default function PlayStoreBadge({ variant = 'dark', compact = false, className = '' }) {
  return (
    <a
      className={`play-badge play-badge-${variant} ${compact ? 'is-compact' : ''} ${className}`}
      href={PLAY_STORE_URL}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Get Monthly Planner on Google Play"
    >
      <svg className="play-badge-logo" viewBox="0 0 24 24" aria-hidden="true">
        <path fill="#00D7FE" d="M3.6 1.8 13.4 11.9 3.6 22a1.6 1.6 0 0 1-.6-1.3V3.1c0-.5.2-1 .6-1.3z" />
        <path fill="#FFCE00" d="m16.7 15.2-3.3-3.3 3.3-3.3 3.9 2.2c1.1.6 1.1 1.6 0 2.2z" />
        <path fill="#FF3A44" d="M16.7 15.2 13.4 11.9 3.6 22c.4.4 1 .4 1.7 0z" />
        <path fill="#00F076" d="M16.7 8.6 5.3 2C4.6 1.6 4 1.6 3.6 2l9.8 9.9z" />
      </svg>
      <span className="play-badge-text">
        <small>Get it on</small>
        <strong>Google Play</strong>
      </span>
    </a>
  );
}
