---
# Jekyll stamps the build into the imports below, so a browser never
# mixes modules from two versions of the site.
---
/*
 * One GPU grid for the surf, foam and beach. The scene intersects the
 * resulting surface, including the water running up over exposed sand.
 * RGBA stores foam density, height above sea level, water depth and
 * moisture. Two targets let us carry foam and water from the last frame.
 */
import * as THREE from 'three';
import { COMMON, SURF } from './glsl.js?v={{ site.time | date: '%s' }}';
import { RAW_VERTEX, fullScreenPass, hdrTarget } from './util.js?v={{ site.time | date: '%s' }}';

// Logarithmic distance and a wider spacing at the sides keep individual
// cells about 2 by 4 cm at the centre of the high-quality foreground.
const GRID = { high: [576, 512], medium: [432, 384], low: [320, 288] };

const UPDATE = /* glsl */ `
precision highp float;
uniform sampler2D uPrev;
uniform vec2 uGrid;
uniform float uTime;
uniform float uDt;
uniform float uHistory;
uniform float uWind;
` + COMMON + SURF + /* glsl */ `
void main() {
    vec2 uv = gl_FragCoord.xy / uGrid;
    vec2 p = beachPoint(uv);
    float offshore = p.y - SHORE;
    float swell = surfHeight(p, uTime);
    // Outside the breakers all that remains is swell over deepening water.
    if (offshore > 30.0) {
        gl_FragColor = vec4(0.0, swell, swell + SLOPE * offshore + 0.055, 1.0);
        return;
    }

    Swash wash = swashAt(p.x, uTime);
    Breaker wave = breakerAt(p, uTime, wavesAt(p, uTime), wash);
    vec4 here = texture2D(uPrev, uv) * uHistory;
    float shallow = 1.0 - smoothstep(-0.5, 6.0, offshore);
    float channel = channelsAt(p);
    float furrow = smoothstep(-0.06, 0.46, channel);
    float relief = 0.04 * fbm(p * 0.25) - 0.013 * channel;
    float bed = -SLOPE * offshore - 0.055 * smoothstep(5.4, 10.5, p.y) + shallow * relief;

    // A deep, fast rush rides over the ridges. The last, thin water
    // separates into streams in the hollows. Leave a little in low spots.
    float run = max(-wash.velocity / SURF_SPEED, 0.0);
    float approach = 1.0 - smoothstep(0.0, 0.25, wash.period - wash.age);
    float drain = max(0.0, wash.velocity);
    float corrugation = gnoise(p * vec2(8.2, 4.6) + 0.6 * channel);
    float edge = p.y - wash.line + (0.71 * channel - 3.2 * relief) * (1.0 - 0.48 * (run + approach))
               + 0.127 * corrugation;
    float wet = smoothstep(-0.105, 0.095 + 0.11 * (1.0 - run - approach), edge);
    float puddle = 0.006 * smoothstep(0.09, 0.52, channel - 4.0 * relief);
    float pool = min(here.b, puddle) * exp(-uDt * (1.47 - 0.84 * furrow));
    float bath = max(0.0, -bed);
    // The rise follows the front through the shallows. A single velocity
    // for the whole beach would lift the entire film at first contact.
    float ahead = wave.wave == wash.wave ? run : 1.0;
    float surge = smoothstep(-0.33, 0.42, wave.along) * ahead;
    float film = (0.014 + 0.036 * surge + 0.013 * drain * (0.35 + furrow))
               * (0.31 + 0.69 * smoothstep(0.0, 0.61, edge));
    film *= wet * (1.0 - smoothstep(0.0, 2.4, offshore));
    float join = max(0.0, min(0.032, film) - abs(bath - film));
    float layer = max(pool, max(bath, film) + 0.25 * join * join / max(film, 0.001));

    // Backwash piles up against the next bore. The crest spreads and
    // collapses, then a thinner fan of water runs ahead of the froth.
    float crest = exp(-abs(wave.along - 0.27) * 2.4);
    float collision = drain * crest * shallow * ahead;
    float churn = gnoise(vec2(p.x * 3.6, (wave.along + wave.drop) * 3.1 - uTime * 2.1));
    float head = smoothstep(-0.16, 0.33, wave.along + 0.21 * churn) * crest;
    float rushing = head * (0.073 + 0.057 * churn + 0.073 * collision) * ahead * ahead;
    float contact = max(wet, smoothstep(0.0, 0.018, bath));
    float depth = layer + swell + contact * shallow * rushing;

    // Carry foam in world metres. Fast water stretches out the wake,
    // while the returning current converges into the drainage channels.
    float bore = min(1.0, wave.foam) * (wave.wave == wash.wave ? 1.0 - shallow : 1.0);
    float flow = (drain - SURF_SPEED * surge) * shallow * (1.0 + 0.55 * channel);
    vec2 velocity = vec2(0.12 + 0.26 * uWind, mix(flow, -2.45, bore));
    vec2 eddy = vec2(gnoise(p * 0.72 + uTime * 0.17), gnoise(p * 0.53 - uTime * 0.14 + 9.0));
    velocity += (0.32 + 0.79 * bore + 0.39 * shallow + 0.82 * collision) * eddy;
    velocity.x += drain * 0.66 * (channelsAt(p + vec2(0.08, 0.0)) - channel);
    float floating = smoothstep(0.001, 0.022, depth);
    vec2 prevUV = beachUV(p - velocity * uDt * floating);
    float prev = texture2D(uPrev, prevUV).r * uHistory;
    float life = mix(5.4, 1.76, smoothstep(0.26, 0.89, prev));
    float pockets = smoothstep(-0.12, 0.4, eddy.x + 0.42 * channel + 0.27 * corrugation);
    float carried = prev * exp(-uDt / mix(1.5 + 2.3 * pockets, life, floating));
    // Patches snag on exposed sand instead of vanishing at the waterline.
    float snag = here.r * exp(-uDt * (0.76 - 0.56 * pockets))
               * (1.0 - smoothstep(0.014, 0.035, depth));
    float source = wave.foam * contact * (0.88 + 0.36 * eddy.x + 0.19 * collision);
    float foam = max(max(carried, snag), min(1.0, source));
    // On a first visit or a still there is no previous frame. Estimate
    // the residue from how far the last wave reached and how long it
    // has been draining. Subsequent frames move and erode it normally.
    if (uHistory < 0.5 && wash.age > wash.turn && offshore < 3.0) {
        float age = wash.age - wash.turn;
        float mark = restingLine(p.x) - swashPeak(wash.wave, p.x);
        float covered = smoothstep(-0.05, 0.08, p.y - mark + 0.25 * channel)
                      * (1.0 - smoothstep(0.0, 3.0, offshore));
        float residue = covered * smoothstep(0.0, 0.32, age) * exp(-age / (2.1 + 1.5 * pockets));
        foam = max(foam, residue * (0.34 + 0.54 * pockets));
        here.a = residue;
    }
    foam *= 1.0 - smoothstep(26.0, 30.0, offshore);

    // Parallax and self-shadowing come from the height of the clumps.
    // As air escapes they flatten much faster than the white colour fades.
    float fresh = min(1.0, source);
    float mass = gnoise(vec2(p.x, wave.along + wave.drop) * 5.2 + 0.75 * eddy + vec2(0.0, -uTime * 1.6));
    float roll = 0.55 + 0.87 * mass + 0.48 * churn + 0.39 * eddy.x;
    float froth = fresh * fresh * (0.033 + 0.085 * crest + 0.046 * wave.impact)
                * max(0.08, roll) * (0.36 + 0.64 * ahead);
    froth += 0.021 * foam * foam * (0.61 + 0.59 * corrugation);
    float surface = bed + depth + froth;

    float moisture = max(smoothstep(0.0004, 0.005, depth),
                         here.a * exp(-uDt / (1.8 + 3.6 * furrow)));
    gl_FragColor = vec4(foam, surface, depth, moisture);
}
`;

