---
---
// Keep the canvas, sound, settings and header alive while replacing only the
// paper. Ordinary links still work on first load and without this module.
import { trackReading } from './reading.js?v={{ site.time | date: "%s" }}';

let sheet = document.querySelector('.wrapper > .sheet');
let page = new URL(location.href);
let request;
// A reload keeps the history entries but loses this document's map. Carry
// the offsets across that reload without affecting fresh visits to the URL.
const visitId = history.state?.paperVisit ?? performance.timeOrigin;
const storageKey = 'paper-scroll-' + visitId;
let positions = new Map();
try {
    const saved = sessionStorage.getItem(storageKey);
    if (saved) {
        positions = new Map(JSON.parse(saved));
        sessionStorage.removeItem(storageKey);
    }
} catch { /* In-memory history still works when storage is unavailable. */ }

let entry = history.state?.paperEntry || 0;
history.replaceState({ ...history.state, paperVisit: visitId, paperEntry: entry }, '');
history.scrollRestoration = 'manual';
if (positions.has(entry)) restoreScroll();
trackReading(sheet);

// Native fragment jumps create their own entries. Label those in place so
// Back after using the bookmark can restore the original reading position.
function changeEntry(url, target, nativeJump = false) {
    positions.set(entry, scrollY);
    document.querySelector('.share-dialog[open]')?.close();
    if (target === undefined) {
        target = entry + 1;
        positions.delete(target);
        const state = { paperVisit: visitId, paperEntry: target };
        if (nativeJump) history.replaceState({ ...history.state, ...state }, '');
        else history.pushState(state, '', url);
    }
    entry = target;
    page = url;
}

function restoreScroll() {
    const anchor = !positions.has(entry) && page.hash &&
        document.getElementById(decodeURIComponent(page.hash.slice(1)));
    if (anchor) anchor.scrollIntoView({ behavior: 'instant' });
    else scrollTo({ top: positions.get(entry) || 0, behavior: 'instant' });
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
    restoreScroll();
    trackReading(next);
    next.querySelector('main').focus({preventScroll: true});
}

async function visit(url, target) {
    if (request) request.abort();
    const controller = new AbortController();
    request = controller;
    try {
        const response = await fetch(url, {signal: controller.signal, mode: 'same-origin'});
        if (!response.ok || response.redirected) throw new Error('Use normal navigation');
        const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
        if (controller.signal.aborted) return;
        // Leave non-blog documents and newer deployments to the browser.
        if (!doc.querySelector('.wrapper > .sheet .paper') ||
            doc.querySelector('link[rel="stylesheet"]')?.href !== document.querySelector('link[rel="stylesheet"]').href) {
            throw new Error('Incompatible page');
        }
        display(doc, url, target);
    } catch (error) {
        if (controller.signal.aborted) return;
        if (target !== undefined || location.href === url.href) location.replace(url);
        else location.assign(url);
    } finally {
        if (request === controller) request = null;
    }
}

document.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey ||
        event.shiftKey || event.altKey) return;
    const link = event.target.closest('a[href]');
    if (!link || link.target || link.hasAttribute('download')) return;
    const url = new URL(link.href);
    if (url.origin !== location.origin || !url.pathname.endsWith('/') || url.search) return;
    if (url.pathname === page.pathname) {
        if (request) request.abort();
        if (url.hash) return;
        event.preventDefault();
        if (url.href !== location.href) changeEntry(url);
        scrollTo(0, 0);
        return;
    }
    event.preventDefault();
    visit(url);
});

addEventListener('popstate', event => {
    if (request) request.abort();
    const url = new URL(location.href);
    const target = event.state?.paperEntry;
    if (url.pathname !== page.pathname) return visit(url, target ?? 0);
    changeEntry(url, target, true);
    if (target !== undefined) restoreScroll();
});
addEventListener('pagehide', () => {
    if (request) request.abort();
    positions.set(entry, scrollY);
    try {
        sessionStorage.setItem(storageKey, JSON.stringify([...positions]));
    } catch { /* Storage can be disabled or full. */ }
});
