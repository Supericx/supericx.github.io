import { COMMON, TO_SCENE } from './common.js';
import { SURF } from './surf.js';

/*
 * Spray: droplets thrown off the breaking waves.
 *
 * Each droplet has a spot along the beach. Some launch from the breaking
 * lip and others from the rolling head as it runs ashore. Reconstruct
 * the launch position from the wave clock, then let each droplet fall
 * under gravity. The scene depth hides it when it hits the water again.
 */
const WIDTH = 56;                        // metres of beach, centred ahead

export const SPRAY_VERTEX = /* glsl */ `
attribute vec4 seed;                     // everything comes from this (position is unused)
uniform vec2 uRes;
uniform float uTime;
uniform float uWind;
uniform float uRain;
uniform float uFog;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uLight;                     // the sky's light on white droplets
uniform vec3 uFogColor;
uniform float uAmount;                   // 0 hides the spray
varying vec3 vColor;
varying float vAlpha;
` + COMMON + SURF + TO_SCENE + /* glsl */ `
const float LIFE = 1.2;                  // seawater is heavy: thrown up, it is down again within a second or so

void hide() {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    vAlpha = 0.0;
}

// Small splashes just ahead of the foam. Sample the wave at launch time
// so a bead in flight is independent of the changing water beneath it.
void splash() {
    float cycle = uTime * 3.0 + seed.y;
    vec2 random = hash2(vec2(floor(cycle), seed.z * 71.0));
    float x = (seed.x - 0.5) * 24.0 + random.x - 0.5;
    float age = fract(cycle) / 3.0;
    float launch = uTime - age;
    Swash wash = swashAt(x, launch);
    float until = wash.period - wash.age;
    bool incoming = until < 3.6;
    float speed = incoming ? SURF_SPEED : -wash.velocity;
    if (speed < 0.48) { hide(); return; }
    float front = incoming ? restingLine(x) + SURF_SPEED * until : wash.line;
    vec2 lip = vec2(x, front + 0.08 + 0.32 * seed.w);
    Breaker wave = breakerAt(lip, launch, wavesAt(lip, launch), wash);
    float energy = smoothstep(0.22, 0.98, wave.foam) * (speed / SURF_SPEED);
    if (incoming) energy *= 1.0 - smoothstep(2.4, 3.6, until);
    if (energy < 0.02) { hide(); return; }

    float r = random.y;
    float level = max(-SLOPE * lip.y, SEA_LEVEL) + surfHeight(lip, launch);
    vec3 p = vec3(x, level + energy * (0.064 + 0.084 * seed.w), lip.y);
    p += vec3((seed.w - 0.5) * 1.45, (0.41 + r) * energy, -speed - 1.35 * seed.w) * age;
    p.y -= 4.9 * age * age;
    vec4 viewPosition = viewMatrix * vec4(toScene(p), 1.0);
    gl_Position = projectionMatrix * viewPosition;
    gl_PointSize = clamp((0.007 + 0.018 * r) * uRes.y / -viewPosition.z, 1.2, 3.8);
    float life = smoothstep(0.0, 0.038, age) * (1.0 - smoothstep(0.12, 0.32, age));
    vColor = uLight * 1.36;
    vAlpha = life * energy * uAmount * 0.46 * exp(-uFog * lip.y);
}

void main() {
    if (seed.z > 0.82) { splash(); return; }
    float x = (seed.x - 0.5) * ${WIDTH.toFixed(1)};
    float delay = seed.y * 0.6;          // spray keeps coming off the lip as the wave pours over

    // Of the waves around now, the one whose break this droplet belongs to.
    float base = floor((uTime + 16.0 / SURF_SPEED) / SURF_PERIOD);
    float age = -1.0;
    float n = 0.0;
    float brk = 0.0;
    for (int k = -1; k <= 1; k++) {
        float wave = base + float(k);
        float b = breakDistance(wave, x);
        // The moment its crest reached the break point.
        float broke = arrival(wave, x) - b / SURF_SPEED;
        float a = uTime - broke - delay;
        if (a >= 0.0 && a < LIFE) {
            age = a;
            n = wave;
            brk = b;
        }
    }
    if (age < 0.0) { hide(); return; }
    float size = waveSize(n);
    float strength = breakingSection(n, x, size, delay);
    if (seed.z > strength * size * 0.8 * uAmount) {
        hide();
        return;
    }

    // Thrown off the lip, some forward with the plunging water and some up
    // and back on the wind, then pulled straight back down: real droplets
    // fall under full gravity, with only a little air drag.
    float sideways = seed.w - 0.5;
    float back = fract(seed.y * 13.7);
    Lip section = lipAt(x, n, uTime - age, delay);
    vec2 lip = vec2(x, SHORE + brk - SURF_SPEED * delay + section.crest);
    vec3 start = vec3(lip.x, SEA_LEVEL + surfHeight(lip, uTime - age), lip.y);
    vec3 velocity = vec3(sideways * 0.7,
                         (1.2 + 1.8 * fract(seed.z * 7.31)) * size,
                         mix(-3.4, 0.6 + 2.2 * uWind, back));
    float drag = 0.6;
    vec3 p = start + velocity * (1.0 - exp(-drag * age)) / drag;
    p.y -= 4.9 * age * age;
    if (p.y < SEA_LEVEL) {
        hide();
        return;
    }

    vec4 viewPosition = viewMatrix * vec4(toScene(p), 1.0);
    gl_Position = projectionMatrix * viewPosition;
    float depth = -viewPosition.z;
    float life = age / LIFE;
    // Small droplets that stay small; many faint ones read as a burst of spray.
    gl_PointSize = max(1.2, mix(0.04, 0.09, life) * uRes.y * 0.5 * projectionMatrix[1][1] / max(depth, 0.5));
    vAlpha = (1.0 - life) * smoothstep(0.0, 0.05, age) * 0.2;

    // Sky light, and the sun shining through the droplets towards the eye.
    vec3 view = normalize(p - vec3(0.0, CAM_HEIGHT, 0.0));
    float through = pow(max(dot(view, uSunDir), 0.0), 5.0) * smoothstep(-0.03, 0.04, uSunDir.y);
    vColor = uLight + uSunCol * 1.4 * through;
    vColor = mix(vColor, uFogColor, 1.0 - exp(-depth * (uFog * 0.03 + uRain * 0.006)));
}
`;

