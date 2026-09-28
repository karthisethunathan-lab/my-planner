import React, { useState, useRef, useEffect } from 'react';
import './MiniWidget.css';

/**
 * MiniWidget — Floating draggable habit-check panel.
 * Renders today's goals with tap-to-toggle checkboxes.
 * All toggles go through the existing toggleDay() handler in MonthlyPlanner,
 * so Firestore is updated exactly the same way as the main matrix.
 */
const MiniWidget = ({
  goals = [],
  progress = {},
  onToggle,        // toggleDay(goalId, day, event)
  today,
  selectedYear,
  selectedMonth,
  isDarkMode,
  isPremium,
  isMonthLocked,
  viewingUser,
  onClose,
}) => {
  const [isMinimized, setIsMinimized] = useState(false);
  const [position, setPosition] = useState({ x: null, y: null });
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const widgetRef = useRef(null);
  const todayDay = today.getDate();
  const isViewingCurrentMonth =
    selectedYear === today.getFullYear() && selectedMonth === today.getMonth();

  // Default position: bottom-right corner
  useEffect(() => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    setPosition({ x: w - 320 - 16, y: h - 360 - 80 });
  }, []);

  // --- Drag logic ---
  const handleMouseDown = (e) => {
    if (e.target.closest('.widget-action-btn')) return;
    setIsDragging(true);
    setDragOffset({
      x: e.clientX - position.x,
      y: e.clientY - position.y,
    });
    e.preventDefault();
  };

  const handleTouchStart = (e) => {
    if (e.target.closest('.widget-action-btn')) return;
    const t = e.touches[0];
    setIsDragging(true);
    setDragOffset({
      x: t.clientX - position.x,
      y: t.clientY - position.y,
    });
  };

  useEffect(() => {
    const onMouseMove = (e) => {
      if (!isDragging) return;
      setPosition({
        x: Math.max(0, Math.min(window.innerWidth - 300, e.clientX - dragOffset.x)),
        y: Math.max(0, Math.min(window.innerHeight - 60, e.clientY - dragOffset.y)),
      });
    };
    const onTouchMove = (e) => {
      if (!isDragging) return;
      const t = e.touches[0];
      setPosition({
        x: Math.max(0, Math.min(window.innerWidth - 300, t.clientX - dragOffset.x)),
        y: Math.max(0, Math.min(window.innerHeight - 60, t.clientY - dragOffset.y)),
      });
    };
    const stop = () => setIsDragging(false);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', stop);
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', stop);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', stop);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', stop);
    };
  }, [isDragging, dragOffset]);

  // --- Data ---
  const safeGoals = (goals || []).filter(g => g && g.id);
  const visibleGoals = safeGoals.slice(0, 8); // cap at 8 in widget
  const isFutureDay = !isViewingCurrentMonth
    ? false
    : todayDay < today.getDate();

  const checkedCount = visibleGoals.filter(g => {
    const key = `${selectedYear}-${selectedMonth}-${g.id}-${todayDay}`;
    return !!progress[key];
  }).length;

  const completionPct = visibleGoals.length === 0 ? 0
    : Math.round((checkedCount / visibleGoals.length) * 100);

  const canToggle = !viewingUser && !isMonthLocked && isViewingCurrentMonth;

  const dateLabel = today.toLocaleDateString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric',
  });

  // Minimized pill
  if (isMinimized) {
    return (
      <div
        ref={widgetRef}
        className={`mini-widget-pill ${isDarkMode ? 'dark' : ''}`}
        style={{ left: position.x !== null ? position.x : 'calc(100vw - 180px)', top: position.y !== null ? position.y : 'calc(100vh - 80px)' }}
        onMouseDown={handleMouseDown}
        onTouchStart={handleTouchStart}
        onClick={() => setIsMinimized(false)}
        title="Expand habit widget"
      >
        <span className="widget-pill-icon">✅</span>
        <span className="widget-pill-text">{checkedCount}/{visibleGoals.length} today</span>
      </div>
    );
  }

  return (
    <div
      ref={widgetRef}
      className={`mini-widget-container ${isDarkMode ? 'dark' : ''} ${isDragging ? 'dragging' : ''}`}
      style={{
        left: position.x !== null ? position.x : 'calc(100vw - 320px - 16px)',
        top: position.y !== null ? position.y : 'calc(100vh - 360px - 80px)',
      }}
    >
      {/* Header — drag handle */}
      <div
        className="widget-header"
        onMouseDown={handleMouseDown}
        onTouchStart={handleTouchStart}
      >
        <div className="widget-header-left">
          <span className="widget-drag-dots">⠿</span>
          <span className="widget-date-label">📅 {dateLabel}</span>
        </div>
        <div className="widget-header-actions">
          <button
            className="widget-action-btn"
            onClick={() => setIsMinimized(true)}
            title="Minimize"
          >−</button>
          <button
            className="widget-action-btn widget-close-btn"
            onClick={onClose}
            title="Close widget"
          >✕</button>
        </div>
      </div>

      {/* Goal rows */}
      <div className="widget-goals-list">
        {visibleGoals.length === 0 ? (
          <div className="widget-empty">No habits configured yet.</div>
        ) : (
          visibleGoals.map((goal, index) => {
            const key = `${selectedYear}-${selectedMonth}-${goal.id}-${todayDay}`;
            const isChecked = !!progress[key];
            const isLocked = !isPremium && index >= 4;
            const disabled = isLocked || !canToggle;

            return (
              <div
                key={goal.id}
                className={`widget-goal-row ${isChecked ? 'checked' : ''} ${disabled ? 'disabled' : ''}`}
                onClick={(e) => {
                  if (disabled) return;
                  onToggle(goal.id, todayDay, e);
                }}
                title={isLocked ? 'Upgrade to Premium to unlock' : goal.name}
              >
                <span className="widget-checkbox-icon">
                  {isLocked ? '🔒' : isChecked ? '✅' : '☐'}
                </span>
                <span className="widget-goal-name">
                  {goal.name}
                </span>
              </div>
            );
          })
        )}
      </div>

      {/* Progress bar footer */}
      <div className="widget-footer">
        <div className="widget-progress-bar-track">
          <div
            className="widget-progress-bar-fill"
            style={{
              width: `${completionPct}%`,
              backgroundColor: completionPct >= 90 ? '#10b981'
                : completionPct >= 50 ? '#f48c24'
                : '#ef4444',
            }}
          />
        </div>
        <div className="widget-footer-text">
          <span>{checkedCount}/{visibleGoals.length} done today</span>
          <span className="widget-pct">{completionPct}%</span>
        </div>
        {isMonthLocked && (
          <div className="widget-locked-notice">🔒 Month is locked</div>
        )}
        {!isViewingCurrentMonth && (
          <div className="widget-locked-notice">📅 Viewing past month</div>
        )}
      </div>
    </div>
  );
};

export default MiniWidget;
