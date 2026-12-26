// Keep the canvas, sound, settings and header alive while replacing only the
// paper. Ordinary links still work on first load and without this module.
import { session } from './storage.js';
import { readingPosition, restorePosition, trackReading } from './reading.js';

let sheet = document.querySelector('.wrapper > .sheet');
let page = new URL(location.href);
let request;
let fragmentJump;

// A reload keeps the history entries but loses this document's map. Carry
// the offsets across that reload without affecting fresh visits to the URL.
const visitId = history.state?.paperVisit ?? performance.timeOrigin;
const storageKey = 'paper-scroll-' + visitId;
const positions = loadPositions();
let entry = history.state?.paperEntry ?? 0;

function loadPositions() {
    const records = session.getJSON(storageKey);
    const saved = new Map();
    if (!Array.isArray(records)) return saved;
    for (const pair of records) {
        if (!Array.isArray(pair)) continue;
        const [index, value] = pair;
        // Older versions saved the offset alone. Keep a valid offset
        // even if the optional focus information is missing or damaged.
        const top = typeof value === 'number' ? value : value?.top;
        if (!Number.isSafeInteger(index) || !Number.isFinite(top)) continue;
        const position = { top };
        if (Number.isSafeInteger(value?.link) && typeof value.href === 'string') {
            position.link = value.link;
            position.href = value.href;
        }
        saved.set(index, position);
    }
    return saved;
}

// Native fragment jumps create their own entries. Label those in place so
// Back after using the bookmark can restore the original reading position.
function changeEntry(url, target, nativeJump = false) {
    const jump = nativeJump && target === undefined && fragmentJump?.href === url.href ? fragmentJump : null;
    positions.set(entry, jump?.position ?? readingPosition(sheet));
    fragmentJump = null;
    if (target === undefined) {
        // During a slow Back or Forward, the address bar has already moved
        // while the old sheet is still clickable. Branch from the browser's
        // entry so the new page doesn't overwrite a saved reading position.
        // Repeating the current hash replaces its entry and keeps Forward.
        target = jump?.repeated ? entry : (history.state?.paperEntry ?? entry) + 1;
        positions.delete(target);
        const state = { paperVisit: visitId, paperEntry: target };
        if (nativeJump) {
            history.replaceState({ ...history.state, ...state }, '');
            // WebKit creates fragment entries with automatic scrolling. It
            // would otherwise move the outgoing sheet before we save it.
            history.scrollRestoration = 'manual';
        } else history.pushState(state, '', url);
    }
    entry = target;
    page = new URL(location.href);
    if (!nativeJump) document.dispatchEvent(new CustomEvent('paper:change'));
}

function updateHead(doc) {
    document.title = doc.title;
    const meta = 'link[rel="canonical"], meta[name="description"], meta[property^="og:"], meta[name^="twitter:"]';
    document.head.querySelectorAll(meta).forEach(node => node.remove());
    document.head.append(...doc.head.querySelectorAll(meta));

    // Preserve the live controls, including the popover's focus target.
    const title = document.querySelector('.header__title');
    const incoming = doc.querySelector('.header__title');
    if (title.tagName !== incoming.tagName) title.replaceWith(incoming);
    const current = doc.querySelector('.header nav a[aria-current]');
    document.querySelectorAll('.header nav a').forEach(link => {
        if (current && link.pathname === current.pathname) {
            link.setAttribute('aria-current', current.getAttribute('aria-current'));
        } else link.removeAttribute('aria-current');
    });
}

function display(doc, url, target) {
    const next = doc.querySelector('.wrapper > .sheet');
    changeEntry(url, target);
    sheet.replaceWith(next);
    sheet = next;
    updateHead(doc);
    restorePosition(sheet, page.hash, positions.get(entry));
}

async function fetchPage(url, signal) {
    const response = await fetch(url, { signal, mode: 'same-origin' });
    if (!response.ok || response.redirected) return null;
    const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
    // Leave non-blog documents and newer deployments to the browser.
    const style = 'link[rel="stylesheet"]';
    if (!doc.querySelector('.wrapper > .sheet > main.paper') || !doc.querySelector('.header__title') ||
        doc.querySelector(style)?.href !== document.querySelector(style).href) return null;
    return doc;
}

async function visit(url, target) {
    request?.abort();
    const controller = new AbortController();
    request = controller;
    const doc = await fetchPage(url, controller.signal).catch(() => null);
    if (request === controller) request = null;
    if (controller.signal.aborted) return;
    if (doc) {
        display(doc, url, target);
        return;
    }

    // History already changed the address. Replacing it with the same
    // fragment URL can fire popstate again and loop on a failed fetch.
    if (location.href === url.href) location.reload();
    else location.assign(url);
}

function followLink(event) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey ||
        event.shiftKey || event.altKey) return;
    const link = event.target.closest('a[href]');
    if (!link || link.target || link.hasAttribute('download')) return;
    // During a slow history traversal, #links belong to the visible sheet,
    // even though the browser already resolves them against the destination.
    const traversing = page.pathname !== location.pathname;
    const base = traversing ? page : location;
    const url = new URL(link.getAttribute('href'), base.href);
    if (url.origin !== location.origin) return;
    const sameSheet = url.pathname === page.pathname;
    const fragment = sameSheet && url.hash && url.search === base.search;
    if (fragment && !traversing) {
        // WebKit can scroll before popstate. Save the position first,
        // then let the browser handle focus, :target and scrolling.
        request?.abort();
        fragmentJump = {
            href: url.href, position: readingPosition(sheet), repeated: url.href === location.href
        };
        return;
    }
    if (!fragment && (!url.pathname.endsWith('/') || url.search)) return;
    event.preventDefault();
    if (!sameSheet) return visit(url);
    request?.abort();
    if (url.href !== location.href) changeEntry(url);
    if (url.hash) restorePosition(sheet, url.hash);
    else scrollTo(0, 0);
}

function traverseHistory(event) {
    request?.abort();
    const url = new URL(location.href);
    const target = event.state?.paperEntry;
    if (url.pathname !== page.pathname) return visit(url, target ?? 0);
    changeEntry(url, target, true);
    if (target !== undefined) restorePosition(sheet, page.hash, positions.get(entry));
}

function savePositions() {
    request?.abort();
    positions.set(entry, readingPosition(sheet));
    session.set(storageKey, JSON.stringify([...positions]));
}

function start() {
    // Back can change the address before the deferred module runs after a
    // reload. The navigation entry still identifies the HTML we received.
    // Leave the saved offsets intact for the document the reader requested.
    const [navigation] = performance.getEntriesByType('navigation');
    if (navigation && new URL(navigation.name).pathname !== page.pathname) {
        location.reload();
        return;
    }

    session.set(storageKey, null);
    history.replaceState({ ...history.state, paperVisit: visitId, paperEntry: entry }, '');
    history.scrollRestoration = 'manual';
    if (positions.has(entry)) restorePosition(sheet, page.hash, positions.get(entry));
    else trackReading(sheet);

    document.addEventListener('click', followLink);
    document.addEventListener('paper:replace', () => {
        if (page.pathname === location.pathname) page = new URL(location.href);
    });
    addEventListener('popstate', traverseHistory);
    addEventListener('pagehide', savePositions);
}

start();
