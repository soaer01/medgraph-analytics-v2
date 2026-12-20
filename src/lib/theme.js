/**
 * Which theme the page is in, and how to change it.
 *
 * The attribute is set by a snippet in index.html before React mounts, so this
 * module reads what is already there rather than deciding again. A visitor who
 * has not chosen follows the system; once they choose, that choice wins and is
 * remembered.
 */
const KEY = 'medgraph.theme';
const listeners = new Set();

export const theme = () => document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';

export function setTheme(next) {
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem(KEY, next); } catch { /* storage may be refused */ }
  for (const fn of listeners) fn(next);
}

export const toggleTheme = () => setTheme(theme() === 'dark' ? 'light' : 'dark');

/** Called whenever the theme changes, so a canvas can repaint in the new one. */
export function onTheme(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * A CSS custom property as a real colour, for the canvas, which cannot take
 * var(). Read at paint time so a theme change is picked up without a reload.
 */
export function token(name, fallback = '#000') {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

/** A token as rgba, for canvas strokes that need an alpha. */
export function tokenAlpha(name, alpha, fallback = '#000') {
  const hex = token(name, fallback).replace('#', '');
  const full = hex.length === 3 ? hex.split('').map((c) => c + c).join('') : hex;
  const n = parseInt(full.slice(0, 6), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}
