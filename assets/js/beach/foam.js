---
# Jekyll stamps the build into the imports below, so a browser never
# mixes modules from two versions of the site.
---
/*
 * One GPU grid for the surf, foam and beach. The scene intersects the
 * resulting surface, including the water running up over exposed sand.
 * Each step writes two maps in one draw. The first stores foam density,
 * height above sea level, depth and moisture. The second carries foam
 * displacement (x,z), outgoing speed and the churn where waves meet.
 */
import * as THREE from 'three';
import { COMMON } from './glsl/common.js?v={{ site.time | date: "%s" }}';
import { SURF } from './glsl/surf.js?v={{ site.time | date: "%s" }}';
import { RAW_VERTEX, fullScreenPass, hdrTarget } from './util.js?v={{ site.time | date: "%s" }}';

// Logarithmic distance and a wider spacing at the sides keep individual
// cells about 2 by 4 cm at the centre of the high-quality foreground.
const GRID = { high: [576, 512], medium: [432, 384], low: [320, 288] };

const UPDATE = /* glsl */ `
precision highp float;
uniform sampler2D uPrev;
uniform sampler2D uPrevFlow;
uniform vec2 uGrid;
uniform float uTime;
uniform float uDt;
uniform float uHistory;
uniform float uWind;
layout(location = 0) out vec4 surfaceMap;
layout(location = 1) out vec4 flowMap;
` + COMMON + SURF + /* glsl */ `
// Occasionally a smaller, slower swell is still running ahead of a
// large breaker. Closing 0.36 m per metre of travel puts its speed at
// 1.92 m/s. Fold it into the parent instead of crossing two white lines.
// Returns added height and the air entrained as the two crests merge.
vec2 overtake(vec2 p, Waves waves) {
    vec2 front = nearestFront(waves);
    float size = waveSize(front.x);
    float distance = p.y - SHORE - front.y;
    if (size < 1.08 || distance < 2.0 || distance > 18.0) return vec2(0.0);
    float section = gnoise(vec2(p.x * 0.16 + 1.7, front.x));
    float energy = smoothstep(1.08, 1.29, size) * smoothstep(-0.22, 0.20, section);
    float gap = 0.36 * (distance - 6.5 - 3.4 * section) + 0.12 * p.x;
    float reach = smoothstep(2.0, 5.0, distance) * (1.0 - smoothstep(12.0, 18.0, distance));
    reach *= 1.0 - smoothstep(0.62, 1.0, 2.0 * min(waves.since, waves.until) / (waves.since + waves.until));
    float d = front.y + max(gap, 0.0) - 0.23;
    float face = d / (d < 0.0 ? 0.42 : 0.84);
    float small = energy * reach * exp(-face * face) * smoothstep(-0.42, 0.67, gap);
    float merge = energy * reach * exp(-gap * gap * 2.7 - 2.3 * d * d);
    return vec2(0.14 * small + 0.085 * merge, 0.33 * small + 0.94 * merge);
}

// A rotating, travelling current. Perpendicular differences of the same
// stream function turn parcels around each other with little compression.
vec2 eddies(vec2 p, float t) {
    vec2 q = p * 0.84 + vec2(-0.17, 0.12) * t;
    vec2 e = vec2(0.13, 0.0);
    return vec2(gnoise(q + e.yx) - gnoise(q - e.yx),
                gnoise(q - e) - gnoise(q + e)) / 0.26;
}

void main() {
    vec2 uv = gl_FragCoord.xy / uGrid;
    vec2 p = beachPoint(uv);
    float offshore = p.y - SHORE;
    float swell = surfHeight(p, uTime);
    // Outside the breakers all that remains is swell over deepening water.
    if (offshore > 30.0) {
        surfaceMap = vec4(0.0, swell, swell + SLOPE * offshore + 0.055, 1.0);
        flowMap = vec4(0.0);
        return;
    }

    Swash wash = swashAt(p.x, uTime);
    Waves waves = wavesAt(p, uTime);
    Breaker wave = breakerAt(p, uTime, waves, wash);
    vec4 here = texture(uPrev, uv) * uHistory;
    float shallow = 1.0 - smoothstep(-0.5, 6.0, offshore);
    float channel = channelsAt(p);
    float furrow = smoothstep(-0.06, 0.46, channel);
    float relief = 0.04 * fbm(p * 0.25) - 0.013 * channel;
    float bed = -SLOPE * offshore - 0.055 * smoothstep(5.4, 10.5, p.y) + shallow * relief;

    // A deep, fast rush rides over the ridges. The last, thin water
    // separates into streams in the hollows. Leave a little in low spots.
    float run = max(-wash.velocity / SURF_SPEED, 0.0);
    float approach = (1.0 - smoothstep(0.0, 0.25, wash.period - wash.age))
                   * runupFactor(waveSize(wash.wave + 1.0));
    float drain = max(0.0, wash.velocity);
    float corrugation = gnoise(p * vec2(8.2, 4.6) + 0.6 * channel);
    float edge = p.y - wash.line + (0.71 * channel - 3.2 * relief) * (1.0 - 0.48 * (run + approach))
               + 0.127 * corrugation;
    float wet = smoothstep(-0.105, 0.095 + 0.11 * (1.0 - run - approach), edge);
    float basin = smoothstep(0.02, 0.46, channel - 7.5 * relief + 0.36 * corrugation);
    float pool = min(here.b, 0.011 * basin) * exp(-uDt / (0.7 + 2.7 * basin));
    float bath = max(0.0, -bed);
    // The rise follows the front through the shallows. A single velocity
    // for the whole beach would lift the entire film at first contact.
    float ahead = wave.wave == wash.wave ? run : runupFactor(waveSize(wave.wave));
    float surge = smoothstep(-0.33, 0.42, wave.along) * ahead;
    float film = (0.014 + 0.036 * surge + 0.013 * drain * (0.35 + furrow))
               * (0.31 + 0.69 * smoothstep(0.0, 0.61, edge));
    film *= wet * (1.0 - smoothstep(0.0, 2.4, offshore));
    float join = max(0.0, min(0.032, film) - abs(bath - film));
    float layer = max(pool, max(bath, film) + 0.25 * join * join / max(film, 0.001));

    // Water leaving the sand keeps moving after the edge comes to rest.
    // Propagate that momentum offshore, faster in the narrow channels.
    float speed = 1.36 + 0.49 * furrow;
    float wetBed = max(wet, smoothstep(0.0, 0.018, bath));
    float discharge = drain * wetBed * (0.58 + 0.88 * furrow)
                    * (1.0 - smoothstep(-0.75, 0.34, offshore));
    vec2 upstream = beachUV(p - vec2(0.0, speed * uDt));
    float current = texture(uPrevFlow, upstream).b * uHistory * exp(-uDt / 3.7);
    current = max(discharge, current * wetBed);
    float outward = current * (1.0 - smoothstep(5.0, 10.0, offshore));

    // The two currents steepen short ripples and throw off whitewater at
    // their meeting point. Keep the returning ripples out of dry sand.
    float crest = exp(-abs(wave.along - 0.27) * 2.4);
    float oppose = outward * ahead * exp(-abs(wave.along + 0.20) * 2.35);
    float churn = gnoise(vec2(p.x * 3.6, (wave.along + wave.drop) * 3.1 - uTime * 2.1));
    float head = smoothstep(-0.16, 0.33, wave.along + 0.21 * churn) * crest;
    float rushing = head * (0.073 + 0.057 * churn) * ahead * ahead
                  * mix(0.41, 1.0, min(1.0, wave.foam));
    float creases = gnoise(vec2(p.x * 1.4, p.y * 1.85 - uTime * 2.52));
    float pulse = 0.5 + 0.5 * sin(7.1 * p.y - 9.65 * uTime + 3.0 * creases + 2.0 * channel);
    float rip = pulse * pulse * (0.52 + 0.78 * creases);
    float counter = (0.032 * outward * rip + oppose * (0.053 + 0.105 * rip))
                  * smoothstep(-1.5, 0.2, offshore);
    vec2 pair = overtake(p, waves);
    float depth = layer + swell + wetBed * shallow * rushing + counter + pair.x;
    float burst = min(1.0, pair.y + oppose * (0.59 + 1.68 * rip));

    // Carry foam in world metres. Fast water stretches out the wake,
    // while the returning current converges into the drainage channels.
    float bore = min(1.0, wave.foam) * (wave.wave == wash.wave ? 1.0 - shallow : 1.0);
    float flow = outward - SURF_SPEED * surge * shallow * (1.0 + 0.55 * channel);
    vec2 velocity = vec2(0.09 + 0.22 * uWind, mix(flow, -2.45, bore));
    vec2 eddy = eddies(p, uTime);
    velocity += (0.16 + 0.29 * bore + 0.14 * shallow + 0.56 * burst) * eddy;
    velocity.x += outward * 0.74 * (channelsAt(p + vec2(0.08, 0.0)) - channel);
    float floating = smoothstep(0.001, 0.022, depth);
    vec2 prevUV = beachUV(p - velocity * uDt * floating);
    float prev = texture(uPrev, prevUV).r * uHistory;
    float life = mix(5.4, 1.76, smoothstep(0.26, 0.89, prev)) * clamp(1.0 + 0.42 * eddy.y, 0.55, 1.55);
    float pockets = smoothstep(-0.12, 0.4, 0.46 * eddy.x + 0.42 * channel + 0.27 * corrugation);
    float carried = prev * exp(-uDt / mix(1.5 + 2.3 * pockets, life, floating));
    // Patches snag on exposed sand instead of vanishing at the waterline.
    float snag = here.r * exp(-uDt * (0.76 - 0.56 * pockets))
               * (1.0 - smoothstep(0.014, 0.035, depth));
    float source = wave.foam * wetBed * (0.9 + 0.19 * eddy.x) + burst;
    // Overlapping rafts coalesce. The remaining open fraction limits
    // how much new foam a passing front can deposit in a single step.
    float fill = clamp(source, 0.0, 1.0);
    float foam = max(carried, snag);
    foam = max(foam, fill) + min(foam, fill) * (1.0 - max(foam, fill)) * (1.0 - exp(-uDt * 3.0));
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
    float fresh = fill;
    float mass = gnoise(vec2(p.x, wave.along + wave.drop) * 5.2 + 0.75 * eddy + vec2(0.0, -uTime * 1.6));
    float roll = 0.55 + 0.87 * mass + 0.48 * churn + 0.18 * eddy.x;
    float froth = fresh * fresh * (0.033 + 0.085 * crest + 0.046 * wave.impact)
                * max(0.08, roll) * (0.36 + 0.64 * ahead);
    froth += 0.021 * foam * foam * (0.61 + 0.59 * corrugation);
    float surface = bed + depth + froth;

    float moisture = max(smoothstep(0.0004, 0.005, depth),
                         here.a * exp(-uDt / (1.8 + 3.6 * basin)));
    // Backtrace the displacement of the fine surface pattern alongside
    // density. Relax it as fresh bubbles replace distorted older ones.
    vec2 offset = texture(uPrevFlow, prevUV).rg * uHistory;
    offset -= velocity * uDt * floating;
    // Let stranded bubbles stay put. Reset empty cells before the next wave.
    offset *= exp(-uDt * (0.21 * floating + 2.2 * fresh)) * smoothstep(0.0, 0.055, foam);
    surfaceMap = vec4(foam, surface, depth, moisture);
    flowMap = vec4(offset, current * exp(-uDt * (1.9 * bore + surge)), burst);
}
`;

