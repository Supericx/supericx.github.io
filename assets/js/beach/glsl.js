---
# Jekyll stamps the build into the imports below, so a browser never
# mixes modules from two versions of the site.
---
/*
 * The beach's GLSL, in pieces shared by the scene (scene.js), the spray
 * (spray.js), the gulls (gulls.js) and the foam simulation (foam.js), so
 * they all agree on where the shore is and when each wave breaks.
 *
 * World units are metres: x along the beach, y up, z out to sea, with the
 * camera standing on the sand at x = 0, z = 0.
 */

// Constants and noise.
export const COMMON = /* glsl */ `
// World units are metres. The camera stands on the beach looking out to sea
// along +z; the sand slopes gently down into the water.
const float CAM_HEIGHT = 1.7;
const float PITCH = 0.03;
const float SLOPE = 0.035;
const float SEA_LEVEL = -0.315;
const float SHORE = 9.0;            // where the sand meets sea level: -SEA_LEVEL / SLOPE
const float MAX_RUNUP = 3.5;        // how far a wave washes up the sand beyond the shore line
const float WAVE_HEIGHT = 0.55;
const int WAVES = 14;
const float PI = 3.14159265;

// ---------------------------------------------------------------- noise

float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
}

vec2 hash2(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    q += dot(q, q.yzx + 33.33);
    return fract((q.xx + q.yz) * q.zy);
}

// Gradient noise in roughly [-0.7, 0.7].
float gnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    float a = dot(hash2(i) * 2.0 - 1.0, f);
    float b = dot(hash2(i + vec2(1.0, 0.0)) * 2.0 - 1.0, f - vec2(1.0, 0.0));
    float c = dot(hash2(i + vec2(0.0, 1.0)) * 2.0 - 1.0, f - vec2(0.0, 1.0));
    float d = dot(hash2(i + 1.0) * 2.0 - 1.0, f - 1.0);
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

const mat2 OCTAVE = mat2(1.6, 1.2, -1.2, 1.6);

// Fractal noise in roughly [-1, 1].
float fbm(vec2 p) {
    float sum = 0.0;
    float amp = 0.6;
    for (int i = 0; i < 4; i++) {
        sum += amp * gnoise(p);
        p = OCTAVE * p;
        amp *= 0.5;
    }
    return sum;
}

// Distance to the nearest border between drifting cells (second-nearest
// point minus nearest): thin strands along the borders make lacy foam.
float cellEdge(vec2 p, float t) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    float d1 = 8.0;
    float d2 = 8.0;
    for (int y = -1; y <= 1; y++) {
        for (int x = -1; x <= 1; x++) {
            vec2 g = vec2(float(x), float(y));
            vec2 o = 0.5 + 0.4 * sin(t + 6.2831 * hash2(i + g));
            vec2 r = g + o - f;
            float d = dot(r, r);
            if (d < d1) {
                d2 = d1;
                d1 = d;
            } else if (d < d2) {
                d2 = d;
            }
        }
    }
    return sqrt(d2) - sqrt(d1);
}
`;