export function createFoam(renderer, uniforms) {
    var targets = [hdrTarget(1, 1), hdrTarget(1, 1)];
    var grid = new THREE.Vector2();
    var lastTime = null;
    var current = 0;

    var pass = fullScreenPass(renderer, new THREE.RawShaderMaterial({
        vertexShader: RAW_VERTEX,
        fragmentShader: UPDATE,
        uniforms: {
            uPrev: { value: targets[1].texture },
            uTime: uniforms.uTime,
            uGrid: { value: grid },
            uHistory: { value: 0 },
            uDt: { value: 0 },
            uWind: uniforms.uWind
        },
        depthTest: false,
        depthWrite: false
    }));
    var material = pass.material;

    return {
        scene: pass.scene,
        texture: function () {
            return targets[current].texture;
        },
        setQuality: function (level) {
            grid.fromArray(GRID[level]);
            targets.forEach(function (target) { target.setSize(grid.x, grid.y); });
            lastTime = null;
        },
        update: function (dt) {
            var next = 1 - current;
            material.uniforms.uPrev.value = targets[current].texture;
            var time = uniforms.uTime.value;
            // Never drag an old wave into a new one on resuming a tab,
            // restoring a context or rendering a reduced-motion still.
            material.uniforms.uHistory.value = dt > 0 && lastTime !== null && Math.abs(time - lastTime) < 0.2 ? 1 : 0;
            material.uniforms.uDt.value = Math.min(dt, 0.1);
            lastTime = time;
            pass.render(targets[next]);
            current = next;
        }
    };
}
