// The header menu works natively. Add positioning, scene controls and
// Zen mode here, keeping the sound and graphics independently optional.
const root = document.documentElement;
const panel = document.getElementById('scene-panel');
const dock = document.querySelector('.zen-dock');
const sceneButton = document.querySelector('.scene-button');
const menuButton = document.querySelector('.menu-button');
const links = document.getElementById('site-links');
const wrapper = document.querySelector('.wrapper');

function each(selector, callback) {
    document.querySelectorAll(selector).forEach(callback);
}

// Back changes the URL before the next sheet has arrived. Dismiss any
// controls opened during the fetch when the destination is ready, too.
function onNavigation(dismiss) {
    addEventListener('popstate', dismiss);
    document.addEventListener('paper:change', dismiss);
}

// Popovers open just under their button, kept inside the window.
function anchor(popup, trigger) {
    let openedAt;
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
    // WebKit can open a menu before focus scrolls its trigger into view.
    // Anchor it once the trigger is visible. Later scrolling dismisses it.
    function rememberPosition() {
        const { top, bottom } = trigger.getBoundingClientRect();
        openedAt = top < 0 || bottom > innerHeight ? null : scrollY;
    }
    popup.addEventListener('beforetoggle', event => {
        if (event.newState === 'open') rememberPosition();
    });
    popup.addEventListener('toggle', place);
    place();
    // The pause control can appear while the panel is already open.
    if (window.ResizeObserver) new ResizeObserver(place).observe(popup);
    addEventListener('resize', place);
    addEventListener('scroll', () => {
        if (!popup.matches(':popover-open')) return;
        if (openedAt === null) {
            rememberPosition();
            place();
        } else if (scrollY !== openedAt) close();
    }, { passive: true });
    onNavigation(close);
}
if ('showPopover' in links) anchor(links, menuButton);

// ---- the scene panel

if ('showPopover' in panel) {
    panel.hidden = false;
    sceneButton.hidden = false;
    anchor(panel, sceneButton);
}

function connectPresets(key, current, choose) {
    const buttons = document.querySelectorAll('button[data-' + key + ']');
    function reflect(value) {
        for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset[key] === value));
    }
    for (const button of buttons) button.addEventListener('click', () => choose(button.dataset[key]));
    document.addEventListener('beach:' + key, event => reflect(event.detail));
    reflect(current);
}

function connectBeach(beach) {
    connectPresets('scene', beach.scene(), beach.setScene);
    connectPresets('weather', beach.weather(), beach.setWeather);
    function showPause() {
        const paused = beach.paused();
        each('[data-pause]', button => {
            button.toggleAttribute('data-paused', paused);
            button.textContent = paused ? 'Play waves' : 'Pause waves';
        });
    }
    each('[data-pause]', button => button.addEventListener('click', () => beach.setPaused(!beach.paused())));
    document.addEventListener('beach:paused', showPause);
    showPause();
}

// A failed download leaves just that feature hidden. Start the menu and the
// two optional modules independently, even on a slow connection.
const presets = '.scene-options, .scene-panel__label, [data-pause]';
each(presets + ', [data-sound]', button => { button.hidden = true; });
let activeBeach;
import('./beach/start.js').then(({ beach }) => {
    activeBeach = beach;
    connectBeach(beach);
    each(presets, element => { element.hidden = false; });
}, error => console.warn('Beach controls unavailable', error));

if ('showPopover' in panel) {
    import('./surf-sound.js').then(({ createSurfSound }) => {
        const sound = createSurfSound({
            rainLevel: () => activeBeach?.rain() ?? 0,
            onChange: on => each('[data-sound]', button => button.setAttribute('aria-pressed', String(on)))
        });
        if (!sound) return;
        each('[data-sound]', button => {
            button.addEventListener('click', sound.toggle);
            button.hidden = false;
        });
    }, error => console.warn('Surf sound unavailable', error));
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
        if ((matchMedia('(hover: hover)').matches && dock.matches(':hover')) || dock.querySelector(':focus-visible')) wake();
        else root.classList.add('zen-idle');
    }, IDLE_MS);
}

function enterZen() {
    if (panel.matches(':popover-open')) panel.hidePopover();
    wrapper.inert = true;
    dock.inert = false;
    root.classList.add('zen');
    wake();
    WAKE_EVENTS.forEach(type => addEventListener(type, wake, true));
    dock.focus({ preventScroll: true });
}

function exitZen() {
    if (!root.classList.contains('zen')) return;
    dock.inert = true;
    wrapper.inert = false;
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
onNavigation(exitZen);
