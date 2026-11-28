// src/legal/PrivacyPolicy.jsx
import React from 'react';

const PrivacyPolicy = ({ isOpen, onClose, isDarkMode }) => {
  if (!isOpen) return null;

  return (
    <div className="profile-modal-overlay" style={{ zIndex: 200000 }}>
      <div className="profile-modal-card" style={{ maxWidth: '700px', maxHeight: '85vh', overflowY: 'auto', textAlign: 'left', padding: '28px' }}>
        <div className="profile-modal-header" style={{ borderBottom: '1px solid #cbd5e1', paddingBottom: '14px', marginBottom: '16px' }}>
          <h2 style={{ margin: 0, color: isDarkMode ? '#f8fafc' : '#0f172a', fontSize: '24px', fontWeight: '800' }}>🔒 Terms, Privacy & Operational Guidelines</h2>
          <button type="button" className="close-modal-x-btn" onClick={onClose}>✕</button>
        </div>

        <div style={{ color: isDarkMode ? '#cbd5e1' : '#334155', fontSize: '14px', lineHeight: '1.6' }}>

          <section style={{ marginBottom: '20px' }}>
            <h3 style={{ color: '#207585', margin: '0 0 6px 0', fontSize: '16px', fontWeight: '700' }}>1. Data Storage & Personal Workspace Architecture</h3>
            <p style={{ margin: 0 }}>
              Your metric records are entirely yours. Every single habit entry, calendar checkbox matrix coordinate, reason log note, and checklist daily task item is securely bound to your private account using industry-standard protocols. Data streams are completely isolated inside an encrypted instance via Google Cloud Firestore, meaning your personal workspace profile and habit data are 100% private and accessible only by you.
            </p>
          </section>

          <section style={{ marginBottom: '20px' }}>
            <h3 style={{ color: '#207585', margin: '0 0 6px 0', fontSize: '16px', fontWeight: '700' }}>2. Habit Metrics & Offline-First Data Isolation</h3>
            <p style={{ margin: 0 }}>
              All habit statistics, streak calculations, monthly completion rates, and daily schedules are processed directly within your client workspace and synced securely to your private database. We do not transmit your habit names, routines, or reflection notes to external machine learning models or third-party AI processors, ensuring complete privacy and fast offline-first responsiveness.
            </p>
          </section>

          <section style={{ marginBottom: '20px' }}>
            <h3 style={{ color: '#207585', margin: '0 0 6px 0', fontSize: '16px', fontWeight: '700' }}>3. Private Workspace & Zero Third-Party Tracking</h3>
            <p style={{ margin: 0 }}>
              Monthly Planner operates as a clean, distraction-free personal habit dashboard. There are no public user profiles, social directories, or third-party advertising tracking scripts. We never sell, rent, or trade your personal routines or behavioral data to third-party data brokers or advertisers.
            </p>
          </section>

          <section style={{ marginBottom: '20px' }}>
            <h3 style={{ color: '#207585', margin: '0 0 6px 0', fontSize: '16px', fontWeight: '700' }}>4. Data Encryption & Account Security</h3>
            <p style={{ margin: 0 }}>
              Authentication is handled through Firebase Authentication and Google OAuth using industry-standard token-based credentials. All communications between your device and cloud storage utilize HTTPS and SSL/TLS encryption in transit and AES-256 encryption at rest. Profile avatars are generated securely or linked via your verified authentication provider with zero device image library access required.
            </p>
          </section>

          <section style={{ marginBottom: '20px' }}>
            <h3 style={{ color: '#207585', margin: '0 0 6px 0', fontSize: '16px', fontWeight: '700' }}>5. Premium Subscription Pricing Transparency</h3>
            <p style={{ margin: 0 }}>
              Our Premium Workspace upgrade operates on a voluntary, transparent recurring subscription framework. The Monthly Plan is priced at a promotional rate of <strong>₹19/month</strong> (standard pricing: ₹79/month), and the Yearly Plan is priced at a promotional rate of <strong>₹129/year</strong> (standard pricing: ₹799/year). Activating either tier completely removes the free-tier limitation architecture, granting your profile infinite concurrent habit entries, advanced performance analytics, and extensive daily checklists.
            </p>
          </section>

          <section style={{ marginBottom: '20px' }}>
            <h3 style={{ color: '#207585', margin: '0 0 6px 0', fontSize: '16px', fontWeight: '700' }}>6. Razorpay Settlements, Failures, & Refund Safeguards</h3>
            <p style={{ margin: 0 }}>
              All transactions are processed using Razorpay's securely encrypted merchant checkout layer. If your local banking connection drops or fires an error screen at the microsecond of authorization despite a balance deduction, Razorpay's auto-reconciliation engine handles the loop. Unverified drops are programmatically flagged and credited straight back to your original source node (UPI, Card, or Netbanking bank channel) within <strong>5 to 7 business operational calendar days</strong>.
            </p>
          </section>

          <section style={{ marginBottom: '12px', padding: '12px', borderRadius: '8px', backgroundColor: isDarkMode ? '#0f172a' : '#f8fafc', border: `1px solid ${isDarkMode ? '#1e293b' : '#e2e8f0'}` }}>
            <h3 style={{ color: '#f48c24', margin: '0 0 4px 0', fontSize: '15px', fontWeight: '700' }}>ℹ️ Merchant Support Resolution</h3>
            <p style={{ margin: 0, fontSize: '13px' }}>
              For instantaneous profile drops, cancellation support, or billing queries, please directly route your diagnostic requests to our merchant support office desk at: <strong style={{ color: '#207585' }}>admin@fireapps.in</strong>. Official app websites: <a href="https://monthlyplanner.fireapps.in" target="_blank" rel="noopener noreferrer" style={{ color: '#207585', fontWeight: 'bold' }}>monthlyplanner.fireapps.in</a> & <a href="https://www.fireapps.in" target="_blank" rel="noopener noreferrer" style={{ color: '#207585', fontWeight: 'bold' }}>www.fireapps.in</a>.
            </p>
          </section>
        </div>

        <div className="modal-action-buttons-wrapper" style={{ marginTop: '16px', borderTop: '1px solid #cbd5e1', paddingTop: '14px', display: 'flex', justifyContent: 'flex-end' }}>
          <button type="button" className="btn-modal-save" onClick={onClose} style={{ width: '130px', fontWeight: 'bold' }}>I Agree & Accept</button>
        </div>
      </div>
    </div>
  );
};

export default PrivacyPolicy;