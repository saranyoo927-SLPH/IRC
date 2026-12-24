// Icons by IconSaga · iconsaga.com (IconSaga Free License, https://iconsaga.com/license), duo style, release 1.3.12.
// Kept in the project so the menu, KPI tiles and fund cards never depend on a CDN. Markup still says
// <i data-lucide="name">; createIcons() swaps each one for the SVG below. A name that is not in
// this set (a fund icon typed in DMIS settings) is left to the lucide script when it loaded.
//
// Inside a shape: %a = accent fill with outline, %n = accent fill without outline, %f = solid dot.
// The outline is currentColor; the accent is the CSS variable --icon-accent.

const FILE = '<path %a d="M7 2.5h7l5 5v12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2z"/><path d="M14 2.5v4a1 1 0 0 0 1 1h4"/>';
const RING = '<circle %a cx="12" cy="12" r="9"/>';
const SHIELD = '<path %a d="M4 5.5l7.3-2.74q.7-.26 1.4 0L20 5.5V12c0 4.25-3.1 7.15-7.5 9.25q-.5.25-1 0C7.1 19.15 4 16.25 4 12z"/>';

// IconSaga icon id -> shapes
const SHAPES = {
  dashboard: '<path %n d="M5 16v-2a4 4 0 0 1 8 0v2z"/><rect x="2" y="3.5" width="20" height="17" rx="2.5"/><path d="M5 16v-2a4 4 0 0 1 8 0v2"/><path d="M9 16l2.5-2.5"/><rect %a x="16" y="7" width="3" height="4" rx="1"/><rect x="16" y="14" width="3" height="3.5" rx="1"/>',
  receipt: '<path %a d="M8 2.5h8q1.5 0 1.5 1.5v17.5L14.75 19.5 12 21.5 9.25 19.5 6.5 21.5V4q0-1.5 1.5-1.5z"/><path d="M9.5 8h5M9.5 12h5"/>',
  wallet: '<path d="M6 8V3.5h11V8"/><rect %a x="3" y="8" width="18" height="12.5" rx="2"/><rect x="14.5" y="12" width="6.5" height="4.5" rx="1.1"/>',
  'kpi-gauge': '<path %a d="M3 18v-3a9 9 0 0 1 18 0v3z"/><path d="M12 15l4-5"/><circle %f cx="19" cy="6.5" r="1"/>',
  'goal-target': '<circle cx="12" cy="12" r="9"/><circle %a cx="12" cy="12" r="5.5"/><circle cx="12" cy="12" r="2"/>',
  'checklist-file': '<rect %a x="4" y="2.5" width="16" height="19" rx="2"/><path d="M14 8h3M14 15.5h3M6.5 8l1.4 1.4 2.7-2.8M6.5 15.5l1.4 1.4 2.7-2.8"/>',
  'line-chart': '<path %n d="M7.5 15.5l3.5-4 3 2.5 5-6v10.5h-11.5z"/><path d="M4 4v15a1 1 0 0 0 1 1h15"/><path d="M7.5 15.5l3.5-4 3 2.5 5-6"/>',
  'task-checklist': '<rect %a x="3.5" y="2" width="17" height="20" rx="2"/><path d="M9.75 7.75H6.5V4.5H8"/><path d="M7 5.75L8.25 7 10.5 4.5"/><rect x="6.5" y="10.25" width="3.25" height="3.25" rx="0.5"/><rect x="6.5" y="16" width="3.25" height="3.25" rx="0.5"/><path d="M13.5 6.25H17M13.5 11.88H17M13.5 17.63H17"/>',
  upload: '<path %n d="M4.5 15.5h15v2.5a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2z"/><path d="M4.5 15.5v2.5a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-2.5"/><path d="M12 14.5v-11M7.5 8 12 3.5 16.5 8"/>',
  settings: '<path %a fill-rule="evenodd" d="M10.4 5.6L10.62 3.31L13.38 3.31L13.6 5.6A6.6 6.6 0 0 1 15.4 6.34L17.17 4.88L19.12 6.83L17.66 8.6A6.6 6.6 0 0 1 18.4 10.4L20.69 10.62L20.69 13.38L18.4 13.6A6.6 6.6 0 0 1 17.66 15.4L19.12 17.17L17.17 19.12L15.4 17.66A6.6 6.6 0 0 1 13.6 18.4L13.38 20.69L10.62 20.69L10.4 18.4A6.6 6.6 0 0 1 8.6 17.66L6.83 19.12L4.88 17.17L6.34 15.4A6.6 6.6 0 0 1 5.6 13.6L3.31 13.38L3.31 10.62L5.6 10.4A6.6 6.6 0 0 1 6.34 8.6L4.88 6.83L6.83 4.88L8.6 6.34A6.6 6.6 0 0 1 10.4 5.6zM12 9.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 1 0 0-5.6z"/>',
  'open-book': '<path %a d="M12 7Q8 3.5 2.5 4.5v13Q8 16.5 12 20z"/><path d="M12 7q4-3.5 9.5-2.5v13Q16 16.5 12 20z"/>',
  'bank-building': '<path %a d="M3 8.5 12 3l9 5.5z"/><path d="M5.5 12v5.5M12 12v5.5M18.5 12v5.5M3 21h18"/>',
  'clipboard-check': '<path %n d="M6.5 4.5h2v0.7a1 1 0 0 0 1 1h5a1 1 0 0 0 1-1v-0.7h2a2 2 0 0 1 2 2V19a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2V6.5a2 2 0 0 1 2-2Z"/><path d="M8.5 4.5h-2a2 2 0 0 0-2 2V19a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V6.5a2 2 0 0 0-2-2h-2"/><rect x="8.5" y="2.8" width="7" height="3.4" rx="1"/><path d="M8 13.5l2.5 2.5L16 10.5"/>',
  'chat-bubble': '<path %a d="M5 4.5h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-8l-4.5 3.5v-3.5H5a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2z"/><path d="M8.5 11h.01M12 11h.01M15.5 11h.01"/>',
  'paper-plane': '<path %a d="M21 3L14 20.5Q13.5 21.5 13 20.5L10 14L3.5 11Q2.5 10.5 3.5 10Z"/><path d="M10 14L21 3"/>',
  stethoscope: '<path d="M3.5 3.5v6a4 4 0 0 0 8 0v-6"/><circle %f cx="3.5" cy="3.5" r="0.9"/><circle %f cx="11.5" cy="3.5" r="0.9"/><path d="M7.5 13.5V17c0 5.5 10.5 5.5 10.5 0v-4.5"/><circle %a cx="18" cy="9" r="3.5"/>',
  spanner: '<path %a d="M15.5 3.5C11 2.5 8 6.5 10 10.5l-6.2 6.2C2.3 18.2 3.5 21 5.5 21c0.8 0 1.2-0.4 1.8-1l6.2-6.2C17 15 21 12.5 20.5 8.5L17 11l-4-4z"/>',
  home: '<path %n fill-rule="evenodd" d="M6 9.6 12 4.8l6 4.8V20H6zM10 20v-5h4v5z"/><path d="M6 9.4V20h12V9.4"/><path d="M10 20v-5h4v5"/><path d="M3.5 11 12 4.2l8.5 6.8"/>',
  team: '<path %a d="M6.5 20.5a5.5 5.5 0 0 1 11 0z"/><circle cx="12" cy="9" r="3"/><circle cx="5.3" cy="10.3" r="2.1"/><circle cx="18.7" cy="10.3" r="2.1"/><path d="M2.5 18.5a3.4 3.4 0 0 1 3.6 -3.4"/><path d="M21.5 18.5a3.4 3.4 0 0 0 -3.6 -3.4"/>',
  'log-file': FILE + '<rect %f x="7.5" y="10.5" width="1.5" height="1.5" rx="0.3"/><rect %f x="7.5" y="14.5" width="1.5" height="1.5" rx="0.3"/><rect %f x="7.5" y="18.5" width="1.5" height="1.5" rx="0.3"/><path d="M12 11.25h4M12 15.25h4M12 19.25h4"/>',
  menu: '<path d="M4 6.5h16M4 12h16M4 17.5h16"/>',
  search: '<circle %a cx="10.5" cy="10.5" r="6.5"/><path d="M15.3 15.3 20 20"/>',
  circle: RING,
  lock: '<rect %a x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/><path d="M12 14.2v2.6"/>',
  'external-link': '<path d="M12 5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-6"/><path d="M10 14L20 4L14.5 4L20 4L20 9.5"/>',
  'chevron-double-left': '<path d="M19 6.5L13.5 12L19 17.5M10.5 6.5L5 12L10.5 17.5"/>',
  document: FILE + '<path d="M8.5 12.5h7M8.5 16h5"/>',
  success: RING + '<path d="M8 12.4l2.8 2.8L16.2 9.6"/>',
  'alert-circle': RING + '<path d="M12 7.5v5M12 16.3h.01"/>',
  'availability-booked': '<path %n d="M3.5 10V7.5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2V10z"/><path d="M10 20.5H5.5a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v3"/><path d="M3.5 10h16M8 3v4M15 3v4"/><path d="M13 17.5l3 3 5.5-5.7"/>',
  'wall-clock': '<path d="M10 5.5V4.2a2 2 0 0 1 4 0v1.3"/><circle %a cx="12" cy="13" r="7.5"/><path d="M12 8.5V13h3.5"/>',
  warning: '<path %a d="M10.3 4.2a2 2 0 0 1 3.4 0l7.4 12.8a2 2 0 0 1-1.7 3H4.6a2 2 0 0 1-1.7-3z"/><path d="M12 9.5v4M12 16.8h.01"/>',
  banknote: '<rect %a x="3" y="5" width="18" height="14" rx="1.2"/><ellipse rx="3" ry="3.5" cx="12" cy="12"/><circle %f cx="6" cy="9.5" r="0.65"/><circle %f cx="18" cy="14.5" r="0.65"/>',
  'close-circle': RING + '<path d="M8.8 8.8l6.4 6.4M15.2 8.8l-6.4 6.4"/>',
  percent: '<circle %a cx="7" cy="7" r="2.5"/><path d="M6 19 18 5"/><circle %a cx="17" cy="17" r="2.5"/>',
  undo: '<path d="M8.8 19H15"/><path d="M19.8 15.7C19.4 10.8 16 8.1 11.6 8.1L4.5 8.1L9.1 3.8L4.5 8.1L9.1 12.4"/>',
  person: '<path %a d="M5 20.5a7 7 0 0 1 14 0z"/><circle cx="12" cy="7.5" r="3.5"/>',
  folder: '<path %a d="M3 6.5a2 2 0 0 1 2-2h4.2l2 2.2H19a2 2 0 0 1 2 2v9.8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M3 10h18"/>',
  'water-drop': '<path %a d="M12 2.5C10 6 5 10 5 14.5a7 7 0 0 0 14 0C19 10 14 6 12 2.5z"/>',
  leaf: '<path d="M3 21Q4 19 5.5 17"/><path %a d="M5.5 17C3 9 10 3 20.5 3.5C21 14 15 20 5.5 17Z"/><path d="M5.5 17L15 8.5"/>',
  smartphone: '<rect %n x="6.5" y="6.5" width="11" height="11"/><rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M10.5 6h3M10.5 18h3M9.4 10.2h5.2M9.4 13.8h2.8"/>',
  microscope: '<path d="M10.5 7.5Q21 6 20 14q-1 7 -8 7"/><path d="M5 15h14.5M4 21h16"/><path %a d="m6 3 6 6q.5.5 0 1l-2 2q-.5.5-1 0L3 6q-.5-.5 0-1l2-2q.5-.5 1 0z"/>',
  'test-tube': '<path %n d="M8 14h8v3a4 4 0 0 1-8 0z"/><path d="M8 3v14a4 4 0 0 0 8 0V3"/><path d="M6.5 3h11M8 14h8"/>',
  'desktop-monitor': '<rect %a x="3" y="4" width="18" height="12" rx="2"/><path d="M12 16v4"/><ellipse rx="5" ry="1" cx="12" cy="20.5"/><path d="M6.5 8.3H17.5M6.5 11.7H12.5"/>',
  wind: '<path d="M3 8H17.5C21.5 8 21.5 3 18.5 3C16.5 3 15.5 4.5 16 5.5"/><path d="M3 12.5H17C21 12.5 22 16 19.5 17.8"/><path %a d="M4.5 15.5C8 14.5 11 16.5 10.5 20.5C7 21 4 19 4.5 15.5Z"/><path d="M4.8 15.9L9 19.2"/>',
  'ecg-monitor': '<rect %a x="3" y="4" width="18" height="14" rx="2"/><path d="M12 18v3M8 21h8"/><path d="M6 11h3l2-4 3 8 2-4h2"/>',
  heart: '<path %a d="M12 20.5C12 20.5 3.5 15.4 3.5 9.4 3.5 6.6 5.6 4.5 8.2 4.5c1.6 0 3 .8 3.8 2.1.8-1.3 2.2-2.1 3.8-2.1 2.6 0 4.7 2.1 4.7 4.9 0 6-8.5 11.1-8.5 11.1z"/>',
  calculator: '<rect x="5.5" y="2.5" width="13" height="19" rx="2"/><rect %a x="8" y="6" width="8" height="4.5" rx=".9"/><rect %f x="7.75" y="12.25" width="1.5" height="1.5" rx=".3"/><rect %f x="7.75" y="16.75" width="1.5" height="1.5" rx=".3"/><rect %f x="11.25" y="12.25" width="1.5" height="1.5" rx=".3"/><rect %f x="11.25" y="16.75" width="1.5" height="1.5" rx=".3"/><rect %f x="14.75" y="12.25" width="1.5" height="1.5" rx=".3"/><rect %f x="14.75" y="16.75" width="1.5" height="1.5" rx=".3"/>',
  'data-table': '<rect %n x="3" y="4" width="18" height="5" rx="2"/><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18"/><path d="M3 14.5h18M9 9v11M15 9v11"/>',
  'search-in-page': '<path d="M16 21.5H7a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2h7l5 5"/><path d="M14 2.5v4a1 1 0 0 0 1 1h4"/><path d="M8.5 10.5h3M8.5 14h2M8.5 17.5h3"/><circle %a cx="17.5" cy="14.5" r="4.3"/><path d="M20.6 17.6 22 19"/>',
  'shield-check': SHIELD + '<path d="M8 12.4l2.8 2.8 5.4-5.6"/>',
  'bar-chart': '<rect x="4" y="3.5" width="10" height="3.5" rx="1"/><rect %a x="4" y="10.25" width="16" height="3.5" rx="1"/><rect x="4" y="17" width="6" height="3.5" rx="1"/>',
  refresh: '<path d="M20 15.5a8.5 8.5 0 1 1-1-8"/><path d="M14.5 7.5H19V3"/>',
  bed: '<path d="M3 6v15M21 11v10"/><rect %a x="3" y="13" width="18" height="5" rx="1.2"/><rect x="6.5" y="9" width="5" height="4" rx="1"/>',
  // BILL fund cards (billFundIcon in bill/summary.js)
  kidneys: '<path %a d="M7 4C3 4 2 8 3 12c1 5 5 6 7 3 1-2-2-3-2-5s3-3 2-5C9.5 4 8 4 7 4z"/><path %a d="M17 4c4 0 5 4 4 8-1 5-5 6-7 3-1-2 2-3 2-5s-3-3-2-5c.5-1 2-1 3-1z"/><path d="M8 10q2 1 2 4v7M16 10q-2 1-2 4v7"/>',
  refund: '<rect x="1" y="16.31" width="2.5" height="5.38"/><path d="M10.88 15.99L15.92 15.97A0.84 0.84 0 0 1 15.92 17.65H12.07V17.72H16.98A0.84 0.84 0 0 1 16.98 19.4H12.07V19.47H16.27A0.84 0.84 0 0 1 16.27 21.15H14.76C14.97 21.29 15.11 21.52 15.11 21.79C15.11 22.2 14.76 22.54 14.35 22.54H10.5C10.25 22.54 10.04 22.42 9.9 22.24H7.7C7.01 22.24 6.43 21.8 6.22 21.19L3.5 21.18L3.51 16.81H6.29L6.63 16.36C6.66 16.17 6.76 15.99 6.92 15.85L10.25 12.86A0.91 0.91 0 0 1 11.47 14.21L9.55 15.94H10.5Z"/><path d="M15.05 17.69H12.95M15.4 19.44H13.3M13.48 21.05H11.38"/><path d="M21.75 8.25V7Q21.75 4.5 19.25 4.5H4.5"/><path d="M7 2L4.5 4.5L7 7"/><circle %a cx="16.5" cy="10.25" r="3"/>',
  'city-hall': '<rect %a x="6.5" y="4" width="11" height="3.5" rx="1"/><path d="M8.5 7.5v9M12 7.5v9M15.5 7.5v9"/><path d="M5 16.5H3V10h2"/><path d="M19 16.5h2V10h-2"/><path d="M2.5 21h19M5 17.5h14"/>',
  wheelchair: '<path d="M9 12h7v3.5H9z"/><path d="M9 3.5V12h7l3 6h2"/><path d="M9 8h6"/><circle %a cx="8" cy="16" r="5"/><path d="M3 16h10M8 11v10"/><circle cx="20" cy="20" r="1.5"/>',
  'blood-pressure-cuff': '<path %a d="M3 7q3.5-3 7 0v10q-3.5-3-7 0z"/><path d="M3 11q3.5-3 7 0"/><path d="M6.5 17v2a2 2 0 0 0 2 2h7a2 2 0 0 0 2-2v-7.5"/><circle cx="17.5" cy="7" r="4.5"/><path d="M17.5 7l2-1.5"/>',
  'meeting-table': '<ellipse %a rx="9" ry="3.5" cx="12" cy="12"/><rect x="5" y="3" width="4" height="2.5" rx="0.8"/><rect x="15" y="3" width="4" height="2.5" rx="0.8"/><rect x="5" y="18.5" width="4" height="2.5" rx="0.8"/><rect x="15" y="18.5" width="4" height="2.5" rx="0.8"/>',
  'public-health-clinic': '<path %n fill-rule="evenodd" d="M6 9.6 12 4.8l6 4.8V20H6zM10 20v-5h4v5z"/><path d="M6 9.4V20h12V9.4"/><path d="M10 20v-5h4v5"/><path d="M3.5 11 12 4.2l8.5 6.8"/><path d="M12 9.25V12.75M10.25 11H13.75"/>',
  'pregnant-person': '<circle cx="12" cy="4.5" r="2.5"/><path %a d="M9.75 9.75H13.25L13.19 11.06C13.37 11.02 13.56 11 13.75 11C15.13 11 16.25 12.12 16.25 13.5C16.25 14.88 15.13 16 13.75 16C13.05 16 12.42 15.71 11.96 15.25H9.5Z"/><path d="M12.25 10.75L14.75 11.25M10.5 15.25L10.25 21.5M12 15.25L12.5 21.5"/>',
  syringe: '<path d="M2 11.5h4"/><rect %a x="6" y="8" width="10" height="7" rx="1"/><path d="M16 6v11M9.5 8v2.5"/><path d="M16 11.5h5M21 8v7"/>',
  'video-conference': '<rect %a x="3" y="6.5" width="18" height="11.5" rx="2"/><path d="M12 18v3M8 21h8"/><circle %f cx="12" cy="3.3" r="1.2"/><circle %f cx="7.5" cy="10.5" r="1.4"/><path d="M5.2 16a2.3 2.3 0 0 1 4.6 0z"/><circle %f cx="16.5" cy="10.5" r="1.4"/><path d="M14.2 16a2.3 2.3 0 0 1 4.6 0z"/>',
  pill: '<path d="M3.5 10v4a8.5 5.5 0 0 0 17 0v-4"/><ellipse %a rx="8.5" ry="5.5" cx="12" cy="10"/><path d="M6.5 10h11"/>',
  hospital: '<path %a d="M6 3.5h12a2 2 0 0 1 2 2V21h-5.5v-4.5h-5V21H4V5.5a2 2 0 0 1 2-2z"/><path d="M12 6.5v6M9 9.5h6"/>',
  'health-insurance': SHIELD + '<path d="M10.5 9.5v-1a1.5 1.5 0 0 1 3 0v1h1a1.5 1.5 0 0 1 0 3h-1v1a1.5 1.5 0 0 1-3 0v-1h-1a1.5 1.5 0 0 1 0-3z"/>',
  car: '<path %a d="M3 11.5h2l3.5-4h5.8l3.7 4 2 .5a1 1 0 0 1 1 1v3H3z"/><path d="M7 11.5h7"/><circle cx="6" cy="18" r="1.8"/><circle cx="18" cy="18" r="1.8"/>',
  'city-bus': '<path %a d="M5 5.5h14a2 2 0 0 1 2 2v9H3v-9a2 2 0 0 1 2-2z"/><path d="M3 11h13M7.5 5.5V11M12 5.5V11M16.5 6v10"/><circle cx="6" cy="18.5" r="1.8"/><circle cx="18" cy="18.5" r="1.8"/>',
  teacher: '<circle cx="5.5" cy="7" r="2.5"/><path d="M2 21v-4a3.5 3.5 0 0 1 7 0v4z"/><rect %a x="11.5" y="3.5" width="10" height="11.5" rx="1.2"/><rect x="15" y="7" width="3.5" height="4" rx="0.4"/><path d="M8.5 20 16.5 10"/>',
  'passenger-train': '<path %a d="M3 7h6v9H3z"/><path d="M13 8h6.5a1.5 1.5 0 0 1 1.5 1.5V16h-8z"/><path d="M3 11h6M13 11.5h8M9 14h4"/><circle cx="5.5" cy="18.5" r="1.2"/><circle cx="17.5" cy="18.5" r="1.2"/><path d="M2 21h20M2 17.5h1M21 17.5h1"/>',
  // Finance submenu heads. Not IconSaga: drawn for this app from the owner's pictures, in the same duo style.
  // Claim Center: a coin with a rising arrow
  'money-growth': '<circle %a cx="10" cy="8.5" r="6"/><path d="M12.1 6.7c-.4-.6-1.1-.9-2.1-.9-1.2 0-2 .6-2 1.4 0 1.9 4.2 1 4.2 2.9 0 .9-.9 1.4-2.2 1.4-1 0-1.8-.3-2.2-.9"/><path d="M10 4.4v1.4M10 11.5v1.4"/><path d="M3 20.5 9 15.8l3.5 2.7L21 10"/><path d="M17 10h4v4"/>',
  // Seamless For DMIS: a clipboard with a cross and a shield
  'insurance-clipboard': '<rect %a x="3.5" y="4" width="13" height="17.5" rx="2"/><rect %a x="7" y="2.5" width="6" height="3" rx="1"/><path d="M8.9 8.3h2.2v1.9H13v2.2h-1.9v1.9H8.9v-1.9H7v-2.2h1.9z"/><path d="M6.5 17.5h4"/><path %a d="M17.5 11.5 21.5 13v3.3c0 2.5-1.7 4.3-4 5.2-2.3-.9-4-2.7-4-5.2V13z"/><path d="M15.8 16.4l1.2 1.2 2.4-2.5"/>',
  // PP Claim: three people under a cross
  'people-care': '<path %a d="M10.9 1.75h2.2v1.4h1.4v2.2h-1.4v1.4h-2.2v-1.4H9.5v-2.2h1.4z"/><circle cx="12" cy="11.5" r="2.6"/><path %a d="M6.8 21a5.2 5.2 0 0 1 10.4 0z"/><circle cx="5.3" cy="12.8" r="2.1"/><circle cx="18.7" cy="12.8" r="2.1"/><path d="M2.5 20.5a3.4 3.4 0 0 1 3.6-3.4"/><path d="M21.5 20.5a3.4 3.4 0 0 0-3.6-3.4"/>',
  // การเงินการคลัง: coin stacks, a sprout and a rising arrow
  'coins-sprout': '<path %a d="M3 13.5v6c0 .9 2.1 1.6 4.75 1.6s4.75-.7 4.75-1.6v-6z"/><ellipse cx="7.75" cy="13.5" rx="4.75" ry="1.6"/><path d="M3 16.5c0 .9 2.1 1.6 4.75 1.6s4.75-.7 4.75-1.6"/><path d="M7.75 11.9V7.5"/><path %a d="M7.75 9.5C7.75 7.3 6.1 6 3.8 6c0 2.2 1.7 3.5 3.95 3.5z"/><path %a d="M7.75 7.5c0-2.5 2-4.5 5-4.5 0 3-2 4.5-5 4.5z"/><path %a d="M14.5 17v3c0 .7 1.5 1.2 3.25 1.2S21 20.7 21 20v-3z"/><ellipse cx="17.75" cy="17" rx="3.25" ry="1.2"/><path d="M17.75 14V4.5M15.25 7l2.5-2.5L20.25 7"/>',
};

