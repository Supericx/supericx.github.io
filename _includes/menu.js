// Inline immediately after the header. Native popovers work while the
// optional modules download. Without popover support, keep the links inline.
(() => {
    const links = document.getElementById('site-links');
    if (!('showPopover' in links)) return;

    // Keep the menu still until controls.js shows the scene button or fails.
    const scene = document.querySelector('.scene-button');
    scene.classList.add('is-loading');
    document.addEventListener('DOMContentLoaded', () => scene.classList.remove('is-loading'), { once: true });

    const button = document.querySelector('.menu-button');
    const compact = matchMedia('(max-width: 599.98px)');
    function layout() {
        links.toggleAttribute('popover', compact.matches);
        links.classList.toggle('glass', compact.matches);
        button.hidden = !compact.matches;
    }

    function label() {
        const current = links.querySelector('[aria-current]');
        const title = current ? current.textContent.trim() : 'Menu';
        button.querySelector('span').textContent = title;
        button.setAttribute('aria-label', current ? title + ', open navigation menu' : title);
    }

    label();
    layout();
    compact.addEventListener('change', layout);
    new MutationObserver(label).observe(links, {
        subtree: true, attributes: true, attributeFilter: ['aria-current']
    });
    links.addEventListener('click', event => {
        if (event.target.closest('a') && links.hasAttribute('popover')) links.hidePopover();
    });
})();
