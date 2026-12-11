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
