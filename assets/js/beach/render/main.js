// Only this module schedules frames. A pause, tab change or restored
// WebGL context goes through sync(), so at most one loop can be active.
import { session } from '../../storage.js';
import { createPipeline } from './pipeline.js';
import { createFrameClock } from './quality.js';

const COMPILE_TIMEOUT_MS = 6000;

export function createBeach(canvas, context, { sample, changing, paused, display }) {
    let started = false;
    let contextLost = false;
    let nextFrame;
    let request = null;
    let timeout;
    const pipeline = createPipeline(canvas, context, () => paused() || contextLost);

    function draw(frame = null) {
        if (!started || contextLost || document.hidden) return false;
        try {
            pipeline.render(frame, changing());
            return true;
        } catch (error) {
            // A driver can accept WebGL but fail to link a particular shader.
            contextLost = true;
            display(false);
            if (!context.isContextLost()) context.getExtension('WEBGL_lose_context')?.loseContext();
            console.warn('Using a static beach:', error.message);
            return false;
        }
    }

    // A paused scene needs one complete picture when the light changes.
    function refresh() {
        if (pipeline.setScene(sample()) && paused()) draw();
    }

    // A resize notification alone doesn't mean the drawing buffer changed.
    // Check again on return from a hidden tab, including a move between screens.
    let viewport = {};
    function updateViewport() {
        const { innerWidth: width, innerHeight: height, devicePixelRatio: ratio } = window;
        if (viewport.width === width && viewport.height === height && viewport.ratio === ratio) return false;
        viewport = { width, height, ratio };
        pipeline.invalidateSize();
        return true;
    }

    function sync() {
        if (request !== null) cancelAnimationFrame(request);
        request = null;
        if (document.hidden) return;
        updateViewport();
        pipeline.setScene(sample());
        if (!draw()) return;
        display(true);
        if (!paused()) {
            nextFrame = createFrameClock();
            request = requestAnimationFrame(loop);
        }
    }

    function loop(now) {
        if (paused() || document.hidden || contextLost) return;
        const frame = nextFrame(now);
        if (frame) {
            if (changing()) pipeline.setScene(sample());
            if (!draw(frame)) return;
        }
        request = requestAnimationFrame(loop);
    }

    addEventListener('resize', () => {
        if (updateViewport() && paused()) draw();
    });

    canvas.addEventListener('webglcontextlost', event => {
        event.preventDefault();
        contextLost = true;
        display(false);
        sync();
    });
    canvas.addEventListener('webglcontextrestored', () => {
        contextLost = false;
        pipeline.invalidateSize();
        sync();
    });

    function begin() {
        if (started) return;
        started = true;
        clearTimeout(timeout);
        sync();
    }

    // Precompile on the first visit. If the driver stalls, attempt a
    // normal draw and let the same error handler select the fallback.
    if (session.get('beach-seen') === '1') {
        begin();
    } else {
        session.set('beach-seen', '1');
        timeout = setTimeout(begin, COMPILE_TIMEOUT_MS);
        pipeline.compile().then(begin, begin);
    }
    return { refresh, sync };
}
