/**
 * Notion text/background color palettes — REFERENCE evidence, measured by script.
 * Source image: image-search/notion-text-color-picker-dropdown-inline-4.png
 * (https://community.obsidian.md/plugins/notion-selection-toolbar — README figure
 * "Notion and Apple color schemes in light and dark mode", Notion column).
 * Method: PIL glyph-interior (top-decile saturation / mid-luminance) and swatch-mode
 * sampling; JSON record: image-search/notion-color-palette-measured.json.
 * Light + dark themes, 9 hues in help order: gray brown orange yellow green blue purple pink red.
 */

export interface ThemeColor {
  name: string;
  light: string;
  dark: string;
}

export const TEXT_COLORS: ThemeColor[] = [
  { name: 'gray', light: '#9d9c9a', dark: '#8d8d8d' },
  { name: 'brown', light: '#8a6651', dark: '#b5907c' },
  { name: 'orange', light: '#c38442', dark: '#ad7f57' },
  { name: 'yellow', light: '#b68e45', dark: '#c7a464' },
  { name: 'green', light: '#67896f', dark: '#6c9273' },
  { name: 'blue', light: '#49739c', dark: '#738cca' },
  { name: 'purple', light: '#7d60a2', dark: '#9671d2' },
  { name: 'pink', light: '#a65886', dark: '#b56391' },
  { name: 'red', light: '#b25247', dark: '#cb6860' },
];

export const TEXT_BACKGROUNDS: ThemeColor[] = [
  { name: 'gray', light: '#f1f1ef', dark: '#2f2f2f' },
  { name: 'brown', light: '#f2eeee', dark: '#43342b' },
  { name: 'orange', light: '#f6ede1', dark: '#533d2a' },
  { name: 'yellow', light: '#f9f3e0', dark: '#51452f' },
  { name: 'green', light: '#eff3ed', dark: '#2e3c32' },
  { name: 'blue', light: '#ebf3f7', dark: '#24394a' },
  { name: 'purple', light: '#f6f3f9', dark: '#382f46' },
  { name: 'pink', light: '#f7f1f5', dark: '#452f3b' },
  { name: 'red', light: '#f8edec', dark: '#49312c' },
];

/** Hex for the active app theme (default = dark). */
export function currentThemeHex(color: ThemeColor): string {
  return document.documentElement.getAttribute('data-theme') === 'light' ? color.light : color.dark;
}

export interface AppliedColor {
  command: 'foreColor' | 'hiliteColor';
  hex: string;
}

/** Last color applied from the panel — drives ctrl+shift+H (help TEXT). */
let lastAppliedColor: AppliedColor | null = null;

export function setLastAppliedColor(color: AppliedColor): void {
  lastAppliedColor = color;
}

export function getLastAppliedColor(): AppliedColor | null {
  return lastAppliedColor;
}
