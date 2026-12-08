/**
 * 蓝湾 brand palette overrides for jsMind document style.
 * Tone *names* stay the same; only the colours change.
 * resolveJmStyle deep-merges these onto the built-in `default` preset.
 */
export const brandLook = {
  theme: 'default',
  defaultTone: 'primary',
  background: '#f4faf9',
  tones: {
    primary: {
      fillColor: '#0f766e',
      textColor: '#ffffff',
      borderColor: '#115e59',
      lineColor: '#2dd4bf',
    },
    success: {
      fillColor: '#047857',
      textColor: '#ffffff',
      borderColor: '#065f46',
      lineColor: '#34d399',
    },
    warning: {
      fillColor: '#c2410c',
      textColor: '#ffffff',
      borderColor: '#9a3412',
      lineColor: '#fb923c',
    },
    danger: {
      fillColor: '#b91c1c',
      textColor: '#ffffff',
      borderColor: '#991b1b',
      lineColor: '#f87171',
    },
    info: {
      fillColor: '#0369a1',
      textColor: '#ffffff',
      borderColor: '#075985',
      lineColor: '#38bdf8',
    },
    accent: {
      fillColor: '#6d28d9',
      textColor: '#ffffff',
      borderColor: '#5b21b6',
      lineColor: '#a78bfa',
    },
  },
};