// Name used in the markup (lucide naming) -> IconSaga icon id, where the two differ.
const ALIAS = {
  'layout-dashboard': 'dashboard', gauge: 'kpi-gauge', target: 'goal-target', 'file-check': 'checklist-file',
  'list-checks': 'task-checklist', 'book-open': 'open-book', landmark: 'bank-building', 'clipboard-list': 'clipboard-check',
  'message-square': 'chat-bubble', wrench: 'spanner', users: 'team', history: 'log-file',
  'chevrons-left': 'chevron-double-left', 'file-text': 'document', 'check-circle': 'success',
  'calendar-check': 'availability-booked', clock: 'wall-clock', 'alert-triangle': 'warning', 'x-circle': 'close-circle',
  'rotate-ccw': 'undo', send: 'paper-plane', user: 'person', droplet: 'water-drop', monitor: 'desktop-monitor', activity: 'ecg-monitor',
  'heart-pulse': 'heart',
  table: 'data-table', 'file-search': 'search-in-page', 'bar-chart-3': 'bar-chart', 'refresh-cw': 'refresh',
};

const ACCENT = 'style="fill:var(--icon-accent,#f7c948)"';
const MARKS = { '%a': ACCENT, '%n': ACCENT + ' stroke="none"', '%f': 'fill="currentColor" stroke="none"' };

