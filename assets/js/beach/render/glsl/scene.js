// Ray-trace the sky, sea and sand using the camera's jittered rays.
// Each pixel stores linear light and depth. The depth hides objects
// behind waves and controls lens blur in glsl/post.js.
import { COMMON, TO_SCENE } from './common.js';
import { SKY } from './sky.js';
import { SURF } from './surf.js';
import { WATER } from './water.js';
import { SAND } from './sand.js';

const HEADER = /* glsl */ `
uniform vec2 uRes;
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform float uStars;
// Weather, each 0..1 (light.js has already dimmed and greyed the light for it).
uniform float uCloud;             // cloud cover: 0.35 is a few clouds, 1 overcast
uniform float uRain;
uniform float uFog;
uniform float uWind;
uniform sampler2D uFoamMap;       // surface and transport grid, from foam.js
uniform sampler2D uFlowMap;       // drift, return current and local agitation
// The camera (three.js), including this frame's jitter.
uniform mat4 uProjectionInverse;
uniform mat4 uCameraWorld;
uniform mat4 uViewProjection;
`;

const INTERSECTION = /* glsl */ `
// Set by the quality level (quality.js): steps through the spray, and fine
// detail such as the bubbles in foam (1 on, 0 off).
uniform int uSpraySteps;
uniform float uDetail;

// The grid contains foam density, surface height above sea level, depth
// of the water above the sand and residual moisture, in that order.
uniform int uSurfSteps;
vec4 surfaceAt(vec2 p) {
    return texture2D(uFoamMap, beachUV(p));
}

// x on the grid stays constant while travelling along the ray. z grows
// in proportion to distance, so only the vertical UV needs recomputing.
float aboveBeach(float u, vec3 ray, float dist) {
    float v = log(dist * ray.z) / log(GRID_FAR / GRID_NEAR);
    return ray.x + dist * ray.y - texture2D(uFoamMap, vec2(u, v)).g;
}

// Find the first surface along a ray, including the raised aerated head
// as it passes over the sand. The upper bound on the near run-up lets
// foreground rays start close to the water even on a low quality setting.
float marchBeach(vec3 ro, vec3 rd) {
    float level = SEA_LEVEL - ro.y;
    float seaDist = level / rd.y;
    float start = max(GRID_NEAR / rd.z, (level + 1.1) / rd.y);
    float end = min(seaDist, GRID_FAR / rd.z);
    if (start >= end) return seaDist;
    if (seaDist * rd.z < SHORE + 3.0) start = max(start, (level + 0.62) / rd.y);
    float u = beachUV(rd.xz).x;
    vec3 ray = vec3(-level, rd.y, rd.z / GRID_NEAR);
    float stepLen = (end - start) / float(uSurfSteps);
    float lo = start;
    float above = aboveBeach(u, ray, start);
    for (int i = 1; i <= 32; i++) {
        if (i > uSurfSteps) break;
        float hi = start + float(i) * stepLen;
        float below = aboveBeach(u, ray, hi);
        // A thin pitching crest can pass between two samples, especially
        // at phone resolution. Test the middle near a potential crossing.
        bool narrow = stepLen * rd.z > 0.24 && min(above, below) < 0.35 && hi * rd.z < 40.0;
        if (narrow || below <= 0.0) {
            // Refine the bracket on the steep front, where a height
            // difference of a few millimetres changes the visible foam.
            for (int j = 0; j < 5; j++) {
                float mid = 0.5 * (lo + hi);
                float d = aboveBeach(u, ray, mid);
                if (d <= 0.0) { hi = mid; below = d; }
                else { lo = mid; above = d; }
                if (below > 0.0) break;
            }
            if (below <= 0.0) return mix(lo, hi, above / max(above - below, 0.000001));
        }
        lo = hi;
        above = below;
    }
    return seaDist;
}
`;

