import type { TypographyConfig } from '../types';

const DEFAULT_TYPOGRAPHY: TypographyConfig = {
  globalScale: 1,
  sections: { sidebar: 1, library: 1, tags: 1, detail: 1, settings: 1.08 },
};

function clamp(value: unknown, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(1.35, Math.max(0.8, Math.round(n * 100) / 100));
}

/**
 * 把字号比例写到 CSS 变量。所有 px 字号在样式中通过 var(--font-scale) 缩放，
 * 各板块再分别覆盖 --font-scale，做到“全局 + 分板块”两级调节。
 */
export function applyTypography(typography?: Partial<TypographyConfig> | null): void {
  const value = typography || DEFAULT_TYPOGRAPHY;
  const root = document.documentElement;
  root.style.setProperty('--font-global', String(clamp(value.globalScale, 1)));
  const sections = value.sections || DEFAULT_TYPOGRAPHY.sections;
  root.style.setProperty('--font-sidebar', String(clamp(sections.sidebar, 1)));
  root.style.setProperty('--font-library', String(clamp(sections.library, 1)));
  root.style.setProperty('--font-tags', String(clamp(sections.tags, 1)));
  root.style.setProperty('--font-detail', String(clamp(sections.detail, 1)));
  root.style.setProperty('--font-settings', String(clamp(sections.settings, 1.08)));
}

export { DEFAULT_TYPOGRAPHY };
