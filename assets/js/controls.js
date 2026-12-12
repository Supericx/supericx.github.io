/*
 * Header navigation, the scene panel and zen mode.
 *
 * - Below 600px the header's links fold into a menu (a popover) under a
 *   button that names the current page.
 * - The sun button opens the scene panel: pick the scene (auto follows local
 *   time) and the weather (auto changes daily), turn the surf sound on or
 *   off, or go into zen mode.
 * - Zen mode puts the page away and leaves the beach. A small dock appears
 *   while the pointer moves and fades, with the cursor, when it rests.
 *   Esc or "Back to page" returns.
 */
const root = document.documentElement;
const panel = document.getElementById('scene-panel');
const dock = document.querySelector('.zen-dock');
const sceneButton = document.querySelector('.scene-button');
const menuButton = document.querySelector('.menu-button');
const links = document.getElementById('site-links');
const beach = window.Beach;
const sound = window.SurfSound;

function each(selector, callback) {
    document.querySelectorAll(selector).forEach(callback);
}

// ---- the menu on phones

const compact = matchMedia('(max-width: 599.98px)');

// The menu button names the current page (pages.js moves aria-current).
function labelMenu() {
    const current = links.querySelector('[aria-current]');
    const label = current ? current.textContent.trim() : 'Menu';
    menuButton.querySelector('span').textContent = label;
    menuButton.setAttribute('aria-label', current ? label + ', open navigation menu' : label);
}

function layout() {
    const fold = compact.matches && 'showPopover' in links;
    links.toggleAttribute('popover', fold);
    links.classList.toggle('glass', fold);
    menuButton.hidden = !fold;
    labelMenu();
}

layout();
compact.addEventListener('change', layout);
new MutationObserver(labelMenu).observe(links, {
    subtree: true, attributes: true, attributeFilter: ['aria-current']
});
links.addEventListener('click', event => {
    if (event.target.closest('a') && links.matches(':popover-open')) links.hidePopover();
});

// Popovers open just under their button, kept inside the window.
function anchor(popup, trigger) {
    function place() {
        if (!popup.matches(':popover-open')) return;
        const button = trigger.getBoundingClientRect();
        const left = Math.max(16, Math.min(button.right - popup.offsetWidth, innerWidth - popup.offsetWidth - 16));
        const top = Math.max(12, Math.min(button.bottom + 8, innerHeight - popup.offsetHeight - 12));
        popup.style.left = Math.round(left) + 'px';
        popup.style.top = Math.round(top) + 'px';
    }
    function close() {
        if (popup.matches(':popover-open')) popup.hidePopover();
    }
    popup.addEventListener('toggle', place);
    addEventListener('resize', place);
    addEventListener('scroll', close, { passive: true });
    addEventListener('popstate', close);
}
anchor(links, menuButton);

// ---- the scene panel

if ('showPopover' in panel) {
    sceneButton.hidden = false;
    anchor(panel, sceneButton);
} else {
    panel.hidden = true;
}

function press(selector, key, value) {
    each(selector, button => button.setAttribute('aria-pressed', String(button.dataset[key] === value)));
}

if (beach) {
    each('[data-scene]', button => button.addEventListener('click', () => beach.setScene(button.dataset.scene)));
    each('[data-weather]', button => button.addEventListener('click', () => beach.setWeather(button.dataset.weather)));
    document.addEventListener('beach:scene', event => press('[data-scene]', 'scene', event.detail));
    document.addEventListener('beach:weather', event => press('[data-weather]', 'weather', event.detail));
    press('[data-scene]', 'scene', beach.scene());
    press('[data-weather]', 'weather', beach.weather());
} else {
    // No WebGL: the CSS gradient can't change, so offer no choice.
    each('.scene-options, .scene-panel__label', element => { element.hidden = true; });
}

if (sound) {
    const showSound = isOn => each('[data-sound]', button => button.setAttribute('aria-pressed', String(isOn)));
    each('[data-sound]', button => button.addEventListener('click', sound.toggle));
    document.addEventListener('surf:sound', event => showSound(event.detail));
    showSound(sound.isOn());
} else {
    each('[data-sound]', button => { button.hidden = true; });
}

// ---- zen mode

const IDLE_MS = 2500;
const WAKE_EVENTS = ['pointermove', 'click', 'keydown'];
let idleTimer;

function wake(event) {
    // A tap includes a synthetic pointermove. Let the click land on the
    // page before revealing controls that would otherwise steal the tap.
    if (event?.type === 'pointermove' && event.pointerType === 'touch') return;
    root.classList.remove('zen-idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
        // Stay while the pointer is on the dock or it's in use from the keyboard.
        if (dock.matches(':hover') || dock.querySelector(':focus-visible')) wake();
        else root.classList.add('zen-idle');
    }, IDLE_MS);
}

function enterZen() {
    if (panel.matches(':popover-open')) panel.hidePopover();
    root.classList.add('zen');
    wake();
    WAKE_EVENTS.forEach(type => addEventListener(type, wake, true));
    dock.focus({ preventScroll: true });
}

function exitZen() {
    if (!root.classList.contains('zen')) return;
    root.classList.remove('zen', 'zen-idle');
    clearTimeout(idleTimer);
    WAKE_EVENTS.forEach(type => removeEventListener(type, wake, true));
    sceneButton.focus({ preventScroll: true });
}

each('[data-zen]', button => button.addEventListener('click', enterZen));
each('[data-zen-exit]', button => button.addEventListener('click', exitZen));
addEventListener('keydown', event => {
    if (event.key === 'Escape') exitZen();
});
// pages.js keeps the header across pages: reveal the destination even when
// the reader goes Back from zen mode.
addEventListener('popstate', exitZen);
