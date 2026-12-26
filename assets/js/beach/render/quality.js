// All levels use the same shaders. Switching levels changes uniform values,
// draw ranges and target sizes without recompiling programs.
export const MAX_SPRAY = 24000;
export const MAX_RAIN = 12000;

const high = {
    name: 'high', resolution: 0.75, surfSteps: 24, spraySteps: 6, detail: 1,
    foam: [576, 512], spray: MAX_SPRAY, rain: MAX_RAIN, focus: true
};
const medium = {
    name: 'medium', resolution: 0.6, surfSteps: 18, spraySteps: 4, detail: 1,
    foam: [432, 384], spray: 12000, rain: 7000, focus: true
};
const low = {
    name: 'low', resolution: 0.5, surfSteps: 12, spraySteps: 3, detail: 0,
    foam: [320, 288], spray: 5000, rain: 3500, focus: false
};

export function initialQuality({ saved, touch, cores = 4, memory = 4 }) {
    const previous = [high, medium, low].find(level => level.name === saved);
    if (previous) return previous;
    if (touch) return cores <= 4 || memory <= 3 ? low : medium;
    return cores <= 4 && memory <= 4 ? medium : high;
}

const MIN_RESOLUTION = 0.35;

// Once at the lowest level, reduce the pixel count before giving up.
export function lowerQuality(current) {
    if (current.name === 'high') return medium;
    if (current.name === 'medium') return low;
    if (current.resolution <= MIN_RESOLUTION) return null;
    return { ...low, resolution: Math.max(MIN_RESOLUTION, current.resolution * 0.8) };
}

// The width cap alone leaves a tall phone rendering millions of pixels per
// pass. Bound total pixels after rounding, even for a zero-sized viewport.
const MAX_SCALE = 1.25;
const MAX_WIDTH = 1600;
const MAX_PIXELS = 1600 * 1200;

export function renderSize(width, height, pixelRatio, resolution) {
    const cap = Math.min(MAX_SCALE, MAX_WIDTH / Math.max(1, width),
        Math.sqrt(MAX_PIXELS / Math.max(1, width * height)));
    // Below low, reducing pixels is the only remaining quality adjustment.
    // Scale the cap too, so a high-DPI display cannot swallow both steps.
    const scale = Math.min(resolution * pixelRatio, cap * Math.min(1, resolution / low.resolution));
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.min(Math.round(height * scale), Math.floor(MAX_PIXELS / w)));
    return { width: w, height: h };
}

// requestAnimationFrame timestamps are milliseconds. The foam simulation
// advances in seconds, capped after interruptions to avoid a large step.
const FRAME_INTERVAL = 1000 / 30;
const MAX_LEAD_MS = 7; // about one refresh at 144 Hz
const FRAME_BUDGET = 1000 / 20;
const SAMPLE_FRAMES = 21;

export function createFrameClock() {
    let lastFrame = null;
    let nextDraw = -Infinity;
    let frames = 0;
    let total = 0;
    let longest = 0;

    return function nextFrame(now) {
        // Two 60 Hz ticks sometimes take only 32 ms. Keep the schedule
        // anchored to 30 fps so accepting an early tick doesn't speed it up.
        // Bound the lead so a stall never triggers a burst of catch-up draws.
        if (now < nextDraw) return null;
        nextDraw = Math.max(nextDraw, now - MAX_LEAD_MS) + FRAME_INTERVAL;
        const elapsed = lastFrame === null ? 0 : now - lastFrame;
        const reset = lastFrame === null || elapsed >= 1000;
        lastFrame = now;
        // Judge the average cadence, since a struggling 60 Hz display can
        // alternate between three and five refreshes per draw (15 fps).
        // Drop the longest interval so one shader compilation can't lower
        // quality. The other 20 draws have one second at the 20 fps floor.
        if (!reset) {
            frames++;
            total += elapsed;
            longest = Math.max(longest, elapsed);
        }
        const complete = frames === SAMPLE_FRAMES;
        const stepDown = complete && total - longest > (SAMPLE_FRAMES - 1) * FRAME_BUDGET;
        if (reset || complete) {
            frames = 0;
            total = 0;
            longest = 0;
        }
        return { dt: Math.min(elapsed, 100) / 1000, reset, stepDown };
    };
}
