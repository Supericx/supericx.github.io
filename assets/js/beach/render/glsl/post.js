// Distance along the view from three.js's depth buffer.
const DISTANCE = /* glsl */ `
#include <packing>
uniform sampler2D uDepth;
uniform float uNear;
uniform float uFar;
float distanceAt(vec2 uv) {
    return -perspectiveDepthToViewZ(texture2D(uDepth, uv).x, uNear, uFar);
}
`;

export const SMOOTH = DISTANCE + /* glsl */ `
uniform sampler2D uCurrent;
uniform sampler2D uHistory;
uniform vec2 uTexel;
uniform float uHistoryWeight;            // 0 when there is no usable last frame
// Blending in a brightness-compressed space keeps a few very bright pixels
// (sun glints) from flickering.
vec3 compress(vec3 c) { return c / (1.0 + max(c.r, max(c.g, c.b))); }
vec3 expand(vec3 c) { return c / max(1.0 - max(c.r, max(c.g, c.b)), 1e-4); }
void main() {
    vec2 uv = gl_FragCoord.xy * uTexel;
    vec3 now = compress(texture2D(uCurrent, uv).rgb);
    vec3 sum = vec3(0.0);
    vec3 sumSq = vec3(0.0);
    for (int y = -1; y <= 1; y++) {
        for (int x = -1; x <= 1; x++) {
            vec3 c = compress(texture2D(uCurrent, uv + vec2(float(x), float(y)) * uTexel).rgb);
            sum += c;
            sumSq += c * c;
        }
    }
    vec3 mean = sum / 9.0;
    vec3 spread = sqrt(max(sumSq / 9.0 - mean * mean, 0.0));
    vec3 before = clamp(compress(texture2D(uHistory, uv).rgb), mean - spread, mean + spread);
    // Far away little moves, so more of the past is kept.
    float weight = uHistoryWeight * mix(0.53, 0.9, smoothstep(12.0, 75.0, distanceAt(uv)));
    gl_FragColor = vec4(expand(mix(now, before, weight)), 1.0);
}
`;

export const FOCUS = DISTANCE + /* glsl */ `
uniform sampler2D uImage;
uniform sampler2D uOverlay;              // rain, premultiplied, drawn after anti-aliasing
uniform bool uRaining;
uniform vec2 uTexel;
uniform float uRadius;                   // largest blur, in pixels
vec3 imageAt(vec2 uv) {
    vec3 base = texture2D(uImage, uv).rgb;
    if (!uRaining) return base;
    vec4 over = texture2D(uOverlay, uv);
    return base * (1.0 - over.a) + over.rgb;
}
// How out of focus something this far away is, 0..1.
float blur(float dist) {
    return 1.0 - smoothstep(2.0, 6.5, dist);
}
void main() {
    vec2 uv = gl_FragCoord.xy * uTexel;
    vec3 here = imageAt(uv);
    float radius = blur(distanceAt(uv)) * uRadius;
    if (radius < 0.5) {
        gl_FragColor = vec4(here, 1.0);
        return;
    }
    // A disc of samples on a golden-angle spiral; samples that are in focus
    // (further away) count for less, so the sharp surf doesn't smear onto
    // the soft sand.
    vec3 sum = here;
    float total = 1.0;
    for (int i = 0; i < 16; i++) {
        float f = (float(i) + 0.5) / 16.0;
        float angle = float(i) * 2.39996;
        vec2 at = uv + vec2(cos(angle), sin(angle)) * sqrt(f) * radius * uTexel;
        float w = 0.25 + 0.75 * blur(distanceAt(at));
        sum += imageAt(at) * w;
        total += w;
    }
    gl_FragColor = vec4(sum / total, 1.0);
}
`;

// Bloom, first step: keep only light above a threshold, with a soft knee.
export const BRIGHT = /* glsl */ `
uniform sampler2D uImage;
uniform vec2 uTexel;                     // of the source
uniform float uThreshold;
void main() {
    vec2 uv = gl_FragCoord.xy * uTexel * 2.0;
    vec3 c = 0.25 * (texture2D(uImage, uv + uTexel * vec2(-0.5, -0.5)).rgb
        + texture2D(uImage, uv + uTexel * vec2(0.5, -0.5)).rgb
        + texture2D(uImage, uv + uTexel * vec2(-0.5, 0.5)).rgb
        + texture2D(uImage, uv + uTexel * vec2(0.5, 0.5)).rgb);
    float brightness = max(c.r, max(c.g, c.b));
    float knee = clamp(brightness - uThreshold * 0.5, 0.0, uThreshold);
    float soft = knee * knee / (2.0 * uThreshold + 1e-4);
    float kept = max(brightness - uThreshold, soft) / max(brightness, 1e-4);
    gl_FragColor = vec4(min(c * kept, vec3(60.0)), 1.0);
}
`;

