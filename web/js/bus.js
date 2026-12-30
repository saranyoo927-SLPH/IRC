// App-wide events: 'online' {online}, 'auth-required' {returnTo}, 'unmask-changed', 'fy-changed' {fy} (the page is
// mounted again for it) and 'fy-select' {fy, remount} (a page asks the shell for another fiscal year; shell.js).
// Also 'api-done' {action} (a request has ended, well or not), 'session-cleared', and 'data-state' (data-cache.js).
export const bus = new EventTarget();

// A page asks for fiscal year `fy`: the shell takes it when the year filter offers it, shows it there and mounts the
// page again for it. remount false: the caller is about to open another page (a link), which reads the year itself.
export function selectFy(fy, { remount = true } = {}) {
  bus.dispatchEvent(new CustomEvent('fy-select', { detail: { fy, remount } }));
}
