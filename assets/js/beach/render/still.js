/*
 * What a reload shows first: a small copy of the last picture, and the light
 * it cast on the page. The script in default.html's head puts them up until
 * the beach draws again, so a reload doesn't flash the plain gradient and a
 * daylit page.
 *
 * The copy is taken every few seconds just after a frame is drawn, the one
 * moment a WebGL canvas is sure to be readable, and stored when the page is
 * hidden.
 */
import { local } from '../../storage.js';

const WIDTH = 128;                       // pixels
const EVERY = 5000;                      // milliseconds
const BANDS = 16;

export function createStill(canvas) {
    const still = document.createElement('canvas');
    let context;
    try {
        context = still.getContext('2d');
    } catch { /* no snapshots when canvas access is blocked */ }
    let taken = null;
    let light = null;
    let saved = false;

    // The still's colours, row by row, as a CSS gradient: it shows at once,
    // while the browser is still decoding the image (Safari takes a while).
    function bands() {
        const { width, height } = still;
        const pixels = context.getImageData(0, 0, width, height).data;
        const stops = [];
        for (let i = 0; i < BANDS; i++) {
            const at = (i + 0.5) / BANDS;
            const row = Math.floor(at * height) * width * 4;
            const sum = [0, 0, 0];
            for (let k = row; k < row + width * 4; k += 4) {
                sum[0] += pixels[k];
                sum[1] += pixels[k + 1];
                sum[2] += pixels[k + 2];
            }
            const [r, g, b] = sum.map(total => Math.round(total / width));
            stops.push(`rgb(${r} ${g} ${b}) ${(at * 100).toFixed(1)}%`);
        }
        return `linear-gradient(${stops.join(', ')})`;
    }

    function keep() {
        // Both events can fire on one navigation. Encode the picture once.
        if (!context || canvas.hidden || taken === null || saved) return;
        // A shared preview belongs to its URL. Preserve the reader's own
        // first frame for the next visit without a preview.
        const params = new URLSearchParams(location.search);
        if (params.has('scene') || params.has('weather')) return;
        try {
            saved = local.set('beach-still', JSON.stringify({
                at: Date.now(),
                image: still.toDataURL('image/png'),  // a JPEG's blocks show when enlarged
                bands: bands(),
                light
            }));
            if (!saved) context = null;
        } catch {
            // Storage or canvas readback is blocked. Skip future copies too.
            context = null;
        }
    }
    addEventListener('pagehide', keep);
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) keep();
    });

    return {
        // Keep the paper's light with the frame it belongs to. As soon as
        // a new light settles, take a fresh copy even on a paused page.
        due: settled => context && (taken === null || (settled && light !== settled) || performance.now() - taken > EVERY),
        take(pageLight) {
            try {
                still.width = WIDTH;
                still.height = Math.max(1, Math.min(512, Math.round(WIDTH * canvas.height / canvas.width)));
                // Softened, since it is shown enlarged, and drawn past the
                // edges so the blur doesn't fade them.
                context.imageSmoothingQuality = 'high';
                context.filter = 'blur(1px)';
                context.drawImage(canvas, -3, -3, still.width + 6, still.height + 6);
                taken = performance.now();
                light = pageLight;
                saved = false;
            } catch {
                context = null;
            }
        }
    };
}
