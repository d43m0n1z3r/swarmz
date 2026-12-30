import type { ThemeMode } from './types';

export const SHIMMER_MS = 1925;

export const THEME_TOKENS: readonly string[] = Object.freeze([
  '--background',
  '--foreground',
  '--card',
  '--card-foreground',
  '--card-border',
  '--border',
  '--primary',
  '--primary-foreground',
  '--secondary',
  '--secondary-foreground',
  '--muted',
  '--muted-foreground',
  '--accent',
  '--accent-foreground',
  '--error',
  '--placeholder',
  '--code-foreground',
  '--ring',
  '--font-family',
  '--editor-font-family',
]);

const TOKEN_ALIAS_MAP: Record<string, string> = {
  '--background': '--sw-bg',
  '--foreground': '--sw-fg',
  '--card': '--sw-card',
  '--card-foreground': '--sw-card-fg',
  '--card-border': '--sw-card-border',
  '--border': '--sw-border',
  '--primary': '--sw-primary',
  '--primary-foreground': '--sw-primary-fg',
  '--secondary': '--sw-secondary',
  '--secondary-foreground': '--sw-secondary-fg',
  '--muted': '--sw-muted',
  '--muted-foreground': '--sw-muted-fg',
  '--accent': '--sw-accent',
  '--accent-foreground': '--sw-accent-fg',
  '--error': '--sw-danger',
  '--placeholder': '--sw-placeholder',
  '--code-foreground': '--sw-code-fg',
  '--ring': '--sw-ring',
  '--font-family': '--sw-font-sans',
  '--editor-font-family': '--sw-font-mono',
};

let currentThemeMode: ThemeMode = 'daemon-arcade';
let schemeOverride: 'light' | 'dark' | null = null;
let isSyncingTheme = false;

function setAttrIfChanged(el: HTMLElement, name: string, value: string): void {
  if (el.getAttribute(name) !== value) {
    el.setAttribute(name, value);
  }
}

export function getShimmerDelayStyle(nowMs: number = Date.now()): { animationDelay: string } {
  return { animationDelay: `-${Math.abs(Math.floor(nowMs)) % SHIMMER_MS}ms` };
}

function channelToLinear(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

function relativeLuminance(r: number, g: number, b: number): number {
  return 0.2126 * channelToLinear(r) + 0.7152 * channelToLinear(g) + 0.0722 * channelToLinear(b);
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(1, s / 100));
  const lig = Math.max(0, Math.min(1, l / 100));
  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lig - c / 2;
  let rp = 0;
  let gp = 0;
  let bp = 0;
  if (hue < 60) [rp, gp, bp] = [c, x, 0];
  else if (hue < 120) [rp, gp, bp] = [x, c, 0];
  else if (hue < 180) [rp, gp, bp] = [0, c, x];
  else if (hue < 240) [rp, gp, bp] = [0, x, c];
  else if (hue < 300) [rp, gp, bp] = [x, 0, c];
  else [rp, gp, bp] = [c, 0, x];
  return [
    Math.round((rp + m) * 255),
    Math.round((gp + m) * 255),
    Math.round((bp + m) * 255),
  ];
}

export function parseColorLuminance(cssColor: string): number | null {
  if (!cssColor) return null;
  const str = cssColor.trim().toLowerCase();

  // #rgb
  const hex3 = str.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/);
  if (hex3) {
    const r = parseInt(hex3[1]! + hex3[1]!, 16);
    const g = parseInt(hex3[2]! + hex3[2]!, 16);
    const b = parseInt(hex3[3]! + hex3[3]!, 16);
    return relativeLuminance(r, g, b);
  }

  // #rrggbb
  const hex6 = str.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/);
  if (hex6) {
    const r = parseInt(hex6[1]!, 16);
    const g = parseInt(hex6[2]!, 16);
    const b = parseInt(hex6[3]!, 16);
    return relativeLuminance(r, g, b);
  }

  // rgb() / rgba()
  const rgb = str.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/);
  if (rgb) {
    return relativeLuminance(Number(rgb[1]), Number(rgb[2]), Number(rgb[3]));
  }

  // hsl() / hsla()
  const hsl = str.match(/^hsla?\(\s*([\d.]+)(?:deg)?[,\s]+([\d.]+)%[,\s]+([\d.]+)%/);
  if (hsl) {
    const [r, g, b] = hslToRgb(Number(hsl[1]), Number(hsl[2]), Number(hsl[3]));
    return relativeLuminance(r, g, b);
  }

  return null;
}

export function getThemeMode(): ThemeMode {
  return currentThemeMode;
}

