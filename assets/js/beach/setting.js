---
# Jekyll stamps the build into the imports below, so a browser never
# mixes modules from two versions of the site.
---
/*
 * Something about the beach the visitor can pick: the scene or the weather.
 * The choice is remembered (localStorage, beach-<name>), ?<name>= in the
 * address overrides it, and a new one fades in like the light changing.
 */
import { smoothstep } from './util.js?v={{ site.time | date: "%s" }}';
import { blend } from './light.js?v={{ site.time | date: "%s" }}';

const FADE_MS = 2500;

// find gives the scene or weather a choice stands for; 'auto', the first
// choice, stands for different ones over time.
export function createSetting(name, choices, find) {
    const key = 'beach-' + name;
    let choice = remembered();
    let shown = null;
    let fade = null;                     // { from, start } while it is changing

    function remembered() {
        const requested = new URLSearchParams(location.search).get(name);
        if (requested !== 'auto' && choices.includes(requested)) return requested;
        try {
            const saved = localStorage.getItem(key);
            if (choices.includes(saved)) return saved;
        } catch { /* storage unavailable */ }
        return 'auto';
    }

    function remember() {
        try {
            localStorage.setItem(key, choice);
        } catch { /* storage unavailable */ }
        // The address would override the choice on reload.
        const url = new URL(location.href);
        if (!url.searchParams.has(name)) return;
        url.searchParams.delete(name);
        history.replaceState(history.state, '', url);
    }

    return {
        choice: () => choice,
        changing: () => fade !== null,
        // As it is right now: part of the way there while it is changing.
        now() {
            shown = find(choice);
            if (!fade) return shown;
            const elapsed = performance.now() - fade.start;
            shown = blend(fade.from, shown, smoothstep(0, FADE_MS, elapsed));
            if (elapsed >= FADE_MS) fade = null;
            return shown;
        },
        // Whether next is a new choice, and so has been taken up.
        choose(next, fadeIn) {
            if (next === choice || !choices.includes(next)) return false;
            choice = next;
            remember();
            fade = fadeIn ? { from: shown, start: performance.now() } : null;
            document.dispatchEvent(new CustomEvent('beach:' + name, { detail: choice }));
            return true;
        },
        settle() {
            fade = null;
        }
    };
}
