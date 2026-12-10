/*
 * A procedurally rendered beach for the page background.
 *
 * One full-screen WebGL fragment shader draws the sky, sea, surf and sand;
 * there are no images or video.
 *
 * - The light follows the visitor's local time, or the scene they picked
 *   (window.Beach.setScene, remembered in localStorage; ?scene=dawn|day|
 *   golden|dusk|night forces one), and changes gradually. It reaches the page
 *   through --paper-light, --paper-shadow-x and --sun-x.
 * - Time follows the wall clock, so the sea carries on seamlessly from page
 *   to page; the scene fades in only on the first page of a visit.
 * - The camera turns slightly with the pointer and tilts down as the page
 *   scrolls (not in zen mode). Its angle carries over to the next page.
 * - It caps at 30 fps, lowers its resolution on slow devices, pauses in
 *   background tabs, and draws a single still frame when the visitor prefers
 *   reduced motion. Without WebGL the CSS gradient on <html> stays visible.
 */
(function () {
    'use strict';

    var canvas = document.querySelector('.scene');
    if (!canvas) return;

    var gl = canvas.getContext('webgl', {
        alpha: false,
        antialias: false,
        depth: false,
        powerPreference: 'low-power'
    });
    if (!gl) return;

    var VERTEX_SHADER = 'attribute vec2 aPos; void main() { gl_Position = vec4(aPos, 0.0, 1.0); }';

    var FRAGMENT_SHADER = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

uniform vec2 uRes;
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform float uStars;
uniform vec2 uLook;               // small camera turn (yaw, pitch) in radians, for parallax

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

vec3 sky(vec3 rd) {
    float y = max(rd.y, 0.0);
    // When the sun is low, the horizon glows warm only on its side of the sky
    // and turns cooler and paler away from it.
    float lowSun = 1.0 - smoothstep(0.1, 0.5, uSunDir.y);
    float sunward = dot(normalize(rd.xz + 1e-4), normalize(uSunDir.xz + 1e-4)) * 0.5 + 0.5;
    vec3 horizon = mix(uHorizon, uHorizon * vec3(0.6, 0.8, 1.15), lowSun * (1.0 - sunward * sunward));
    vec3 col = mix(horizon, uZenith, pow(smoothstep(0.0, 0.35, y), 0.5));

    float sd = max(dot(rd, uSunDir), 0.0);
    col += uSunCol * (0.12 * pow(sd, 8.0) + 0.35 * pow(sd, 90.0));
    col += uSunCol * 5.0 * smoothstep(0.99985, 0.99994, sd);

    if (uStars > 0.0) {
        vec2 grid = vec2(atan(rd.x, rd.z), asin(rd.y)) * 160.0;
        vec2 cell = floor(grid);
        vec2 offset = fract(grid) - (0.25 + 0.5 * hash2(cell));
        float point = 1.0 - smoothstep(0.0, 0.08, length(offset));
        float twinkle = 0.7 + 0.3 * sin(uTime * (1.0 + 3.0 * hash(cell + 3.0)) + 6.28 * hash(cell));
        float star = point * step(0.985, hash(cell)) * hash(cell + 7.0) * twinkle;
        col += vec3(star) * uStars * smoothstep(0.02, 0.2, y);
    }

    vec2 uv = rd.xz / (y + 0.06);
    float cloud = fbm(uv * 0.3 + vec2(uTime * 0.006, 0.0)) * 0.5 + 0.5;
    cloud = smoothstep(0.5, 0.75, cloud) * smoothstep(0.0, 0.12, y);
    float shade = fbm(uv * 0.6 + vec2(uTime * 0.006, 0.0) + 2.0) * 0.5 + 0.5;
    vec3 cloudCol = ambientLight() * 1.8 + uSunCol * (0.2 + 0.25 * shade + 0.6 * pow(sd, 3.0));
    return mix(col, cloudCol, cloud * 0.9);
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
        float angle = sin(fi * 2.4) * mix(0.25, 1.1, fi / float(WAVES));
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

// ---------------------------------------------------------------- surf
//
// Sets of long-crested swell roll in towards the beach, one every
// SURF_PERIOD seconds. Each steepens, curls white at its break point,
// runs in as a bore of whitewater that leaves lacy foam behind it, and
// washes up the sand as the swash (see runup), all on one clock.

const float SURF_PERIOD = 9.0;
const float SURF_SPEED = 3.0;           // m/s, shallow-water wave speed
const float SURF_LENGTH = 27.0;         // SURF_PERIOD * SURF_SPEED

// Crest lines run slightly oblique and uneven, so waves peel along the beach.
// It is exactly 0 at x = 0 (gradient noise is 0 on whole-number points), so
// surf-sound.js can time the waves straight ahead from the clock alone.
float surfOffset(float x) {
    return 0.07 * x + 3.0 * gnoise(vec2(x * 0.025, 4.0));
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
    return 6.0 + 10.0 * waveSize(n) + 6.0 * gnoise(vec2(x * 0.05, n * 1.3)) + 3.0 * gnoise(vec2(x * 0.13, n * 0.7 + 5.0));
}

// How hard wave n breaks along the beach: peaks that pour over in places,
// gentler spilling in between.
float breakStrength(float n, vec2 p) {
    return smoothstep(-0.4, 0.3, gnoise(vec2(p.x * 0.07, n * 2.1) + vec2(0.0, p.y * 0.02)));
}

// Slope (-dh/dx, -dh/dz) of the incoming swell; height is 0..1 at the crest.
vec2 swellSlope(vec2 p, float t, float dist, out float height) {
    float psi = surfPhase(p, t);
    float f = fract(psi);
    float n = floor(psi + 0.5);         // the nearest crest
    float fromShore = p.y - SHORE;
    float brk = breakDistance(n, p.x);
    // Low far out, building as it feels the bottom, then dropping once broken.
    float amp = 0.45 * waveSize(n)
        * (0.15 + 0.85 * (1.0 - smoothstep(brk, 90.0, fromShore)))
        * mix(0.35, 1.0, smoothstep(brk - 6.0, brk, fromShore))
        * exp(-dist * 0.012);          // far off, crests thinner than a pixel would alias into lines
    float sharp = mix(1.5, 5.0, 1.0 - smoothstep(brk, brk + 40.0, fromShore));
    float u = 6.2831 * f;
    height = exp(sharp * (cos(u) - 1.0));
    float dhdpsi = -sharp * 6.2831 * sin(u) * height;
    dhdpsi *= dhdpsi > 0.0 ? 1.6 : 0.75;    // a steep face towards the shore, a gentle back
    float dhdz = amp * dhdpsi / SURF_LENGTH;
    return -vec2(0.07 * dhdz, dhdz);
}

// Foam density from breaking waves: a white wall at the curl and the bore's
// front, then whitewater that thins out over the following seconds.
float surfFoam(vec2 p, float t, float dist) {
    if (p.y - SHORE > 40.0) return 0.0;     // no wave breaks this far out
    float psi = surfPhase(p, t);
    float f = fract(psi);
    float n = floor(psi);               // the crest that passed here last
    float fromShore = p.y - SHORE;
    float brk = breakDistance(n, p.x);
    float broken = (1.0 - smoothstep(brk - 3.0, brk + 1.0, fromShore)) * mix(0.45, 1.0, breakStrength(n, p));
    float since = f * SURF_PERIOD;      // seconds since that crest passed
    float whitewater = broken * (exp(-since / 1.1) + 0.25 * exp(-since / 3.5));
    // The broken wave stands up as a wall of white water, which from the
    // beach hides the flat sea just behind it: the further away, the deeper
    // the strip it hides. It shrinks as the bore runs in.
    float wallHeight = 0.4 * waveSize(n) * mix(0.35, 1.0, smoothstep(0.0, brk, fromShore));
    float hidden = wallHeight * dist / CAM_HEIGHT;
    float wall = broken * (1.0 - smoothstep(hidden * 0.6, hidden, since * SURF_SPEED));
    whitewater = max(whitewater, wall * 1.4);
    float next = breakDistance(n + 1.0, p.x);
    float lip = mix(0.975, 0.95, breakStrength(n + 1.0, p));
    float curl = smoothstep(lip, 1.0, f) * (1.0 - smoothstep(next, next + 4.0, fromShore))
        * mix(0.3, 1.3, breakStrength(n + 1.0, p));
    return max(whitewater, curl);
}

// Lacy foam: dense and opaque when fresh, thinning to a net of strands.
// density 0..1+; returns coverage 0..1.
float foamLace(vec2 p, float t, float density, float dist) {
    if (density < 0.01) return 0.0;
    vec2 q = vec2(p.x * 0.6, p.y);      // drawn out along the shore
    // Warp the cells so the holes come in all shapes and sizes.
    q += 0.8 * vec2(fbm(q * 0.45 + t * 0.03), fbm(q * 0.45 - t * 0.03 + 4.0));
    q += 0.12 * vec2(gnoise(q * 3.0), gnoise(q * 3.0 + 9.0));     // wobbly, not straight, strands
    float clump = fbm(q * 0.35 + vec2(0.0, t * 0.06)) * 0.5 + 0.5;
    float d = density * mix(0.25, 1.5, clump * clump);
    // Thinning foam breaks up into separate rafts and streaks rather than
    // an even net; fresh foam stays whole.
    d *= mix(smoothstep(0.38, 0.7, clump), 1.0, smoothstep(0.5, 1.0, density));
    float far = smoothstep(5.0, 28.0, dist);
    if (far >= 1.0) return min(d, 1.0) * 0.7;
    // Big holes bounded by strands, and small bubble holes inside the strands.
    float coarse = cellEdge(q * 1.6, t * 0.25);
    float fine = cellEdge(q * 5.0 + 3.1, t * 0.4);
    float edge = min(coarse, fine * 0.55 + 0.12 * (1.0 - d));
    float width = d * 0.45;
    float lace = (1.0 - smoothstep(width - 0.07, width + 0.07, edge)) * smoothstep(0.0, 0.2, d);
    // Fresh foam is a solid white mass, softly mottled.
    lace = mix(lace, 0.85 + 0.15 * clump, smoothstep(0.9, 1.4, d));
    // Far away the strands are finer than a pixel: use their average cover.
    return clamp(mix(lace, min(d, 1.0) * 0.7, far), 0.0, 1.0);
}


vec3 seaNormal(vec2 p, float t, float dist, out float swell) {
    float e = 0.03 + dist * 0.002;
    float height = oceanWaves(p, t, dist);
    float hx = oceanWaves(p + vec2(e, 0.0), t, dist);
    float hz = oceanWaves(p + vec2(0.0, e), t, dist);
    // Wind slicks: drifting patches where the chop calms and the sea goes glassy.
    float calm = smoothstep(-0.3, 0.45, fbm(p * 0.012 + vec2(t * 0.004, 3.0)));
    vec2 chop = vec2(height - hx, height - hz) * WAVE_HEIGHT / e * mix(1.0, 0.4, calm);
    chop *= 0.55 + 0.45 * exp(-dist * 0.003);
    vec2 slope = chop + swellSlope(p, t, dist, swell);
    return normalize(vec3(slope.x, 1.0, slope.y));
}

// Bright webs of light that sunlight focuses onto a shallow sea floor.
float caustics(vec2 p, float t) {
    float a = gnoise(p * 2.2 + vec2(t * 0.35, t * 0.2));
    float b = gnoise(p * 2.9 - vec2(t * 0.25, t * 0.3) + 3.1);
    return pow(1.0 - abs(a + b), 9.0);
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

// 0..1: how far the current wave has washed up the beach at this x. Each
// bore reaches the shore when the surf phase there passes a whole number,
// rushes up the sand, then slides back until the next one arrives.
float runup(float x, float t) {
    float psi = (t * SURF_SPEED + surfOffset(x)) / SURF_LENGTH;
    float f = fract(psi);
    float r = f < 0.22 ? 1.0 - pow(1.0 - f / 0.22, 2.0) : 1.0 - smoothstep(0.22, 1.0, f);
    return r * (0.45 + 0.4 * waveSize(floor(psi))) * (1.0 + 0.15 * gnoise(vec2(x * 0.3, floor(psi))));
}

float shoreWobble(float x) {
    return 0.5 * fbm(vec2(x * 0.5, 1.3));
}

// Where the water currently reaches up the beach.
float waterLine(float x, float t) {
    return SHORE - 0.8 - MAX_RUNUP * runup(x, t) + shoreWobble(x);
}

vec3 sandAlbedo(vec2 p, float dist);

// One water surface for both the open sea and the thin sheet that washes up
// the sand, so the two meet without a seam. depth is in metres; intoWater is
// the distance (along z) past the current water line.
vec3 shadeWater(vec3 p, vec3 rd, float dist, float depth, float intoWater, float t) {
    float height;                       // swell, 0..1 at the crest
    vec3 n = seaNormal(p.xz, t, dist, height);
    vec3 ripple = normalize(vec3(gnoise(p.xz * 3.0 + t) * 0.08, 1.0, gnoise(p.xz * 3.0 - t + 5.0) * 0.08));
    n = normalize(mix(ripple, n, smoothstep(0.02, 0.6, depth)));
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
    vec3 scatter = vec3(0.0, 0.05, 0.11) * (amb * 1.5 + sunLight * 0.6);
    vec2 refracted = p.xz + n.xz * depth * 2.0;
    float causticStrength = 1.2 * smoothstep(0.02, 0.25, depth) * exp(-depth * 0.8);
    vec3 seabed = sandAlbedo(refracted, dist) * 0.65 * (amb + sunLight * (1.0 + causticStrength * caustics(refracted, t)));
    vec3 body = seabed * transmittance + scatter * (1.0 - transmittance);

    // Sunlight shining through the thin tops of waves.
    float backlit = pow(max(dot(rd, uSunDir), 0.0), 3.0) + 0.25;
    body += vec3(0.02, 0.16, 0.12) * sunLight * backlit * smoothstep(0.45, 0.9, height) * smoothstep(0.1, 1.0, depth);

    vec3 col = mix(body, sky(r), min(fresnel(cosView), 0.6));

    // Sun highlight: sharp up close, broadening into a glitter path far away.
    vec3 halfway = normalize(uSunDir - rd);
    float shininess = mix(1800.0, 90.0, 1.0 - exp(-dist * 0.006));
    float specular = pow(max(dot(n, halfway), 0.0), shininess) * (shininess + 8.0) / (8.0 * PI);
    col += uSunCol * specular * 0.12 * sunAboveHorizon();

    // Foam: where waves curl and break, the whitewater they leave behind,
    // and the frothy leading edge of the swash.
    float leadingEdge = smoothstep(0.0, 0.2, intoWater) * (1.0 - smoothstep(0.3, 1.8, intoWater));
    float density = max(surfFoam(p.xz, t, dist), leadingEdge * 1.1);
    float foam = foamLace(p.xz, t, density, dist) * exp(-dist * 0.008);
    // Thick foam is brightest on top and slightly shaded in its folds.
    float thick = smoothstep(0.3, 1.0, density);
    return mix(col, foamColor() * mix(0.82, 1.0, thick), foam);
}

// ---------------------------------------------------------------- sand

vec3 sandAlbedo(vec2 p, float dist) {
    float near = exp(-dist * 0.2);
    vec3 albedo = mix(vec3(0.62, 0.46, 0.27), vec3(0.8, 0.66, 0.45), fbm(p * 0.12) * 0.5 + 0.5);
    albedo *= 1.0 + 0.16 * gnoise(p * 1.7) * exp(-dist * 0.05);

    // Individual grains: dark minerals and bright quartz, only up close.
    vec2 grain = floor(p * 90.0);
    albedo = mix(albedo, albedo * 0.4, step(0.9, hash(grain)) * near);
    albedo = mix(albedo, albedo * 1.35, step(0.95, hash(grain + 3.1)) * near * 0.8);
    return albedo;
}

// Wind ripples that wander and fade in and out, plus fine bumps.
float sandHeight(vec2 p) {
    vec2 q = p + 0.9 * vec2(gnoise(p * 0.25), gnoise(p * 0.25 + 7.3));
    float ripples = sin(q.y * 9.0 + q.x * 1.8) * smoothstep(-0.3, 0.5, gnoise(p * 0.15 + 2.0));
    return 0.018 * ripples + 0.006 * gnoise(p * 7.0);
}

vec3 sandNormal(vec2 p, float dist, out float height) {
    float near = exp(-dist * 0.08);
    float e = 0.01 + dist * 0.003;
    height = sandHeight(p);
    float dx = (sandHeight(p + vec2(e, 0.0)) - height) / e;
    float dz = (sandHeight(p + vec2(0.0, e)) - height) / e;
    return normalize(vec3(-dx * near, 1.0, SLOPE - dz * near));
}

vec3 shadeSand(vec3 p, vec3 rd, float dist) {
    vec3 amb = ambientLight();
    float bump;
    vec3 n = sandNormal(p.xz, dist, bump);
    vec3 albedo = sandAlbedo(p.xz, dist);
    float crest = smoothstep(-0.018, 0.018, bump);
    albedo *= mix(0.82, 1.06, crest);   // darker, heavier grains settle in the troughs
    float diffuse = max(dot(n, uSunDir), 0.0);
    vec3 dry = albedo * (amb * (0.75 + 0.25 * crest) + uSunCol * diffuse);

    // Grains catching the sun.
    vec2 grain = floor(p.xz * 140.0);
    vec3 facet = normalize(n + (vec3(hash2(grain), 0.5) - 0.5) * 0.6);
    float glint = pow(max(dot(reflect(rd, facet), uSunDir), 0.0), 40.0);
    dry += uSunCol * glint * step(0.985, hash(grain + 9.0)) * exp(-dist * 0.3) * sunAboveHorizon() * daylight();

    // Wet sand is darker, richer and nearly mirror-like. The wet band ends at a
    // faint line of foam residue left where the last big wave reached.
    float wetLine = SHORE - 0.8 - MAX_RUNUP * 1.05 + shoreWobble(p.x);
    float wet = smoothstep(wetLine - 0.6, wetLine + 0.2, p.z);
    vec3 flatter = normalize(mix(n, vec3(0.0, 1.0, SLOPE), 0.7));
    float fres = fresnel(dot(-rd, flatter));
    vec3 wetSand = pow(albedo, vec3(1.25)) * 0.5 * (amb + uSunCol * diffuse) + sky(reflect(rd, flatter)) * fres * 0.7;
    vec3 col = mix(dry, wetSand, wet);
    float residue = (1.0 - smoothstep(0.0, 0.25, abs(p.z - wetLine - 0.1))) * smoothstep(0.1, 0.6, fbm(p.xz * 3.0));
    return mix(col, foamColor() * 0.8, residue * 0.35);
}

// ---------------------------------------------------------------- main

void main() {
    vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
    float t = uTime;

    vec3 ro = vec3(0.0, CAM_HEIGHT, 0.0);
    vec3 rd = normalize(vec3(uv, 1.5));
    float c = cos(PITCH + uLook.y);
    float s = sin(PITCH + uLook.y);
    rd = vec3(rd.x, rd.y * c - rd.z * s, rd.y * s + rd.z * c);
    c = cos(uLook.x);
    s = sin(uLook.x);
    rd = vec3(rd.x * c + rd.z * s, rd.y, rd.z * c - rd.x * s);

    vec3 col;
    if (rd.y >= 0.0) {
        col = sky(rd);
    } else {
        // The swash is a sheet a few centimetres deep over the sand, which
        // joins the open sea (offset by the same few centimetres) at the shore.
        const float SWASH_DEPTH = 0.06;
        float dist;
        float tSand = -ro.y / (rd.y + SLOPE * rd.z);
        vec3 onSand = ro + rd * tSand;
        if (tSand > 0.0 && onSand.z < SHORE) {
            dist = tSand;
            float intoWater = onSand.z - waterLine(onSand.x, t);
            if (intoWater < 0.0) {
                col = shadeSand(onSand, rd, dist);
            } else {
                float depth = SWASH_DEPTH * smoothstep(0.0, 1.5, intoWater);
                col = shadeWater(onSand, rd, dist, depth, intoWater, t);
            }
        } else {
            dist = (SEA_LEVEL - ro.y) / rd.y;
            vec3 onSea = ro + rd * dist;
            float depth = SEA_LEVEL + SLOPE * onSea.z + SWASH_DEPTH;
            col = shadeWater(onSea, rd, dist, depth, onSea.z - waterLine(onSea.x, t), t);
        }
        // Aerial haze, a little darker than the sky so the horizon stays crisp.
        col = mix(col, uHorizon * 0.75, 1.0 - exp(-dist * 0.0006));
    }

    // ACES filmic curve (Narkowicz fit) for contrast and saturation.
    col *= 0.8;
    col = clamp((col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14), 0.0, 1.0);
    col = pow(col, vec3(1.0 / 2.2));
    col += (hash(gl_FragCoord.xy + fract(t)) - 0.5) / 255.0;
    gl_FragColor = vec4(col, 1.0);
}
`;

    // Lighting presets. Colors are linear RGB; sun elevation and azimuth are
    // in degrees (azimuth 0 is straight out to sea).
    var SCENES = {
        night:  { el: 12, az: -22, sun: [0.11, 0.13, 0.18], zenith: [0.002, 0.004, 0.012], horizon: [0.014, 0.022, 0.045], stars: 1 },
        dawn:   { el: -3, az: -25, sun: [0.45, 0.25, 0.28], zenith: [0.03, 0.05, 0.16], horizon: [0.55, 0.32, 0.32], stars: 0.2 },
        day:    { el: 50, az: -35, sun: [1.6, 1.5, 1.35], zenith: [0.05, 0.2, 0.62], horizon: [0.45, 0.62, 0.85], stars: 0 },
        golden: { el: 6, az: 22, sun: [2.2, 1.2, 0.5], zenith: [0.05, 0.14, 0.42], horizon: [0.95, 0.55, 0.25], stars: 0 },
        dusk:   { el: -4, az: 10, sun: [0.5, 0.22, 0.2], zenith: [0.025, 0.035, 0.12], horizon: [0.6, 0.25, 0.2], stars: 0.25 }
    };

    // Local hour -> scene, blended linearly between neighbouring keyframes.
    var TIMELINE = [
        [0, 'night'], [5, 'night'], [6, 'dawn'], [7.5, 'golden'], [10, 'day'],
        [16, 'day'], [18, 'golden'], [19.3, 'dusk'], [20.5, 'night'], [24, 'night']
    ];

    function lerp(a, b, k) { return a + (b - a) * k; }

    // True after the first page of a visit, so later pages show the scene at
    // once instead of fading it in again. Storage may be unavailable.
    function visitedBefore() {
        try {
            var seen = sessionStorage.getItem('beach-seen') === '1';
            sessionStorage.setItem('beach-seen', '1');
            return seen;
        } catch (error) {
            return false;
        }
    }
    function lerp3(a, b, k) { return [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)]; }

    function blend(a, b, k) {
        return {
            el: lerp(a.el, b.el, k),
            az: lerp(a.az, b.az, k),
            sun: lerp3(a.sun, b.sun, k),
            zenith: lerp3(a.zenith, b.zenith, k),
            horizon: lerp3(a.horizon, b.horizon, k),
            stars: lerp(a.stars, b.stars, k)
        };
    }

    function sceneForHour(hour) {
        for (var i = 1; i < TIMELINE.length; i++) {
            var start = TIMELINE[i - 1];
            var end = TIMELINE[i];
            if (hour <= end[0]) {
                return blend(SCENES[start[1]], SCENES[end[1]], (hour - start[0]) / (end[0] - start[0]));
            }
        }
        return SCENES.night;
    }

    // The visitor's choice: 'auto' follows their local time.
    var CHOICES = ['auto', 'dawn', 'day', 'golden', 'dusk', 'night'];
    var choice = (function () {
        var requested = new URLSearchParams(window.location.search).get('scene');
        if (SCENES[requested]) return requested;
        try {
            var saved = localStorage.getItem('beach-scene');
            if (CHOICES.indexOf(saved) >= 0) return saved;
        } catch (error) { /* storage unavailable */ }
        return 'auto';
    })();

    function chosenScene() {
        if (SCENES[choice]) return SCENES[choice];
        var now = new Date();
        return sceneForHour(now.getHours() + now.getMinutes() / 60);
    }

    // A new choice fades in over a few seconds, like the light changing.
    var BLEND_MS = 2500;
    var shown = null;
    var fading = null;              // { from, start } while a change is under way

    function currentScene() {
        var target = chosenScene();
        if (!fading) return target;
        var k = Math.min(1, (performance.now() - fading.start) / BLEND_MS);
        var eased = k * k * (3 - 2 * k);
        var scene = blend(fading.from, target, eased);
        if (k >= 1) fading = null;
        return scene;
    }

    function sunDirection(scene) {
        var el = scene.el * Math.PI / 180;
        var az = scene.az * Math.PI / 180;
        return [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)];
    }

    function compile(type, source) {
        var shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
            throw new Error(gl.getShaderInfoLog(shader));
        }
        return shader;
    }

    var program = gl.createProgram();
    try {
        gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX_SHADER));
        gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT_SHADER));
    } catch (error) {
        console.warn('Beach background disabled:', error.message);
        return;
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        console.warn('Beach background disabled:', gl.getProgramInfoLog(program));
        return;
    }
    gl.useProgram(program);

    // One triangle that covers the whole viewport.
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    var aPos = gl.getAttribLocation(program, 'aPos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    var uniforms = {};
    ['uRes', 'uTime', 'uSunDir', 'uSunCol', 'uZenith', 'uHorizon', 'uStars', 'uLook'].forEach(function (name) {
        uniforms[name] = gl.getUniformLocation(program, name);
    });

    // Resolution is a fraction of CSS pixels x device pixel ratio. It starts
    // at 75% and steps down if frames come in too slowly.
    var MAX_SCALE = 1.25;
    var MIN_SCALE = 0.35;
    var MAX_WIDTH = 1600;
    var resolution = 0.75;
    // Scene time follows the wall clock, so moving between pages doesn't
    // restart the waves. It wraps hourly to stay precise as a 32-bit float.
    function clock() {
        return (Date.now() / 1000) % 3600;
    }

    var seconds = clock();

    var look = { x: 0, y: 0, targetX: 0, targetY: 0 };

    function render() {
        gl.uniform2f(uniforms.uLook, look.x, look.y);
        gl.uniform1f(uniforms.uTime, seconds);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // The light falling on the paper: warm at golden hour, cool and dim at
    // night. The stylesheet multiplies the paper by this color.
    function paperLight(scene) {
        var sunUp = Math.max(0, Math.sin(scene.el * Math.PI / 180));
        var light = [0, 1, 2].map(function (i) {
            return scene.sun[i] * sunUp + scene.horizon[i] * 0.6 + scene.zenith[i] * 0.4;
        });
        var peak = Math.max(light[0], light[1], light[2]);
        var luminance = Math.min(1, 0.3 * light[0] + 0.6 * light[1] + 0.1 * light[2]);
        var brightness = 0.88 + 0.12 * luminance;
        var rgb = light.map(function (channel) {
            return Math.round(255 * brightness * lerp(1, channel / peak, 0.1));
        });
        return 'rgb(' + rgb.join(' ') + ')';
    }

    // Horizontal shadow offset for the paper: away from the sun or moon, and
    // longer when it is low.
    function paperShadowX(scene) {
        var az = scene.az * Math.PI / 180;
        var el = Math.max(scene.el, 5) * Math.PI / 180;
        return Math.round(-Math.sin(az) * Math.cos(el) / Math.sin(el + 0.35) * 10);
    }

    // Which side of the view the sun or moon is on: -1 left to 1 right.
    // The header's glass catches the light on that side.
    function sunSide(scene) {
        return Math.max(-1, Math.min(1, Math.sin(scene.az * Math.PI / 180) * 2.5));
    }

    function applyScene() {
        var scene = currentScene();
        shown = scene;
        var root = document.documentElement.style;
        root.setProperty('--paper-light', paperLight(scene));
        root.setProperty('--paper-shadow-x', paperShadowX(scene) + 'px');
        root.setProperty('--sun-x', sunSide(scene).toFixed(2));
        gl.uniform3fv(uniforms.uSunDir, sunDirection(scene));
        gl.uniform3fv(uniforms.uSunCol, scene.sun);
        gl.uniform3fv(uniforms.uZenith, scene.zenith);
        gl.uniform3fv(uniforms.uHorizon, scene.horizon);
        gl.uniform1f(uniforms.uStars, scene.stars);
        render();
    }

    function resize() {
        var dpr = window.devicePixelRatio || 1;
        var scale = Math.min(resolution * dpr, MAX_SCALE, MAX_WIDTH / window.innerWidth);
        canvas.width = Math.round(window.innerWidth * scale);
        canvas.height = Math.round(window.innerHeight * scale);
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.uniform2f(uniforms.uRes, canvas.width, canvas.height);
        render();
    }

    var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    function setScene(name) {
        if (CHOICES.indexOf(name) < 0 || name === choice) return;
        choice = name;
        try {
            localStorage.setItem('beach-scene', name);
        } catch (error) { /* storage unavailable */ }
        // A ?scene= in the address would override the choice on reload.
        var url = new URL(window.location.href);
        if (url.searchParams.has('scene')) {
            url.searchParams.delete('scene');
            history.replaceState(history.state, '', url);
        }
        fading = reduceMotion.matches ? null : { from: shown, start: performance.now() };
        applyScene();
        document.dispatchEvent(new CustomEvent('beach:scene', { detail: name }));
    }

    window.Beach = {
        choices: CHOICES,
        scene: function () { return choice; },
        setScene: setScene
    };

    applyScene();
    resize();
    if (!visitedBefore()) canvas.classList.add('is-arriving');
    window.addEventListener('resize', resize);
    setInterval(applyScene, 60 * 1000);

    if (reduceMotion.matches) return;

    // Carry the camera's angle over to the next page, so it eases from there
    // instead of jumping.
    try {
        var saved = JSON.parse(sessionStorage.getItem('beach-look'));
        if (saved) {
            look.x = saved.x;
            look.y = saved.y;
        }
    } catch (error) { /* storage unavailable */ }
    window.addEventListener('pagehide', function () {
        try {
            sessionStorage.setItem('beach-look', JSON.stringify({ x: look.x, y: look.y }));
        } catch (error) { /* storage unavailable */ }
    });

    // Turn the camera slightly towards the pointer, as if looking through a window.
    var LOOK_YAW = 0.03;
    var LOOK_PITCH = 0.015;
    window.addEventListener('pointermove', function (event) {
        look.targetX = (event.clientX / window.innerWidth - 0.5) * LOOK_YAW;
        look.targetY = (0.5 - event.clientY / window.innerHeight) * LOOK_PITCH;
    });

    // Reading down a long page tilts the view slightly down towards the sand.
    var SCROLL_PITCH = 0.035;
    function scrollPitch() {
        if (document.documentElement.classList.contains('zen')) return 0;
        var scrollable = document.documentElement.scrollHeight - window.innerHeight;
        return scrollable > 0 ? (window.scrollY / scrollable) * SCROLL_PITCH : 0;
    }

    var FRAME_INTERVAL = 1000 / 30;
    var SLOW_FRAME = 1000 / 20;
    var lastFrame = 0;
    var slowFrames = 0;

    function loop(now) {
        requestAnimationFrame(loop);
        var elapsed = now - lastFrame;
        if (elapsed < FRAME_INTERVAL) return;

        // Ignore long gaps (background tab, first frame); otherwise step the
        // resolution down after a run of slow frames.
        if (lastFrame && elapsed < 1000) {
            slowFrames = elapsed > SLOW_FRAME ? slowFrames + 1 : 0;
            if (slowFrames > 20 && resolution > MIN_SCALE) {
                resolution = Math.max(MIN_SCALE, resolution * 0.8);
                slowFrames = 0;
                resize();
            }
        }
        lastFrame = now;
        seconds = clock();
        if (fading) applyScene();
        look.x += (look.targetX - look.x) * 0.06;
        look.y += (look.targetY - scrollPitch() - look.y) * 0.06;
        render();
    }

    requestAnimationFrame(loop);
})();