export function applyHostTokenAliases(root: HTMLElement = document.documentElement): void {
  const computed = window.getComputedStyle(root);
  for (const token of THEME_TOKENS) {
    const val = computed.getPropertyValue(token).trim();
    const alias = TOKEN_ALIAS_MAP[token];
    if (val && alias && root.style.getPropertyValue(alias).trim() !== val) {
      root.style.setProperty(alias, val);
    }
  }
}

export function syncScheme(root: HTMLElement = document.documentElement): 'light' | 'dark' {
  if (isSyncingTheme) {
    return root.getAttribute('data-scheme') === 'light' ? 'light' : 'dark';
  }
  isSyncingTheme = true;
  try {
    if (currentThemeMode === 'daemon-arcade' || currentThemeMode === 'minimal-stealth') {
      setAttrIfChanged(root, 'data-theme', currentThemeMode);
      setAttrIfChanged(root, 'data-scheme', 'dark');
      return 'dark';
    }

    if (schemeOverride) {
      setAttrIfChanged(root, 'data-theme', 'host-adaptive');
      setAttrIfChanged(root, 'data-scheme', schemeOverride);
      return schemeOverride;
    }

    const computed = window.getComputedStyle(root);
    const bg = computed.getPropertyValue('--background').trim();
    const lum = parseColorLuminance(bg);
    let scheme: 'light' | 'dark';
    if (lum !== null) {
      scheme = lum < 0.5 ? 'dark' : 'light';
    } else if (typeof window !== 'undefined' && window.matchMedia) {
      scheme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    } else {
      scheme = 'dark';
    }

    setAttrIfChanged(root, 'data-theme', 'host-adaptive');
    setAttrIfChanged(root, 'data-scheme', scheme);
    applyHostTokenAliases(root);
    return scheme;
  } finally {
    isSyncingTheme = false;
  }
}

export function toggleThemeOverride(
  mode: ThemeMode | 'light' | 'dark',
  root: HTMLElement = document.documentElement,
): 'light' | 'dark' {
  if (mode === 'daemon-arcade' || mode === 'minimal-stealth') {
    currentThemeMode = mode;
    schemeOverride = null;
  } else if (mode === 'host-adaptive') {
    currentThemeMode = 'host-adaptive';
    schemeOverride = null;
  } else if (mode === 'light' || mode === 'dark') {
    currentThemeMode = 'host-adaptive';
    schemeOverride = mode;
  }
  return syncScheme(root);
}

export function applyMcpHostTokens(
  vars: Record<string, string | undefined>,
  theme?: 'light' | 'dark',
  root: HTMLElement = document.documentElement,
): 'light' | 'dark' {
  const map: Record<string, string> = {
    '--color-background-primary': '--sw-bg',
    '--color-background-secondary': '--sw-card',
    '--color-text-primary': '--sw-fg',
    '--color-text-secondary': '--sw-muted-fg',
    '--color-border-primary': '--sw-border',
    '--color-ring-primary': '--sw-ring',
    '--font-sans': '--sw-font-sans',
    '--font-mono': '--sw-font-mono',
  };
  for (const [src, dest] of Object.entries(map)) {
    const val = vars[src];
    if (typeof val === 'string' && val.trim()) {
      root.style.setProperty(dest, val.trim());
    }
  }
  const detected =
    theme ??
    (parseColorLuminance(vars['--color-background-primary'] ?? '') !== null
      ? (parseColorLuminance(vars['--color-background-primary'] ?? '')! < 0.5 ? 'dark' : 'light')
      : 'dark');
  currentThemeMode = 'host-adaptive';
  schemeOverride = detected;
  root.setAttribute('data-theme', 'host-adaptive');
  root.setAttribute('data-scheme', detected);
  return detected;
}

export function observeHostTokens(
  onThemeChange: (scheme: 'light' | 'dark') => void,
  root: HTMLElement = document.documentElement,
): () => void {
  const observer = new MutationObserver(() => {
    if (isSyncingTheme || currentThemeMode !== 'host-adaptive') return;
    observer.disconnect();
    try {
      onThemeChange(syncScheme(root));
    } finally {
      observer.observe(root, { attributes: true, attributeFilter: ['style', 'data-theme'] });
    }
  });
  observer.observe(root, { attributes: true, attributeFilter: ['style', 'data-theme'] });

  const media =
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;
  const onMediaChange = () => {
    if (currentThemeMode === 'host-adaptive' && !schemeOverride) {
      onThemeChange(syncScheme(root));
    }
  };
  media?.addEventListener('change', onMediaChange);

  return () => {
    observer.disconnect();
    media?.removeEventListener('change', onMediaChange);
  };
}