// Sky, clouds, light and the open sea (scene only; needs the scene uniforms).
export const SKY = /* glsl */ `
// ---------------------------------------------------------------- sky

vec3 ambientLight() {
    return mix(uHorizon, uZenith, 0.4) * 0.5;
}

float sunAboveHorizon() {
    return smoothstep(-0.03, 0.04, uSunDir.y);
}

// 0 under moonlight, 1 in full sun.
float daylight() {
    return smoothstep(0.2, 0.8, dot(uSunCol, vec3(0.3, 0.6, 0.1)));
}

// A low bank of broken cloud seen in perspective. Keep the larger forms
// in reflections too. The last octaves only resolve in the direct view.
float cloudField(vec2 p, bool detailed) {
    vec2 warp = vec2(gnoise(p * 0.62 + 3.1), gnoise(p * 0.54 - 1.7));
    p += 0.58 * warp;
    float base = fbm(p) + 0.28 * gnoise(p * 0.44 + 5.0);
    if (detailed) base += 0.28 * fbm(p * 6.3 + warp) + 0.11 * fbm(p * 18.0);
    return base + 1.04 * (uCloud - 0.5);
}

// Each spit disappears into a little more sea haze than the one in
// front. The near point carries a small lighthouse, visible in the water
// too because reflections use the same direction-space skyline.
float headland(float x, float layer) {
    float inland = -x - (0.13 + 0.088 * layer);
    vec2 p = vec2(x * 12.0 + 4.6 * layer, 8.75 + 9.3 * layer);
    float hills = fbm(p) + 0.16 * fbm(p * 7.8);
    return min(inland * 0.24, 0.043) * (0.73 - 0.09 * layer)
        + (0.015 + 0.044 * smoothstep(0.0, 0.23, inland)) * hills
        + 0.0014 * gnoise(p * 36.0);
}

const float POINT_X = -0.333;
float beacon() {
    // One slow sweep every ten seconds, with a dim pilot light in between.
    float dark = 1.0 - smoothstep(0.04, 0.38, dot(uHorizon, vec3(0.3, 0.6, 0.1)));
    return dark * (0.09 + 0.91 * pow(0.5 + 0.5 * cos(uTime * 0.6283185), 26.0));
}

vec3 coastline(vec3 rd, vec3 air) {
    if (rd.x > -0.09 || rd.y > 0.11 || uFog >= 0.68) return air;
    vec3 col = air;
    for (int i = 0; i < 3; i++) {
        float layer = float(i);
        if (-rd.x < 0.10 + 0.088 * layer) continue;
        float ridge = headland(rd.x, layer);
        float edge = smoothstep(rd.y - 0.00065, rd.y + 0.00065, ridge);
        vec3 land = ambientLight() * vec3(0.17, 0.23, 0.35);
        float opacity = (0.24 + 0.21 * layer) * (1.0 - 0.26 * exp(-rd.y * 125.0));
        col = mix(col, land, opacity * edge);
        // Pinpricks of warm light in the little coves along the far shore.
        if (i == 1 && uStars > 0.0 && rd.y < 0.009) {
            vec2 village = vec2(rd.x, rd.y * 1.4) * 280.0;
            vec2 cell = floor(village);
            vec2 light = fract(village) - (0.24 + 0.52 * hash2(cell));
            float lamps = step(0.82, hash(cell + 1.7)) * exp(-dot(light, light) * 53.0);
            col += vec3(0.65, 0.28, 0.09) * lamps * uStars * edge;
        }
    }
    if (abs(rd.x - POINT_X) < 0.032 && rd.y < 0.065) {
        vec2 local = (rd.xy - vec2(POINT_X, headland(POINT_X, 2.0))) * 1000.0;
        float h = local.y;
        float x = abs(local.x);
        float tower = (1.0 - smoothstep(1.6, 2.35, x + 0.057 * h))
            * smoothstep(-1.3, 0.0, h) * (1.0 - smoothstep(9.3, 10.1, h));
        float shade = smoothstep(-1.2, 1.2, local.x * sign(uSunDir.x - POINT_X));
        col = mix(col, ambientLight() + uSunCol * (0.08 + 0.28 * shade), tower);
        float roof = (1.0 - smoothstep(1.7, 2.35, x + max(0.0, h - 11.5)))
            * smoothstep(9.1, 9.9, h);
        col = mix(col, ambientLight() * 0.24, roof);
        vec2 lamp = local - vec2(0.0, 10.8);
        float d2 = dot(lamp, lamp);
        col += vec3(1.0, 0.63, 0.28) * beacon() * (4.6 * exp(-d2 * 0.48) + 0.18 * exp(-d2 * 0.019));
    }
    return mix(col, air, smoothstep(0.0, 0.68, uFog + uRain * 0.34));
}

// The color of the fog and of the haze of rain.
vec3 fogColor() {
    return mix(uHorizon, vec3(dot(uHorizon, vec3(0.3, 0.6, 0.1))), 0.5) * 0.95;
}

// The sky in direction rd. detailed is for the sky itself; reflections,
// which are blurred by the waves anyway, use cheaper clouds.
vec3 sky(vec3 rd, bool detailed) {
    float y = max(rd.y, 0.0);
    // When the sun is low, the horizon glows warm only on its side of the sky
    // and turns cooler and paler away from it.
    float lowSun = 1.0 - smoothstep(0.1, 0.5, uSunDir.y);
    float sunward = clamp(dot(normalize(rd.xz + 1e-4), normalize(uSunDir.xz + 1e-4)) * 0.5 + 0.5, 0.0, 1.0);
    vec3 horizon = mix(uHorizon, uHorizon * vec3(0.46, 0.67, 1.24),
        lowSun * (1.0 - pow(sunward, 6.0)));
    vec3 col = mix(horizon, uZenith, pow(smoothstep(0.0, 0.33, y), 0.41));
    // A band of brighter haze lies along the horizon.
    col = mix(col, horizon * 1.15 + uSunCol * 0.04, exp(-y * 22.0) * 0.45);

    float sd = clamp(dot(rd, uSunDir), 0.0, 1.0);
    // Forward scattering gives a hot aureole and a much wider wash of
    // amber along the horizon. The water shades the solar disc separately.
    float clear = 1.0 - smoothstep(0.55, 1.0, uCloud);
    col += uSunCol * (0.075 * pow(sd, 8.0) + 0.3 * pow(sd, 65.0)
        + clear * 0.68 * pow(sd, 530.0));
    if (detailed && sd > 0.99985) {
        // A faint mottling of lunar basins and a darker limb at night.
        float disc = smoothstep(0.999898, 0.999917, sd);
        float maria = smoothstep(-0.12, 0.21, fbm((rd.xy - uSunDir.xy) * 205.0));
        float moon = (0.62 + 0.46 * maria) * (0.7 + 0.3 * smoothstep(0.99991, 0.99998, sd));
        col += uSunCol * 8.0 * disc * clear * mix(1.0, moon, uStars);
    }

    if (uStars > 0.0) {
        vec2 grid = vec2(atan(rd.x, rd.z), asin(rd.y)) * 160.0;
        vec2 cell = floor(grid);
        vec2 offset = fract(grid) - (0.25 + 0.5 * hash2(cell));
        float point = 1.0 - smoothstep(0.0, 0.18, length(offset));
        float twinkle = 0.7 + 0.3 * sin(uTime * (1.0 + 3.0 * hash(cell + 3.0)) + 6.28 * hash(cell));
        float star = point * step(0.982, hash(cell)) * hash(cell + 7.0) * twinkle;
        col += vec3(star) * uStars * smoothstep(0.035, 0.18, y);
    }

    // High ice clouds stretch downwind. Below them, the billows cast
    // shadows on one another, with low sun lighting their thinner margins.
    // Keep the drift independent of the weather slider. Multiplying the
    // clock by changing wind speed would fast-forward hours of motion.
    vec2 wind = vec2(uTime * 0.0058, 0.0);
    if (detailed) {
        vec2 high = vec2(rd.x * 5.0, (y - 0.09 * rd.x) * 26.0) + wind * 0.38;
        float wisps = fbm(high + 1.6 * gnoise(high * 0.38)) + 0.28 * fbm(high * 3.1);
        col += (uSunCol * 0.21 + ambientLight() * 0.65) * clear
            * smoothstep(0.06, 0.29, y) * smoothstep(-0.03, 0.5, wisps);
    }
    vec2 q = rd.xz / (y + 0.052) * 1.18 + wind;
    float field = cloudField(q, detailed);
    float density = smoothstep(-0.045, 0.37, field);
    float toward = detailed ? cloudField(q + normalize(uSunDir.xz + 1e-4) * 0.145, false) : field;
    float lit = exp(-4.3 * max(0.0, toward + 0.04));
    float rim = pow(sd, 9.0) * (1.0 - density) * 1.25;
    float twilight = smoothstep(-0.14, -0.02, uSunDir.y) * (1.0 - smoothstep(0.06, 0.25, uSunDir.y));
    vec3 skylight = mix(uHorizon, uZenith, 0.6 + 0.32 * lowSun);
    vec3 cloudCol = skylight * mix(1.1, 0.64, density)
        + uSunCol * (0.08 + 0.59 * lit + rim) * (1.0 - 0.53 * density);
    cloudCol += vec3(1.0, 0.29, 0.24) * twilight * (0.3 + 0.7 * pow(sunward, 5.0))
        * (0.2 + 0.42 * lit) * (1.0 - 0.7 * uCloud * uCloud);
    float cover = density * smoothstep(0.004, 0.095, y) * (1.0 - 0.36 * uStars);
    // Thin cloud transmits the disc and some of the glow around it.
    col = mix(col, cloudCol, cover * (0.94 - 0.28 * clear * pow(sd, 400.0)));
    col = coastline(rd, col);
    // Fog swallows the horizon and climbs a little way up the sky.
    return mix(col, fogColor(), uFog * exp(-y * 6.0));
}

// ---------------------------------------------------------------- sea

// Sum of sharp-crested waves, travelling mostly towards the shore with some
// spread. Each wave drags the sample point a little, so small waves bunch on
// the crests of big ones. Small waves fade with distance to avoid shimmer.
// Returns height in [0, 1].
float oceanWaves(vec2 p, float t, float dist) {
    float height = 0.0;
    float total = 0.0;
    float amp = 1.0;
    float k = 0.25;
    for (int i = 0; i < WAVES; i++) {
        float fi = float(i);
        // Even the longest waves come from a spread of directions, so their
        // crests cross instead of lining up in regular bands.
        float angle = sin(fi * 2.4) * mix(0.6, 1.2, fi / float(WAVES));
        vec2 dir = vec2(sin(angle), -cos(angle));
        float phase = dot(dir, p) * k - t * sqrt(9.81 * k) + fi * 1.7;
        float wave = exp(sin(phase) - 1.0);
        float visible = exp(-dist * k * 0.004);
        p += dir * wave * cos(phase) * amp * 0.35;
        height += wave * amp * visible;
        total += amp;
        amp *= 0.78;
        k *= 1.22;
    }
    return height / total;
}
`;

