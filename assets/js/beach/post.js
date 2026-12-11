---
# Jekyll stamps the build into the imports below, so a browser never
# mixes modules from two versions of the site.
---
/*
 * The camera: turns the scene's HDR light (rgb) and distance (a) into the
 * picture on the canvas.
 *
 * 1. Smoothing: each frame is blended with the last where the view is far
 *    and slow (distant waves shimmer), little up close where things move,
 *    and the old frame is held to the colours around each pixel now, so
 *    moving foam doesn't leave ghosts.
 * 2. Depth of field: the lens is focused on the surf; the sand at your
 *    feet goes soft.
 * 3. Bloom: the brightest light (the sun, glitter, sunlit foam) spreads,
 *    through a chain of half-size images and back.
 * 4. Finish: a faint horizontal lens streak from the bloom, exposure, the
 *    ACES filmic curve, a slight colour fringe towards the edges, a cool and
 *    warm grade, a vignette and film grain.
 */
import * as THREE from 'three';
import { VERTEX, fullScreenPass, hdrTarget } from './util.js?v={{ site.time | date: '%s' }}';

const LEVELS = 5;                        // bloom: half, quarter, ... size

const SMOOTH = /* glsl */ `
precision highp float;
uniform sampler2D uCurrent;
uniform sampler2D uHistory;
uniform vec2 uTexel;
uniform float uHistoryWeight;            // 0 when there is no usable last frame
void main() {
    vec2 uv = gl_FragCoord.xy * uTexel;
    vec4 now = texture2D(uCurrent, uv);
    // Hold the old frame to the spread of colours around this pixel now
    // (mean ± one standard deviation): anything that has moved on, like
    // drifting spray, is let go instead of leaving a trail.
    vec3 sum = vec3(0.0);
    vec3 sumSq = vec3(0.0);
    for (int y = -1; y <= 1; y++) {
        for (int x = -1; x <= 1; x++) {
            vec3 c = texture2D(uCurrent, uv + vec2(float(x), float(y)) * uTexel).rgb;
            sum += c;
            sumSq += c * c;
        }
    }
    vec3 mean = sum / 9.0;
    vec3 spread = sqrt(max(sumSq / 9.0 - mean * mean, 0.0));
    vec3 before = clamp(texture2D(uHistory, uv).rgb, mean - spread, mean + spread);
    float weight = uHistoryWeight * mix(0.15, 0.6, smoothstep(15.0, 120.0, now.a));
    gl_FragColor = vec4(mix(now.rgb, before, weight), now.a);
}
`;

const FOCUS = /* glsl */ `
precision highp float;
uniform sampler2D uImage;
uniform vec2 uTexel;
uniform float uRadius;                   // largest blur, in pixels
// How out of focus something this far away is, 0..1.
float blur(float dist) {
    return 1.0 - smoothstep(2.5, 8.0, dist);
}
void main() {
    vec2 uv = gl_FragCoord.xy * uTexel;
    vec4 here = texture2D(uImage, uv);
    float radius = blur(here.a) * uRadius;
    if (radius < 0.5) {
        gl_FragColor = here;
        return;
    }
    // A disc of samples on a golden-angle spiral; samples that are in focus
    // (further away) count for less, so the sharp surf doesn't smear onto
    // the soft sand.
    vec3 sum = here.rgb;
    float total = 1.0;
    for (int i = 0; i < 16; i++) {
        float f = (float(i) + 0.5) / 16.0;
        float angle = float(i) * 2.39996;
        vec2 offset = vec2(cos(angle), sin(angle)) * sqrt(f) * radius * uTexel;
        vec4 s = texture2D(uImage, uv + offset);
        float w = 0.25 + 0.75 * blur(s.a);
        sum += s.rgb * w;
        total += w;
    }
    gl_FragColor = vec4(sum / total, here.a);
}
`;

// Bloom, first step: keep only light above a threshold, with a soft knee.
const BRIGHT = /* glsl */ `
precision highp float;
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
const DOWN = /* glsl */ `
precision highp float;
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
const UP = /* glsl */ `
precision highp float;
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

const FINISH = /* glsl */ `
precision highp float;
uniform sampler2D uImage;
uniform sampler2D uBloom;                // half size, all levels added up
uniform sampler2D uStreak;               // a small bloom level, for the lens streak
uniform vec2 uRes;
uniform float uTime;
uniform float uBloomStrength;
uniform float uStreakStrength;
float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
}
void main() {
    vec2 uv = gl_FragCoord.xy / uRes;
    vec2 centred = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;

    // A slight colour fringe towards the edges, as cheap lenses have.
    vec2 fringe = centred * dot(centred, centred) * 0.004 * vec2(uRes.y / uRes.x, 1.0);
    vec3 col = vec3(texture2D(uImage, uv + fringe).r, texture2D(uImage, uv).g, texture2D(uImage, uv - fringe).b);

    col += texture2D(uBloom, uv).rgb * uBloomStrength;

    // The streak: the bloom smeared sideways, tinted the way coated lenses do.
    vec3 streak = vec3(0.0);
    for (int i = -8; i <= 8; i++) {
        float k = float(i);
        streak += texture2D(uStreak, uv + vec2(k * 0.018, 0.0)).rgb * exp(-abs(k) * 0.3);
    }
    col += streak * vec3(0.7, 0.85, 1.0) * uStreakStrength;

    // Exposure and the ACES filmic curve (Narkowicz fit).
    col *= 0.8;
    col = clamp((col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14), 0.0, 1.0);
    col = pow(col, vec3(1.0 / 2.2));

    // Grade: a touch more colour, cool shadows and warm highlights.
    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(luma), col, 1.06);
    col += vec3(-0.012, 0.004, 0.018) * (1.0 - luma) * (1.0 - luma);
    col += vec3(0.018, 0.008, -0.014) * luma * luma;

    // Vignette: the lens darkens slightly towards the corners.
    col *= 1.0 - 0.22 * smoothstep(0.35, 1.05, length(centred * vec2(0.85, 1.15)));

    // Film grain, a new pattern every 1/24 s, strongest in the midtones.
    float grain = hash(gl_FragCoord.xy + floor(uTime * 24.0) * vec2(17.0, 31.0)) - 0.5;
    col += grain * 0.035 * (1.0 - abs(luma - 0.5) * 1.2);
    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

