// Android back button: components that open their own layer (sheet, dialog, sub-step)
// register a handler here. The newest handler runs first; it returns true when it
// handled the press. MonthlyPlanner's backButton listener asks this stack before
// falling back to its own screens and finally to "press back again to exit".
const handlers = [];

export function pushBackHandler(fn) {
  handlers.push(fn);
  return () => {
    const i = handlers.lastIndexOf(fn);
    if (i !== -1) handlers.splice(i, 1);
  };
}

export function runBackHandlers() {
  for (let i = handlers.length - 1; i >= 0; i--) {
    try {
      if (handlers[i]() !== false) return true;
    } catch (e) {
      console.warn('back handler failed', e);
    }
  }
  return false;
}
