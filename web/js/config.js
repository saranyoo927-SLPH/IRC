// Deployment config. Edit the DEPLOYMENT_ID placeholder after deploying the IRC Hub web app.
const host = globalThis.location?.hostname;
const isLocal = host === 'localhost' || host === '127.0.0.1';

export const HUB_URL = isLocal
  ? 'hub' // relative: works at http://localhost:5173/ and behind Apache at http://localhost/irc/
  : 'https://script.google.com/macros/s/AKfycbzm_Tcm7KwvCPY1kP-un5eS16enybFlF70rV1I0gSjs3gU9W-UPtB3LeL_XiRneElkM/exec';

// URLs of the legacy web apps (filled in by the operator).
export const LEGACY_URLS = { EXEC: '', BILL: '', FIN: '', FKPI: '', STRAT: '', AR: '', CHART: '', INST: '' };
