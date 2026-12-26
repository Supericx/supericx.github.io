// Measure the last paragraph, excluding navigation below it. Observe only
// the current sheet and release the old one as soon as a new page arrives.
let mark, text, end, previous;
const observer = window.ResizeObserver && new ResizeObserver(measure);

function update() {
    if (!mark || end <= 0) return;
    const percent = Math.round(100 * Math.min(1, Math.max(0, scrollY / end)));
    if (percent === previous) return;
    previous = percent;
    mark.querySelector('span').textContent = percent + '%';
    mark.querySelector('a').setAttribute('aria-label', percent + '% read. Back to top');
    mark.style.setProperty('--read', percent + '%');
}

function measure() {
    if (!mark) return;
    end = text.getBoundingClientRect().bottom + scrollY - innerHeight;
    mark.hidden = end <= 0;
    update();
}

export function trackReading(sheet) {
    if (observer) observer.disconnect();
    mark = sheet.querySelector('.bookmark');
    text = sheet.querySelector('.prose');
    previous = -1;
    if (mark && observer) observer.observe(sheet);
    measure();
}

addEventListener('scroll', update, { passive: true });
addEventListener('resize', measure);
addEventListener('pageshow', measure);

// The sheet is replaced on each visit. Remember which link had focus so
// Back lets a keyboard reader keep tabbing from the item they opened.
export function readingPosition(sheet) {
    const active = sheet.querySelector('a[href]:focus');
    if (!active) return { top: scrollY };
    const link = [...sheet.querySelectorAll('a[href]')].indexOf(active);
    return { top: scrollY, link, href: active.getAttribute('href') };
}

function fragmentTarget(hash) {
    if (!hash) return null;
    let id = hash.slice(1);
    try { id = decodeURIComponent(id); } catch { /* A literal % is valid in an id. */ }
    return document.getElementById(id);
}

function previousLink(sheet, saved) {
    if (!saved?.href) return null;
    const links = sheet.querySelectorAll('a[href]');
    const link = links[saved.link];
    if (link?.getAttribute('href') === saved.href) return link;
    // A new post may have shifted the archive between visits.
    return [...links].find(item => item.getAttribute('href') === saved.href);
}

export function restorePosition(sheet, hash, saved) {
    const anchor = fragmentTarget(hash);
    if (!saved && anchor) anchor.scrollIntoView({ behavior: 'instant' });
    else scrollTo({ top: saved?.top ?? 0, behavior: 'instant' });
    trackReading(sheet);

    const focus = previousLink(sheet, saved) || anchor || sheet.querySelector('main');
    // A section or heading can take focus without joining the tab order.
    if (focus === anchor && focus.tabIndex < 0) focus.tabIndex = -1;
    focus.focus({ preventScroll: true });
}
