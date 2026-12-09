import { Capacitor, registerPlugin, SystemBars, SystemBarsStyle } from '@capacitor/core';

// Native plugin in android/app/.../SystemBarColorPlugin.java
const SystemBarColor = registerPlugin('SystemBarColor');

// Solid bar colours (the app is padded below the status bar, never drawn behind it).
const BAR_COLORS = { light: '#207585', dark: '#0B1329' };

/**
 * Keeps the Android status/navigation bar strips a solid theme colour with light icons.
 * Uses Capacitor's SystemBars for the icons and a plain view background for the colour,
 * so no deprecated Window.setStatusBarColor calls are involved.
 */
export async function applySystemBarTheme(isDarkMode) {
  if (!Capacitor.isNativePlatform()) return;
  try {
    // Both bar colours are dark, so icons are always light.
    await SystemBars.setStyle({ style: SystemBarsStyle.Dark });
  } catch (e) {
    console.warn('SystemBars.setStyle failed:', e);
  }
  try {
    await SystemBarColor.setColor({ color: isDarkMode ? BAR_COLORS.dark : BAR_COLORS.light });
  } catch (e) {
    // Older app builds without the native plugin: harmless, bar keeps its default colour.
    console.warn('SystemBarColor.setColor failed:', e);
  }
}
