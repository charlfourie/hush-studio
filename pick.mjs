// The menu behind a yellow word in a sentence (`.say select`). A Mac draws its own menu at the sentence's
// text size, which is far too big, so this shows a small one instead. The select stays underneath: it keeps
// the value, sends `change`, and on a phone still opens the phone's own picker.
const css = `
.pick { position: fixed; z-index: 50; margin: 0; padding: 7px 0; min-width: 168px; max-width: calc(100vw - 24px); overflow-y: auto; overscroll-behavior: contain; background: var(--pick, #f6f8f3); color: var(--pick-ink, #2c352d); box-shadow: 0 0 0 1px rgb(20 28 21 / 0.12), 0 12px 32px rgb(20 28 21 / 0.2); font-size: 17px; line-height: 1.3; letter-spacing: 0; outline: 0; user-select: none; -webkit-user-select: none; }
.pick div { position: relative; padding: 6px 24px 6px 32px; cursor: pointer; }
.pick .at { background: var(--pick-at, #dde3d6); }
.pick [aria-selected=true]::before { content: ''; position: absolute; left: 14px; top: 50%; width: 7px; height: 7px; margin-top: -3px; border-radius: 50%; background: currentColor; }
.pick [aria-disabled] { cursor: default; opacity: 0.6; }
@media (forced-colors: active) { .pick { border: 1px solid; } .pick .at { outline: 2px solid; outline-offset: -2px; } }`;
document.head.append(Object.assign(document.createElement('style'), { textContent: css }));

const word = (t) => (t instanceof Element ? t.closest('.say select') : null);
const phone = matchMedia('(pointer: coarse)');
let menu = null, from = null, top = 0, at = 0, typed = '', typedAt = 0, touch = false;

// a page may redraw its sentence after a change, so look for the same word again
const again = (s) => (s.isConnected ? s : [...document.querySelectorAll('.say select')].find((x) => x.getAttribute('aria-label') === s.getAttribute('aria-label')));

function close(refocus) {
  if (!menu) return;
  const m = menu, s = from;
  menu = from = null;
  s.removeAttribute('aria-expanded');
  if (refocus) again(s)?.focus({ preventScroll: true });
  m.remove();
}
function move(i, scroll = true) {
  const rows = menu.children;
  rows[at]?.classList.remove('at');
  at = Math.max(0, Math.min(rows.length - 1, i));
  rows[at].classList.add('at');
  menu.setAttribute('aria-activedescendant', rows[at].id);
  if (scroll) rows[at].scrollIntoView({ block: 'nearest' });
}
function choose() {
  if (from.options[at].disabled) return;
  const s = from, changed = s.selectedIndex !== at;
  s.selectedIndex = at;
  if (changed) for (const type of ['input', 'change']) s.dispatchEvent(new Event(type, { bubbles: true }));
  close(true);
}
function open(s) {
  close();
  if (!s.options.length) return;
  from = s;
  menu = document.createElement('div');
  menu.className = 'pick'; menu.tabIndex = -1;
  menu.setAttribute('role', 'listbox'); menu.setAttribute('aria-label', s.getAttribute('aria-label') ?? '');
  [...s.options].forEach((o, i) => {
    const row = Object.assign(document.createElement('div'), { id: `pick-${i}`, textContent: o.textContent });
    row.setAttribute('role', 'option'); row.setAttribute('aria-selected', i === s.selectedIndex);
    if (o.disabled) row.setAttribute('aria-disabled', 'true');
    menu.append(row);
  });
  menu.addEventListener('mousemove', (e) => { const i = [...menu.children].indexOf(e.target); if (i >= 0 && i !== at) move(i, false); });
  menu.addEventListener('click', (e) => { const i = [...menu.children].indexOf(e.target); if (i >= 0) { move(i, false); choose(); } });
  menu.addEventListener('keydown', keys);
  menu.addEventListener('focusout', () => close());
  document.body.append(menu);
  // under the word, its text in line with the word; above it when there's more room there
  const r = s.getBoundingClientRect(), below = innerHeight - r.bottom - 18, above = r.top - 18, up = below < Math.min(menu.offsetHeight, 300) && above > below;
  menu.style.maxHeight = `${Math.min(440, up ? above : below)}px`;
  menu.style.left = `${Math.max(12, Math.min(r.left, document.documentElement.clientWidth - menu.offsetWidth - 12))}px`;
  menu.style.top = `${up ? r.top - 6 - menu.offsetHeight : r.bottom + 6}px`;
  top = r.top;
  s.setAttribute('aria-expanded', 'true');
  at = 0; move(Math.max(0, s.selectedIndex));
  menu.focus({ preventScroll: true });
}
function keys(e) {
  e.stopPropagation(); // the page's own shortcuts wait while a menu is open
  if (e.key === 'Tab') { close(true); return; }
  if (e.metaKey || e.ctrlKey) return;
  const go = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: menu.children.length - 1, PageDown: at + 8, PageUp: at - 8 }[e.key];
  const spelling = typed && e.timeStamp - typedAt < 700;
  if (go !== undefined) move(go);
  else if (e.key === 'Enter' || (e.key === ' ' && !spelling)) choose();
  else if (e.key === 'Escape') close(true);
  else if (e.key.length === 1) {
    typed = (spelling ? typed : '') + e.key.toLowerCase(); typedAt = e.timeStamp;
    const rows = [...menu.children], n = typed.length > 1 ? at : at + 1;
    const i = rows.map((_, k) => (k + n) % rows.length).find((k) => rows[k].textContent.toLowerCase().startsWith(typed));
    if (i !== undefined) move(i);
  } else return;
  e.preventDefault();
}

addEventListener('pointerdown', (e) => {
  touch = e.pointerType === 'touch' && phone.matches;
  if (menu && !menu.contains(e.target) && word(e.target) !== from) close();
}, true);
addEventListener('mousedown', (e) => {
  const s = word(e.target);
  if (!s || e.button || touch) return;
  e.preventDefault();
  if (from === s) close(true); else { s.focus({ preventScroll: true }); open(s); }
}, true);
addEventListener('keydown', (e) => {
  const s = word(e.target);
  if (!s || e.metaKey || e.ctrlKey || ![' ', 'Enter', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
  e.preventDefault(); e.stopPropagation();
  open(s);
}, true);
// scrolling away closes it, but not the tail of a scroll that was already under way when it opened
addEventListener('scroll', () => { if (menu && Math.abs(from.getBoundingClientRect().top - top) > 4) close(true); }, true);
addEventListener('resize', () => close(true));
