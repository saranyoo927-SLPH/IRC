import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openModal } from '../../web/js/ui/modal.js';

// Minimal DOM for openModal: the overlay finds its box, the box finds its heading and its first control.
function fakeDoc() {
  const doc = { activeElement: null, listeners: [] };
  const focusable = (name) => ({ name, tabIndex: name === 'h2' ? undefined : 0, focus() { doc.activeElement = this; } });
  const heading = focusable('h2');
  const control = focusable('button');
  const box = {
    querySelector: (sel) => (sel === 'h2' ? heading : sel === 'input,textarea,button,select' ? control : null),
  };
  doc.heading = heading;
  doc.control = control;
  doc.createElement = () => ({
    addEventListener() {},
    remove() {},
    querySelector: (sel) => (sel === '.modal' ? box : null),
  });
  doc.body = { append() {} };
  doc.addEventListener = (type) => doc.listeners.push(type);
  doc.removeEventListener = () => {};
  return doc;
}

function withDoc(fn) {
  const real = globalThis.document;
  const doc = fakeDoc();
  globalThis.document = doc;
  try { fn(doc); } finally { globalThis.document = real; }
}

test('openModal: focuses the first control by default (forms start in their first field)', () => {
  withDoc((doc) => {
    openModal({ title: 't', bodyHtml: '' });
    assert.equal(doc.activeElement, doc.control);
  });
});

test("openModal focus: 'title' focuses the heading, so a long dialog opens at its top", () => {
  withDoc((doc) => {
    openModal({ title: 't', bodyHtml: '', focus: 'title' });
    assert.equal(doc.activeElement, doc.heading);
    assert.equal(doc.heading.tabIndex, -1);
  });
});