function material(fragmentShader, uniforms) {
    return new THREE.RawShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: fragmentShader,
        uniforms: uniforms,
        depthTest: false,
        depthWrite: false
    });
}

export function createPost(renderer, sharedUniforms) {
    var smooth = fullScreenPass(renderer, material(SMOOTH, {
        uCurrent: { value: null }, uHistory: { value: null }, uTexel: { value: new THREE.Vector2() }, uHistoryWeight: { value: 0 }
    }));
    var focus = fullScreenPass(renderer, material(FOCUS, {
        uImage: { value: null }, uTexel: { value: new THREE.Vector2() }, uRadius: { value: 0 }
    }));
    var bright = fullScreenPass(renderer, material(BRIGHT, {
        uImage: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 1.8 }
    }));
    var down = fullScreenPass(renderer, material(DOWN, {
        uImage: { value: null }, uTexel: { value: new THREE.Vector2() }
    }));
    var up = fullScreenPass(renderer, material(UP, {
        uSmaller: { value: null }, uLevel: { value: null }, uTexel: { value: new THREE.Vector2() }, uLevelTexel: { value: new THREE.Vector2() }
    }));
    var finish = fullScreenPass(renderer, material(FINISH, {
        uImage: { value: null }, uBloom: { value: null }, uStreak: { value: null },
        uRes: sharedUniforms.uRes, uTime: sharedUniforms.uTime,
        uBloomStrength: { value: 0.06 }, uStreakStrength: { value: 0.01 }
    }));

    var width = 0;
    var height = 0;
    var history = [];                    // two targets, swapped each frame
    var historyIndex = 0;
    var historyValid = false;
    var focused = null;
    var levels = [];                     // bloom: [down, up] per level

    function free() {
        history.concat(focused ? [focused] : []).forEach(function (t) { t.dispose(); });
        levels.forEach(function (pair) { pair.forEach(function (t) { t.dispose(); }); });
        history = [];
        levels = [];
    }

    function resize(w, h) {
        if (w === width && h === height) return;
        free();
        width = w;
        height = h;
        history = [hdrTarget(w, h), hdrTarget(w, h)];
        focused = hdrTarget(w, h);
        var lw = w;
        var lh = h;
        for (var i = 0; i < LEVELS; i++) {
            lw = Math.max(1, Math.floor(lw / 2));
            lh = Math.max(1, Math.floor(lh / 2));
            levels.push([hdrTarget(lw, lh), hdrTarget(lw, lh)]);
        }
        historyValid = false;
    }

    function texel(target) {
        return new THREE.Vector2(1 / target.width, 1 / target.height);
    }

    return {
        resize: resize,
        // Forget the last frame (after a jump: resize, a new scene, a still).
        reset: function () {
            historyValid = false;
        },
        render: function (sceneTarget, options) {
            var u;

            // 1. Smoothing.
            var out = history[historyIndex];
            var previous = history[1 - historyIndex];
            u = smooth.material.uniforms;
            u.uCurrent.value = sceneTarget.texture;
            u.uHistory.value = previous.texture;
            u.uTexel.value.set(1 / width, 1 / height);
            u.uHistoryWeight.value = historyValid && options.smooth ? 1 : 0;
            smooth.render(out);
            historyIndex = 1 - historyIndex;
            historyValid = true;

            // 2. Depth of field.
            u = focus.material.uniforms;
            u.uImage.value = out.texture;
            u.uTexel.value.set(1 / width, 1 / height);
            u.uRadius.value = height * 0.012;
            focus.render(focused);

            // 3. Bloom: down the chain, then back up.
            u = bright.material.uniforms;
            u.uImage.value = focused.texture;
            u.uTexel.value.set(1 / width, 1 / height);
            bright.render(levels[0][0]);
            for (var i = 1; i < LEVELS; i++) {
                u = down.material.uniforms;
                u.uImage.value = levels[i - 1][0].texture;
                u.uTexel.value.copy(texel(levels[i - 1][0]));
                down.render(levels[i][0]);
            }
            var smaller = levels[LEVELS - 1][0];
            for (var j = LEVELS - 2; j >= 0; j--) {
                u = up.material.uniforms;
                u.uSmaller.value = smaller.texture;
                u.uLevel.value = levels[j][0].texture;
                u.uTexel.value.copy(texel(smaller));
                u.uLevelTexel.value.copy(texel(levels[j][1]));
                up.render(levels[j][1]);
                smaller = levels[j][1];
            }

            // 4. Finish, onto the canvas.
            u = finish.material.uniforms;
            u.uImage.value = focused.texture;
            u.uBloom.value = levels[0][1].texture;
            u.uStreak.value = levels[2][1].texture;
            finish.render(null);
        }
    };
}
