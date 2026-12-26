import { local } from '../storage.js';
import { smoothstep } from './math.js';
import { blend } from './light.js';

const FADE_MS = 2500;

// A URL can preview a scene without changing the visitor's preference. Keep
// that preference in memory too, in case the browser refuses storage writes.
export function createSetting(name, choices, find) {
    const key = 'beach-' + name;
    const saved = local.get(key);
    let preference = choices.includes(saved) ? saved : 'auto';
    let choice = fromURL(new URLSearchParams(location.search));
    let shown = null;
    let fade = null;

    function fromURL(params) {
        const requested = params.get(name);
        return choices.includes(requested) ? requested : preference;
    }

    function change(next, fadeIn) {
        if (next === choice) return false;
        choice = next;
        fade = fadeIn ? { from: shown, start: performance.now() } : null;
        document.dispatchEvent(new CustomEvent('beach:' + name, { detail: choice }));
        return true;
    }

    function choose(next, fadeIn) {
        if (!choices.includes(next)) return false;
        // The static path cannot capture a replacement for a WebGL snapshot.
        if (next !== preference) local.set('beach-still', null);
        preference = next;
        local.set(key, preference);
        // A manual choice supersedes just this URL parameter, including on reload.
        const url = new URL(location.href);
        if (url.searchParams.has(name)) {
            url.searchParams.delete(name);
            history.replaceState(history.state, '', url);
            // replaceState doesn't fire popstate. Keep relative links based
            // on the edited address if the reader starts a history traversal.
            document.dispatchEvent(new Event('paper:replace'));
        }
        return change(next, fadeIn);
    }

    function now() {
        shown = find(choice);
        if (!fade) return shown;
        const elapsed = performance.now() - fade.start;
        shown = blend(fade.from, shown, smoothstep(0, FADE_MS, elapsed));
        if (elapsed >= FADE_MS) fade = null;
        return shown;
    }

    return {
        now, choose,
        choice: () => choice,
        restore: params => change(fromURL(params), false),
        changing: () => fade !== null,
        settle() { fade = null; }
    };
}