const SHORELINE = /* glsl */ `
// Under a receding film we still see the wet grains. The last patches
// cling to those grains, sharing the density carried in by the wave.
vec3 shadeBeach(vec3 p, vec3 rd, float dist, float t) {
    Swash wash = swashAt(p.x, t);
    vec4 state = surfaceAt(p.xz);
    vec4 transport = texture2D(uFlowMap, beachUV(p.xz));
    if (p.z > GRID_FAR) state.b = SLOPE * (p.z - SHORE) + 0.055;
    float shadow = p.z < SHORE + 31.0 ? beachShadow(p) : 0.0;
    float wet = smoothstep(0.0002, 0.019, state.b);
    vec3 col = vec3(0.0);
    if (wet < 1.0) {
        col = shadeSand(p, rd, dist, wash, state);
        // Contact darkening under the overhanging rim of the oncoming wash.
        float rim = surfaceAt(p.xz + vec2(0.0, 0.085)).g - state.g;
        col *= 1.0 - 0.24 * shadow - 0.29 * smoothstep(0.004, 0.051, rim);
        if (state.r > 0.055) {
            vec3 tuft = residualFoam(p.xz, transport.rg, t, state.r, dist);
            col = mix(col, foamColor() * tuft.z * 0.84, tuft.x * (1.0 - 0.27 * shadow));
        }
    }
    if (wet > 0.0) {
        vec3 water = shadeWater(p, rd, dist, state, transport, wash, t, shadow);
        col = mix(col, water, wet);
    }
    return col;
}

// ---------------------------------------------------------------- spray

// Spray and mist over the surf, per metre. As a wave breaks, a brief, low
// burst of spray hangs over the lip and is blown back off it; seawater is
// heavy, so it stays close to the water and is gone in about a second. A
// faint haze hugs the surf zone.
float sprayDensity(vec3 p, float t) {
    float fromShore = p.z - SHORE;
    float above = p.y - SEA_LEVEL;
    float mist = 0.012 * exp(-above / 0.35) * (1.0 - smoothstep(5.0, 30.0, fromShore));
    Waves waves = wavesAt(p.xz, t);
    float n = waves.last;
    float since = waves.since;
    float brk = breakDistance(n, p.x);
    float plume = (1.0 - smoothstep(brk - 1.8, brk + 1.0, fromShore)) * exp(-since / 0.48)
        * waveSize(n) * smoothstep(0.0, brk, fromShore);
    if (plume < 0.01) return mist;
    plume *= breakingSection(n, p.x, waveSize(n), since);
    // Low over the water, never a rising column.
    float height = 0.25 + 0.3 * (1.0 - exp(-since / 0.4));
    // Patchy along the crest and blown back, not streaked upwards.
    float patches = smoothstep(-0.1, 0.6, fbm(vec2(p.x * 0.7 + t * 0.2, p.z * 1.1 - since * 1.4)));
    return plume * exp(-above / height) * patches * 0.75 + mist;
}

// Spray between the camera and a surface tHit away: light it scatters
// towards the camera (rgb) and how much it hides (a).
vec4 spray(vec3 ro, vec3 rd, float tHit, float t) {
    float t0 = max((SEA_LEVEL + 2.0 - ro.y) / rd.y, (SHORE - ro.z) / rd.z);
    float t1 = min(tHit, (SHORE + 32.0 - ro.z) / rd.z);
    if (t0 >= t1) return vec4(0.0);
    float stepLen = (t1 - t0) / float(uSpraySteps);
    float jitter = (hash(gl_FragCoord.xy) - 0.5) * 0.3;   // a little, so the steps don't band
    float depth = 0.0;
    for (int i = 0; i < 8; i++) {
        if (i >= uSpraySteps) break;
        depth += sprayDensity(ro + rd * (t0 + stepLen * (float(i) + 0.5 + jitter)), t) * stepLen;
    }
    depth *= 0.6 + 0.8 * uWind;
    // Droplets glow when the sun shines through them.
    vec3 light = foamColor() * 0.85 + uSunCol * sunAboveHorizon() * 1.4 * pow(max(dot(rd, uSunDir), 0.0), 5.0);
    return vec4(light, 1.0 - exp(-depth));
}

`;

const MAIN = /* glsl */ `
void main() {
    // This pixel's ray, from the three.js camera, in beach coordinates.
    vec2 ndc = gl_FragCoord.xy / uRes * 2.0 - 1.0;
    vec4 view = uProjectionInverse * vec4(ndc, 1.0, 1.0);
    vec3 dir = (uCameraWorld * vec4(normalize(view.xyz / view.w), 0.0)).xyz;
    vec3 rd = normalize(vec3(dir.x, dir.y, -dir.z));
    vec3 ro = vec3(0.0, CAM_HEIGHT, 0.0);
    float t = uTime;

    vec3 col;
    float dist = -1.0;                   // the sky: nothing to hit
    if (rd.y >= 0.0) {
        col = sky(rd, true);
    } else {
        dist = marchBeach(ro, rd);
        vec3 hit = ro + rd * dist;
        col = shadeBeach(hit, rd, dist, t);
        if (hit.z > SHORE) {
            vec4 mist = spray(ro, rd, dist, t);
            col = mix(col, mist.rgb, mist.a);
        }
        // Aerial haze, a little darker than the sky so the horizon stays crisp.
        col = mix(col, uHorizon * 0.75, 1.0 - exp(-dist * 0.0006));
        // Fog, and the grey veil of heavy rain.
        col = mix(col, fogColor(), 1.0 - exp(-dist * (uFog * 0.03 + uRain * 0.006)));
    }

    // The air around the sun or moon glows; the camera's bloom (post.js)
    // spreads the brightest light further.
    float toSun = max(dot(rd, uSunDir), 0.0);
    float shining = sunAboveHorizon() * (1.0 - 0.85 * uFog) * (1.0 - 0.8 * uCloud * uCloud);
    col += uSunCol * shining * (0.06 * pow(toSun, 60.0) + 0.02 * pow(toSun, 8.0));

    gl_FragColor = vec4(max(col, 0.0), 1.0);

    // True depth, so later geometry is hidden behind nearer water.
    if (dist < 0.0) {
        gl_FragDepth = 1.0;
    } else {
        vec4 clip = uViewProjection * vec4(toScene(ro + rd * dist), 1.0);
        gl_FragDepth = clamp(clip.z / clip.w * 0.5 + 0.5, 0.0, 1.0);
    }
}
`;

export const SCENE = HEADER + COMMON + TO_SCENE + SKY + SURF + INTERSECTION + WATER + SAND + SHORELINE + MAIN;
