// These helpers need no graphics library. A static beach uses them too.
export function lerp(a, b, k) { return a + (b - a) * k; }
export function lerp3(a, b, k) { return [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)]; }
export function luma(c) { return 0.3 * c[0] + 0.6 * c[1] + 0.1 * c[2]; }
export function smoothstep(a, b, x) {
    const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return k * k * (3 - 2 * k);
}

// The Halton low-discrepancy sequence: well-spread sub-pixel offsets.
export function halton(index, base) {
    let result = 0;
    let f = 1;
    while (index > 0) {
        f /= base;
        result += f * (index % base);
        index = Math.floor(index / base);
    }
    return result;
}

// Scene time follows the wall clock, so moving between pages doesn't restart
// the waves. It wraps hourly to stay precise as a 32-bit float.
export function clock() {
    return (Date.now() / 1000) % 3600;
}