// The surf: one clock for every wave, its shape, its foam and the swash.
export const SURF = /* glsl */ `
// ---------------------------------------------------------------- surf
//
// Sets of long-crested swell roll in towards the beach, one every
// SURF_PERIOD seconds. Each steepens, curls white at its break point,
// runs in as a bore of whitewater that leaves lacy foam behind it, and
// washes up the sand as the swash (see waterLine), all on one clock.

const float SURF_PERIOD = 9.0;
const float SURF_SPEED = 3.0;           // m/s, shallow-water wave speed
const float SURF_LENGTH = 27.0;         // SURF_PERIOD * SURF_SPEED

// Crest lines run slightly oblique and uneven, so waves peel along the beach.
// It is exactly 0 at x = 0 (gradient noise is 0 on whole-number points), so
// surf-sound.js can time the waves straight ahead from the clock alone.
float surfOffset(float x) {
    return 0.195 * x + 3.0 * gnoise(vec2(x * 0.025, 4.0))
        + 1.8 * gnoise(vec2(x * 0.11, 9.0)) + 0.38 * gnoise(vec2(x * 0.52, 3.0));
}

// Whole numbers are crests. It grows with time and with distance from
// shore, so the crests travel in towards the beach.
float surfPhase(vec2 p, float t) {
    return (t * SURF_SPEED + p.y - SHORE + surfOffset(p.x)) / SURF_LENGTH;
}

// Waves come in sets: some bigger, some smaller.
float waveSize(float n) {
    return 0.6 + 0.8 * hash(vec2(n, 1.7));
}

// How far from the shore wave n breaks: bigger waves break further out.
float breakDistance(float n, float x) {
    return 6.0 + 10.0 * waveSize(n) + 7.0 * gnoise(vec2(x * 0.07, n * 1.3));
}

// How hard wave n breaks along the beach: peaks that pour over in places,
// gentler spilling in between.
float breakStrength(float n, vec2 p) {
    return smoothstep(-0.4, 0.3, gnoise(vec2(p.x * 0.07, n * 2.1) + vec2(0.0, p.y * 0.02)));
}

// Wave geometry. Near the shore the sea is a real surface the camera's rays
// march through (marchSurf), so waves rise, hide the water behind them and
// show their faces; further out it is flat, with waves drawn in its normals.
const float WAVE_TOP = 0.95;            // no wave stands taller than this above sea level
const float SURF_REACH = 70.0;          // metres from shore that have real waves
// Steps when marching the surf: set by the quality level (main.js), up to 32.
uniform int uSurfSteps;

// Height (m) of the surf above sea level. Swell builds as it nears its break
// point, its shoreward face steepening; once broken it runs in as a lower
// bore, a steep turbulent front with a long settling tail, and flattens out
// over the last few metres to meet the swash.
float surfHeightAmp(vec2 p, float t, out float amp) {
    amp = 0.0;
    float fromShore = p.y - SHORE;
    if (fromShore <= 0.0 || fromShore >= SURF_REACH) return 0.0;
    float psi = surfPhase(p, t);
    float n = floor(psi + 0.5);         // the nearest crest
    float g = psi - n;                  // -0.5..0.5, negative on its shoreward side
    float size = waveSize(n);
    float brk = breakDistance(n, p.x);
    float shoal = 1.0 - smoothstep(brk, brk + 45.0, fromShore);
    float broken = 1.0 - smoothstep(brk - 2.0, brk + 0.5, fromShore);
    // Each wave is higher in some stretches of the shore than others, so
    // its crest is never one long even line: one section curls over while
    // its neighbours are still rising or already flattening out.
    float peak = gnoise(vec2(p.x * 0.09, n * 1.7 + 3.0)) + 0.55 * gnoise(vec2(p.x * 0.28, n * 2.9));
    // Short folds run along the lip as the wave spills. Keep a small rolling
    // front all the way to shore, even after the larger swell has collapsed.
    float folds = gnoise(vec2(p.x * 1.4 + t * 0.4, n + t * 1.2));
    float ridge = 0.41 + 0.77 * smoothstep(-0.35, 0.35, peak) + 0.16 * folds * broken;
    float roller = mix(0.19, 0.56, smoothstep(0.0, brk, fromShore));
    amp = 0.5 * size * ridge * mix(mix(0.12, 1.0, shoal * shoal), roller, broken)
        * smoothstep(0.0, 2.4, fromShore) * (1.0 - smoothstep(SURF_REACH - 25.0, SURF_REACH, fromShore));
    // Far out the swell is low and broad, a long rounded hump; it steepens
    // into a sharp face only as it nears the break.
    float front = mix(mix(0.19, 0.032, shoal * shoal), 0.018, broken);
    float back = mix(0.24, 0.13, shoal);
    float x = g / (g < 0.0 ? front : back);
    float profile = exp(-x * x);
    if (g > 0.0) profile = mix(profile, exp(-g / 0.12) * (1.0 - smoothstep(0.3, 0.5, g)), broken);

    // A shorter cross-swell travels obliquely through the larger waves.
    // The two trains interfere, lifting and lowering sections of each lip.
    // Fade the ripples before the back end of the marching volume.
    float crossSea = gnoise(p * vec2(0.26, 0.42) + vec2(-0.18, 0.91) * t);
    float ripple = 0.5 + 0.5 * sin(dot(p, vec2(0.69, 1.74)) + t * 4.29 + 2.2 * crossSea);
    float lift = (0.035 + 0.047 * crossSea) * ripple * ripple;
    lift *= smoothstep(0.0, 7.0, fromShore) * (1.0 - smoothstep(28.0, 56.0, fromShore));
    return amp * profile + lift * (1.0 - 0.7 * profile);
}

float surfHeight(vec2 p, float t) {
    float amp;
    return surfHeightAmp(p, t, amp);
}

// Where a ray first meets the surf: march through the band of water the
// waves can reach, then interpolate between the last two samples. tFlat is
// where the ray meets a flat sea.
float marchSurf(vec3 ro, vec3 rd, float tFlat, float t) {
    float t0 = max((SEA_LEVEL + WAVE_TOP - ro.y) / rd.y, (SHORE - ro.z) / rd.z);
    float t1 = min(tFlat, (SHORE + SURF_REACH - ro.z) / rd.z);
    if (t0 >= t1) return tFlat;
    float prevT = t0;
    vec3 p = ro + rd * t0;
    float prevD = p.y - SEA_LEVEL - surfHeight(p.xz, t);
    for (int i = 1; i <= 32; i++) {
        if (i > uSurfSteps) break;
        float tt = mix(t0, t1, float(i) / float(uSurfSteps));
        p = ro + rd * tt;
        float d = p.y - SEA_LEVEL - surfHeight(p.xz, t);
        if (d < 0.0) return prevT + (tt - prevT) * prevD / (prevD - d);
        prevT = tt;
        prevD = d;
    }
    return tFlat;
}

// Foam density from breaking waves: a white wall at the curl and the bore's
// front, then whitewater that thins out over the following seconds.
float surfFoam(vec2 p, float t, float psi) {
    if (p.y - SHORE > 40.0) return 0.0;     // no wave breaks this far out
    float n = floor(psi + 0.5);
    float brk = breakDistance(n, p.x);
    float strength = breakStrength(n, p);
    float broken = 1.0 - smoothstep(brk - 1.5, brk + 1.0 + 3.0 * strength, p.y - SHORE);
    // A continuous envelope across the crest keeps the white lip attached
    // to the spilling face. Its turbulent wake stretches several metres out.
    float along = (psi - n) * SURF_LENGTH;
    float tumble = fbm(vec2(p.x * 2.0, along * 1.6 - t * 1.3));
    float front = smoothstep(-0.86, -0.12, along + 0.45 * tumble);
    float eddy = gnoise(vec2(p.x * 0.54, along * 0.31 + n));
    float wake = exp(-max(0.0, along) / (1.65 + 2.6 * strength + 1.2 * eddy));
    return broken * front * wake * (0.83 + 0.61 * strength + 0.5 * tumble + 0.24 * eddy)
        * (1.0 - smoothstep(8.0, 12.0, along));
}

// Swash first races up the beach, then drains slowly. Cross-shore
// channels and small spits along the rim break up the water line.
const float TURN = 0.22;
float swashPeak(float n, float x) {
    float channel = gnoise(vec2(x * 0.45, n)) + 0.35 * gnoise(vec2(x * 1.7, n + 2.6));
    return MAX_RUNUP * (0.45 + 0.4 * waveSize(n)) * (1.0 + 0.23 * channel);
}

float shoreWobble(float x) {
    return 0.95 * fbm(vec2(x * 0.85, 1.3)) + 0.09 * fbm(vec2(x * 6.5, 0.2));
}

float waterLine(float x, float t) {
    float psi = (t * SURF_SPEED + surfOffset(x)) / SURF_LENGTH;
    float f = fract(psi);
    float r = f < TURN ? 1.0 - pow(1.0 - f / TURN, 2.0) : 1.0 - smoothstep(TURN, 1.0, f);
    return SHORE - 0.8 + shoreWobble(x) - swashPeak(floor(psi), x) * r;
}
`;

