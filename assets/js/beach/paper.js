import { lerp, luma } from './math.js';

// CSS colours and shadows shared by the live scene and the still cache.
export function paperStyle(scene) {
    const light = paperLight(scene);
    return {
        '--paper-light': 'rgb(' + light.join(' ') + ')',
        '--color-muted': 'rgb(' + mutedInk(light).join(' ') + ')',
        '--paper-shadow-x': paperShadowX(scene) + 'px',
        '--sun-x': sunSide(scene).toFixed(2)
    };
}

function luminance(rgb) {
    const [red, green, blue] = rgb.map(channel => {
        const value = channel / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

// The light falling on the paper: warm at golden hour, cool and dim at
// night. The stylesheet multiplies the paper by this colour.
function paperLight(scene) {
    const sunUp = Math.max(0, Math.sin(scene.el * Math.PI / 180));
    const light = [0, 1, 2].map(i => scene.sun[i] * sunUp + scene.horizon[i] * 0.6 + scene.zenith[i] * 0.4);
    const peak = Math.max(...light);
    const brightness = 0.88 + 0.12 * Math.min(1, luma(light));
    return light.map(channel => Math.round(255 * brightness * lerp(1, channel / peak, 0.1)));
}

// Grey ink for dates and summaries, darkened as the paper's light dims so
// it keeps at least 4.5:1 contrast (aiming at 5:1, allowing for the grain).
function mutedInk(light) {
    const paper = [246, 241, 231];
    const lit = luminance(paper.map((v, i) => v * light[i] / 255 * 0.9));
    const grey = [111, 106, 98];
    const ink = [43, 38, 33];
    for (let k = 0; k <= 1; k += 0.05) {
        const rgb = grey.map((v, i) => Math.round(lerp(v, ink[i], k)));
        if ((lit + 0.05) / (luminance(rgb) + 0.05) >= 5) return rgb;
    }
    return ink;
}

// Horizontal shadow offset for the paper: away from the sun or moon, and
// longer when it is low.
function paperShadowX(scene) {
    const az = scene.az * Math.PI / 180;
    const el = Math.max(scene.el, 5) * Math.PI / 180;
    return Math.round(-Math.sin(az) * Math.cos(el) / Math.sin(el + 0.35) * 10);
}

// Which side of the view the sun or moon is on: -1 left to 1 right. The
// header's glass catches the light on that side.
function sunSide(scene) {
    return Math.max(-1, Math.min(1, Math.sin(scene.az * Math.PI / 180) * 2.5));
}
