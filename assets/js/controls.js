/*
 * The scene panel and zen mode (markup in _includes/scene-controls.html).
 *
 * - The sun button in the header opens the panel: pick the scene (auto
 *   follows local time) and the weather (auto changes daily), turn the surf
 *   sound on or off, or go into zen mode.
 * - Zen mode puts the page away and leaves the beach. A small dock appears
 *   while the pointer moves and fades, with the cursor, when it rests.
 *   Esc or "back to the page" returns.
 */
(function () {
    'use strict';

    var root = document.documentElement;
    var panel = document.getElementById('scene-panel');
    var dock = document.querySelector('.zen-dock');
    var openButton = document.querySelector('.scene-button');
    var beach = window.Beach;
    var sound = window.SurfSound;
    if (!panel || !dock || !openButton || !panel.showPopover) return;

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
            button.textContent = 'sound: ' + (isOn ? 'on' : 'off');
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

    openButton.closest('li').hidden = false;

    // Hang the panel under the button, kept on screen.
    function placePanel() {
        var button = openButton.getBoundingClientRect();
        var width = panel.offsetWidth;
        var header = openButton.closest('header').getBoundingClientRect();
        var top = Math.min(header.bottom + 8, window.innerHeight - panel.offsetHeight - 12);
        panel.style.top = Math.round(Math.max(12, top)) + 'px';
        panel.style.left = Math.round(Math.max(16, Math.min(button.right + 10 - width, window.innerWidth - width - 16))) + 'px';
    }

    panel.addEventListener('toggle', function (event) {
        if (event.newState === 'open') placePanel();
    });
    window.addEventListener('resize', function () {
        if (panel.matches(':popover-open')) placePanel();
    });
    // The panel stays put while the header scrolls away, so close it.
    window.addEventListener('scroll', function () {
        if (panel.matches(':popover-open')) panel.hidePopover();
    }, { passive: true });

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
})();