// Shading the water and sand, and the spray between (scene only).
export const SHADING = /* glsl */ `
// Set by the quality level (main.js): steps through the spray, and fine
// detail such as the bubbles in foam (1 on, 0 off).
uniform int uSpraySteps;
uniform float uDetail;

// Foam covers a range of scales. The same threshold first opens holes
// in a dense cushion, then cuts it into islands and tiny flecks as it dies.
// Return coverage, thickness and brightness. p follows the local current.
vec3 foamBody(vec2 p, float t, float density, float dist) {
    if (density < 0.07) return vec3(0.0);
    vec2 q = p * vec2(2.15, 3.25);
    vec2 twist = vec2(gnoise(q * 0.7 + t * 0.15), gnoise(q * 0.75 - t * 0.11 + 4.7));
    q += twist * 0.72;
    float mass = fbm(q * 0.86);
    float froth = gnoise(q * 4.8 + t * 0.25);
    float d = density + 1.08 * mass + 0.31 * froth;
    float close = 1.0 - smoothstep(9.0, 24.0, dist);
    float bubbles = 0.0;
    if (close > 0.0 && uDetail > 0.5) {
        // Bubbles cluster on the convoluted edges of holes. Only resolve
        // individual ones close to the camera, where they span a few pixels.
        vec2 cells = q + 0.14 * vec2(froth, gnoise(q * 5.0 + 6.1));
        float rim = cellEdge(cells * 8.2, t * 0.34);
        bubbles = (0.5 - smoothstep(0.02, 0.35, rim)) * close;
        d += bubbles * 0.28 + gnoise(q * 12.0) * 0.21 * close;
    }
    float feather = mix(0.23, 0.082, close);
    float cover = smoothstep(0.55 - feather, 0.55 + feather, d) * smoothstep(0.07, 0.35, density);
    float thickness = smoothstep(0.4, 1.24, d);
    // Grey-blue hollows under the froth, bright tops and small highlights.
    float light = 0.53 + 0.53 * thickness + 0.3 * froth + 0.28 * twist.x + 0.19 * bubbles;
    return vec3(cover * mix(0.73, 1.0, thickness), thickness, light);
}

// Normal of the sea: the surf's shape plus wind chop. swell is the surf's
// height in metres.
vec3 seaNormal(vec2 p, float t, float dist, out float swell, out float swellAmp) {
    float e = 0.03 + dist * 0.002;
    float height = oceanWaves(p, t, dist);
    float hx = oceanWaves(p + vec2(e, 0.0), t, dist);
    float hz = oceanWaves(p + vec2(0.0, e), t, dist);
    // Wind patches: gusts roughen the water in drifting patches, and slicks
    // between them go glassy.
    float calm = smoothstep(-0.3, 0.45, fbm(p * 0.008 + vec2(t * 0.004, 3.0)));
    float gust = smoothstep(0.1, 0.6, fbm(p * 0.02 + vec2(-t * 0.01, 7.0)));
    vec2 chop = vec2(height - hx, height - hz) * WAVE_HEIGHT / e
        * mix(1.0, 0.3, calm * (1.0 - uWind)) * (1.0 + 0.35 * gust);
    // Rain pocks the surface with tiny ripples.
    chop += uRain * 0.12 * exp(-dist * 0.05) * vec2(gnoise(p * 9.0 + t * 3.0), gnoise(p * 9.0 - t * 3.0 + 7.0));
    chop *= 0.55 + 0.45 * exp(-dist * 0.003);
    float e2 = 0.05 + dist * 0.002;
    swell = surfHeightAmp(p, t, swellAmp);
    vec2 surf = vec2(swell - surfHeight(p + vec2(e2, 0.0), t), swell - surfHeight(p + vec2(0.0, e2), t)) / e2;
    // Wind ripples sit on top of the longer gravity waves. Break up
    // reflections into short facets, suppressing unresolved distant waves.
    vec2 wind = p * vec2(2.4, 6.3) + vec2(t * 0.46, t * 2.5);
    vec2 small = vec2(gnoise(wind + 1.4), gnoise(wind));
    chop += (small + 0.5 * vec2(gnoise(wind * 2.9), gnoise(wind * 2.4 + 3.7)))
        * vec2(0.085, 0.16) * (0.62 + uWind) * exp(-dist * 0.021);
    vec2 slope = chop + surf;
    return normalize(vec3(slope.x, 1.0, slope.y));
}

// Bright webs of light that sunlight focuses onto a shallow sea floor.
float caustics(vec2 p, float t) {
    float a = gnoise(p * 2.2 + vec2(t * 0.35, t * 0.2));
    float b = gnoise(p * 2.9 - vec2(t * 0.25, t * 0.3) + 3.1);
    return pow(max(0.0, 1.0 - abs(a + b)), 9.0);
}

float fresnel(float cosTheta) {
    return 0.02 + 0.98 * pow(1.0 - clamp(cosTheta, 0.0, 1.0), 5.0);
}

// Foam scatters light from the whole sky, so it stays bright when the sun is low.
vec3 foamColor() {
    vec3 light = ambientLight() * 1.6 + uSunCol * (0.25 + 0.5 * max(uSunDir.y, 0.0));
    float luminance = dot(light, vec3(0.3, 0.6, 0.1));
    return mix(vec3(luminance), light, 0.35) * 1.4;
}

vec3 sandAlbedo(vec2 p, float dist);

// One water surface for both the open sea and the thin sheet that washes up
// the sand, so the two meet without a seam. depth is in metres; intoWater is
// the distance (along z) past the current water line.
vec3 shadeWater(vec3 p, vec3 rd, float dist, float depth, float intoWater, float t) {
    float height;                       // the surf's height here, metres
    float amp;                          // and the height of its crest
    vec3 n = seaNormal(p.xz, t, dist, height, amp);
    // On a standing wave face, water draining down it leaves fine streaks.
    float rel = min(1.0, height / max(amp, 0.02));           // 0 at its foot, 1 at the crest
    float face = smoothstep(0.05, 0.5, -n.z) * smoothstep(0.12, 0.3, amp);
    float streaks = gnoise(vec2(p.x * 7.0, rel * 3.0 - t * 1.5)) + 0.5 * gnoise(vec2(p.x * 19.0, rel * 6.0 - t * 2.0));
    n = normalize(n + vec3(streaks * 0.12 * face, 0.0, 0.0));
    // In the thin sheet on the sand the ripples are faint, and run across the
    // flow as it drains back out (their slopes mostly along z).
    float sheet = smoothstep(0.0, 0.095, depth);
    vec2 flow = p.xz * vec2(3.2, 11.0) - vec2(t * 0.24, t * 2.3);
    float crosswind = gnoise(flow * 0.26 + 3.4);
    flow += 1.2 * crosswind;
    vec2 ripples = vec2(gnoise(flow), gnoise(flow + 5.0)) +
        0.54 * vec2(gnoise(flow * 2.8 + t), gnoise(flow * 2.3 - t));
    ripples *= vec2(0.046, 0.093) * (0.38 + sheet + crosswind * 0.7) * (0.65 + uWind);
    vec3 ripple = normalize(vec3(ripples.x, 1.0, ripples.y));
    n = normalize(mix(ripple, n, smoothstep(0.04, 0.46, depth)));
    float cosView = max(dot(n, -rd), 0.0);
    vec3 r = reflect(rd, n);
    r.y = abs(r.y);

    vec3 amb = ambientLight();
    vec3 sunLight = uSunCol * max(uSunDir.y, 0.0);

    // Light through the water: red is absorbed first, so shallow water turns
    // turquoise over the sand and deep water settles into blue.
    vec3 absorption = vec3(0.6, 0.16, 0.1);
    float path = depth * (1.0 + 1.5 * (1.0 - cosView));
    vec3 transmittance = exp(-absorption * path * 2.5);
    vec3 scatter = vec3(0.003, 0.067, 0.116) * (amb * 1.5 + sunLight * 0.6);
    vec2 refracted = p.xz + n.xz * depth * 2.0;
    float causticStrength = 0.56 * smoothstep(0.06, 0.34, depth) * exp(-depth * 0.8);
    vec3 seabed = sandAlbedo(refracted, dist) * 0.65 * (amb + sunLight * (1.0 + causticStrength * caustics(refracted, t)));
    vec3 body = seabed * transmittance + scatter * (1.0 - transmittance);

    // Light through thin water: a wave's face glows green-blue towards its
    // crest, brightest with the sun behind it.
    // How thin: the face thins towards its crest, and tall waves glow more.
    // Only the upper part of a face is thin enough to glow; its foot is deep
    // water and darkens.
    float thin = smoothstep(0.43, 0.94, rel) * face;
    thin *= 0.6 + 0.4 * gnoise(p.xz * vec2(0.3, 0.5) + vec2(t * 0.1, 0.0));
    float backlit = 0.3 + 1.9 * pow(max(dot(rd, uSunDir), 0.0), 4.0);
    // Near sunset, light travelling almost horizontally still penetrates
    // the lip even when the sun barely illuminates a flat patch of water.
    vec3 through = uSunCol * (0.095 + 0.9 * max(0.0, uSunDir.y));
    vec3 glow = vec3(0.058, 0.36, 0.285) * (amb * 1.45 + through * backlit);
    body *= 1.0 - 0.35 * (1.0 - rel) * face;
    body = mix(body, glow, clamp(thin, 0.0, 1.0) * 0.7);

    vec3 col = mix(body, sky(r, false), min(fresnel(cosView), 0.76));
    if (uStars > 0.0 && abs(rd.x - POINT_X) < 0.12) {
        // Long, broken trail of the lantern on the far water.
        vec2 delta = (r.xy - vec2(POINT_X, 0.018)) * vec2(97.0, 42.0);
        col += vec3(0.44, 0.21, 0.06) * beacon() * exp(-dot(delta, delta)) * smoothstep(20.0, 65.0, dist);
    }
    // The trough is shadowed just ahead of each incoming wave.
    float phase = surfPhase(p.xz, t);
    float toCrest = (1.0 - fract(phase)) * SURF_LENGTH;
    col *= 1.0 - 0.24 * smoothstep(0.02, 0.25, amp) * exp(-toCrest * 0.58);
    // Below the steep face, some of the ambient light is scattered back
    // out by suspended bubbles even when the sun is below the horizon.
    col += amb * vec3(0.045, 0.12, 0.145) * face * rel;

    // Sun highlight: sharp up close, broadening into a glitter path far away.
    vec3 halfway = normalize(uSunDir - rd);
    float shininess = mix(6200.0, 180.0, 1.0 - exp(-dist * 0.012));
    float specular = pow(clamp(dot(n, halfway), 0.0, 1.0), shininess) * (shininess + 8.0) / (8.0 * PI);
    // Distant capillary waves are smaller than one pixel. Integrate their
    // glints into a broader, dimmer reflection under the resolved ones.
    specular += 2.3 * pow(clamp(dot(n, halfway), 0.0, 1.0), 148.0) * smoothstep(5.0, 26.0, dist);
    col += uSunCol * specular * 0.071 * sunAboveHorizon() * (1.0 - smoothstep(0.62, 1.0, uCloud));

    // Foam from the breaking lip travels with the face. The older pockets
    // between waves drift sideways and stretch out with the backwash.
    float wave = floor(phase + 0.5);
    float lift = 1.5 * height;
    vec2 bore = vec2(p.x, (phase - wave) * SURF_LENGTH + lift + hash(vec2(wave, 3.5)) * 40.0);
    float fresh = surfFoam(p.xz, t, phase) * smoothstep(0.0, 1.1, p.z - SHORE);
    vec3 foam = foamBody(bore, t, fresh, dist);
    vec2 drift = p.xz - t * vec2(0.29, 0.14);
    float old = lingeringFoam(p.xz) * smoothstep(0.0, 1.4, intoWater);
    old *= 0.88 + 0.68 * gnoise(drift * vec2(0.47, 0.76));
    if (old > 0.1 && foam.x < 0.98) {
        vec3 patches = foamBody(drift, t, old, dist);
        if (patches.x > foam.x) foam = patches;
    }

    if (intoWater < 3.5) {
        float rush = fract(phase - (p.z - SHORE) / SURF_LENGTH);
        float surge = (0.55 + 0.45 * smoothstep(0.0, 0.065, rush))
            * (1.0 - smoothstep(0.12, 0.56, rush)) + 0.55 * smoothstep(0.9, 1.0, rush);
        // A scalloped rolling edge deposits a broken froth behind it.
        // Follow the advance, then let the foam stretch as the water drains.
        vec2 rim = vec2(p.x, mix(p.z, intoWater, 0.76));
        float clump = fbm(rim * vec2(0.76, 1.55) + vec2(0.0, t * 0.16));
        float width = 0.13 + 0.38 * surge + 0.39 * clump;
        float roll = 1.0 - smoothstep(0.02, max(0.08, width), intoWater);
        float wake = exp(-intoWater * 0.77) * (1.0 - smoothstep(2.0, 3.5, intoWater));
        float density = (0.54 + 0.4 * surge + 0.78 * clump) * (0.54 * roll + 0.74 * wake);
        vec3 rimFoam = foamBody(rim, t, density, dist);
        if (rimFoam.x > foam.x) foam = rimFoam;
        // A sliver of shadow under the raised rim anchors it to the beach.
        col *= 1.0 - 0.32 * exp(-intoWater * 22.0);
    }
    col = mix(col, foamColor() * foam.z, foam.x * exp(-dist * 0.004));
    // Bioluminescence is triggered by agitation. Only the turning lip and
    // the rush of the new wave light up, in scattered patches of plankton.
    if (uStars > 0.28 && dist < 38.0) {
        float bloom = smoothstep(0.28, 1.0, uStars) * (1.0 - smoothstep(26.0, 38.0, dist));
        float plankton = smoothstep(-0.24, 0.36, fbm(p.xz * 0.54 + t * 0.042));
        float churn = fresh + exp(-intoWater * 2.5) * foam.x;
        col += vec3(0.002, 0.15, 0.26) * bloom * churn * (0.17 + 0.83 * plankton)
            * (0.39 + 0.61 * foam.y);
    }
    return col;
}

// ---------------------------------------------------------------- sand

// How much fine detail to draw at this distance: the nearest sand is a
// little soft in the lens (post.js blurs it too).
float focus(float dist) {
    return smoothstep(1.5, 4.5, dist);
}

// Sand colour: pale beige-grey quartz with greyer patches, flecked up close
// with dark mineral grains, bright quartz and the odd reddish grain.
vec3 sandAlbedo(vec2 p, float dist) {
    vec3 albedo = mix(vec3(0.69, 0.61, 0.49), vec3(0.8, 0.72, 0.58), fbm(p * 0.12) * 0.5 + 0.5);
    albedo *= 1.0 + 0.1 * gnoise(p * 1.3) * exp(-dist * 0.05);
    albedo = mix(albedo, albedo * vec3(0.86, 0.85, 0.83), smoothstep(0.15, 0.6, fbm(p * 0.6 + 9.0)) * 0.5);

    float near = (1.0 - smoothstep(4.0, 10.0, dist)) * focus(dist);
    vec2 grain = floor(p * 160.0);
    float h = hash(grain);
    albedo = mix(albedo, albedo * 0.5, step(0.92, h) * near);
    albedo = mix(albedo, albedo * 1.3, step(0.95, hash(grain + 3.1)) * near);
    albedo = mix(albedo, albedo * vec3(1.08, 0.84, 0.7), step(0.97, hash(grain + 7.9)) * near);
    return albedo;
}

// Wind ripples: crests about 12 cm apart running at a slant across the
// beach, wandering and forking, with a gentle windward slope and a steep
// lee face; whole fields of them fade in and out. -0.5..0.5.
float ripples(vec2 p) {
    vec2 q = p + 0.06 * vec2(gnoise(p * 2.3), gnoise(p * 2.3 + 5.1))
               + 0.4 * vec2(gnoise(p * 0.3 + 1.7), gnoise(p * 0.3 + 8.2));
    float phase = dot(q, vec2(0.55, 0.835)) / 0.12 + 1.2 * gnoise(p * 0.9);
    float f = fract(phase);
    float h = f < 0.75 ? f / 0.75 : (1.0 - f) / 0.25;
    float field = smoothstep(-0.35, 0.3, gnoise(p * 0.22 + 3.0));
    return (smoothstep(0.0, 1.0, h) - 0.5) * field;
}

// The sand's height: ripples (scaled by detail, which fades them where
// they would shimmer or the water has smoothed them), a slow rolling of the
// beach, and grain-scale roughness up close.
float sandHeight(vec2 p, float detail) {
    return 0.008 * ripples(p) * detail + 0.04 * fbm(p * 0.25) + 0.0012 * gnoise(p * 45.0) * detail;
}

vec3 sandNormal(vec2 p, float detail, float dist, out float height) {
    float e = 0.006 + dist * 0.0012;
    height = sandHeight(p, detail);
    float dx = (sandHeight(p + vec2(e, 0.0), detail) - height) / e;
    float dz = (sandHeight(p + vec2(0.0, e), detail) - height) / e;
    return normalize(vec3(-dx, 1.0, SLOPE - dz));
}

// How high up the beach wave n reached at x: its swash mark.
float reachOf(float n, float x) {
    return SHORE - 0.8 + shoreWobble(x) - swashPeak(n, x);
}

// When did the receding edge uncover this grain of sand? Inverting the
// smoothstep in waterLine gives the time directly, even on a still frame.
// The residue stays put while the neighbouring water keeps moving.
float strandedFoam(vec2 p, float t) {
    float psi = (t * SURF_SPEED + surfOffset(p.x)) / SURF_LENGTH;
    float n = floor(psi - TURN);
    float fromMark = p.y - reachOf(n, p.x);
    if (fromMark <= -0.06) return 0.0;
    float fraction = clamp(fromMark / swashPeak(n, p.x), 0.0, 1.0);
    float retreat = 0.5 - sin(asin(1.0 - 2.0 * fraction) / 3.0);
    float age = max(0.0, psi - n - TURN - (1.0 - TURN) * retreat) * SURF_PERIOD;
    float bank = exp(-abs(fromMark) * 4.0);
    float islands = fbm(p * vec2(1.25, 2.2) + vec2(n * 1.27, 0.0));
    float deposit = (0.49 + 0.27 * bank + 0.98 * islands) * smoothstep(-0.06, 0.04, fromMark);
    return deposit * exp(-age / (2.9 + 2.4 * bank));
}

// Swash marks: each recent wave leaves a thin wavy line of fine sand and
// froth where it stopped; a later wave that runs further up wipes it out,
// and older ones fade. 0..1.
float swashMarks(vec2 p, float t) {
    float psi = (t * SURF_SPEED + surfOffset(p.x)) / SURF_LENGTH;
    float n = floor(psi);
    float f = fract(psi);
    // How far up the water has been since each mark was left.
    float highest = f < TURN ? waterLine(p.x, t) : reachOf(n, p.x);
    float wiggle = 0.04 * gnoise(vec2(p.x * 3.0, 1.0));
    float marks = 0.0;
    for (int k = 0; k <= 3; k++) {
        float m = n - float(k);
        if (k == 0 && f < TURN) continue;        // still running up
        float reach = reachOf(m, p.x) + wiggle;
        if (k > 0 && highest < reach - 0.05) {   // overrun by a later wave
            highest = min(highest, reach);
            continue;
        }
        highest = min(highest, reach);
        float line = 1.0 - smoothstep(0.0, 0.05, abs(p.y - reach));
        marks = max(marks, line * (1.0 - 0.22 * float(k)));
    }
    return marks;
}

vec3 shadeSand(vec3 p, vec3 rd, float dist) {
    vec3 amb = ambientLight();

    // Wet to dry: glassy where the water has only just drained, dark and
    // damp up to the high-water mark of the last big wave, then pale dry sand.
    float wetLine = SHORE - 0.8 - MAX_RUNUP * 1.05 + shoreWobble(p.x);
    float damp = max(smoothstep(wetLine - 1.5, wetLine + 0.4, p.z), uRain * 0.75);
    float channels = fbm(p.xz * vec2(1.2, 2.7));
    float glassy = 1.0 - smoothstep(0.0, 2.4, waterLine(p.x, uTime) - p.z - 0.72 * channels);

    // Ripples fade out before they get finer than a few pixels (the ground
    // is seen at a slant, so a pixel covers more of it further away), and
    // the swash smooths them away on wet sand.
    float footprint = dist * dist * 0.0012 / CAM_HEIGHT;
    float detail = smoothstep(2.0, 4.0, 0.12 / footprint) * focus(dist) * (1.0 - 0.85 * damp);

    float bump;
    vec3 n = sandNormal(p.xz, detail, dist, bump);
    // Rhomboid marks: the faint diamond lattice draining water leaves on wet
    // sand, in patches.
    float lattice = smoothstep(2.0, 4.0, 0.25 / footprint) * damp * smoothstep(-0.2, 0.4, gnoise(p.xz * 0.4 + 6.0));
    vec2 a = vec2(0.42, 0.91) * 25.0;
    vec2 b = vec2(-0.42, 0.91) * 25.0;
    vec2 slope = 0.05 * lattice * (a * cos(dot(p.xz, a)) * sin(dot(p.xz, b)) + b * sin(dot(p.xz, a)) * cos(dot(p.xz, b))) / 25.0;
    n = normalize(n + vec3(-slope.x, 0.0, -slope.y));
    vec3 albedo = sandAlbedo(p.xz, dist);
    float crest = smoothstep(-0.004, 0.004, bump - 0.04 * fbm(p.xz * 0.25));
    albedo *= mix(0.86, 1.04, mix(0.5, crest, detail));   // darker, heavier grains settle in the troughs
    float diffuse = max(dot(n, uSunDir), 0.0);
    vec3 dry = albedo * (amb * mix(0.72, 1.0, mix(0.5, crest, detail)) + uSunCol * diffuse);

    // Grains catching the sun.
    vec2 grain = floor(p.xz * 140.0);
    vec3 facet = normalize(n + (vec3(hash2(grain), 0.5) - 0.5) * 0.6);
    float glint = pow(max(dot(reflect(rd, facet), uSunDir), 0.0), 40.0);
    dry += uSunCol * glint * step(0.985, hash(grain + 9.0)) * exp(-dist * 0.3) * focus(dist) * sunAboveHorizon() * daylight();

    // Wet sand is darker and richer, and reflects the sky; just-drained sand
    // is nearly a mirror and catches the sun.
    vec3 flatter = normalize(mix(n, vec3(0.0, 1.0, SLOPE), mix(0.48, 0.9, glassy)));
    flatter = normalize(flatter + vec3(channels * 0.03, 0.0, channels * 0.07));
    float fres = fresnel(dot(-rd, flatter));
    // (wet sand stays warm tan, darker; it doesn't turn grey)
    vec3 wetSand = albedo * vec3(0.62, 0.55, 0.46) * (amb + uSunCol * max(dot(flatter, uSunDir), 0.0))
        + sky(reflect(rd, flatter), false) * fres * mix(0.7, 1.55, glassy);
    vec3 halfway = normalize(uSunDir - rd);
    wetSand += uSunCol * pow(max(dot(flatter, halfway), 0.0), 325.0)
        * 0.76 * glassy * sunAboveHorizon() * (1.0 - smoothstep(0.62, 1.0, uCloud));
    vec3 col = mix(dry, wetSand, max(damp, glassy));

    // Swash marks: fine pale sand and a little froth where recent waves stopped.
    float marks = swashMarks(p.xz, uTime) * smoothstep(0.1, 0.6, fbm(p.xz * 3.0) + 0.3);
    col = mix(col, mix(dry * 1.1, foamColor() * 0.8, 0.35), marks * 0.75);

    float stranded = strandedFoam(p.xz, uTime);
    if (stranded > 0.02) {
        vec3 f = foamBody(p.xz, 0.0, stranded, dist);
        col = mix(col, foamColor() * f.z * 0.92, f.x * exp(-dist * 0.008));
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
    float psi = surfPhase(p.xz, t);
    float n = floor(psi);
    float since = fract(psi) * SURF_PERIOD;
    float brk = breakDistance(n, p.x);
    float plume = (1.0 - smoothstep(brk - 3.0, brk + 1.0, fromShore)) * exp(-since / 0.55)
        * waveSize(n) * smoothstep(0.0, brk, fromShore);
    if (plume < 0.01) return mist;
    plume *= breakStrength(n, p.xz);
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

