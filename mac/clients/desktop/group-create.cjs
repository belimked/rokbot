// Group chat creation dialog for the Web client and desktop apps (macOS, Windows, Linux).
// One implementation, two loaders:
//   - desktop: `require('./group-create.cjs')` from preload (group-create-loader.cjs),
//     talking to the Host through the main process (rokbot-local:group-* / open-agent IPC);
//   - Web: packaged as client/desktop/group-create.js and imported by bridge.js
//     (globalThis.RokBotGroupCreate), talking to the Host through gateway.command().
// Pure helpers have no DOM dependency and are exported for unit tests.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  if (root && typeof root === 'object') root.RokBotGroupCreate = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MAX_GROUP_BOTS = 6;
  const MAX_GROUP_NAME_LENGTH = 72;
  const MAX_GROUP_DESC_LENGTH = 280;

  const STYLE_ATTR = 'data-rokbot-group-create-style';
  const BTN_ATTR = 'data-rokbot-group-create';
  const NEW_BOT_SELECTOR = 'button[aria-label="New Bot"], button[aria-label="新建 Bot"], button[aria-label="新建Bot"]';
  const SKIP_CONTAINER_SELECTOR = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], .rokbot-group-create__backdrop';

  const ICON_GROUP = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
    + 'stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/>'
    + '<circle cx="9" cy="7" r="4"/>'
    + '<path d="M22 21v-2a4 4 0 0 0-3-3.87"/>'
    + '<path d="M16 3.13a4 4 0 0 1 0 7.75"/>'
    + '</svg>';

  const ICON_CLOSE = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
    + 'stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<path d="M6 6l12 12M18 6L6 18"/>'
    + '</svg>';

  const ICON_BACK = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
    + 'stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<path d="M15 5l-7 7 7 7"/>'
    + '</svg>';

  const ICON_REFRESH = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
    + 'stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<path d="M21 12a9 9 0 1 1-2.64-6.36"/>'
    + '<polyline points="21 3 21 9 15 9"/>'
    + '</svg>';

  const ICON_SEARCH = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
    + 'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<circle cx="11" cy="11" r="7"/>'
    + '<path d="M20 20l-3.5-3.5"/>'
    + '</svg>';

  const AVATAR_PALETTE = {
    blue: '#1084fe',
    green: '#00c972',
    purple: '#9159fe',
    violet: '#9159fe',
    indigo: '#6366f1',
    pink: '#ff309b',
    rose: '#f43f5e',
    red: '#ff263c',
    orange: '#ff6700',
    amber: '#f59e0b',
    yellow: '#ff9800',
    teal: '#00bca6',
    cyan: '#00bca6',
    slate: '#64748b',
    gray: '#777777',
    grey: '#777777',
    brown: '#936439',
    black: '#141414',
  };
  const FALLBACK_COLORS = ['#1084fe', '#9159fe', '#00c972', '#ff6700', '#ff309b', '#00bca6', '#6366f1', '#ff263c'];

  // Official RokBot avatar shape paths in a 0..100 viewBox (aligned with Android RokBotAvatarShapes).
  const AVATAR_SHAPES = {
    blob: 'M95.81 49.91L95.59 54.41L94.93 58.86L93.84 63.24L92.32 67.48L90.39 71.55L88.08 75.41L85.39 79.03L82.37 82.37L79.03 85.39L75.41 88.08L71.55 90.39L67.48 92.32L63.24 93.84L58.86 94.93L54.41 95.59L49.91 95.81L45.41 95.59L40.96 94.93L36.59 93.84L32.34 92.32L28.27 90.39L24.41 88.08L20.79 85.39L17.45 82.37L14.43 79.03L11.75 75.41L9.43 71.55L7.5 67.48L5.98 63.24L4.89 58.86L4.23 54.41L4.01 49.91L4.23 45.41L4.89 40.96L5.98 36.59L7.5 32.34L9.43 28.27L11.75 24.41L14.43 20.79L17.45 17.45L20.79 14.43L24.41 11.75L28.27 9.43L32.34 7.5L36.59 5.98L40.96 4.89L45.41 4.23L49.91 4.01L54.41 4.23L58.86 4.89L63.24 5.98L67.48 7.5L71.55 9.43L75.41 11.75L79.03 14.43L82.37 17.45L85.39 20.79L88.08 24.41L90.39 28.27L92.32 32.34L93.84 36.59L94.93 40.96L95.59 45.41L95.81 49.91Z',
    cloud: 'M99.81 49.91L99.64 53.17L98.75 57.64L98 60.13L96.84 62.49L94.39 66.32L93.22 67.85L92.32 68.8L87.93 72.53L85.85 73.92L79.83 76.85L76.45 77.88L74.78 79.81L73.64 80.84L70.52 83.54L68.39 85.03L63.23 87.51L61.77 88.1L59.76 88.7L57.7 89.07L53.55 89.47L50.43 89.51L48.88 89.35L46.33 88.86L41.94 87.41L40.75 88.08L38.32 89.05L36.47 89.51L33.3 90.01L30.74 90.11L28.84 89.97L26.97 89.64L24.54 88.97L21.65 87.76L18.93 86.19L16.42 84.29L14.17 82.1L12.2 79.64L10.56 76.96L9.29 74.08L8.74 72.27L8.25 69.78L7.92 66.66L7.88 64.8L8.06 62.91L8.63 60.39L10.21 56.2L10.75 55.07L10.86 54.53L9.8 51.49L9.24 48.85L8.86 42.31L8.92 40.64L9.33 37.89L11.25 31.47L11.93 29.93L12.77 28.47L14.93 25.19L15.9 23.81L17.78 21.73L22.04 18.13L24.35 16.59L29.84 14.07L32.4 13.2L33.99 12.86L39.27 12.2L41.88 12.11L44.97 12.41L50.39 13.57L53.37 12.24L54.93 11.77L58.69 11.1L61.47 10.9L64.22 11.11L66.39 11.57L69.01 12.43L71.5 13.62L72.93 14.46L74.74 15.74L76.82 17.56L77.98 18.74L80.02 21.34L81.42 23.71L82.11 25.21L82.77 26.04L85.68 27.34L88.34 29.05L92.2 32.39L94.37 34.82L96.19 37.51L97.84 41.03L99.39 46.67L99.81 49.91Z',
    square: 'M0.1 32.08L0.32 30.38L0.89 28.47L1.58 26.99L2.1 26.34L7.22 20.72L8.83 19.72L11.88 18.27L62.24 4.54L64.36 4.32L65.37 4.36L67.27 4.75L68.17 5.1L69.84 6.09L70.62 6.74L72.07 8.34L73.37 10.35L98.27 62.47L99.19 64.76L99.48 65.81L99.72 67.75L99.49 69.44L98.64 72.12L97.72 73.48L92.61 79.1L90.98 80.1L87.95 81.55L37.58 95.29L35.46 95.5L34.45 95.46L32.55 95.07L31.66 94.72L29.98 93.73L28.46 92.33L27.08 90.53L25.86 88.32L1.55 37.36L1.03 36.18L0.34 34.01L0.1 32.08Z',
    sparkle: 'M49.4 98.45L47.06 97.31L44.75 95.66L43.61 94.66L41.63 92.61L39.08 89.41L36.61 85.65L34.24 81.37L32.74 78.25L30.62 73.19L27.1 72.48L23.38 71.58L18.25 69.99L13.69 68.15L11 66.79L8.6 65.35L5.95 63.36L4.98 62.47L3.49 60.82L2.58 59.48L1.07 56.5L0.57 55.01L0.35 53.64L0.35 52.3L0.58 50.97L1.02 49.68L2.65 46.29L3.61 44.96L10.17 37.59L12.39 35.66L16.96 32.51L20.62 30.66L24.23 29.31L25.2 23.11L26.27 19.37L27.66 16.24L29.1 13.56L30.58 11.32L37.28 3.81L38.19 3.01L39.16 2.35L42.18 0.66L43.51 0.25L44.9 0.08L46.35 0.16L47.86 0.48L51.18 1.65L52.35 2.24L54.66 3.8L55.8 4.75L58.02 6.98L61.2 11.02L64.32 16.07L66.52 20.34L69.2 26.61L75.41 27.95L78.61 28.83L81.71 29.86L85.78 31.49L90.36 33.89L91.72 34.77L94.13 36.65L95.52 38.02L96.59 39.33L97.35 40.51L98.76 43.32L99.19 44.57L99.43 45.81L99.48 47.04L99.36 48.25L99.12 49.22L97.19 53.45L95.96 55.12L89.73 62.1L87.62 63.98L84.36 66.32L82.69 67.37L79.05 69.18L75.59 70.48L75 74.67L74.46 77.32L73.68 80.05L72.56 82.78L70.47 86.68L69.74 87.81L63.09 95.39L61.3 97.02L58.3 98.81L56.98 99.36L55.6 99.65L54.17 99.69L52.7 99.5L49.4 98.45Z',
    clover: 'M66.21 86.89L63.76 86.45L61.69 85.87L59.51 88.3L57.81 89.85L54.35 92.12L52.27 93.17L50.02 93.96L46.82 94.58L44.3 94.72L41.71 94.56L39.09 94.12L35.61 93.09L33.05 92L30.58 90.66L28.21 89.08L25.99 87.28L23.31 84.59L21.54 82.38L20 80.05L18.72 77.62L17.69 75.12L16.95 72.59L16.49 70.07L16.31 67.58L16.42 65.15L16.66 63.59L16.94 62.81L14.33 61.06L11.66 58.72L9.84 56.76L7.73 53.92L6.39 51.66L4.83 48.48L4.15 46.81L3.16 43.42L2.76 40.86L2.68 37.52L3.13 34.31L4.51 30.07L5.48 27.91L6.29 26.56L7.71 24.71L12.94 18.86L14.68 17.31L16.65 16.01L20.77 13.92L23.04 13.16L25.44 12.69L27.92 12.49L30.47 12.59L34.43 13.05L38.13 13.95L40.31 11.52L41.41 10.46L43.26 9.06L46.15 7.33L48.29 6.36L50.58 5.66L53 5.24L55.53 5.1L58.98 5.37L62.47 6.15L65.93 7.43L68.44 8.69L70.84 10.19L73.83 12.54L76.51 15.23L78.28 17.44L79.82 19.77L81.1 22.2L82.13 24.7L82.88 27.23L83.33 29.75L83.51 32.24L83.4 34.67L83.17 36.23L82.88 37.01L84.79 38.23L86.86 39.89L88.17 41.1L89.98 43.06L91.6 45.17L93.02 47.4L95.35 52.18L96.46 55.56L96.96 58.11L97.17 61.47L96.85 64.73L96.27 67.05L95.32 69.75L94.7 71.21L93.54 73.26L92.11 75.11L86.88 80.96L84.51 82.97L83.17 83.81L79.78 85.59L78.31 86.19L76 86.85L74.39 87.14L71.9 87.33L69.35 87.24L66.21 86.89Z',
    heart: 'M86.86 49.91L76.3 75.62L75.3 77.37L72.65 81.21L71.57 82.32L67.94 85.3L66.61 86.13L65.18 86.77L61.25 88.21L59.73 88.56L57.11 88.76L52.96 88.61L51.42 88.39L49.91 88L47.01 86.8L16.39 71.68L13.83 70.12L10.9 67.9L8.66 65.75L6.25 62.85L4.53 60.18L3.11 57.32L1.39 53.09L0.53 49.91L0.1 46.65L0.15 43.36L0.66 38.76L1.43 35.55L2.71 32.5L5.05 28.51L6.54 26.36L8.29 24.41L12.35 21.08L14.95 19.25L16.63 18.32L18.39 17.56L23.65 15.69L26.58 14.99L29.56 14.66L35.21 14.42L37.93 14.62L40.05 14.96L42.98 12.49L45.3 10.91L47.29 9.87L51 8.35L53.81 7.46L56.13 7.01L59.08 6.75L62.07 6.82L65.62 7.32L70.3 8.57L73.69 9.95L76.38 11.4L79.41 13.48L82.17 15.92L84.61 18.67L86.04 20.66L86.99 22.22L88.58 25.52L89.93 29.52L90.61 33.05L90.76 36.05L90.65 37.85L90.12 40.81L88.92 44.78L86.86 49.91Z',
    flower: 'M3.81 54.61L2.31 51.61L1.44 49.34L0.89 47.05L0.69 44.8L0.82 42.61L1.28 40.53L2.56 37.19L3.53 35.3L4.83 33.61L11.62 26.11L13.4 24.8L16.38 23.01L16.89 20.9L17.29 19.87L18.53 17.11L19.59 15.2L20.24 14.35L26.97 6.82L27.75 6.1L29.49 4.9L33.68 2.83L34.69 2.51L36.84 2.1L39.1 2.02L41.44 2.27L43.83 2.86L47.12 3.98L49.35 5.02L50.44 5.67L52.56 7.22L54.56 9.13L56.39 11.44L57.37 13.07L59.58 11.41L61.81 10.3L64.15 9.65L66.56 9.42L67.77 9.45L70.19 9.77L71.38 10.06L73.73 10.87L75.97 11.98L77.27 12.78L80.08 14.98L82.47 17.64L83.95 19.9L84.54 21L85.49 23.31L86.11 25.69L86.37 28.14L86.21 30.61L85.59 33.06L85.07 34.27L84.27 35.65L86.38 36.41L87.72 37.05L90.13 38.55L92.2 40.27L93.12 41.19L94.72 43.15L96.01 45.21L97.99 49.34L98.7 51.63L98.93 52.77L99.14 55.03L99 57.21L98.54 59.29L97.27 62.63L96.29 64.52L94.99 66.21L88.2 73.71L86.42 75.02L83.44 76.81L82.93 78.92L82.53 79.95L81.29 82.71L80.23 84.62L79.58 85.47L73.57 92.22L72.07 93.72L71.23 94.36L67.12 96.59L66.15 96.99L64.07 97.56L62.98 97.72L60.72 97.8L58.38 97.55L56 96.96L52.7 95.84L50.47 94.8L49.38 94.15L47.26 92.6L45.26 90.69L43.44 88.39L42.45 86.76L40.25 88.41L38.01 89.53L35.67 90.17L33.26 90.4L30.84 90.25L29.63 90.05L27.26 89.4L26.1 88.95L23.85 87.85L21.57 86.37L18.89 84L16.67 81.21L15.29 78.82L14.34 76.52L13.98 75.33L13.54 72.91L13.46 71.68L13.61 69.22L14.23 66.76L14.75 65.55L15.55 64.17L13.44 63.41L12.1 62.77L10.85 62.05L8.62 60.44L6.71 58.63L5.87 57.66L5.1 56.67L3.81 54.61Z',
    teardrop: 'M10.49 57.85L10.64 53.2L11.1 49.66L11.46 47.85L19.37 18.78L20.17 16.2L20.92 14.27L21.95 12.15L23.54 9.64L25 7.95L26.41 6.7L28.34 5.49L30.07 4.76L31.95 4.27L33.98 4.08L36.35 4.15L39.43 4.68L42.35 5.56L44.86 6.54L72.34 18.64L73.96 19.49L76.99 21.37L80.75 24.14L83.28 26.42L86.6 30.16L89.22 33.75L91.62 37.95L93.47 42.34L94.73 46.44L95.66 51L96.03 55.58L95.96 59.77L95.46 64.22L94.43 68.57L93.18 72.41L91.51 76.1L89.49 79.74L87.31 82.88L84.95 85.73L81.64 89L78.34 91.64L74.92 93.88L70.71 96.04L67.47 97.33L62.67 98.71L58.26 99.46L54.68 99.72L50.9 99.67L47.02 99.29L43.13 98.52L39 97.29L35.2 95.75L31.27 93.66L27.83 91.34L24.29 88.46L21.08 85.14L18.46 81.79L15.9 77.82L14.46 74.98L12.71 70.47L11.49 66.21L10.68 61.27L10.49 57.85Z',
    tablet: 'M99.47 49.91L98.78 53.76L97.67 57.47L96.16 61.02L94.29 64.33L92.1 67.39L89.62 70.14L86.91 72.58L84.01 74.69L82.51 75.61L79.42 77.19L77.86 77.86L74.69 78.93L42.39 87.71L40.76 88.05L37.37 88.49L33.89 88.59L30.33 88.34L26.76 87.69L23.21 86.66L19.75 85.23L16.41 83.41L14.81 82.36L11.78 79.97L9.02 77.24L6.56 74.19L4.45 70.87L3.54 69.12L2.03 65.47L1.43 63.58L0.56 59.73L0.14 55.8L0.17 51.86L0.64 47.98L1.54 44.19L2.15 42.35L3.66 38.81L5.53 35.49L7.73 32.44L8.93 31.02L11.53 28.42L14.34 26.15L15.81 25.14L18.85 23.38L21.97 21.97L25.13 20.9L57.43 12.11L59.07 11.77L62.45 11.33L65.93 11.23L69.49 11.49L73.07 12.13L76.61 13.16L80.08 14.59L83.41 16.41L86.56 18.61L89.46 21.18L92.08 24.07L94.36 27.26L96.28 30.71L97.8 34.35L98.88 38.15L99.53 42.05L99.73 45.99L99.47 49.91Z',
    wedge: 'M20.83 80.61L21.15 74.71L24.85 38.54L25.25 35.41L26 31.54L26.84 28.47L27.69 26.12L28.85 23.72L29.77 22.24L31.13 20.54L32.54 19.24L34.07 18.22L36.04 17.37L38.01 16.92L39.76 16.8L42.04 16.95L44.58 17.44L46.9 18.16L49.76 19.33L52.33 20.6L54.97 22.1L87.1 43.07L91.02 45.79L93.59 47.9L95.71 50.05L98.01 53.15L99.05 55.35L99.74 57.91L99.79 60.61L99.58 62.03L98.69 64.75L97.63 66.85L96.2 69L94.42 71.17L92.35 73.33L90.53 75.01L87.99 77.14L82.89 80.85L80.33 82.52L74.77 85.79L68.81 88.85L65.76 90.26L59.64 92.8L53.71 94.85L50.36 95.83L44.97 97.07L41.82 97.58L38.81 97.86L35.97 97.9L33.35 97.7L31 97.24L28.28 96.24L26 94.8L24.92 93.82L23.31 91.7L22.56 90.29L21.64 87.58L21.22 85.8L20.95 83.84L20.83 80.61Z',
    house: 'M10.49 50.91L10.61 48.7L11 46.55L11.69 44.45L12.92 41.66L24.19 21.17L25.41 19.32L30.75 13.31L32.25 12.03L33.07 11.53L35.66 10.2L37.49 9.7L39.51 9.58L41.7 9.83L44.61 10.6L46.95 11.38L71.14 21L73.41 22.14L75.5 23.44L77.43 24.92L79.2 26.57L81.55 29.36L82.91 31.44L83.89 33.23L98.1 62.95L99.05 65.29L99.57 67.41L99.66 68.39L99.53 70.16L98.71 72.99L97.9 74.45L92.68 80.32L91.2 81.43L88.14 82.95L86.03 83.69L40.49 96.12L38.24 96.56L37.17 96.63L35.13 96.49L33.24 95.97L31.49 95.05L30.67 94.45L29.14 92.96L27.75 91.08L27.1 89.99L12.35 59.08L11.46 56.68L10.86 54.33L10.49 50.91Z',
    star: 'M20.98 20.87L20.98 16.41L21.15 15.17L22.58 11.79L23.16 10.82L28.96 4.35L29.86 3.7L32.67 2.3L33.77 2L34.95 1.88L36.17 1.95L37.41 2.2L40.59 3.28L41.76 3.91L42.88 4.74L43.94 5.78L51.92 14.78L52.98 15.81L54.15 16.66L55.39 17.31L56.68 17.75L57.98 17.98L59.53 17.87L60.73 17.39L69.95 12.56L71.16 12.08L72.4 11.84L73.67 11.83L74.93 12.03L76.17 12.42L77.36 12.98L78.48 13.71L79.51 14.56L80.43 15.54L81.21 16.62L81.83 17.77L82.28 18.99L82.52 20.26L82.54 21.55L82.31 22.85L79.5 33.02L79.34 33.98L79.36 34.73L79.63 36.01L80.11 37.26L80.8 38.46L81.67 39.57L82.72 40.56L83.92 41.42L94.17 47.59L95.38 48.44L96.41 49.39L97.24 50.43L97.9 51.53L99.26 54.46L99.57 55.67L99.69 56.86L99.62 58.02L99.36 59.12L98.66 60.97L98.21 62L97.58 62.91L92.54 68.57L91.73 69.35L88.58 71.31L87.42 71.72L82.99 72.49L78.01 72.81L78.84 78.95L78.84 83.41L78.68 84.65L77.24 88.03L76.66 89L70.86 95.47L69.97 96.12L67.15 97.52L66.05 97.82L64.88 97.94L63.66 97.88L62.41 97.62L59.23 96.54L58.06 95.92L56.94 95.08L55.88 94.04L47.91 85.04L46.85 84.01L45.68 83.17L44.43 82.52L43.14 82.07L41.84 81.84L40.29 81.95L39.09 82.43L29.87 87.26L28.66 87.75L27.42 87.99L26.15 88L24.9 87.8L23.66 87.4L22.47 86.84L21.34 86.12L20.31 85.26L19.39 84.28L18.61 83.2L17.99 82.05L17.54 80.83L17.3 79.56L17.28 78.27L17.51 76.98L20.32 66.81L20.48 65.84L20.46 65.09L20.19 63.81L19.71 62.56L19.02 61.37L18.15 60.25L17.1 59.26L15.9 58.41L5.66 52.23L4.44 51.39L3.42 50.43L2.58 49.39L1.06 46.55L0.56 45.36L0.25 44.15L0.14 42.96L0.2 41.8L0.46 40.7L1.61 37.83L2.24 36.92L7.28 31.25L8.1 30.48L11.24 28.52L12.4 28.1L16.83 27.34L21.81 27.01L20.98 20.87Z',
    hex: 'M1.65 43.87L1.93 41.52L2.26 40.39L3.55 37.19L4.17 36.11L21.59 14.29L27.84 7.26L29.73 5.73L32.79 4.11L33.86 3.68L36.19 3.18L38.76 3.19L41.57 3.71L72.81 11.94L75.45 13.07L76.66 13.78L78.92 15.5L79.85 16.42L81.52 18.53L83.08 21.25L96.53 49.46L97.59 52.16L97.92 53.46L98.11 54.72L98.1 57.14L97.56 59.43L96.75 61.53L96.27 62.63L94.9 64.75L78.24 85.53L71.98 92.56L70.1 94.09L67.03 95.71L65.96 96.15L63.63 96.64L61.06 96.63L58.25 96.12L27.01 87.88L25.66 87.36L23.16 86.04L20.91 84.32L19.97 83.4L18.31 81.29L16.75 78.58L3.97 51.78L2.7 49L2.24 47.66L1.71 45.1L1.65 43.87Z',
  };

  // ---- pure helpers (no DOM) ----------------------------------------------------------------

  function isZhLocale(lang) {
    const value = lang ?? (globalThis.document?.documentElement?.lang || globalThis.navigator?.language || '');
    return String(value).toLowerCase().startsWith('zh');
  }

  function t(zh, zhText, enText) {
    return zh ? zhText : enText;
  }

  // The words of the dialog (docs/client-ux-v2.md section 15): people put apprentices in a group;
  // nothing here names a technical concept (the same banned words as apprentice-ux.cjs, unit-tested).
  const STRINGS = {
    zh: {
      title: '把几个学徒拉进一个群',
      intro: '一个群里可以同时叫几个学徒干活，它们都能看到群里的对话。',
      footnote: '进群只是让它们在这个群里说话、接活，不会多给它们任何权限。',
      search: '找人',
      autoName: '选择学徒后自动生成名称',
      selectHeading: '选择成员',
      counter: n => `已选 ${n} 个`,
      limit: n => `一个群最多 ${n} 个`,
      descLabel: '群组说明（可选）',
      descPlaceholder: '这个群主要用来干什么（可不填）',
      loading: '正在加载学徒…',
      none: '没有可加入群组的学徒',
      noMatch: '没有匹配的学徒',
      refresh: '刷新学徒列表',
      loadFailed: detail => `加载学徒列表失败：${detail}`,
    },
    en: {
      title: 'Put a few apprentices in one group',
      intro: 'In a group you can have several apprentices work at once, and they all see the conversation in it.',
      footnote: 'Joining a group only lets them talk and take on work in it. It gives them no extra permissions.',
      search: 'Find someone',
      autoName: 'Named after the apprentices you choose',
      selectHeading: 'Choose members',
      counter: n => `${n} selected`,
      limit: n => `A group can have up to ${n}`,
      descLabel: 'Group description (optional)',
      descPlaceholder: 'What this group is mainly for (optional)',
      loading: 'Loading apprentices…',
      none: 'No apprentices can join a group',
      noMatch: 'No matching apprentices',
      refresh: 'Refresh the apprentices',
      loadFailed: detail => `Could not load the apprentices: ${detail}`,
    },
  };
  const words = zh => (zh ? STRINGS.zh : STRINGS.en);

  // The end of a name that is a title, not a name. The same function as apprentice-ux.cjs plainName
  // (unit-tested to agree); copied because this module loads first and also stands alone.
  const TITLE_TAIL = /(专家|助理|助手|顾问|工程师|经理|主管|总监|设计师|专员|秘书|Expert|Assistant|Manager|Engineer|Specialist|Lead)$/i;
  const titleLike = tail => tail.length > 0 && tail.length <= 16 && (/^[A-Z]{1,5}$/.test(tail) || TITLE_TAIL.test(tail));

  /** The name without a title after it: "老张-PA" and "老张（运营助理）" are "老张"; never an empty name. */
  function plainName(name) {
    const original = String(name ?? '').replace(/\s+/g, ' ').trim();
    let value = original;
    for (let round = 0; round < 2; round++) {
      const bracket = value.match(/^(.+?)\s*[（(]([^（）()]+)[）)]$/);
      if (bracket && titleLike(bracket[2].trim())) { value = bracket[1].trim(); continue; }
      const dash = value.match(/^(.+?)\s*[-–—|｜·・]\s*([^-–—|｜·・]+)$/);
      if (dash && titleLike(dash[2].trim())) { value = dash[1].trim(); continue; }
      break;
    }
    return value || original;
  }

  function normalizeGroupName(raw) {
    if (typeof raw !== 'string') return '';
    const collapsed = raw.trim().replace(/\s+/g, ' ');
    if (collapsed.length <= MAX_GROUP_NAME_LENGTH) return collapsed;
    return collapsed.slice(0, MAX_GROUP_NAME_LENGTH).trim();
  }

  function eligibleBots(agents) {
    const list = Array.isArray(agents)
      ? agents
      : (agents && typeof agents === 'object' && Array.isArray(agents.agents) ? agents.agents : []);
    const out = [];
    const seen = new Set();
    for (const raw of list) {
      if (!raw || typeof raw !== 'object') continue;
      if (raw.isGroup || raw.isHiddenFromSidebar) continue;
      const id = typeof raw.id === 'string' ? raw.id.trim() : '';
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const rawName = typeof raw.name === 'string' ? raw.name.trim() : '';
      out.push({
        id,
        name: rawName || id,
        // What the list and the group's name show: the name without a title after it.
        label: plainName(rawName) || id,
        title: typeof raw.title === 'string' ? raw.title.trim() : '',
        description: typeof raw.description === 'string' ? raw.description.trim() : '',
        avatarDataUrl: typeof raw.avatarDataUrl === 'string' ? raw.avatarDataUrl.trim() : '',
        avatarColor: typeof raw.avatarColor === 'string' ? raw.avatarColor.trim() : '',
        avatarShape: typeof raw.avatarShape === 'string' ? raw.avatarShape.trim() : '',
        isGroup: false,
        isHiddenFromSidebar: false,
      });
    }
    return out;
  }

  function filterBots(bots, query) {
    const list = Array.isArray(bots) ? bots : [];
    const q = typeof query === 'string' ? query.trim().toLowerCase() : '';
    if (!q) return list.slice();
    const tokens = q.split(/\s+/).filter(Boolean);
    return list.filter(bot => {
      if (!bot || typeof bot !== 'object') return false;
      const haystack = `${bot.name ?? ''} ${bot.title ?? ''} ${bot.description ?? ''}`.toLowerCase();
      return tokens.every(tok => haystack.includes(tok));
    });
  }

  function formatList(names, zh) {
    const clean = [];
    for (const item of Array.isArray(names) ? names : []) {
      const text = typeof item === 'string' ? item.trim() : '';
      if (text) clean.push(text);
    }
    const n = clean.length;
    if (n === 0) return '';
    if (n === 1) return clean[0];
    if (n === 2) return zh ? `${clean[0]}和${clean[1]}` : `${clean[0]} and ${clean[1]}`;
    if (zh) return `${clean.slice(0, -1).join('、')}和${clean[n - 1]}`;
    return `${clean.slice(0, -1).join(', ')}, and ${clean[n - 1]}`;
  }

  function autoGroupName(selectedBots, zh) {
    const names = [];
    for (const bot of Array.isArray(selectedBots) ? selectedBots : []) {
      if (typeof bot === 'string') {
        if (bot.trim()) names.push(bot.trim());
      } else if (bot && typeof bot === 'object') {
        const label = (typeof bot.name === 'string' && bot.name.trim())
          ? plainName(bot.name)
          : (typeof bot.id === 'string' ? bot.id.trim() : '');
        if (label) names.push(label);
      }
    }
    return normalizeGroupName(formatList(names, Boolean(zh)));
  }

  function canSubmit(selected, submitting) {
    if (submitting) return false;
    const count = Array.isArray(selected)
      ? selected.length
      : (selected && typeof selected.size === 'number' ? selected.size : 0);
    return count >= 1 && count <= MAX_GROUP_BOTS;
  }

  function createGroupBody(name, memberIds, description = '') {
    const seen = new Set();
    const memberAgentIds = [];
    for (const raw of Array.isArray(memberIds) ? memberIds : []) {
      const id = typeof raw === 'string' ? raw.trim() : '';
      if (!id || seen.has(id)) continue;
      seen.add(id);
      memberAgentIds.push(id);
    }
    return {
      name: normalizeGroupName(name),
      description: typeof description === 'string' ? description.trim().slice(0, MAX_GROUP_DESC_LENGTH) : '',
      memberAgentIds,
    };
  }

  function groupIdFromReply(reply) {
    if (!reply || typeof reply !== 'object') return '';
    const nested = reply.agent && typeof reply.agent === 'object' ? reply.agent.id : undefined;
    const raw = (typeof nested === 'string' && nested.trim()) ? nested : reply.id;
    return typeof raw === 'string' && raw.trim() ? raw.trim() : '';
  }

  function isSafeAvatarUrl(url) {
    if (typeof url !== 'string' || !url) return false;
    return /^(?:data:image\/[a-z0-9.+-]+;base64,|https?:\/\/|blob:|\/)/i.test(url);
  }

  function avatarFillColor(bot) {
    const raw = String(bot?.avatarColor ?? '').trim();
    if (/^#[0-9a-f]{3,8}$/i.test(raw)) return raw;
    const mapped = AVATAR_PALETTE[raw.toLowerCase()];
    if (mapped) return mapped;
    const seed = String(bot?.id || bot?.name || 'B');
    let hash = 0;
    for (let i = 0; i < seed.length; i++) hash = ((hash << 5) - hash + seed.charCodeAt(i)) | 0;
    return FALLBACK_COLORS[Math.abs(hash) % FALLBACK_COLORS.length];
  }

  function avatarInitial(name) {
    const text = String(name ?? '').trim();
    if (!text) return 'B';
    const first = [...text][0] || 'B';
    return first.toUpperCase();
  }

  function avatarShapePath(shape) {
    const key = String(shape ?? '').trim().toLowerCase();
    if (AVATAR_SHAPES[key]) return AVATAR_SHAPES[key];
    if (key === 'circle' || key === 'orb') return AVATAR_SHAPES.blob;
    if (key === 'diamond' || key === 'squircle') return AVATAR_SHAPES.square;
    if (key === 'hexagon') return AVATAR_SHAPES.hex;
    if (key === 'triangle') return AVATAR_SHAPES.wedge;
    return AVATAR_SHAPES.blob;
  }

  function createShapeAvatarSvg(doc, bot) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.setAttribute('width', '40');
    svg.setAttribute('height', '40');
    svg.setAttribute('aria-hidden', 'true');
    const path = doc.createElementNS(ns, 'path');
    path.setAttribute('d', avatarShapePath(bot.avatarShape));
    path.setAttribute('fill', avatarFillColor(bot));
    const eye1 = doc.createElementNS(ns, 'rect');
    eye1.setAttribute('x', '34');
    eye1.setAttribute('y', '39');
    eye1.setAttribute('width', '10');
    eye1.setAttribute('height', '22');
    eye1.setAttribute('rx', '5');
    eye1.setAttribute('fill', '#ffffff');
    eye1.setAttribute('transform', 'rotate(-26 39 50)');
    const eye2 = doc.createElementNS(ns, 'rect');
    eye2.setAttribute('x', '52');
    eye2.setAttribute('y', '37');
    eye2.setAttribute('width', '10');
    eye2.setAttribute('height', '18');
    eye2.setAttribute('rx', '5');
    eye2.setAttribute('fill', '#ffffff');
    eye2.setAttribute('transform', 'rotate(-26 57 46)');
    const beacon = doc.createElementNS(ns, 'circle');
    beacon.setAttribute('cx', '74');
    beacon.setAttribute('cy', '24');
    beacon.setAttribute('r', '4');
    beacon.setAttribute('fill', 'rgba(255,255,255,0.72)');
    svg.append(path, eye1, eye2, beacon);
    return svg;
  }

  // ---- styles -------------------------------------------------------------------------------

  const CSS = `
.rokbot-group-create__backdrop {
  --rgc-bg: var(--sand-bg-elevated, #ffffff);
  --rgc-chrome: var(--rokbot-chrome, #f7f7f7);
  --rgc-glass: var(--rokbot-glass, #ffffff);
  --rgc-glass-stroke: var(--rokbot-glass-stroke, rgba(20, 20, 20, 0.086));
  --rgc-surface: var(--sand-bg-secondary, rgba(24, 24, 27, 0.04));
  --rgc-fill-3: var(--rokbot-fill-3, #f2f2f7);
  --rgc-hover: var(--sand-bg-hover, rgba(24, 24, 27, 0.06));
  --rgc-selected: rgba(24, 24, 27, 0.08);
  --rgc-border: var(--sand-border-secondary-translucent, rgba(24, 24, 27, 0.12));
  --rgc-border-strong: rgba(24, 24, 27, 0.24);
  --rgc-text: var(--sand-text-primary, var(--rokbot-label, #18181b));
  --rgc-text-muted: var(--sand-text-secondary, var(--rokbot-label-2, #71717a));
  --rgc-label-3: var(--rokbot-label-3, rgba(60, 60, 67, 0.3));
  --rgc-primary-bg: #18181b;
  --rgc-primary-fg: #ffffff;
  --rgc-primary-hover: #27272a;
  --rgc-danger-bg: rgba(220, 38, 38, 0.08);
  --rgc-danger-border: rgba(220, 38, 38, 0.28);
  --rgc-danger-text: #dc2626;
  --rgc-shadow: 0 20px 48px rgba(0, 0, 0, 0.18), 0 4px 12px rgba(0, 0, 0, 0.08);

  position: fixed;
  inset: 0;
  z-index: 2147483050;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  box-sizing: border-box;
  background: rgba(0, 0, 0, 0.42);
  backdrop-filter: blur(2px);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  font-size: 13px;
  line-height: 1.45;
  color: var(--rgc-text);
}

@media (prefers-color-scheme: dark) {
  .rokbot-group-create__backdrop {
    --rgc-bg: var(--sand-bg-elevated, #1c1c1f);
    --rgc-chrome: var(--rokbot-chrome, #1e1e1e);
    --rgc-glass: var(--rokbot-glass, #2c2c2e);
    --rgc-glass-stroke: var(--rokbot-glass-stroke, rgba(252, 252, 252, 0.15));
    --rgc-surface: var(--sand-bg-secondary, rgba(255, 255, 255, 0.06));
    --rgc-fill-3: var(--rokbot-fill-3, #2c2c32);
    --rgc-hover: var(--sand-bg-hover, rgba(255, 255, 255, 0.08));
    --rgc-selected: rgba(255, 255, 255, 0.11);
    --rgc-border: var(--sand-border-secondary-translucent, rgba(255, 255, 255, 0.12));
    --rgc-border-strong: rgba(255, 255, 255, 0.26);
    --rgc-text: var(--sand-text-primary, var(--rokbot-label, #f4f4f5));
    --rgc-text-muted: var(--sand-text-secondary, var(--rokbot-label-2, #a1a1aa));
    --rgc-label-3: var(--rokbot-label-3, rgba(235, 235, 245, 0.3));
    --rgc-primary-bg: #f4f4f5;
    --rgc-primary-fg: #18181b;
    --rgc-primary-hover: #e4e4e7;
    --rgc-danger-bg: rgba(248, 113, 113, 0.14);
    --rgc-danger-border: rgba(248, 113, 113, 0.34);
    --rgc-danger-text: #fca5a5;
    --rgc-shadow: 0 24px 56px rgba(0, 0, 0, 0.56), 0 4px 16px rgba(0, 0, 0, 0.32);
  }
}

html.light .rokbot-group-create__backdrop,
html[data-theme="light"] .rokbot-group-create__backdrop,
html[data-theme*="light"] .rokbot-group-create__backdrop {
  --rgc-bg: var(--sand-bg-elevated, #ffffff);
  --rgc-chrome: var(--rokbot-chrome, #f7f7f7);
  --rgc-glass: var(--rokbot-glass, #ffffff);
  --rgc-glass-stroke: var(--rokbot-glass-stroke, rgba(20, 20, 20, 0.086));
  --rgc-surface: var(--sand-bg-secondary, rgba(24, 24, 27, 0.04));
  --rgc-fill-3: var(--rokbot-fill-3, #f2f2f7);
  --rgc-hover: var(--sand-bg-hover, rgba(24, 24, 27, 0.06));
  --rgc-selected: rgba(24, 24, 27, 0.08);
  --rgc-border: var(--sand-border-secondary-translucent, rgba(24, 24, 27, 0.12));
  --rgc-border-strong: rgba(24, 24, 27, 0.24);
  --rgc-text: var(--sand-text-primary, var(--rokbot-label, #18181b));
  --rgc-text-muted: var(--sand-text-secondary, var(--rokbot-label-2, #71717a));
  --rgc-label-3: var(--rokbot-label-3, rgba(60, 60, 67, 0.3));
  --rgc-primary-bg: #18181b;
  --rgc-primary-fg: #ffffff;
  --rgc-primary-hover: #27272a;
  --rgc-danger-bg: rgba(220, 38, 38, 0.08);
  --rgc-danger-border: rgba(220, 38, 38, 0.28);
  --rgc-danger-text: #dc2626;
  --rgc-shadow: 0 20px 48px rgba(0, 0, 0, 0.18), 0 4px 12px rgba(0, 0, 0, 0.08);
}

html.dark .rokbot-group-create__backdrop,
html[data-theme="dark"] .rokbot-group-create__backdrop,
html[data-theme*="dark"] .rokbot-group-create__backdrop,
.cursor-dark .rokbot-group-create__backdrop,
[data-theme="dark"] .rokbot-group-create__backdrop {
  --rgc-bg: var(--sand-bg-elevated, #1c1c1f);
  --rgc-chrome: var(--rokbot-chrome, #1e1e1e);
  --rgc-glass: var(--rokbot-glass, #2c2c2e);
  --rgc-glass-stroke: var(--rokbot-glass-stroke, rgba(252, 252, 252, 0.15));
  --rgc-surface: var(--sand-bg-secondary, rgba(255, 255, 255, 0.06));
  --rgc-fill-3: var(--rokbot-fill-3, #2c2c32);
  --rgc-hover: var(--sand-bg-hover, rgba(255, 255, 255, 0.08));
  --rgc-selected: rgba(255, 255, 255, 0.11);
  --rgc-border: var(--sand-border-secondary-translucent, rgba(255, 255, 255, 0.12));
  --rgc-border-strong: rgba(255, 255, 255, 0.26);
  --rgc-text: var(--sand-text-primary, var(--rokbot-label, #f4f4f5));
  --rgc-text-muted: var(--sand-text-secondary, var(--rokbot-label-2, #a1a1aa));
  --rgc-label-3: var(--rokbot-label-3, rgba(235, 235, 245, 0.3));
  --rgc-primary-bg: #f4f4f5;
  --rgc-primary-fg: #18181b;
  --rgc-primary-hover: #e4e4e7;
  --rgc-danger-bg: rgba(248, 113, 113, 0.14);
  --rgc-danger-border: rgba(248, 113, 113, 0.34);
  --rgc-danger-text: #fca5a5;
  --rgc-shadow: 0 24px 56px rgba(0, 0, 0, 0.56), 0 4px 16px rgba(0, 0, 0, 0.32);
}

.rokbot-group-create__dialog {
  width: min(440px, calc(100vw - 32px));
  max-height: 80vh;
  display: flex;
  flex-direction: column;
  border-radius: 12px;
  border: 1px solid var(--rgc-border);
  background: var(--rgc-bg);
  color: var(--rgc-text);
  box-shadow: var(--rgc-shadow);
  overflow: hidden;
  box-sizing: border-box;
}

.rokbot-group-create__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px 12px;
  border-bottom: 1px solid var(--rgc-border);
  flex: none;
}

.rokbot-group-create__title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  line-height: 1.3;
  color: var(--rgc-text);
}

.rokbot-group-create__close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--rgc-text-muted);
  cursor: pointer;
}
.rokbot-group-create__close:hover:not(:disabled) {
  background: var(--rgc-hover);
  color: var(--rgc-text);
}
.rokbot-group-create__close:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

/* Mobile-only header buttons & wrappers stay inert/hidden on desktop >= 600px. */
.rokbot-group-create__back,
.rokbot-group-create__refresh,
.rokbot-group-create__section-label,
.rokbot-group-create__field--desc,
.rokbot-group-create__mobile-only,
.rokbot-group-create__avatar-shape {
  display: none;
}
.rokbot-group-create__info-card {
  display: contents;
}

.rokbot-group-create__body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px 16px;
  min-height: 0;
  flex: 1 1 auto;
  overflow: hidden;
}

.rokbot-group-create__field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  flex: none;
}

.rokbot-group-create__label {
  font-size: 12px;
  font-weight: 500;
  color: var(--rgc-text-muted);
}

.rokbot-group-create__input,
.rokbot-group-create__textarea {
  width: 100%;
  height: 34px;
  padding: 0 10px;
  box-sizing: border-box;
  border-radius: 8px;
  border: 1px solid var(--rgc-border);
  background: var(--rgc-surface);
  color: var(--rgc-text);
  font-family: inherit;
  font-size: 13px;
  outline: none;
  transition: border-color 140ms ease;
}
.rokbot-group-create__textarea {
  height: auto;
  min-height: 76px;
  padding: 10px 12px;
  resize: none;
  line-height: 1.45;
}
.rokbot-group-create__input:focus,
.rokbot-group-create__textarea:focus {
  border-color: var(--rgc-border-strong);
}
.rokbot-group-create__input::placeholder,
.rokbot-group-create__textarea::placeholder {
  color: var(--rgc-text-muted);
  opacity: 0.85;
}

.rokbot-group-create__search-wrap {
  position: relative;
  display: flex;
  align-items: center;
  flex: none;
}

.rokbot-group-create__search-icon {
  position: absolute;
  left: 10px;
  display: inline-flex;
  align-items: center;
  color: var(--rgc-text-muted);
  pointer-events: none;
}

.rokbot-group-create__search {
  padding-left: 30px;
}

.rokbot-group-create__meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 18px;
  flex: none;
  font-size: 12px;
  color: var(--rgc-text-muted);
}

.rokbot-group-create__counter {
  font-weight: 500;
}

.rokbot-group-create__hint {
  color: var(--rgc-text-muted);
}

.rokbot-group-create__note {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
  color: var(--rgc-text-muted);
}

.rokbot-group-create__note--foot {
  font-size: 12px;
}

.rokbot-group-create__error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 11px;
  border-radius: 8px;
  border: 1px solid var(--rgc-danger-border);
  background: var(--rgc-danger-bg);
  color: var(--rgc-danger-text);
  font-size: 12.5px;
  flex: none;
}

.rokbot-group-create__error[hidden] {
  display: none;
}

.rokbot-group-create__error-text {
  flex: 1 1 auto;
  min-width: 0;
  word-break: break-word;
}

.rokbot-group-create__retry {
  flex: none;
  padding: 4px 10px;
  border-radius: 6px;
  border: 1px solid var(--rgc-danger-border);
  background: transparent;
  color: inherit;
  font-family: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}
.rokbot-group-create__retry:hover:not(:disabled) {
  background: var(--rgc-hover);
}

.rokbot-group-create__list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-height: 120px;
  max-height: 300px;
  overflow-y: auto;
  padding: 4px;
  border-radius: 9px;
  border: 1px solid var(--rgc-border);
  background: var(--rgc-surface);
  flex: 1 1 auto;
}

.rokbot-group-create__state {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 112px;
  padding: 16px;
  text-align: center;
  font-size: 13px;
  color: var(--rgc-text-muted);
}

.rokbot-group-create__row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 9px;
  border-radius: 7px;
  cursor: pointer;
  user-select: none;
  transition: background-color 120ms ease, opacity 120ms ease;
}
.rokbot-group-create__row:hover:not(.rokbot-group-create__row--disabled) {
  background: var(--rgc-hover);
}
.rokbot-group-create__row--selected {
  background: var(--rgc-selected);
}
.rokbot-group-create__row--disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.rokbot-group-create__checkbox {
  position: relative;
  flex: none;
  width: 18px;
  height: 18px;
  margin: 0;
  appearance: none;
  -webkit-appearance: none;
  border-radius: 6px;
  border: 1.5px solid var(--sand-border-secondary-translucent, var(--rgc-border-strong));
  background: var(--sand-bg-elevated, transparent);
  cursor: inherit;
  transition: background-color 140ms ease, border-color 140ms ease;
}
.rokbot-group-create__checkbox:checked {
  border-color: var(--rgc-primary-bg);
  background: var(--rgc-primary-bg);
}
.rokbot-group-create__checkbox:checked::after {
  content: "";
  position: absolute;
  left: 5px;
  top: 1.5px;
  width: 4.5px;
  height: 8.5px;
  border: solid var(--rgc-primary-fg);
  border-width: 0 1.8px 1.8px 0;
  transform: rotate(42deg);
}
.rokbot-group-create__checkbox:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: 2px;
}

.rokbot-group-create__avatar {
  flex: none;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  overflow: hidden;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  font-weight: 600;
  color: #ffffff;
}

.rokbot-group-create__avatar-initial {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  border-radius: 50%;
}

.rokbot-group-create__avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.rokbot-group-create__info {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.rokbot-group-create__name {
  font-size: 13px;
  font-weight: 500;
  color: var(--rgc-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rokbot-group-create__subtitle {
  font-size: 11.5px;
  color: var(--rgc-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rokbot-group-create__footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  padding: 12px 16px;
  border-top: 1px solid var(--rgc-border);
  flex: none;
}

.rokbot-group-create__btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 32px;
  padding: 0 14px;
  border-radius: 8px;
  border: 1px solid var(--rgc-border);
  background: transparent;
  color: var(--rgc-text);
  font-family: inherit;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 120ms ease, opacity 120ms ease;
}
.rokbot-group-create__btn:hover:not(:disabled) {
  background: var(--rgc-hover);
}
.rokbot-group-create__btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.rokbot-group-create__btn--primary {
  border-color: transparent;
  background: var(--rgc-primary-bg);
  color: var(--rgc-primary-fg);
}
.rokbot-group-create__btn--primary:hover:not(:disabled) {
  background: var(--rgc-primary-hover);
}

/* ---- Mobile full-screen InsetGroup layout (rokbot-android-create-group.png) ------------------ */
@media (max-width: 599px) {
  .rokbot-group-create__backdrop {
    padding: 0;
    align-items: stretch;
    justify-content: stretch;
    background: var(--rgc-chrome);
    backdrop-filter: none;
  }
  .rokbot-group-create__dialog {
    width: 100vw;
    max-width: 100vw;
    height: 100dvh;
    max-height: 100dvh;
    border: 0;
    border-radius: 0;
    background: var(--rgc-chrome);
    box-shadow: none;
  }
  .rokbot-group-create__header {
    justify-content: flex-start;
    min-height: 56px;
    padding: calc(8px + env(safe-area-inset-top, 0px)) 16px 8px;
    border-bottom: 0;
    background: var(--rgc-chrome);
  }
  .rokbot-group-create__back,
  .rokbot-group-create__refresh {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    width: 44px;
    height: 44px;
    padding: 0;
    border: 0;
    border-radius: 22px;
    background: var(--rgc-glass);
    box-shadow: var(--rokbot-glass-shadow, 0 2px 10px rgba(0, 0, 0, 0.08), 0 0 0 0.5px var(--rgc-glass-stroke));
    color: var(--rgc-text);
    cursor: pointer;
  }
  .rokbot-group-create__back:disabled,
  .rokbot-group-create__refresh:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .rokbot-group-create__refresh {
    margin-left: auto;
  }
  .rokbot-group-create__title {
    font-size: 18px;
    font-weight: 700;
    line-height: 24px;
  }
  .rokbot-group-create__close,
  .rokbot-group-create__desktop-only,
  .rokbot-group-create__avatar-initial {
    display: none;
  }
  .rokbot-group-create__mobile-only {
    display: inline;
  }
  .rokbot-group-create__section-label {
    display: block;
    font-size: 13px;
    font-weight: 500;
    color: var(--rgc-text-muted);
    padding: 0 4px;
  }
  .rokbot-group-create__body {
    padding: 6px 16px 16px;
    gap: 14px;
    overflow-y: auto;
    overscroll-behavior: contain;
    -webkit-overflow-scrolling: touch;
  }
  .rokbot-group-create__info-card {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 16px;
    border-radius: 20px;
    border: 0.5px solid var(--rgc-glass-stroke);
    background: var(--rgc-glass);
    flex: none;
  }
  .rokbot-group-create__field--desc {
    display: flex;
  }
  .rokbot-group-create__label {
    font-size: 13px;
    font-weight: 500;
    color: var(--rgc-text-muted);
  }
  .rokbot-group-create__input {
    height: 46px;
    padding: 0 14px;
    border-radius: 14px;
    border: 1.5px solid transparent;
    background: var(--rgc-fill-3);
    font-size: 16px;
  }
  .rokbot-group-create__textarea {
    min-height: 82px;
    padding: 12px 14px;
    border-radius: 14px;
    border: 1.5px solid transparent;
    background: var(--rgc-fill-3);
    font-size: 16px;
  }
  .rokbot-group-create__input:focus,
  .rokbot-group-create__textarea:focus {
    border-color: var(--rgc-text);
  }
  .rokbot-group-create__meta {
    margin-top: 2px;
    min-height: 26px;
    padding: 0 4px;
  }
  .rokbot-group-create__meta .rokbot-group-create__section-label {
    padding: 0;
  }
  .rokbot-group-create__counter {
    margin-left: auto;
    padding: 4px 12px;
    border-radius: 9999px;
    background: var(--rgc-fill-3);
    color: var(--rgc-text-muted);
    font-size: 12.5px;
    font-weight: 500;
  }
  .rokbot-group-create__hint:empty {
    display: none;
  }
  .rokbot-group-create__search {
    height: 40px;
    padding-left: 34px;
    border-radius: 12px;
    border: 0.5px solid var(--rgc-glass-stroke);
    background: var(--rgc-glass);
    font-size: 15px;
  }
  .rokbot-group-create__search-icon {
    left: 12px;
  }
  .rokbot-group-create__list {
    flex: 0 0 auto;
    max-height: none;
    min-height: 0;
    padding: 0;
    gap: 0;
    border-radius: 20px;
    border: 0.5px solid var(--rgc-glass-stroke);
    background: var(--rgc-glass);
    overflow: hidden;
  }
  .rokbot-group-create__row {
    position: relative;
    padding: 13px 16px;
    gap: 14px;
    border-radius: 0;
  }
  .rokbot-group-create__row + .rokbot-group-create__row::before {
    content: "";
    position: absolute;
    top: 0;
    left: 70px;
    right: 16px;
    height: 0.5px;
    background: var(--rgc-glass-stroke);
  }
  .rokbot-group-create__row--selected {
    background: transparent;
  }
  .rokbot-group-create__avatar {
    order: 1;
    width: 40px;
    height: 40px;
    border-radius: 0;
    overflow: visible;
  }
  .rokbot-group-create__avatar img {
    border-radius: 50%;
  }
  .rokbot-group-create__avatar-shape {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 40px;
    height: 40px;
  }
  .rokbot-group-create__avatar-shape svg {
    width: 40px;
    height: 40px;
    display: block;
  }
  .rokbot-group-create__info {
    order: 2;
    gap: 2px;
  }
  .rokbot-group-create__name {
    font-size: 16px;
    font-weight: 600;
    line-height: 22px;
  }
  .rokbot-group-create__subtitle {
    font-size: 13px;
    line-height: 18px;
  }
  .rokbot-group-create__checkbox {
    order: 3;
    position: relative;
    width: 24px;
    height: 24px;
    border-radius: 50%;
    appearance: none;
    -webkit-appearance: none;
    border: 1.5px solid var(--rgc-label-3);
    background: transparent;
    transition: background-color 140ms ease, border-color 140ms ease;
  }
  .rokbot-group-create__checkbox:checked {
    border-color: var(--rgc-primary-bg);
    background: var(--rgc-primary-bg);
  }
  .rokbot-group-create__checkbox:checked::after {
    content: "";
    position: absolute;
    left: 7.5px;
    top: 3.5px;
    width: 5.5px;
    height: 10.5px;
    border: solid var(--rgc-primary-fg);
    border-width: 0 2px 2px 0;
    transform: rotate(42deg);
  }
  .rokbot-group-create__footer {
    padding: 12px 16px calc(16px + env(safe-area-inset-bottom, 0px));
    border-top: 0;
    background: var(--rgc-chrome);
  }
  .rokbot-group-create__cancel {
    display: none;
  }
  .rokbot-group-create__btn--primary {
    width: 100%;
    height: 50px;
    border-radius: 9999px;
    font-size: 16px;
    font-weight: 600;
  }
}

html.rokbot-phone .rokbot-group-create__backdrop {
  padding: 0;
  align-items: stretch;
  justify-content: stretch;
  background: var(--rgc-chrome);
  backdrop-filter: none;
}
html.rokbot-phone .rokbot-group-create__dialog {
  width: 100vw;
  max-width: 100vw;
  height: 100dvh;
  max-height: 100dvh;
  border: 0;
  border-radius: 0;
  background: var(--rgc-chrome);
  box-shadow: none;
}
html.rokbot-phone .rokbot-group-create__header {
  justify-content: flex-start;
  min-height: 56px;
  padding: calc(8px + env(safe-area-inset-top, 0px)) 16px 8px;
  border-bottom: 0;
  background: var(--rgc-chrome);
}
html.rokbot-phone .rokbot-group-create__back,
html.rokbot-phone .rokbot-group-create__refresh {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 44px;
  height: 44px;
  padding: 0;
  border: 0;
  border-radius: 22px;
  background: var(--rgc-glass);
  box-shadow: var(--rokbot-glass-shadow, 0 2px 10px rgba(0, 0, 0, 0.08), 0 0 0 0.5px var(--rgc-glass-stroke));
  color: var(--rgc-text);
  cursor: pointer;
}
html.rokbot-phone .rokbot-group-create__back:disabled,
html.rokbot-phone .rokbot-group-create__refresh:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
html.rokbot-phone .rokbot-group-create__refresh {
  margin-left: auto;
}
html.rokbot-phone .rokbot-group-create__title {
  font-size: 18px;
  font-weight: 700;
  line-height: 24px;
}
html.rokbot-phone .rokbot-group-create__close,
html.rokbot-phone .rokbot-group-create__desktop-only,
html.rokbot-phone .rokbot-group-create__avatar-initial {
  display: none;
}
html.rokbot-phone .rokbot-group-create__mobile-only {
  display: inline;
}
html.rokbot-phone .rokbot-group-create__section-label {
  display: block;
  font-size: 13px;
  font-weight: 500;
  color: var(--rgc-text-muted);
  padding: 0 4px;
}
html.rokbot-phone .rokbot-group-create__body {
  padding: 6px 16px 16px;
  gap: 14px;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
}
html.rokbot-phone .rokbot-group-create__info-card {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 16px;
  border-radius: 20px;
  border: 0.5px solid var(--rgc-glass-stroke);
  background: var(--rgc-glass);
  flex: none;
}
html.rokbot-phone .rokbot-group-create__field--desc {
  display: flex;
}
html.rokbot-phone .rokbot-group-create__label {
  font-size: 13px;
  font-weight: 500;
  color: var(--rgc-text-muted);
}
html.rokbot-phone .rokbot-group-create__input {
  height: 46px;
  padding: 0 14px;
  border-radius: 14px;
  border: 1.5px solid transparent;
  background: var(--rgc-fill-3);
  font-size: 16px;
}
html.rokbot-phone .rokbot-group-create__textarea {
  min-height: 82px;
  padding: 12px 14px;
  border-radius: 14px;
  border: 1.5px solid transparent;
  background: var(--rgc-fill-3);
  font-size: 16px;
}
html.rokbot-phone .rokbot-group-create__input:focus,
html.rokbot-phone .rokbot-group-create__textarea:focus {
  border-color: var(--rgc-text);
}
html.rokbot-phone .rokbot-group-create__meta {
  margin-top: 2px;
  min-height: 26px;
  padding: 0 4px;
}
html.rokbot-phone .rokbot-group-create__meta .rokbot-group-create__section-label {
  padding: 0;
}
html.rokbot-phone .rokbot-group-create__counter {
  margin-left: auto;
  padding: 4px 12px;
  border-radius: 9999px;
  background: var(--rgc-fill-3);
  color: var(--rgc-text-muted);
  font-size: 12.5px;
  font-weight: 500;
}
html.rokbot-phone .rokbot-group-create__hint:empty {
  display: none;
}
html.rokbot-phone .rokbot-group-create__search {
  height: 40px;
  padding-left: 34px;
  border-radius: 12px;
  border: 0.5px solid var(--rgc-glass-stroke);
  background: var(--rgc-glass);
  font-size: 15px;
}
html.rokbot-phone .rokbot-group-create__search-icon {
  left: 12px;
}
html.rokbot-phone .rokbot-group-create__list {
  flex: 0 0 auto;
  max-height: none;
  min-height: 0;
  padding: 0;
  gap: 0;
  border-radius: 20px;
  border: 0.5px solid var(--rgc-glass-stroke);
  background: var(--rgc-glass);
  overflow: hidden;
}
html.rokbot-phone .rokbot-group-create__row {
  position: relative;
  padding: 13px 16px;
  gap: 14px;
  border-radius: 0;
}
html.rokbot-phone .rokbot-group-create__row + .rokbot-group-create__row::before {
  content: "";
  position: absolute;
  top: 0;
  left: 70px;
  right: 16px;
  height: 0.5px;
  background: var(--rgc-glass-stroke);
}
html.rokbot-phone .rokbot-group-create__row--selected {
  background: transparent;
}
html.rokbot-phone .rokbot-group-create__avatar {
  order: 1;
  width: 40px;
  height: 40px;
  border-radius: 0;
  overflow: visible;
}
html.rokbot-phone .rokbot-group-create__avatar img {
  border-radius: 50%;
}
html.rokbot-phone .rokbot-group-create__avatar-shape {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
}
html.rokbot-phone .rokbot-group-create__avatar-shape svg {
  width: 40px;
  height: 40px;
  display: block;
}
html.rokbot-phone .rokbot-group-create__info {
  order: 2;
  gap: 2px;
}
html.rokbot-phone .rokbot-group-create__name {
  font-size: 16px;
  font-weight: 600;
  line-height: 22px;
}
html.rokbot-phone .rokbot-group-create__subtitle {
  font-size: 13px;
  line-height: 18px;
}
html.rokbot-phone .rokbot-group-create__checkbox {
  order: 3;
  position: relative;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  appearance: none;
  -webkit-appearance: none;
  border: 1.5px solid var(--rgc-label-3);
  background: transparent;
  transition: background-color 140ms ease, border-color 140ms ease;
}
html.rokbot-phone .rokbot-group-create__checkbox:checked {
  border-color: var(--rgc-primary-bg);
  background: var(--rgc-primary-bg);
}
html.rokbot-phone .rokbot-group-create__checkbox:checked::after {
  content: "";
  position: absolute;
  left: 7.5px;
  top: 3.5px;
  width: 5.5px;
  height: 10.5px;
  border: solid var(--rgc-primary-fg);
  border-width: 0 2px 2px 0;
  transform: rotate(42deg);
}
html.rokbot-phone .rokbot-group-create__footer {
  padding: 12px 16px calc(16px + env(safe-area-inset-bottom, 0px));
  border-top: 0;
  background: var(--rgc-chrome);
}
html.rokbot-phone .rokbot-group-create__cancel {
  display: none;
}
html.rokbot-phone .rokbot-group-create__btn--primary {
  width: 100%;
  height: 50px;
  border-radius: 9999px;
  font-size: 16px;
  font-weight: 600;
}
`;

  function ensureStyle(doc) {
    if (!doc || typeof doc.createElement !== 'function') return;
    if (doc.querySelector?.(`style[${STYLE_ATTR}]`)) return;
    const style = doc.createElement('style');
    style.setAttribute(STYLE_ATTR, '1');
    style.textContent = CSS;
    (doc.head || doc.documentElement)?.appendChild?.(style);
  }

  // ---- DOM installer ------------------------------------------------------------------------

  function installGroupCreate({
    document: doc = globalThis.document,
    window: win = globalThis.window,
    locale = '',
    listAgents,
    createGroup,
    openAgent,
  } = {}) {
    if (!doc || typeof listAgents !== 'function' || typeof createGroup !== 'function') {
      return { open() {}, close() {}, destroy() {} };
    }

    const zhNow = () => isZhLocale(doc.documentElement?.lang || locale);
    let destroyed = false;
    let backdrop = null;
    let sessionToken = 0;

    // Dialog state
    let bots = [];
    let selectedIds = [];
    let searchQuery = '';
    let groupNameInput = '';
    let groupDescInput = '';
    let loading = false;
    let submitting = false;
    let loadError = '';
    let submitError = '';

    // Active dialog element refs
    let els = null;

    function selectedBotsList() {
      const byId = new Map(bots.map(b => [b.id, b]));
      const out = [];
      for (const id of selectedIds) {
        const b = byId.get(id);
        if (b) out.push(b);
      }
      return out;
    }

    function onKeyDown(ev) {
      if (ev.key !== 'Escape' || !backdrop || submitting) return;
      ev.preventDefault();
      ev.stopPropagation();
      close();
    }

    function updateControls() {
      if (!els) return;
      const zh = zhNow();
      const selectedBots = selectedBotsList();
      const autoName = autoGroupName(selectedBots, zh);
      const W = words(zh);
      els.nameInput.placeholder = autoName || W.autoName;
      els.nameInput.disabled = submitting;
      els.descInput.disabled = submitting;
      els.searchInput.disabled = submitting;

      const count = selectedBots.length;
      els.counterDesktop.textContent = W.counter(count);
      els.counterMobile.textContent = W.counter(count);
      els.hint.textContent = count >= MAX_GROUP_BOTS
        ? W.limit(MAX_GROUP_BOTS)
        : '';

      const errMsg = submitError || loadError;
      if (errMsg) {
        els.errorBox.hidden = false;
        els.errorText.textContent = errMsg;
        els.retryBtn.hidden = !loadError;
        els.retryBtn.disabled = loading || submitting;
      } else {
        els.errorBox.hidden = true;
        els.errorText.textContent = '';
      }

      els.cancelBtn.disabled = submitting;
      els.closeBtn.disabled = submitting;
      els.backBtn.disabled = submitting;
      els.refreshBtn.disabled = loading || submitting;
      els.submitBtn.disabled = !canSubmit(selectedBots, submitting);
      if (submitting) {
        els.submitDesktop.textContent = t(zh, '正在创建…', 'Creating…');
        els.submitMobile.textContent = t(zh, '正在创建…', 'Creating…');
      } else {
        els.submitDesktop.textContent = t(zh, '创建', 'Create');
        els.submitMobile.textContent = t(zh, '创建群组', 'Create Group');
      }
    }

    function renderList() {
      if (!els) return;
      const zh = zhNow();
      const container = els.list;
      container.textContent = '';

      if (loading) {
        const msg = doc.createElement('div');
        msg.className = 'rokbot-group-create__state';
        msg.textContent = words(zh).loading;
        container.appendChild(msg);
        return;
      }

      if (bots.length === 0) {
        const msg = doc.createElement('div');
        msg.className = 'rokbot-group-create__state';
        msg.textContent = words(zh).none;
        container.appendChild(msg);
        return;
      }

      const visible = filterBots(bots, searchQuery);
      if (visible.length === 0) {
        const msg = doc.createElement('div');
        msg.className = 'rokbot-group-create__state';
        msg.textContent = words(zh).noMatch;
        container.appendChild(msg);
        return;
      }

      const selectedSet = new Set(selectedIds);
      const atLimit = selectedIds.length >= MAX_GROUP_BOTS;

      for (const bot of visible) {
        const isSelected = selectedSet.has(bot.id);
        const isDisabled = submitting || (!isSelected && atLimit);

        const row = doc.createElement('label');
        row.className = 'rokbot-group-create__row';
        if (isSelected) row.classList.add('rokbot-group-create__row--selected');
        if (isDisabled) row.classList.add('rokbot-group-create__row--disabled');
        row.setAttribute('data-bot-id', bot.id);

        const checkbox = doc.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.className = 'rokbot-group-create__checkbox';
        checkbox.checked = isSelected;
        checkbox.disabled = isDisabled;
        checkbox.addEventListener('change', () => {
          if (submitting) return;
          toggleBot(bot.id);
        });

        const avatar = doc.createElement('span');
        avatar.className = 'rokbot-group-create__avatar';
        if (isSafeAvatarUrl(bot.avatarDataUrl)) {
          const img = doc.createElement('img');
          img.src = bot.avatarDataUrl;
          img.alt = '';
          avatar.appendChild(img);
        } else {
          const initialSpan = doc.createElement('span');
          initialSpan.className = 'rokbot-group-create__avatar-initial';
          initialSpan.style.backgroundColor = avatarFillColor(bot);
          initialSpan.textContent = avatarInitial(bot.name);
          const shapeSpan = doc.createElement('span');
          shapeSpan.className = 'rokbot-group-create__avatar-shape';
          shapeSpan.appendChild(createShapeAvatarSvg(doc, bot));
          avatar.append(initialSpan, shapeSpan);
        }

        const info = doc.createElement('span');
        info.className = 'rokbot-group-create__info';
        const nameEl = doc.createElement('span');
        nameEl.className = 'rokbot-group-create__name';
        nameEl.textContent = bot.label || bot.name;
        info.appendChild(nameEl);

        row.append(checkbox, avatar, info);
        container.appendChild(row);
      }
    }

    function toggleBot(id) {
      const idx = selectedIds.indexOf(id);
      if (idx >= 0) {
        selectedIds.splice(idx, 1);
      } else if (selectedIds.length < MAX_GROUP_BOTS) {
        selectedIds.push(id);
      }
      submitError = '';
      renderList();
      updateControls();
    }

    async function loadBots(token) {
      loading = true;
      loadError = '';
      renderList();
      updateControls();
      try {
        const reply = await listAgents();
        if (destroyed || token !== sessionToken) return;
        bots = eligibleBots(reply);
        const validIds = new Set(bots.map(b => b.id));
        selectedIds = selectedIds.filter(id => validIds.has(id));
      } catch (err) {
        if (destroyed || token !== sessionToken) return;
        const zh = zhNow();
        const detail = err?.message ? String(err.message) : t(zh, '请稍后重试', 'Please try again');
        loadError = words(zh).loadFailed(detail);
      } finally {
        if (!destroyed && token === sessionToken) {
          loading = false;
          renderList();
          updateControls();
        }
      }
    }

    async function handleSubmit() {
      const selectedBots = selectedBotsList();
      if (!canSubmit(selectedBots, submitting)) return;
      const zh = zhNow();
      const token = sessionToken;
      submitting = true;
      submitError = '';
      renderList();
      updateControls();
      try {
        const finalName = normalizeGroupName(groupNameInput) || autoGroupName(selectedBots, zh);
        const body = createGroupBody(finalName, selectedBots.map(b => b.id), groupDescInput);
        const reply = await createGroup(body);
        if (destroyed || token !== sessionToken) return;
        const groupId = groupIdFromReply(reply);
        submitting = false;
        close();
        if (groupId && typeof openAgent === 'function') openAgent(groupId);
      } catch (err) {
        if (destroyed || token !== sessionToken) return;
        submitting = false;
        const detail = err?.message ? String(err.message) : t(zh, '请稍后重试', 'Please try again');
        submitError = t(zh, `无法创建群组：${detail}`, `Couldn't create the group: ${detail}`);
        renderList();
        updateControls();
      }
    }

    function open() {
      if (destroyed) return;
      ensureStyle(doc);
      close();
      const token = ++sessionToken;
      const zh = zhNow();
      bots = [];
      selectedIds = [];
      searchQuery = '';
      groupNameInput = '';
      groupDescInput = '';
      loading = true;
      submitting = false;
      loadError = '';
      submitError = '';

      backdrop = doc.createElement('div');
      backdrop.className = 'rokbot-group-create__backdrop';
      backdrop.addEventListener('mousedown', ev => {
        if (ev.target === backdrop && !submitting) close();
      });

      const dialog = doc.createElement('div');
      dialog.className = 'rokbot-group-create__dialog';
      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-modal', 'true');
      dialog.setAttribute('aria-labelledby', 'rokbot-group-create-title');

      // Header
      const header = doc.createElement('div');
      header.className = 'rokbot-group-create__header';
      const backBtn = doc.createElement('button');
      backBtn.type = 'button';
      backBtn.className = 'rokbot-group-create__back';
      backBtn.setAttribute('aria-label', t(zh, '返回', 'Back'));
      backBtn.innerHTML = ICON_BACK;
      backBtn.addEventListener('click', () => { if (!submitting) close(); });

      const title = doc.createElement('h2');
      title.id = 'rokbot-group-create-title';
      title.className = 'rokbot-group-create__title';
      const titleDesktop = doc.createElement('span');
      titleDesktop.className = 'rokbot-group-create__desktop-only';
      titleDesktop.textContent = words(zh).title;
      const titleMobile = doc.createElement('span');
      titleMobile.className = 'rokbot-group-create__mobile-only';
      titleMobile.textContent = words(zh).title;
      title.append(titleDesktop, titleMobile);

      const refreshBtn = doc.createElement('button');
      refreshBtn.type = 'button';
      refreshBtn.className = 'rokbot-group-create__refresh';
      refreshBtn.setAttribute('aria-label', words(zh).refresh);
      refreshBtn.innerHTML = ICON_REFRESH;
      refreshBtn.addEventListener('click', () => {
        if (!loading && !submitting) void loadBots(sessionToken);
      });

      const closeBtn = doc.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'rokbot-group-create__close';
      closeBtn.setAttribute('aria-label', t(zh, '关闭', 'Close'));
      closeBtn.innerHTML = ICON_CLOSE;
      closeBtn.addEventListener('click', () => { if (!submitting) close(); });
      header.append(backBtn, title, refreshBtn, closeBtn);

      // Body
      const body = doc.createElement('div');
      body.className = 'rokbot-group-create__body';

      const intro = doc.createElement('p');
      intro.className = 'rokbot-group-create__note';
      intro.textContent = words(zh).intro;

      const infoHeading = doc.createElement('div');
      infoHeading.className = 'rokbot-group-create__section-label';
      infoHeading.textContent = t(zh, '群组信息', 'Group Info');

      const infoCard = doc.createElement('div');
      infoCard.className = 'rokbot-group-create__info-card';

      const nameField = doc.createElement('div');
      nameField.className = 'rokbot-group-create__field';
      const nameLabel = doc.createElement('label');
      nameLabel.className = 'rokbot-group-create__label';
      nameLabel.setAttribute('for', 'rokbot-group-create-name');
      const nameLabelDesktop = doc.createElement('span');
      nameLabelDesktop.className = 'rokbot-group-create__desktop-only';
      nameLabelDesktop.textContent = t(zh, '群组名称', 'Group name');
      const nameLabelMobile = doc.createElement('span');
      nameLabelMobile.className = 'rokbot-group-create__mobile-only';
      nameLabelMobile.textContent = t(zh, '群组名称（可选）', 'Group name (optional)');
      nameLabel.append(nameLabelDesktop, nameLabelMobile);
      const nameInput = doc.createElement('input');
      nameInput.id = 'rokbot-group-create-name';
      nameInput.type = 'text';
      nameInput.className = 'rokbot-group-create__input';
      nameInput.maxLength = MAX_GROUP_NAME_LENGTH;
      nameInput.autocomplete = 'off';
      nameInput.addEventListener('input', () => {
        groupNameInput = nameInput.value;
      });
      nameInput.addEventListener('keydown', ev => {
        if (ev.key === 'Enter' && !ev.isComposing && canSubmit(selectedBotsList(), submitting)) {
          ev.preventDefault();
          void handleSubmit();
        }
      });
      nameField.append(nameLabel, nameInput);

      const descField = doc.createElement('div');
      descField.className = 'rokbot-group-create__field rokbot-group-create__field--desc';
      const descLabel = doc.createElement('label');
      descLabel.className = 'rokbot-group-create__label';
      descLabel.setAttribute('for', 'rokbot-group-create-desc');
      descLabel.textContent = words(zh).descLabel;
      const descInput = doc.createElement('textarea');
      descInput.id = 'rokbot-group-create-desc';
      descInput.className = 'rokbot-group-create__textarea';
      descInput.rows = 3;
      descInput.maxLength = MAX_GROUP_DESC_LENGTH;
      descInput.placeholder = words(zh).descPlaceholder;
      descInput.addEventListener('input', () => {
        groupDescInput = descInput.value;
      });
      descField.append(descLabel, descInput);

      infoCard.append(nameField, descField);

      const searchWrap = doc.createElement('div');
      searchWrap.className = 'rokbot-group-create__search-wrap';
      const searchIcon = doc.createElement('span');
      searchIcon.className = 'rokbot-group-create__search-icon';
      searchIcon.innerHTML = ICON_SEARCH;
      const searchInput = doc.createElement('input');
      searchInput.type = 'search';
      searchInput.className = 'rokbot-group-create__input rokbot-group-create__search';
      searchInput.placeholder = words(zh).search;
      searchInput.setAttribute('aria-label', words(zh).search);
      searchInput.autocomplete = 'off';
      searchInput.addEventListener('input', () => {
        searchQuery = searchInput.value;
        renderList();
      });
      searchWrap.append(searchIcon, searchInput);

      const meta = doc.createElement('div');
      meta.className = 'rokbot-group-create__meta';
      const selectHeading = doc.createElement('span');
      selectHeading.className = 'rokbot-group-create__section-label';
      selectHeading.textContent = words(zh).selectHeading;
      const counter = doc.createElement('span');
      counter.className = 'rokbot-group-create__counter';
      const counterDesktop = doc.createElement('span');
      counterDesktop.className = 'rokbot-group-create__desktop-only';
      const counterMobile = doc.createElement('span');
      counterMobile.className = 'rokbot-group-create__mobile-only';
      counter.append(counterDesktop, counterMobile);
      const hint = doc.createElement('span');
      hint.className = 'rokbot-group-create__hint';
      hint.setAttribute('role', 'status');
      hint.setAttribute('aria-live', 'polite');
      meta.append(selectHeading, counter, hint);

      const errorBox = doc.createElement('div');
      errorBox.className = 'rokbot-group-create__error';
      errorBox.setAttribute('role', 'alert');
      errorBox.hidden = true;
      const errorText = doc.createElement('span');
      errorText.className = 'rokbot-group-create__error-text';
      const retryBtn = doc.createElement('button');
      retryBtn.type = 'button';
      retryBtn.className = 'rokbot-group-create__retry';
      retryBtn.textContent = t(zh, '重试', 'Retry');
      retryBtn.addEventListener('click', () => {
        if (!loading && !submitting) void loadBots(sessionToken);
      });
      errorBox.append(errorText, retryBtn);

      const list = doc.createElement('div');
      list.className = 'rokbot-group-create__list';

      const footnote = doc.createElement('p');
      footnote.className = 'rokbot-group-create__note rokbot-group-create__note--foot';
      footnote.textContent = words(zh).footnote;

      body.append(intro, infoHeading, infoCard, meta, searchWrap, errorBox, list, footnote);

      // Footer
      const footer = doc.createElement('div');
      footer.className = 'rokbot-group-create__footer';
      const cancelBtn = doc.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'rokbot-group-create__btn rokbot-group-create__cancel';
      cancelBtn.textContent = t(zh, '取消', 'Cancel');
      cancelBtn.addEventListener('click', () => { if (!submitting) close(); });
      const submitBtn = doc.createElement('button');
      submitBtn.type = 'button';
      submitBtn.className = 'rokbot-group-create__btn rokbot-group-create__btn--primary';
      const submitDesktop = doc.createElement('span');
      submitDesktop.className = 'rokbot-group-create__desktop-only';
      submitDesktop.textContent = t(zh, '创建', 'Create');
      const submitMobile = doc.createElement('span');
      submitMobile.className = 'rokbot-group-create__mobile-only';
      submitMobile.textContent = t(zh, '创建群组', 'Create Group');
      submitBtn.append(submitDesktop, submitMobile);
      submitBtn.addEventListener('click', () => { void handleSubmit(); });
      footer.append(cancelBtn, submitBtn);

      dialog.append(header, body, footer);
      backdrop.appendChild(dialog);
      (doc.body || doc.documentElement)?.appendChild?.(backdrop);

      els = {
        dialog,
        backBtn,
        refreshBtn,
        closeBtn,
        nameInput,
        descInput,
        searchInput,
        counterDesktop,
        counterMobile,
        hint,
        errorBox,
        errorText,
        retryBtn,
        list,
        cancelBtn,
        submitBtn,
        submitDesktop,
        submitMobile,
      };

      doc.addEventListener?.('keydown', onKeyDown, true);
      updateControls();
      renderList();
      if (!(doc.documentElement?.classList?.contains('rokbot-phone') || (win?.innerWidth && win.innerWidth < 600))) {
        setTimeout(() => { try { nameInput.focus?.(); } catch {} }, 0);
      }
      void loadBots(token);
    }

    function close() {
      sessionToken += 1;
      submitting = false;
      doc.removeEventListener?.('keydown', onKeyDown, true);
      backdrop?.remove?.();
      backdrop = null;
      els = null;
    }

    function createEntryButton(templateBtn) {
      const zh = zhNow();
      const label = t(zh, '新建群组', 'New group');
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = templateBtn.className || '';
      btn.setAttribute(BTN_ATTR, '1');
      btn.setAttribute('aria-label', label);
      btn.setAttribute('title', label);
      btn.innerHTML = ICON_GROUP;
      btn.addEventListener('click', ev => {
        ev.preventDefault();
        ev.stopPropagation();
        open();
      });
      return btn;
    }

    function syncEntryButtons() {
      if (destroyed || typeof doc.querySelectorAll !== 'function') return;
      // React may drop or re-render the official button; an entry left without it goes too.
      for (const ours of doc.querySelectorAll(`button[${BTN_ATTR}]`)) {
        const prev = ours.previousElementSibling;
        if (!prev || typeof prev.matches !== 'function' || !prev.matches(NEW_BOT_SELECTOR)) ours.remove?.();
      }
      const targets = doc.querySelectorAll(NEW_BOT_SELECTOR);
      for (const officialBtn of targets) {
        if (!officialBtn || officialBtn.getAttribute?.(BTN_ATTR) === '1') continue;
        if (officialBtn.closest?.(SKIP_CONTAINER_SELECTOR)) continue;
        const next = officialBtn.nextElementSibling;
        if (next && next.getAttribute?.(BTN_ATTR) === '1') {
          const label = t(zhNow(), '新建群组', 'New group');
          if (next.getAttribute('aria-label') !== label) {
            next.setAttribute('aria-label', label);
            next.setAttribute('title', label);
          }
          continue;
        }
        const parent = officialBtn.parentElement;
        if (!parent || typeof parent.insertBefore !== 'function') continue;
        parent.insertBefore(createEntryButton(officialBtn), officialBtn.nextSibling || null);
      }
    }

    let observer = null;
    if (typeof win?.MutationObserver === 'function' || typeof globalThis.MutationObserver === 'function') {
      const MO = win?.MutationObserver || globalThis.MutationObserver;
      observer = new MO(mutations => {
        if (Array.isArray(mutations) && mutations.length > 0 && mutations.every(m => {
          const target = m.target;
          return target && typeof target.closest === 'function'
            && (target.closest('.rokbot-group-create__backdrop') || target.closest(`[${BTN_ATTR}]`));
        })) return;
        syncEntryButtons();
      });
      if (doc.documentElement) {
        observer.observe(doc.documentElement, { childList: true, subtree: true });
      }
    }
    syncEntryButtons();

    function destroy() {
      destroyed = true;
      close();
      observer?.disconnect?.();
      observer = null;
      if (typeof doc.querySelectorAll === 'function') {
        for (const el of doc.querySelectorAll(`[${BTN_ATTR}]`)) el.remove?.();
      }
    }

    return { open, close, destroy };
  }

  return {
    MAX_GROUP_BOTS,
    MAX_GROUP_NAME_LENGTH,
    isZhLocale,
    normalizeGroupName,
    eligibleBots,
    filterBots,
    formatList,
    autoGroupName,
    canSubmit,
    createGroupBody,
    groupIdFromReply,
    plainName,
    STRINGS,
    installGroupCreate,
  };
});
