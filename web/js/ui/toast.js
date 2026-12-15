// Transient message. Text is set via textContent, never HTML.
export function toast(message, kind = 'info') {
  let host = document.getElementById('toasts');
  if (!host) {
    host = document.createElement('div');
    host.id = 'toasts';
    host.setAttribute('role', 'status');
    host.setAttribute('aria-live', 'polite');
    document.body.append(host);
  }
  const el = document.createElement('div');
  el.className = 'toast toast-' + kind;
  el.textContent = message;
  host.append(el);
  setTimeout(() => el.remove(), 4000);
}