export function createFoam(renderer, uniforms) {
    const targets = [hdrTarget(1, 1, false, 2), hdrTarget(1, 1, false, 2)];
    const grid = new THREE.Vector2();
    let lastTime = null;
    let current = 0;

    const pass = fullScreenPass(renderer, new THREE.RawShaderMaterial({
        glslVersion: '300 es',
        vertexShader: RAW_VERTEX,
        fragmentShader: UPDATE,
        uniforms: {
            uPrev: { value: targets[1].texture },
            uPrevFlow: { value: targets[1].textures[1] },
            uTime: uniforms.uTime,
            uGrid: { value: grid },
            uHistory: { value: 0 },
            uDt: { value: 0 },
            uWind: uniforms.uWind
        },
        depthTest: false,
        depthWrite: false
    }));
    const material = pass.material;

    return {
        scene: pass.scene,
        setQuality: function (level) {
            grid.fromArray(GRID[level]);
            targets.forEach((target) => { target.setSize(grid.x, grid.y); });
            lastTime = null;
        },
        update: function (dt) {
            const next = 1 - current;
            material.uniforms.uPrev.value = targets[current].texture;
            material.uniforms.uPrevFlow.value = targets[current].textures[1];
            const time = uniforms.uTime.value;
            // Never drag an old wave into a new one on resuming a tab,
            // restoring a context or rendering a reduced-motion still.
            material.uniforms.uHistory.value = dt > 0 && lastTime !== null && Math.abs(time - lastTime) < 0.2 ? 1 : 0;
            material.uniforms.uDt.value = Math.min(dt, 0.1);
            lastTime = time;
            pass.render(targets[next]);
            current = next;
            uniforms.uFoamMap.value = targets[current].textures[0];
            uniforms.uFlowMap.value = targets[current].textures[1];
        }
    };
}
