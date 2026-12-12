/*
 * Header navigation, the scene panel and zen mode.
 *
 * - The sun button in the header opens the panel: pick the scene (auto
 *   follows local time) and the weather (auto changes daily), turn the surf
 *   sound on or off, or go into zen mode.
 * - Zen mode puts the page away and leaves the beach. A small dock appears
 *   while the pointer moves and fades, with the cursor, when it rests.
 *   Esc or "Back to page" returns.
 */
(function () {
    'use strict';

    var root = document.documentElement;
    var panel = document.getElementById('scene-panel');
    var dock = document.querySelector('.zen-dock');
    var openButton = document.querySelector('.scene-button');
    var beach = window.Beach;
    var sound = window.SurfSound;
    if (!panel || !dock || !openButton) return;

    var menu = document.querySelector('.menu-button');
    var links = document.getElementById('site-links');
    var compact = matchMedia('(max-width: 599px)');

    // Keep a single set of real links for keyboard, touch and normal
    // browser navigation. At rest the highlight returns to the current page.
    function highlight(link) {
        if (links.hasAttribute('popover')) return;
        // On first entry the fill appears under the pointer. Only travel
        // across the bar when there is already a visible selection.
        links.classList.toggle('is-sliding', !!link && links.style.getPropertyValue('--visible') === '1');
        if (link) {
            links.style.setProperty('--x', link.offsetLeft + 'px');
            links.style.setProperty('--width', link.offsetWidth + 'px');
        }
        links.style.setProperty('--scale', link ? '1' : '.88');
        links.style.setProperty('--visible', link ? '1' : '0');
    }

    function currentLink() {
        var current = links.querySelector('[aria-current]');
        var label = current ? current.textContent.trim() : 'Menu';
        menu.querySelector('span').textContent = label;
        menu.setAttribute('aria-label', current ? label + ', open navigation menu' : label);
        highlight(links.querySelector(':focus-visible, a:active') || current);
    }

    function layout() {
        var popup = compact.matches && !!links.showPopover;
        links.classList.remove('is-ready');
        links.toggleAttribute('popover', popup);
        links.classList.toggle('glass', popup);
        // The desktop list is positioned relative to its place in the bar.
        links.style.removeProperty('left');
        links.style.removeProperty('top');
        menu.hidden = !popup;
        currentLink();
        if (!popup) links.classList.add('is-ready');
    }
    layout();
    compact.addEventListener('change', layout);
    new MutationObserver(currentLink).observe(links, {
        subtree: true, attributes: true, attributeFilter: ['aria-current']
    });
    if (window.ResizeObserver) new ResizeObserver(currentLink).observe(links);
    links.addEventListener('pointerover', function (event) {
        var link = event.target.closest('a');
        if (link) highlight(link);
    });
    links.addEventListener('pointerleave', currentLink);
    links.addEventListener('focusin', function (event) { highlight(event.target.closest('a')); });
    links.addEventListener('focusout', function () { queueMicrotask(currentLink); });

    if (!panel.showPopover) {
        panel.hidden = true;
        return;
    }

    function each(selector, callback) {
        Array.prototype.forEach.call(document.querySelectorAll(selector), callback);
    }

    // ------------------------------------------------------------ scene

    function showScene(name) {
        each('[data-scene]', function (button) {
            button.setAttribute('aria-pressed', String(button.dataset.scene === name));
        });
    }

    function showWeather(name) {
        each('[data-weather]', function (button) {
            button.setAttribute('aria-pressed', String(button.dataset.weather === name));
        });
    }

    if (beach) {
        each('[data-scene]', function (button) {
            button.addEventListener('click', function () {
                beach.setScene(button.dataset.scene);
            });
        });
        document.addEventListener('beach:scene', function (event) {
            showScene(event.detail);
        });
        showScene(beach.scene());

        each('[data-weather]', function (button) {
            button.addEventListener('click', function () {
                beach.setWeather(button.dataset.weather);
            });
        });
        document.addEventListener('beach:weather', function (event) {
            showWeather(event.detail);
        });
        showWeather(beach.weather());
    } else {
        // No WebGL: the CSS gradient can't change, so offer no choice.
        // (The weather options share these containers and labels.)
        each('.scene-options, .scene-panel__label', function (element) {
            element.hidden = true;
        });
    }

    // ------------------------------------------------------------ sound

    function showSound(isOn) {
        each('[data-sound]', function (button) {
            button.setAttribute('aria-pressed', String(isOn));
        });
    }

    if (sound) {
        each('[data-sound]', function (button) {
            button.addEventListener('click', sound.toggle);
        });
        document.addEventListener('surf:sound', function (event) {
            showSound(event.detail);
        });
        showSound(sound.isOn());
    } else {
        each('[data-sound]', function (button) {
            button.hidden = true;
        });
    }

    // ------------------------------------------------------------ panel

    openButton.hidden = false;

    var reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
    function anchorPopup(popup, trigger) {
        function place() {
            if (!popup.matches(':popover-open') || !trigger.offsetWidth) return;
            var button = trigger.getBoundingClientRect();
            var width = popup.offsetWidth, height = popup.offsetHeight;
            var left = Math.round(Math.max(16, Math.min(button.right - width, innerWidth - width - 16)));
            var top = Math.round(Math.max(12, Math.min(button.bottom + 10, innerHeight - height - 12)));
            popup.style.left = left + 'px';
            popup.style.top = top + 'px';
            var dx = button.left + (button.width - width) / 2 - left;
            var dy = button.top + (button.height - height) / 2 - top;
            var from = 'translate(' + dx + 'px,' + dy + 'px) scale(' +
                button.width / width + ',' + button.height / height + ')';
            popup.style.setProperty('--from-button', from);
            return from;
        }
        // A popover can only be measured after it has entered the top layer.
        // Start the spring there, before the first paint, from the button's bounds.
        function reveal() {
            var from = place();
            if (!from || reduceMotion.matches) return;
            popup.animate([{ transform: from, borderRadius: '50%' }, { transform: 'none', borderRadius: '27px' }],
                { duration: 350, easing: 'cubic-bezier(.22, 1.2, .38, 1)' });
            popup.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 115, easing: 'ease-out' });
        }
        function close() {
            if (popup.matches(':popover-open')) popup.hidePopover();
        }
        popup.addEventListener('beforetoggle', function (event) {
            if (event.newState === 'open') requestAnimationFrame(reveal);
        });
        window.addEventListener('resize', place);
        window.addEventListener('scroll', close, { passive: true });
        window.addEventListener('popstate', close);
    }
    anchorPopup(panel, openButton);
    anchorPopup(links, menu);
    links.addEventListener('click', function (event) {
        if (event.target.closest('a') && links.matches(':popover-open')) links.hidePopover();
    });

    // ------------------------------------------------------------ zen

    var IDLE_MS = 2500;
    var idleTimer = null;

    function wake(event) {
        // A tap includes a synthetic pointermove. Let the click land on the
        // page before revealing controls that would otherwise steal the tap.
        if (event && event.type === 'pointermove' && event.pointerType === 'touch') return;
        root.classList.remove('zen-idle');
        clearTimeout(idleTimer);
        idleTimer = setTimeout(function () {
            // Stay while the pointer is on the dock or it's in use from the keyboard.
            if (dock.matches(':hover') || dock.querySelector(':focus-visible')) wake();
            else root.classList.add('zen-idle');
        }, IDLE_MS);
    }

    function enterZen() {
        if (panel.matches(':popover-open')) panel.hidePopover();
        root.classList.add('zen');
        wake();
        ['pointermove', 'click', 'keydown'].forEach(function (type) {
            window.addEventListener(type, wake, true);
        });
        dock.focus({ preventScroll: true });
    }

    function exitZen() {
        if (!root.classList.contains('zen')) return;
        root.classList.remove('zen', 'zen-idle');
        clearTimeout(idleTimer);
        ['pointermove', 'click', 'keydown'].forEach(function (type) {
            window.removeEventListener(type, wake, true);
        });
        openButton.focus({ preventScroll: true });
    }

    each('[data-zen]', function (button) {
        button.addEventListener('click', enterZen);
    });
    each('[data-zen-exit]', function (button) {
        button.addEventListener('click', exitZen);
    });
    window.addEventListener('keydown', function (event) {
        if (event.key === 'Escape') exitZen();
    });
    // History navigation reuses the header. Reveal the destination even
    // when the reader goes Back with the panel open or in zen mode.
    window.addEventListener('popstate', exitZen);
})();
