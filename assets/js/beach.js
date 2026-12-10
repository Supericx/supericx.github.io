/*
 * A procedurally rendered beach for the page background.
 *
 * One full-screen WebGL fragment shader draws the sky, sea, surf and sand;
 * there are no images or video.
 *
 * - The light follows the visitor's local time, or the scene they picked
 *   (window.Beach.setScene, remembered in localStorage; ?scene=dawn|day|
 *   golden|dusk|night forces one), and changes gradually. So does the weather
 *   (window.Beach.setWeather: clear, cloudy, rain or fog; 'auto' picks one
 *   per day; ?weather= forces one). It reaches the page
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
// Weather, each 0..1 (beach.js has already dimmed and greyed the light for it).
uniform float uCloud;             // cloud cover: 0.35 is a few clouds, 1 overcast
uniform float uRain;
uniform float uFog;
uniform float uWind;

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

// Cloud density 0..1 on a layer high above, seen at uv. Warped noise
// gives billowing shapes; the detailed version erodes their edges too.
float cloudDensity(vec2 q, bool detailed) {
    float base;
    if (detailed) {
        q += 0.6 * vec2(fbm(q * 0.6 + 3.1), fbm(q * 0.6 - 1.7));
        base = fbm(q) + 0.18 * fbm(q * 3.1 + 7.0);
    } else {
        base = fbm(q);
    }
    // More cover lowers the threshold, until the sky closes over.
    float low = 0.05 - (uCloud - 0.35) * 1.1;
    return smoothstep(low, low + 0.5, base);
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
    float sunward = dot(normalize(rd.xz + 1e-4), normalize(uSunDir.xz + 1e-4)) * 0.5 + 0.5;
    vec3 horizon = mix(uHorizon, uHorizon * vec3(0.6, 0.8, 1.15), lowSun * (1.0 - sunward * sunward));
    vec3 col = mix(horizon, uZenith, pow(smoothstep(0.0, 0.35, y), 0.5));
    // A band of brighter haze lies along the horizon.
    col = mix(col, horizon * 1.15 + uSunCol * 0.04, exp(-y * 22.0) * 0.45);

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

    // Clouds: lit from the sun's side and shadowed underneath, with a bright
    // silver lining where the sun shines through their thin edges.
    vec2 q = rd.xz / (y + 0.06) * 0.25 + vec2(uTime * 0.0015, 0.0);
    float density = cloudDensity(q, detailed);
    float toSun = detailed ? cloudDensity(q + normalize(uSunDir.xz + 1e-4) * 0.12, false) : density;
    float lit = exp(-2.2 * toSun);
    float lining = pow(sd, 6.0) * (1.0 - density) * 2.5;
    vec3 cloudCol = ambientLight() * mix(1.9, 1.1, density)
        + uSunCol * (0.18 + 0.55 * lit + lining) * mix(1.0, 0.6, density);
    // Around sunrise and sunset the sun, at or just below the horizon, lights
    // the clouds from underneath in pink and gold, most on its side of the sky.
    float twilight = smoothstep(-0.14, -0.02, uSunDir.y) * (1.0 - smoothstep(0.05, 0.2, uSunDir.y));
    cloudCol += vec3(1.0, 0.36, 0.42) * 0.55 * twilight * (0.3 + 0.7 * sunward * sunward)
        * mix(0.7, 1.2, density) * (1.0 - 0.7 * uCloud * uCloud);
    float cover = density * smoothstep(0.0, 0.1, y);
    // Far off, clouds sink into the horizon haze.
    cloudCol = mix(cloudCol, col, exp(-y * 14.0) * 0.6);
    col = mix(col, cloudCol, cover * 0.92);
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
const float WAVE_TOP = 0.75;            // no wave stands taller than this above sea level
const float SURF_REACH = 70.0;          // metres from shore that have real waves
const int SURF_STEPS = 24;

// Height (m) of the surf above sea level. Swell builds as it nears its break
// point, its shoreward face steepening; once broken it runs in as a lower
// bore, a steep turbulent front with a long settling tail, and flattens out
// over the last few metres to meet the swash.
float surfHeight(vec2 p, float t) {
    float fromShore = p.y - SHORE;
    if (fromShore <= 0.0 || fromShore >= SURF_REACH) return 0.0;
    float psi = surfPhase(p, t);
    float n = floor(psi + 0.5);         // the nearest crest
    float g = psi - n;                  // -0.5..0.5, negative on its shoreward side
    float size = waveSize(n);
    float brk = breakDistance(n, p.x);
    float shoal = 1.0 - smoothstep(brk, brk + 45.0, fromShore);
    float broken = 1.0 - smoothstep(brk - 2.0, brk + 0.5, fromShore);
    float amp = 0.5 * size * mix(mix(0.25, 1.0, shoal), 0.5 * smoothstep(0.0, brk, fromShore), broken);
    float front = mix(mix(0.08, 0.025, shoal), 0.02, broken);
    float back = mix(0.16, 0.13, shoal);
    float x = g / (g < 0.0 ? front : back);
    float profile = exp(-x * x);
    if (g > 0.0) profile = mix(profile, exp(-g / 0.12) * (1.0 - smoothstep(0.3, 0.5, g)), broken);
    return amp * profile * smoothstep(0.0, 4.0, fromShore)
        * (1.0 - smoothstep(SURF_REACH - 15.0, SURF_REACH, fromShore));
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
    for (int i = 1; i <= SURF_STEPS; i++) {
        float tt = mix(t0, t1, float(i) / float(SURF_STEPS));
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
float surfFoam(vec2 p, float t) {
    if (p.y - SHORE > 40.0) return 0.0;     // no wave breaks this far out
    float psi = surfPhase(p, t);
    float f = fract(psi);
    float n = floor(psi);               // the crest that passed here last
    float fromShore = p.y - SHORE;
    float brk = breakDistance(n, p.x);
    float broken = (1.0 - smoothstep(brk - 3.0, brk + 1.0, fromShore)) * mix(0.45, 1.0, breakStrength(n, p));
    float since = f * SURF_PERIOD;      // seconds since that crest passed
    float whitewater = broken * (exp(-since / 1.1) + 0.25 * exp(-since / 3.5));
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
    d *= mix(smoothstep(0.5, 0.75, clump), 1.0, smoothstep(0.8, 1.2, density));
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


// Normal of the sea: the surf's shape plus wind chop. swell is the surf's
// height in metres.
vec3 seaNormal(vec2 p, float t, float dist, out float swell) {
    float e = 0.03 + dist * 0.002;
    float height = oceanWaves(p, t, dist);
    float hx = oceanWaves(p + vec2(e, 0.0), t, dist);
    float hz = oceanWaves(p + vec2(0.0, e), t, dist);
    // Wind slicks: drifting patches where the chop calms and the sea goes glassy.
    float calm = smoothstep(-0.3, 0.45, fbm(p * 0.012 + vec2(t * 0.004, 3.0)));
    vec2 chop = vec2(height - hx, height - hz) * WAVE_HEIGHT / e * mix(1.0, 0.4, calm * (1.0 - uWind));
    // Rain pocks the surface with tiny ripples.
    chop += uRain * 0.12 * exp(-dist * 0.05) * vec2(gnoise(p * 9.0 + t * 3.0), gnoise(p * 9.0 - t * 3.0 + 7.0));
    chop *= 0.55 + 0.45 * exp(-dist * 0.003);
    float e2 = 0.05 + dist * 0.002;
    swell = surfHeight(p, t);
    vec2 surf = vec2(swell - surfHeight(p + vec2(e2, 0.0), t), swell - surfHeight(p + vec2(0.0, e2), t)) / e2;
    vec2 slope = chop + surf;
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
    float height;                       // the surf's height here, metres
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

    // Light through thin water: a wave's face glows green-blue towards its
    // crest, brightest with the sun behind it.
    // How thin: the face thins towards its crest, and tall waves glow more.
    float thin = smoothstep(0.08, 0.6, height) * smoothstep(0.05, 0.5, -n.z);
    thin *= 0.55 + 0.45 * gnoise(p.xz * vec2(0.15, 0.5) + vec2(t * 0.1, 0.0));
    float backlit = 0.3 + 1.6 * pow(max(dot(rd, uSunDir), 0.0), 4.0);
    vec3 glow = vec3(0.04, 0.24, 0.21) * (amb * 1.3 + sunLight * backlit);
    body = mix(body, glow, clamp(thin, 0.0, 1.0) * 0.75);

    vec3 col = mix(body, sky(r, false), min(fresnel(cosView), 0.6));

    // Sun highlight: sharp up close, broadening into a glitter path far away.
    vec3 halfway = normalize(uSunDir - rd);
    float shininess = mix(1800.0, 90.0, 1.0 - exp(-dist * 0.006));
    float specular = pow(max(dot(n, halfway), 0.0), shininess) * (shininess + 8.0) / (8.0 * PI);
    col += uSunCol * specular * 0.12 * sunAboveHorizon();
    // Bloom: bright glitter spreads a soft glow on the film around it.
    col += uSunCol * pow(max(dot(n, halfway), 0.0), 40.0) * 0.025 * sunAboveHorizon();

    // Foam: where waves curl and break, the whitewater they leave behind,
    // and the frothy leading edge of the swash.
    float leadingEdge = smoothstep(0.0, 0.2, intoWater) * (1.0 - smoothstep(0.3, 1.8, intoWater));
    float density = max(surfFoam(p.xz, t), leadingEdge * 1.1);
    // Lay the foam's pattern along the surface, so it isn't squashed on a
    // steep wave face.
    vec2 foamAt = vec2(p.x, p.z + 1.5 * max(p.y - SEA_LEVEL, 0.0));
    float foam = foamLace(foamAt, t, density, dist) * exp(-dist * 0.008);
    // Thick foam is brightest on top and slightly shaded in its folds.
    float thick = smoothstep(0.3, 1.0, density);
    return mix(col, foamColor() * mix(0.82, 1.0, thick), foam);
}

// ---------------------------------------------------------------- sand

// How sharply the lens renders things at this distance: it is focused on the
// surf, so the sand at your feet is soft.
float focus(float dist) {
    return smoothstep(3.0, 9.0, dist);
}

vec3 sandAlbedo(vec2 p, float dist) {
    float near = exp(-dist * 0.2) * focus(dist);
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
    float near = exp(-dist * 0.08) * mix(0.35, 1.0, focus(dist));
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
    dry += uSunCol * glint * step(0.985, hash(grain + 9.0)) * exp(-dist * 0.3) * focus(dist) * sunAboveHorizon() * daylight();

    // Wet sand is darker, richer and nearly mirror-like. The wet band ends at a
    // faint line of foam residue left where the last big wave reached.
    float wetLine = SHORE - 0.8 - MAX_RUNUP * 1.05 + shoreWobble(p.x);
    float wet = max(smoothstep(wetLine - 0.6, wetLine + 0.2, p.z), uRain * 0.75);
    vec3 flatter = normalize(mix(n, vec3(0.0, 1.0, SLOPE), 0.7));
    float fres = fresnel(dot(-rd, flatter));
    vec3 wetSand = pow(albedo, vec3(1.25)) * 0.5 * (amb + uSunCol * diffuse) + sky(reflect(rd, flatter), false) * fres * 0.7;
    vec3 col = mix(dry, wetSand, wet);
    float residue = (1.0 - smoothstep(0.0, 0.25, abs(p.z - wetLine - 0.1))) * smoothstep(0.1, 0.6, fbm(p.xz * 3.0));
    return mix(col, foamColor() * 0.8, residue * 0.35);
}

// ---------------------------------------------------------------- spray

// Spray and mist over the surf, per metre. A breaking wave throws up a
// plume that rises, thins and is blown back off the crest over a couple of
// seconds; a thin mist hangs low over the whole surf zone.
float sprayDensity(vec3 p, float t) {
    float fromShore = p.z - SHORE;
    float above = p.y - SEA_LEVEL;
    float mist = 0.025 * exp(-above / 0.7) * (1.0 - smoothstep(5.0, 30.0, fromShore));
    float psi = surfPhase(p.xz, t);
    float n = floor(psi);
    float since = fract(psi) * SURF_PERIOD;
    float brk = breakDistance(n, p.x);
    float plume = (1.0 - smoothstep(brk - 3.0, brk + 1.0, fromShore)) * exp(-since / 0.9)
        * waveSize(n) * smoothstep(0.0, brk, fromShore);
    if (plume < 0.01) return mist;
    plume *= breakStrength(n, p.xz);
    float rise = 0.3 + 0.9 * (1.0 - exp(-since / 0.7));
    float wisps = smoothstep(-0.15, 0.6, fbm(vec2(p.x * 0.9 + t * 0.2, above * 2.2 - since * 1.5 + p.z * 0.5)));
    return plume * exp(-above / rise) * wisps * 1.6 + mist;
}

// Spray between the camera and a surface tHit away: light it scatters
// towards the camera (rgb) and how much it hides (a).
vec4 spray(vec3 ro, vec3 rd, float tHit, float t) {
    float t0 = max((SEA_LEVEL + 2.0 - ro.y) / rd.y, (SHORE - ro.z) / rd.z);
    float t1 = min(tHit, (SHORE + 32.0 - ro.z) / rd.z);
    if (t0 >= t1) return vec4(0.0);
    float stepLen = (t1 - t0) / 6.0;
    float jitter = (hash(gl_FragCoord.xy) - 0.5) * 0.3;   // a little, so the steps don't band
    float depth = 0.0;
    for (int i = 0; i < 6; i++) {
        depth += sprayDensity(ro + rd * (t0 + stepLen * (float(i) + 0.5 + jitter)), t) * stepLen;
    }
    depth *= 0.6 + 0.8 * uWind;
    // Droplets glow when the sun shines through them.
    vec3 light = foamColor() * 0.85 + uSunCol * sunAboveHorizon() * 1.4 * pow(max(dot(rd, uSunDir), 0.0), 5.0);
    return vec4(light, 1.0 - exp(-depth));
}

// Falling rain: streaks in three layers, nearer ones bigger and faster.
float rainStreaks(vec2 uv, float t) {
    float sum = 0.0;
    for (int i = 0; i < 3; i++) {
        float fi = float(i);
        float scale = 16.0 + fi * 13.0;
        vec2 q = vec2(uv.x * scale + uv.y * scale * 0.18 * uWind, uv.y * scale * 0.22);
        q.y += t * (5.5 - fi * 1.2);
        vec2 cell = floor(q);
        vec2 f = fract(q);
        float h = hash(cell + fi * 17.0);
        float x0 = 0.15 + 0.7 * hash(cell + fi * 17.0 + 3.1);
        float streak = (1.0 - smoothstep(0.0, 0.045 + 0.02 * fi, abs(f.x - x0)))
            * smoothstep(0.0, 0.45, f.y) * (1.0 - smoothstep(0.55, 1.0, f.y));
        sum += streak * step(1.0 - uRain * 0.55, h) * (0.55 - fi * 0.13);
    }
    return sum;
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
        col = sky(rd, true);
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
            dist = marchSurf(ro, rd, (SEA_LEVEL - ro.y) / rd.y, t);
            vec3 onSea = ro + rd * dist;
            float depth = onSea.y + SLOPE * onSea.z + SWASH_DEPTH;
            col = shadeWater(onSea, rd, dist, depth, onSea.z - waterLine(onSea.x, t), t);
            vec4 mist = spray(ro, rd, dist, t);
            col = mix(col, mist.rgb, mist.a);
        }
        // Aerial haze, a little darker than the sky so the horizon stays crisp.
        col = mix(col, uHorizon * 0.75, 1.0 - exp(-dist * 0.0006));
        // Fog, and the grey veil of heavy rain.
        col = mix(col, fogColor(), 1.0 - exp(-dist * (uFog * 0.03 + uRain * 0.006)));
    }

    // ---- the camera

    // Glare: the sun or moon blooms across everything near it, the sea
    // included, and draws a faint horizontal streak across the lens.
    float toSun = max(dot(rd, uSunDir), 0.0);
    float shining = sunAboveHorizon() * (1.0 - 0.85 * uFog) * (1.0 - 0.8 * uCloud * uCloud);
    // Rain falling in front of the lens, lit by the sky.
    if (uRain > 0.0) col += ambientLight() * 1.6 * rainStreaks(uv, t);
    col += uSunCol * shining * (0.5 * pow(toSun, 900.0) + 0.06 * pow(toSun, 60.0) + 0.02 * pow(toSun, 8.0));
    vec3 sunView = uSunDir;              // the sun's direction in camera space
    c = cos(uLook.x);
    s = sin(uLook.x);
    sunView = vec3(sunView.x * c - sunView.z * s, sunView.y, sunView.z * c + sunView.x * s);
    c = cos(PITCH + uLook.y);
    s = sin(PITCH + uLook.y);
    sunView = vec3(sunView.x, sunView.y * c + sunView.z * s, sunView.z * c - sunView.y * s);
    if (sunView.z > 0.0) {
        vec2 sunUv = sunView.xy / sunView.z * 1.5;
        vec2 off = uv - sunUv;
        float streak = exp(-abs(off.y) * 260.0) * exp(-abs(off.x) * 2.2);
        col += uSunCol * vec3(0.75, 0.88, 1.0) * streak * 0.05 * shining;
    }

    // Exposure and the ACES filmic curve (Narkowicz fit).
    col *= 0.8;
    col = clamp((col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14), 0.0, 1.0);
    col = pow(col, vec3(1.0 / 2.2));

    // Grade: a touch more color, cool shadows and warm highlights.
    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(luma), col, 1.06);
    col += vec3(-0.012, 0.004, 0.018) * (1.0 - luma) * (1.0 - luma);
    col += vec3(0.018, 0.008, -0.014) * luma * luma;

    // Vignette: the lens darkens slightly towards the corners.
    col *= 1.0 - 0.22 * smoothstep(0.35, 1.05, length(uv * vec2(0.85, 1.15)));

    // Film grain, a new pattern every 1/24 s, strongest in the midtones.
    float grain = hash(gl_FragCoord.xy + floor(t * 24.0) * vec2(17.0, 31.0)) - 0.5;
    col += grain * 0.035 * (1.0 - abs(luma - 0.5) * 1.2);
    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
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

    // Weather: cloud cover, rain, fog and wind, each 0..1, and how far the
    // sky closes over (overcast), which dims and greys the light.
    var WEATHERS = {
        clear:  { cloud: 0.5, rain: 0, fog: 0, wind: 0.3, overcast: 0 },
        cloudy: { cloud: 0.85, rain: 0, fog: 0.1, wind: 0.5, overcast: 0.65 },
        rain:   { cloud: 1, rain: 1, fog: 0.3, wind: 0.8, overcast: 1 },
        fog:    { cloud: 0.5, rain: 0, fog: 1, wind: 0.1, overcast: 0.5 }
    };
    var WEATHER_CHOICES = ['auto', 'clear', 'cloudy', 'rain', 'fog'];

    // 'auto' gives each day its own weather, mostly fair.
    function weatherOfTheDay() {
        var date = new Date();
        var seed = date.getFullYear() * 372 + date.getMonth() * 31 + date.getDate();
        var r = Math.abs(Math.sin(seed * 12.9898) * 43758.5453) % 1;
        return r < 0.55 ? 'clear' : r < 0.78 ? 'cloudy' : r < 0.9 ? 'fog' : 'rain';
    }

    var weatherChoice = (function () {
        var requested = new URLSearchParams(window.location.search).get('weather');
        if (WEATHERS[requested]) return requested;
        try {
            var saved = localStorage.getItem('beach-weather');
            if (WEATHER_CHOICES.indexOf(saved) >= 0) return saved;
        } catch (error) { /* storage unavailable */ }
        return 'auto';
    })();

    function chosenWeather() {
        return WEATHERS[weatherChoice] || WEATHERS[weatherOfTheDay()];
    }

    var shownWeather = null;
    var weatherFading = null;       // { from, start } while the weather is turning

    function currentWeather() {
        var target = chosenWeather();
        if (!weatherFading) return target;
        var k = Math.min(1, (performance.now() - weatherFading.start) / BLEND_MS);
        var eased = k * k * (3 - 2 * k);
        var from = weatherFading.from;
        if (k >= 1) weatherFading = null;
        var weather = {};
        Object.keys(target).forEach(function (key) {
            weather[key] = lerp(from[key], target[key], eased);
        });
        return weather;
    }

    // The light under this weather: clouds dim the sun and turn the sky grey,
    // rain darkens it further, fog pales the horizon and hides the stars.
    function weathered(scene, weather) {
        function grey(color) {
            var luma = 0.3 * color[0] + 0.6 * color[1] + 0.1 * color[2];
            return [luma, luma, luma * 1.05];
        }
        var dim = 1 - 0.75 * weather.overcast - 0.1 * weather.rain;
        var darken = 1 - 0.3 * weather.rain;
        var mid = grey(lerp3(scene.horizon, scene.zenith, 0.5));
        var zenith = lerp3(scene.zenith, mid.map(function (c) { return c * 0.9; }), 0.75 * weather.overcast);
        var horizon = lerp3(scene.horizon, mid.map(function (c) { return c * 1.1; }), 0.6 * weather.overcast);
        horizon = lerp3(horizon, grey(horizon).map(function (c) { return c * 1.1; }), 0.4 * weather.fog);
        return {
            el: scene.el,
            az: scene.az,
            sun: scene.sun.map(function (c) { return c * dim; }),
            zenith: zenith.map(function (c) { return c * darken; }),
            horizon: horizon.map(function (c) { return c * darken; }),
            stars: scene.stars * Math.max(0, 1 - 0.9 * weather.overcast - 0.8 * weather.fog)
        };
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
    ['uRes', 'uTime', 'uSunDir', 'uSunCol', 'uZenith', 'uHorizon', 'uStars', 'uLook',
        'uCloud', 'uRain', 'uFog', 'uWind'].forEach(function (name) {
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
        shown = currentScene();
        shownWeather = currentWeather();
        var scene = weathered(shown, shownWeather);
        var root = document.documentElement.style;
        root.setProperty('--paper-light', paperLight(scene));
        root.setProperty('--paper-shadow-x', paperShadowX(scene) + 'px');
        root.setProperty('--sun-x', sunSide(scene).toFixed(2));
        gl.uniform3fv(uniforms.uSunDir, sunDirection(scene));
        gl.uniform3fv(uniforms.uSunCol, scene.sun);
        gl.uniform3fv(uniforms.uZenith, scene.zenith);
        gl.uniform3fv(uniforms.uHorizon, scene.horizon);
        gl.uniform1f(uniforms.uStars, scene.stars);
        gl.uniform1f(uniforms.uCloud, shownWeather.cloud);
        gl.uniform1f(uniforms.uRain, shownWeather.rain);
        gl.uniform1f(uniforms.uFog, shownWeather.fog);
        gl.uniform1f(uniforms.uWind, shownWeather.wind);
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

    function setWeather(name) {
        if (WEATHER_CHOICES.indexOf(name) < 0 || name === weatherChoice) return;
        weatherChoice = name;
        try {
            localStorage.setItem('beach-weather', name);
        } catch (error) { /* storage unavailable */ }
        var url = new URL(window.location.href);
        if (url.searchParams.has('weather')) {
            url.searchParams.delete('weather');
            history.replaceState(history.state, '', url);
        }
        weatherFading = reduceMotion.matches ? null : { from: shownWeather, start: performance.now() };
        applyScene();
        document.dispatchEvent(new CustomEvent('beach:weather', { detail: name }));
    }

    window.Beach = {
        choices: CHOICES,
        scene: function () { return choice; },
        setScene: setScene,
        weathers: WEATHER_CHOICES,
        weather: function () { return weatherChoice; },
        setWeather: setWeather,
        // How hard it is raining right now, 0..1, for the sound.
        rain: function () { return shownWeather ? shownWeather.rain : 0; }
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
        if (fading || weatherFading) applyScene();
        look.x += (look.targetX - look.x) * 0.06;
        look.y += (look.targetY - scrollPitch() - look.y) * 0.06;
        render();
    }

    requestAnimationFrame(loop);
})();
