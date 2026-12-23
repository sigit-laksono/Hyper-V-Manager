import { defineTheme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral/built';

// Rack telemetry: ink blue-slate surfaces, one cobalt signal, IBM Plex instrumentation.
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
      weights: { 1: 'medium', 2: 'medium', 3: 'medium', 4: 'medium', 5: 'medium', 6: 'medium' },
    },
    code: {
      family: 'IBM Plex Mono',
      fallbacks: '"SF Mono", ui-monospace, Consolas, monospace',
    },
  },

  motion: { fast: 140, medium: 280, slow: 700, ratio: 0.75 },

  localTokens: {
    '--color-surface-raised': ['#ffffff', '#1a1e28'],
    '--color-surface-deep': ['#e9eef5', '#07080d'],
  },

  tokens: {
    // Weight: 400 body, 500 interface emphasis, 600 only for rare moments.
    '--font-weight-semibold': '500',
    '--font-weight-bold': '600',
    '--font-size-2xs': '0.625rem',
    '--font-size-xs': '0.6875rem',
    '--text-heading-1-size': '1.75rem',
    '--text-heading-1-leading': '1.2',

    // Ink ramp.
    '--color-background-body': ['#f5f7fa', '#0b0d14'],
    '--color-background-surface': ['#ffffff', '#0f1219'],
    '--color-background-card': ['#ffffff', '#11141c'],
    '--color-background-popover': ['#ffffff', '#151a24'],
    '--color-background-muted': ['#eef2f7', '#151a23'],
    '--color-neutral': ['#0b1a2a14', '#eef0f514'],
    '--color-text-primary': ['#111827', '#eef0f5'],
    '--color-text-secondary': ['#475569', '#a3a9b8'],
    '--color-text-disabled': ['#94a3b8', '#5b6577'],
    '--color-text-accent': ['#111827', '#eef0f5'],
    '--color-icon-primary': ['#111827', '#eef0f5'],
    '--color-icon-secondary': ['#475569', '#a3a9b8'],
    '--color-icon-disabled': ['#94a3b8', '#5b6577'],
    '--color-border': ['#0b1a2a14', '#eef0f514'],
    '--color-border-emphasized': ['#cbd5e1', '#2b3342'],
    '--color-border-control': ['#7b8798', '#5b6b82'],
    '--color-skeleton': ['#dfe5ee', '#1c2230'],
    '--color-track': ['#e2e8f0', '#202737'],
    '--color-shadow': ['rgba(15, 23, 42, 0.12)', 'rgba(0, 0, 0, 0.35)'],

    // Accent: the ramp's off-white drives primary actions; cobalt is the signal.
    '--color-accent': ['#111827', '#eef0f5'],
    '--color-accent-muted': ['#dbe3ec', '#232a36'],
    '--color-on-accent': ['#ffffff', '#0b0d14'],
    '--color-info': ['#1d5fc4', '#6cb2ff'],
    '--color-info-muted': ['#dbeafe', '#6cb2ff24'],
    '--color-on-info': ['#ffffff', '#06101d'],
    '--color-text-info': ['#1d5fc4', '#7cbcff'],
    '--color-text-blue': ['#1d5fc4', '#7cbcff'],
    '--color-icon-info': ['#1d5fc4', '#7cbcff'],
    '--color-icon-blue': ['#1d5fc4', '#7cbcff'],
    '--color-border-info': ['#1d5fc4', '#6cb2ff'],
    '--color-border-blue': ['#1d5fc4', '#6cb2ff'],
    '--color-background-blue': ['#dbeafe', '#6cb2ff1f'],

    // Status: toned to sit inside the ink ramp.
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

    '--color-background-gray': ['#eef2f7', '#1f2530'],
    '--color-border-gray': ['#cbd5e1', '#2c3444'],
    '--color-text-gray': ['#334155', '#c4cad6'],
    '--color-icon-gray': ['#475569', '#9aa3b4'],

    // Shape.
    '--radius-inner': '4px',
    '--radius-element': '8px',
    '--radius-container': '12px',
    '--radius-page': '16px',

    // Focus and motion: one curve, calm durations.
    '--focus-outline-width': '2px',
    '--focus-outline-offset': '2px',
    '--focus-outline-color': ['#1d5fc4', '#6cb2ff'],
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
      base: { borderRadius: '16px' },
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
      base: { borderRadius: '10px', padding: '2px' },
    },
    'segmented-control-item': {
      base: { borderRadius: '8px' },
    },
    'text-input': {
      base: { borderRadius: 'var(--radius-element)' },
    },
    selector: {
      base: { borderRadius: 'var(--radius-element)' },
    },
    'side-nav': {
      base: { backgroundColor: 'var(--color-surface-deep)' },
    },
    'side-nav-item': {
      base: { borderRadius: '8px', height: '36px' },
      selected: {
        backgroundColor: 'var(--color-surface-raised)',
        boxShadow: 'inset 2px 0 0 var(--color-text-info)',
      },
    },
    'status-dot': {
      base: { borderRadius: '2px' },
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
