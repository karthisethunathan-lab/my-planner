import { ADMIN_CONFIG } from './adminConfig';

export default function AdminGuard({ user, userRole, children, onExitToPlanner }) {
  if (!user) {
    return (
      <div className="admin-access-denied">
        <div className="denied-card">
          <div className="denied-icon">🔒</div>
          <h2>Admin Authentication Required</h2>
          <p>Please sign in to access the owner administration dashboard.</p>
          <button className="admin-btn admin-btn-primary" onClick={onExitToPlanner}>
            Return to Login
          </button>
        </div>
      </div>
    );
  }

  const userEmail = (user.email || '').toLowerCase();
  // Matches the server: an allowlisted email only counts once it is verified.
  const isAllowlisted = user.emailVerified === true && ADMIN_CONFIG.adminEmails.map(e => e.toLowerCase()).includes(userEmail);
  const isAdminRole = userRole === 'admin';

  if (!isAllowlisted && !isAdminRole) {
    return (
      <div className="admin-access-denied">
        <div className="denied-card">
          <div className="denied-icon">🚫</div>
          <h2>Access Denied</h2>
          <p>
            The account <strong>{user.email || user.uid}</strong> does not have administrative privileges.
          </p>
          <p className="denied-sub">
            Only authorized owners in the admin allowlist are granted dashboard access.
          </p>
          <button className="admin-btn admin-btn-primary" onClick={onExitToPlanner}>
            ← Return to Monthly Planner
          </button>
        </div>
      </div>
    );
  }

  return children;
}
