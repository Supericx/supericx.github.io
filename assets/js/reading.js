// Bookmark the reader's position on the sheet. The last paragraph, rather
// than the links underneath it, sets the end of the reading range.
(function () {
    'use strict';
    var mark = document.querySelector('.bookmark');
    var text = document.querySelector('.prose');
    if (!mark || !text) return;
    var link = mark.querySelector('a');
    var label = link.querySelector('span');
    var end = 0;
    var previous = -1;

    function update() {
        if (end <= 0) return;
        var percent = Math.round(100 * Math.min(1, Math.max(0, scrollY / end)));
        if (percent === previous) return;
        previous = percent;
        label.textContent = percent + '%';
        link.setAttribute('aria-label', percent + '% read. Back to top');
        mark.style.setProperty('--read', percent + '%');
    }

    function measure() {
        end = text.getBoundingClientRect().bottom + scrollY - innerHeight;
        mark.hidden = end <= 0;
        update();
    }

    addEventListener('scroll', update, { passive: true });
    addEventListener('resize', measure);
    addEventListener('pageshow', measure);
    if (window.ResizeObserver) new ResizeObserver(measure).observe(mark.parentElement);
    measure();
})();
