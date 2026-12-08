/**
 * One shared document-level look for every map on the knowledge site.
 * Edit this file once; every page that imports it follows.
 */
export const sharedLook = {
  theme: 'default',
  defaultTone: 'primary',
  background: '#f4faf9',
  node: {
    radius: 8,
    padding: 12,
    fontSize: 16,
    rootFontSize: 22,
    lineHeight: 1.2,
    maxWidth: 320,
  },
  line: {
    width: 2,
    pattern: 'solid',
    curve: 'bezier',
  },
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
    info: {
      fillColor: '#0369a1',
      textColor: '#ffffff',
      borderColor: '#075985',
      lineColor: '#38bdf8',
    },
  },
};
