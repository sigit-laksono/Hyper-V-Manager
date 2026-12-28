import { defineTheme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral/built';

// Rack signal: charcoal-and-bone surfaces, orange signal accent, violet/sky/peach state tiles.
export const rackTheme = defineTheme({
  name: 'rack',
  extends: neutralTheme,

  typography: {
    scale: { base: 14, ratio: 1.2 },
    body: {
      family: 'IBM Plex Sans',
      fallbacks: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    },
    heading: {
      weight: 'medium',
      weights: { 1: 'semibold', 2: 'semibold', 3: 'medium', 4: 'medium', 5: 'medium', 6: 'medium' },
    },
    code: {
      family: 'IBM Plex Mono',
      fallbacks: '"SF Mono", ui-monospace, Consolas, monospace',
    },
  },

  motion: { fast: 140, medium: 280, slow: 700, ratio: 0.75 },

  localTokens: {
    '--color-surface-raised': ['#ffffff', '#20231c'],
    '--color-surface-deep': ['#0a0b09', '#070806'],

    // Login brand pane stays ink-dark in both modes; app sidebar uses body tokens.
    '--color-sidebar-bg': ['#0a0b09', '#070806'],
    '--color-sidebar-border': ['#1e211a', '#191b16'],
    '--color-sidebar-text': ['#f2f4ec', '#f2f4ec'],
    '--color-sidebar-muted': ['#989e8e', '#8d9384'],
    '--color-sidebar-hover': ['#ffffff0f', '#ffffff0f'],
    '--color-sidebar-active': ['#f78630', '#f78630'],
    '--color-sidebar-active-ink': ['#0b0f06', '#0b0f06'],

    // Signal tiles on the dashboard and login accent.
    '--color-tile-orange': ['#f78630', '#f78630'],
    '--color-brand-glyph': ['#ffffff', '#ffffff'],
    '--color-tile-lilac': ['#cfbcff', '#b9a4ff'],
    '--color-tile-sky': ['#b9e4ff', '#93d5ff'],
    '--color-tile-peach': ['#ffb28c', '#ff9d78'],
    '--color-tile-ink': ['#0b0e08', '#0b0e08'],
    '--color-tile-ink-muted': ['#0b0e08b8', '#0b0e08b8'],
    '--color-tile-charcoal': ['#171a13', '#1e211a'],
    '--color-tile-charcoal-text': ['#f4f5ef', '#f4f5ef'],
    '--color-hero-accent': ['#c2410c', '#f78630'],
  },

  tokens: {
    '--font-weight-semibold': '600',
    '--font-weight-bold': '700',
    '--font-size-2xs': '0.625rem',
    '--font-size-xs': '0.6875rem',
    '--text-heading-1-size': '1.875rem',
    '--text-heading-1-leading': '1.15',

    // Ink ramp.
    '--color-background-body': ['#f1f2ec', '#080907'],
    '--color-background-surface': ['#ffffff', '#11120f'],
    '--color-background-card': ['#ffffff', '#181a16'],
    '--color-background-popover': ['#ffffff', '#1f221c'],
    '--color-background-muted': ['#eef0e6', '#1d1f1a'],
    '--color-neutral': ['#12150d14', '#f4f5ef12'],
    '--color-text-primary': ['#12150d', '#f4f5ef'],
    '--color-text-secondary': ['#59604f', '#a4aa9a'],
    '--color-text-disabled': ['#909786', '#5f6558'],
    '--color-text-accent': ['#12150d', '#f4f5ef'],
    '--color-icon-primary': ['#12150d', '#f4f5ef'],
    '--color-icon-secondary': ['#59604f', '#a4aa9a'],
    '--color-icon-disabled': ['#909786', '#5f6558'],
    '--color-border': ['#12150d1a', '#f4f5ef14'],
    '--color-border-emphasized': ['#cdd3c2', '#2e3229'],
    '--color-border-control': ['#7a826e', '#6c7364'],
    '--color-skeleton': ['#e4e7dc', '#20231c'],
    '--color-track': ['#e3e6da', '#262a22'],
    '--color-shadow': ['rgba(15, 23, 42, 0.12)', 'rgba(0, 0, 0, 0.35)'],

    // Signal orange drives primary actions, selection, and chart focus.
    '--color-accent': ['#f78630', '#f78630'],
    '--color-accent-muted': ['#ffe4cc', '#3a2414'],
    '--color-on-accent': ['#0b0f06', '#0b0f06'],
    '--color-info': ['#c2410c', '#f78630'],
    '--color-info-muted': ['#ffe4cc', '#f7863024'],
    '--color-on-info': ['#ffffff', '#0b0f06'],
    '--color-text-info': ['#c2410c', '#f78630'],
    '--color-text-blue': ['#c2410c', '#f78630'],
    '--color-icon-info': ['#c2410c', '#f78630'],
    '--color-icon-blue': ['#c2410c', '#f78630'],
    '--color-border-info': ['#e06a12', '#f78630'],
    '--color-border-blue': ['#e06a12', '#f78630'],
    '--color-background-blue': ['#ffe4cc', '#f786301f'],
    '--color-on-info-muted': ['#8a3606', '#ffd3ad'],

    // Status: semantic only.
    '--color-success': ['#15803d', '#4cc38a'],
    '--color-success-muted': ['#dcfce7', '#4cc38a24'],
    '--color-on-success': ['#ffffff', '#07130d'],
    '--color-on-success-muted': ['#14532d', '#8fe0b4'],
    '--color-text-success': ['#166534', '#7fd6a4'],
    '--color-text-green': ['#166534', '#7fd6a4'],
    '--color-icon-success': ['#166534', '#7fd6a4'],
    '--color-icon-green': ['#166534', '#7fd6a4'],
    '--color-border-success': ['#166534', '#4cc38a'],
    '--color-border-green': ['#166534', '#4cc38a'],
    '--color-background-green': ['#dcfce7', '#4cc38a1f'],

    '--color-warning': ['#b45309', '#d9a441'],
    '--color-warning-muted': ['#fef3c7', '#d9a44124'],
    '--color-on-warning': ['#ffffff', '#1a1204'],
    '--color-on-warning-muted': ['#78350f', '#e6c47e'],
    '--color-text-warning': ['#92400e', '#e0b55c'],
    '--color-text-yellow': ['#92400e', '#e0b55c'],
    '--color-icon-warning': ['#92400e', '#e0b55c'],
    '--color-icon-yellow': ['#92400e', '#e0b55c'],
    '--color-border-warning': ['#b45309', '#d9a441'],
    '--color-border-yellow': ['#b45309', '#d9a441'],
    '--color-background-yellow': ['#fef3c7', '#d9a4411f'],

    '--color-error': ['#dc2626', '#e5484d'],
    '--color-error-muted': ['#fee2e2', '#e5484d24'],
    '--color-on-error': ['#ffffff', '#1a0708'],
    '--color-on-error-muted': ['#991b1b', '#ff9da0'],
    '--color-text-error': ['#b91c1c', '#ff8b8f'],
    '--color-text-red': ['#b91c1c', '#ff8b8f'],
    '--color-icon-error': ['#b91c1c', '#ff8b8f'],
    '--color-icon-red': ['#b91c1c', '#ff8b8f'],
    '--color-border-error': ['#dc2626', '#e5484d'],
    '--color-border-red': ['#dc2626', '#e5484d'],
    '--color-background-red': ['#fee2e2', '#e5484d1f'],

    '--color-background-gray': ['#eef1e6', '#20231c'],
    '--color-border-gray': ['#cbd0c2', '#30342b'],
    '--color-text-gray': ['#3f4638', '#c6cbbd'],
    '--color-icon-gray': ['#59604f', '#9aa190'],

    // Shape.
    '--radius-inner': '5px',
    '--radius-element': '10px',
    '--radius-container': '20px',
    '--radius-page': '24px',

    // Focus and motion: one curve, calm durations.
    '--focus-outline-width': '2px',
    '--focus-outline-offset': '2px',
    '--focus-outline-color': ['#c2410c', '#f78630'],
    '--ease-standard': 'cubic-bezier(0.22, 1, 0.36, 1)',
    '--ease-entrance': 'cubic-bezier(0.22, 1, 0.36, 1)',
    '--ease-move': 'cubic-bezier(0.22, 1, 0.36, 1)',
  },

  components: {
    button: {
      base: { borderRadius: 'var(--radius-element)', fontWeight: '500' },
    },
    card: {
      base: { borderRadius: 'var(--radius-container)' },
    },
    badge: {
      base: { borderRadius: '6px', fontWeight: '500' },
    },
    dialog: {
      base: { borderRadius: '20px' },
    },
    drawer: {
      base: { backgroundColor: 'var(--color-background-card)' },
    },
    'progress-bar-track': {
      base: { height: '6px', borderRadius: '9999px' },
    },
    'progress-bar-fill': {
      base: { borderRadius: '9999px' },
    },
    'segmented-control': {
      base: { borderRadius: '12px', padding: '2px' },
    },
    'segmented-control-item': {
      base: { borderRadius: '10px' },
    },
    'text-input': {
      base: { borderRadius: 'var(--radius-element)' },
    },
    selector: {
      base: { borderRadius: 'var(--radius-element)' },
    },
    'side-nav': {
      base: { backgroundColor: 'transparent' },
    },
    'side-nav-item': {
      base: { borderRadius: '12px', height: '42px' },
      selected: {
        backgroundColor: 'var(--color-sidebar-active)',
        boxShadow: 'none',
      },
    },
    'status-dot': {
      base: { borderRadius: '9999px' },
    },
    'table-header-cell': {
      base: {
        fontWeight: '500',
        color: 'var(--color-text-secondary)',
        fontSize: 'var(--font-size-sm)',
      },
    },
  },
});