// Bloom, down the chain: a 13-tap filter that halves the size.
export const DOWN = /* glsl */ `
uniform sampler2D uImage;
uniform vec2 uTexel;                     // of the source
void main() {
    vec2 uv = gl_FragCoord.xy * uTexel * 2.0;
    vec3 a = texture2D(uImage, uv + uTexel * vec2(-2.0, -2.0)).rgb;
    vec3 b = texture2D(uImage, uv + uTexel * vec2(0.0, -2.0)).rgb;
    vec3 c = texture2D(uImage, uv + uTexel * vec2(2.0, -2.0)).rgb;
    vec3 d = texture2D(uImage, uv + uTexel * vec2(-2.0, 0.0)).rgb;
    vec3 e = texture2D(uImage, uv).rgb;
    vec3 f = texture2D(uImage, uv + uTexel * vec2(2.0, 0.0)).rgb;
    vec3 g = texture2D(uImage, uv + uTexel * vec2(-2.0, 2.0)).rgb;
    vec3 h = texture2D(uImage, uv + uTexel * vec2(0.0, 2.0)).rgb;
    vec3 i = texture2D(uImage, uv + uTexel * vec2(2.0, 2.0)).rgb;
    vec3 j = texture2D(uImage, uv + uTexel * vec2(-1.0, -1.0)).rgb;
    vec3 k = texture2D(uImage, uv + uTexel * vec2(1.0, -1.0)).rgb;
    vec3 l = texture2D(uImage, uv + uTexel * vec2(-1.0, 1.0)).rgb;
    vec3 m = texture2D(uImage, uv + uTexel * vec2(1.0, 1.0)).rgb;
    vec3 sum = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
    gl_FragColor = vec4(sum, 1.0);
}
`;

// Bloom, back up: a tent filter of the smaller image added to this level.
export const UP = /* glsl */ `
uniform sampler2D uSmaller;
uniform sampler2D uLevel;
uniform vec2 uTexel;                     // of the smaller image
uniform vec2 uLevelTexel;
void main() {
    vec2 uv = gl_FragCoord.xy * uLevelTexel;
    vec3 sum = texture2D(uSmaller, uv).rgb * 4.0;
    sum += (texture2D(uSmaller, uv + uTexel * vec2(-1.0, 0.0)).rgb
        + texture2D(uSmaller, uv + uTexel * vec2(1.0, 0.0)).rgb
        + texture2D(uSmaller, uv + uTexel * vec2(0.0, -1.0)).rgb
        + texture2D(uSmaller, uv + uTexel * vec2(0.0, 1.0)).rgb) * 2.0;
    sum += texture2D(uSmaller, uv + uTexel * vec2(-1.0, -1.0)).rgb
        + texture2D(uSmaller, uv + uTexel * vec2(1.0, -1.0)).rgb
        + texture2D(uSmaller, uv + uTexel * vec2(-1.0, 1.0)).rgb
        + texture2D(uSmaller, uv + uTexel * vec2(1.0, 1.0)).rgb;
    gl_FragColor = vec4(texture2D(uLevel, uv).rgb + sum / 16.0, 1.0);
}
`;

export const FINISH = /* glsl */ `
// (three.js adds its colour-space functions, sRGBTransferOETF among them,
// to every shader it builds.)
#include <tonemapping_pars_fragment>
uniform sampler2D uImage;
uniform sampler2D uBloom;                // half size, all levels added up
uniform sampler2D uStreak;               // a small bloom level, for the lens streak
uniform vec2 uRes;
uniform float uTime;
uniform float uBloomStrength;
uniform float uStreakStrength;
uniform float uSharpen;
float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
}
void main() {
    vec2 uv = gl_FragCoord.xy / uRes;
    vec2 texel = 1.0 / uRes;
    vec2 centred = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;

    // A slight colour fringe towards the edges, as real lenses have.
    vec2 fringe = centred * dot(centred, centred) * 0.0014 * vec2(uRes.y / uRes.x, 1.0);
    vec3 col = vec3(texture2D(uImage, uv + fringe).r, texture2D(uImage, uv).g, texture2D(uImage, uv - fringe).b);

    // A light sharpen, to give back the crispness anti-aliasing softens.
    vec3 around = 0.25 * (texture2D(uImage, uv + vec2(texel.x, 0.0)).rgb + texture2D(uImage, uv - vec2(texel.x, 0.0)).rgb
        + texture2D(uImage, uv + vec2(0.0, texel.y)).rgb + texture2D(uImage, uv - vec2(0.0, texel.y)).rgb);
    col = max(col + (col - around) * uSharpen, 0.0);

    col += texture2D(uBloom, uv).rgb * uBloomStrength;

    // The streak: the bloom smeared sideways, tinted the way coated lenses do.
    vec3 streak = vec3(0.0);
    for (int i = -8; i <= 8; i++) {
        float k = float(i);
        streak += texture2D(uStreak, uv + vec2(k * 0.018, 0.0)).rgb * exp(-abs(k) * 0.3);
    }
    col += streak * vec3(0.7, 0.85, 1.0) * uStreakStrength;

    // three.js's ACES filmic curve, then sRGB for the screen.
    col = ACESFilmicToneMapping(col);
    col = sRGBTransferOETF(vec4(col, 1.0)).rgb;

    // Grade: a touch more colour, cool shadows and warm highlights.
    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(luma), col, 1.06);
    col += vec3(-0.012, 0.004, 0.018) * (1.0 - luma) * (1.0 - luma);
    col += vec3(0.018, 0.008, -0.014) * luma * luma;

    // Vignette: the lens darkens slightly towards the corners.
    col *= 1.0 - 0.22 * smoothstep(0.35, 1.05, length(centred * vec2(0.85, 1.15)));

    // Film grain, a new pattern every 1/24 s, strongest in the midtones.
    float grain = hash(gl_FragCoord.xy + floor(uTime * 24.0) * vec2(17.0, 31.0)) - 0.5;
    col += grain * 0.024 * (1.0 - abs(luma - 0.5) * 1.2);
    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;
