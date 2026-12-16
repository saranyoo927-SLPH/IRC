import { html } from '../html.js';

// Page header: group label, title, description, and actions on the right. Text is escaped; `actions` is html``.
export function pageHead({ eyebrow, title, desc, actions } = {}) {
  return html`<div class="phead"><div class="phead-txt">${eyebrow ? html`<div class="eyebrow">${eyebrow}</div>` : ''}<h1>${title}</h1>${desc ? html`<p>${desc}</p>` : ''}</div>${actions ? html`<div class="phead-actions">${actions}</div>` : ''}</div>`;
}
