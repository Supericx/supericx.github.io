---
# A Jekyll page, so default.html can list it for preloading.
---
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
const WIDTH = 128;                       // pixels
const EVERY = 5000;                      // milliseconds
const BANDS = 16;

// getLight returns the light on the page, as CSS variables and their values.
export function createStill(canvas, getLight) {
    const still = document.createElement('canvas');
    const context = still.getContext('2d');
    let taken = 0;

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
        if (!taken) return;
        try {
            localStorage.setItem('beach-still', JSON.stringify({
                at: Date.now(),
                image: still.toDataURL('image/png'),  // a JPEG's blocks show when enlarged
                bands: bands(),
                light: getLight()
            }));
        } catch { /* storage unavailable or full */ }
    }
    addEventListener('pagehide', keep);
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) keep();
    });

    return {
        due: () => !taken || performance.now() - taken > EVERY,
        take() {
            still.width = WIDTH;
            still.height = Math.round(WIDTH * canvas.height / canvas.width);
            // Softened, since it is shown enlarged, and drawn past the edges
            // so the blur doesn't fade them.
            context.imageSmoothingQuality = 'high';
            context.filter = 'blur(1px)';
            context.drawImage(canvas, -3, -3, still.width + 6, still.height + 6);
            taken = performance.now();
        }
    };
}