const shapesFor = (name) => {
  const key = String(name ?? '');
  const id = Object.hasOwn(ALIAS, key) ? ALIAS[key] : key;
  return Object.hasOwn(SHAPES, id) ? SHAPES[id] : '';
};

export const hasIcon = (name) => !!shapesFor(name);

// Pure: the <svg> for a name, or '' when this set has no such icon. `cls` is added to class="icon".
export function iconSvg(name, cls = '') {
  const shapes = shapesFor(name);
  if (!shapes) return '';
  const extra = String(cls).replace(/[^\w -]/g, '').trim();
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" class="icon${extra ? ' ' + extra : ''}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${shapes.replace(/%[anf]/g, (m) => MARKS[m])}</svg>`;
}

// Swaps every <i data-lucide="name"> under root for its icon.
export function createIcons(root = globalThis.document) {
  if (!root?.querySelectorAll) return;
  let unknown = false;
  for (const el of root.querySelectorAll('i[data-lucide]')) {
    const svg = iconSvg(el.getAttribute('data-lucide'), el.getAttribute('class') || '');
    if (!svg) { unknown = true; continue; }
    const t = root.ownerDocument?.createElement('template') ?? globalThis.document.createElement('template');
    t.innerHTML = svg;
    el.replaceWith(t.content.firstElementChild);
  }
  if (unknown) globalThis.lucide?.createIcons();
}
