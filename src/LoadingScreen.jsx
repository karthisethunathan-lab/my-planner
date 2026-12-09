import './LoadingScreen.css';

/**
 * Full-screen branded loading screen: app logo, name, and an animated progress bar.
 * The same markup is inlined in index.html so it appears before the JS bundle loads.
 */
const LoadingScreen = ({ message = 'Loading your planner…' }) => (
  <div className="app-loading-screen" role="status" aria-live="polite">
    <div className="app-loading-logo-tile">
      <img src="/logo.png" alt="" className="app-loading-logo" width="88" height="88" />
    </div>
    <h1 className="app-loading-title">Monthly Planner</h1>
    <div className="app-loading-bar" aria-hidden="true">
      <span className="app-loading-bar-fill" />
    </div>
    <p className="app-loading-message">{message}</p>
  </div>
);

export default LoadingScreen;
