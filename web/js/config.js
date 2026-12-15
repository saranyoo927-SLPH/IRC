// Deployment config. Edit the DEPLOYMENT_ID placeholder after deploying the IRC Hub web app.
const host = globalThis.location?.hostname;
const isLocal = host === 'localhost' || host === '127.0.0.1';

export const HUB_URL = isLocal
  ? '/hub'
  : 'https://script.google.com/macros/s/<DEPLOYMENT_ID>/exec';

// URLs of the legacy web apps (filled in by the operator).
export const LEGACY_URLS = { EXEC: '', BILL: '', FIN: '', FKPI: '', STRAT: '', AR: '', CHART: '', INST: '' };