export const SPRAY_FRAGMENT = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
    vec2 c = gl_PointCoord * 2.0 - 1.0;
    float r = dot(c, c);
    if (r > 1.0) discard;
    float a = exp(-r * 4.0) * vAlpha;      // soft all the way out
    // Premultiplied; the target's alpha is left alone.
    gl_FragColor = vec4(vColor * a, a);
}
`;

/*
 * Rain: drops falling through a box of air in front of the camera, drawn
 * as short streaks along their fall (what a film shutter catches), slanted
 * by the wind, lit by the sky and fading into the fog. Each drop's place
 * comes from the time alone; they are depth-tested, so the sea hides drops
 * beyond it. How many fall follows the weather (uRain). Rain is drawn into
 * its own layer and laid over the picture after anti-aliasing (post.js),
 * which would otherwise average thin, fast streaks away.
 */
// The box of air, in beach coordinates (metres): x, y and z from, z to sea.
const LOW = [-24, -0.4, 0.6];
const SIZE = [48, 14, 40];

export const RAIN_VERTEX = /* glsl */ `
attribute vec4 seed;
attribute float tail;                    // 0 at the drop, 1 at the end of its streak
uniform float uTime;
uniform float uRain;
uniform float uWind;
uniform float uFog;
uniform vec3 uAmbient;
uniform vec3 uFogColor;
varying vec3 vColor;
varying float vAlpha;
` + COMMON + TO_SCENE + /* glsl */ `
void main() {
    vec3 low = vec3(${LOW.join(', ')});
    vec3 size = vec3(${SIZE.join('.0, ')}.0);
    // Falling at about 8 m/s, blown sideways by the wind.
    vec3 velocity = vec3(2.5 * uWind, -7.0 - 2.0 * seed.w, 0.4 * uWind);
    vec3 p = low + fract(seed.xyz + velocity * uTime / size) * size;
    // The streak: where the drop was a fifteenth of a second ago.
    p -= velocity * 0.066 * tail;
    vec4 viewPosition = viewMatrix * vec4(toScene(p), 1.0);
    gl_Position = projectionMatrix * viewPosition;
    float dist = -viewPosition.z;
    // Only as many drops as the weather calls for; none below the water.
    float falling = step(seed.w, uRain) * step(SEA_LEVEL, p.y);
    vColor = mix(uAmbient * 2.4, uFogColor, 1.0 - exp(-dist * (uFog * 0.03 + uRain * 0.006)));
    vAlpha = falling * mix(0.7, 0.15, smoothstep(2.0, 30.0, dist)) * mix(1.0, 0.25, tail);
}
`;

export const RAIN_FRAGMENT = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
    gl_FragColor = vec4(vColor * vAlpha, vAlpha);
}
`;
