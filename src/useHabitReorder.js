import { useEffect, useRef, useState } from 'react';

// Press-and-drag reordering for habit rows (touch and mouse).
// Touch: hold a row for a moment, then drag. Mouse: drag a row. The grip handle starts at once.
// Rows need data-reorder-row; buttons, inputs and links inside a row never start a drag.
const HOLD_MS = 320;
const TOUCH_SLOP = 8;
const MOUSE_SLOP = 4;
const EDGE = 72;
const INTERACTIVE = 'input,button,select,textarea,a,label,[contenteditable="true"]';

export default function useHabitReorder({ count, canDrag, maxIndex, onCommit }) {
  const [drag, setDrag] = useState(null); // { from, to }
  const st = useRef(null);

  // Keep the latest callbacks without re-binding listeners
  const cb = useRef({ canDrag, maxIndex, onCommit });
  useEffect(() => { cb.current = { canDrag, maxIndex, onCommit }; });

  function measure(rowEl) {
    const list = rowEl.parentElement;
    const mids = [];
    list.querySelectorAll(':scope > [data-reorder-row]').forEach((el) => {
      const r = el.getBoundingClientRect();
      mids[Number(el.dataset.reorderRow)] = r.top + window.scrollY + r.height / 2;
    });
    return mids;
  }

  function activate() {
    const s = st.current;
    if (!s || s.active) return;
    s.active = true;
    s.mids = measure(s.rowEl);
    document.body.classList.add('is-reordering-habits');
    try { navigator.vibrate?.(12); } catch { /* not supported */ }
    setDrag({ from: s.from, to: s.from });
  }

  function targetFor(pageY) {
    const s = st.current;
    let to = 0;
    s.mids.forEach((mid, i) => { if (i !== s.from && mid < pageY) to++; });
    const max = cb.current.maxIndex(s.from);
    return Math.max(0, Math.min(max, to));
  }

  function onMove(e) {
    const s = st.current;
    if (!s || e.pointerId !== s.pointerId) return;
    const dx = e.clientX - s.x; const dy = e.clientY - s.y;
    const dist = Math.hypot(dx, dy);
    if (!s.active) {
      if (s.immediate || (s.type === 'mouse' && dist > MOUSE_SLOP)) activate();
      else if (dist > TOUCH_SLOP) { stop(); return; } // it's a scroll, not a drag
      else return;
    }
    e.preventDefault();
    if (e.clientY < EDGE) window.scrollBy(0, -14);
    else if (e.clientY > window.innerHeight - EDGE) window.scrollBy(0, 14);
    const to = targetFor(e.clientY + window.scrollY);
    if (to !== s.to) { s.to = to; setDrag({ from: s.from, to }); }
  }

  function onUp(e) {
    const s = st.current;
    if (!s || (e && e.pointerId !== s.pointerId)) return;
    const { active, from, to } = s;
    const cancelled = e?.type === 'pointercancel';
    stop();
    if (active) {
      // Swallow the click that follows the release
      const swallow = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
      window.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 350);
      if (!cancelled && from !== to) cb.current.onCommit(from, to);
    }
  }

  function blockTouchScroll(e) { if (st.current?.active) e.preventDefault(); }
  function blockMenu(e) { if (st.current) e.preventDefault(); }

  function stop() {
    const s = st.current;
    if (s?.timer) clearTimeout(s.timer);
    st.current = null;
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    document.removeEventListener('touchmove', blockTouchScroll);
    document.removeEventListener('contextmenu', blockMenu);
    document.body.classList.remove('is-reordering-habits');
    setDrag(null);
  }

  function start(e, index, immediate) {
    if (st.current || count < 2 || !cb.current.canDrag(index)) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (!immediate && e.target.closest(INTERACTIVE)) return;
    const rowEl = e.currentTarget.closest('[data-reorder-row]');
    if (!rowEl) return;
    st.current = { pointerId: e.pointerId, type: e.pointerType, x: e.clientX, y: e.clientY, from: index, to: index, rowEl, immediate, active: false };
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    document.addEventListener('touchmove', blockTouchScroll, { passive: false });
    document.addEventListener('contextmenu', blockMenu);
    if (immediate) { e.preventDefault(); activate(); }
    else if (e.pointerType !== 'mouse') st.current.timer = setTimeout(activate, HOLD_MS);
  }

  // Drop listeners if the list goes away mid-drag
  useEffect(() => () => stop(), []); // eslint-disable-line react-hooks/exhaustive-deps

  // Items in the order they should be drawn right now (live preview while dragging)
  function arrange(items) {
    const pairs = items.map((item, index) => [item, index]);
    if (!drag || drag.from === drag.to) return pairs;
    const [moved] = pairs.splice(drag.from, 1);
    pairs.splice(drag.to, 0, moved);
    return pairs;
  }

  return {
    arrange,
    draggingIndex: drag ? drag.from : null,
    rowProps: (index) => ({ 'data-reorder-row': index, onPointerDown: (e) => start(e, index, false) }),
    handleProps: (index) => ({ onPointerDown: (e) => start(e, index, true) }),
  };
}
