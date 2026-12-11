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
// washes up the sand as the swash (see runup), all on one clock.

const float SURF_PERIOD = 9.0;
const float SURF_SPEED = 3.0;           // m/s, shallow-water wave speed
const float SURF_LENGTH = 27.0;         // SURF_PERIOD * SURF_SPEED

// Crest lines run slightly oblique and uneven, so waves peel along the beach.
// It is exactly 0 at x = 0 (gradient noise is 0 on whole-number points), so
// surf-sound.js can time the waves straight ahead from the clock alone.
float surfOffset(float x) {
    // (Both noises are 0 at x = 0, which surf-sound.js relies on.)
    return 0.07 * x + 3.0 * gnoise(vec2(x * 0.025, 4.0)) + 1.5 * gnoise(vec2(x * 0.08, 9.0));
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
    size *= 0.15 + 1.1 * smoothstep(-0.35, 0.35, gnoise(vec2(p.x * 0.06, n * 1.7 + 3.0)) + 0.5 * gnoise(vec2(p.x * 0.17, n * 2.9)));
    amp = 0.5 * size * mix(mix(0.15, 1.0, shoal), 0.5 * smoothstep(0.0, brk, fromShore), broken)
        * smoothstep(0.0, 4.0, fromShore) * (1.0 - smoothstep(SURF_REACH - 25.0, SURF_REACH, fromShore));
    // Far out the swell is low and broad, a long rounded hump; it steepens
    // into a sharp face only as it nears the break.
    float front = mix(mix(0.2, 0.025, shoal * shoal), 0.02, broken);
    float back = mix(0.24, 0.13, shoal);
    float x = g / (g < 0.0 ? front : back);
    float profile = exp(-x * x);
    if (g > 0.0) profile = mix(profile, exp(-g / 0.12) * (1.0 - smoothstep(0.3, 0.5, g)), broken);
    return amp * profile;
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
float surfFoam(vec2 p, float t) {
    if (p.y - SHORE > 40.0) return 0.0;     // no wave breaks this far out
    float psi = surfPhase(p, t);
    float f = fract(psi);
    float n = floor(psi);               // the crest that passed here last
    float fromShore = p.y - SHORE;
    float brk = breakDistance(n, p.x);
    float broken = (1.0 - smoothstep(brk - 3.0, brk + 1.0, fromShore)) * mix(0.45, 1.0, breakStrength(n, p));
    float since = f * SURF_PERIOD;      // seconds since that crest passed
    float whitewater = broken * exp(-since / 1.1);
    float next = breakDistance(n + 1.0, p.x);
    float lip = mix(0.975, 0.95, breakStrength(n + 1.0, p));
    float curl = smoothstep(lip, 1.0, f) * (1.0 - smoothstep(next, next + 4.0, fromShore))
        * mix(0.3, 1.3, breakStrength(n + 1.0, p));
    return max(whitewater, curl);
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
`;

// Shading the water and sand, and the spray between (scene only).
export const SHADING = /* glsl */ `
// Set by the quality level (main.js): steps through the spray, and fine
// detail such as the bubbles in foam (1 on, 0 off).
uniform int uSpraySteps;
uniform float uDetail;

// Foam as a body: dense where fresh, thinning to lace and rafts. density
// 0..1+. Returns (opacity, thickness, brightness):
// - opacity: thin foam is see-through, thick foam hides the water;
// - thickness: 0 at a strand's edge to 1 deep in a clump;
// - brightness: thick tops catch the light, folds and thin foam are
//   greyer, and the bubbles mottle it.
vec3 foamBody(vec2 p, float t, float density, float dist) {
    if (density < 0.01) return vec3(0.0);
    vec2 q = vec2(p.x * 0.6, p.y);      // drawn out along the shore
    // Warp the cells so the holes come in all shapes and sizes.
    q += 0.8 * vec2(fbm(q * 0.45 + t * 0.03), fbm(q * 0.45 - t * 0.03 + 4.0));
    q += 0.12 * vec2(gnoise(q * 3.0), gnoise(q * 3.0 + 9.0));     // wobbly, not straight, strands
    float clump = fbm(q * 0.35 + vec2(0.0, t * 0.06)) * 0.5 + 0.5;
    float d = density * mix(0.25, 1.5, clump * clump);
    // Thinning foam breaks up into separate rafts and streaks rather than
    // an even net, with clear water between; fresh foam stays whole.
    d *= mix(smoothstep(0.5, 0.75, clump), 1.0, smoothstep(0.8, 1.2, density));
    float far = smoothstep(5.0, 28.0, dist);
    if (far >= 1.0) return vec3(min(d, 1.0) * 0.6, smoothstep(0.3, 1.0, d), 0.85);

    // Big holes bounded by strands, and small bubble holes inside the strands.
    float coarse = cellEdge(q * 1.6, t * 0.25);
    float fine = cellEdge(q * 5.0 + 3.1, t * 0.4);
    float edge = min(coarse, fine * 0.55 + 0.12 * (1.0 - d));
    float width = d * 0.45;
    // Soft edges, softer further away where a strand spans fewer pixels.
    float soft = 0.08 + 0.006 * dist;
    float cover = (1.0 - smoothstep(width - soft, width + soft, edge)) * smoothstep(0.0, 0.2, d);
    // How deep into the foam: the middle of a strand, or a fresh clump.
    float thickness = clamp((width - edge) / max(width, 0.05), 0.0, 1.0) * smoothstep(0.15, 1.1, d);
    thickness = max(thickness, smoothstep(0.9, 1.4, d) * (0.75 + 0.25 * clump));
    cover = max(cover, smoothstep(0.9, 1.4, d));

    // Bubbles: fine cells shade the surface; thick tops are brightest.
    float bubbles = uDetail > 0.5 ? smoothstep(0.0, 0.18, cellEdge(q * 11.0 + 7.7, t * 0.6)) : 1.0;
    float brightness = mix(0.7, 1.0, thickness) * mix(0.86, 1.0, bubbles);
    float opacity = cover * mix(0.55, 1.0, thickness);

    // Far away the strands are finer than a pixel: use their average.
    return mix(vec3(opacity, thickness, brightness), vec3(min(d, 1.0) * 0.6, smoothstep(0.3, 1.0, d), 0.85), far);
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

vec3 sandAlbedo(vec2 p, float dist);

// One water surface for both the open sea and the thin sheet that washes up
// the sand, so the two meet without a seam. depth is in metres; intoWater is
// the distance (along z) past the current water line.
vec3 shadeWater(vec3 p, vec3 rd, float dist, float depth, float intoWater, float t) {
    float height;                       // the surf's height here, metres
    float amp;                          // and the height of its crest
    vec3 n = seaNormal(p.xz, t, dist, height, amp);
    // On a standing wave face, water draining down it leaves fine streaks.
    float rel = height / max(amp, 0.02);           // 0 at its foot, 1 at the crest
    float face = smoothstep(0.05, 0.5, -n.z) * smoothstep(0.12, 0.3, amp);
    float streaks = gnoise(vec2(p.x * 7.0, rel * 3.0 - t * 1.5)) + 0.5 * gnoise(vec2(p.x * 19.0, rel * 6.0 - t * 2.0));
    n = normalize(n + vec3(streaks * 0.12 * face, 0.0, 0.0));
    // In the thin sheet on the sand the ripples are faint, and run across the
    // flow as it drains back out (their slopes mostly along z).
    float sheet = smoothstep(0.0, 0.3, depth);
    vec2 flow = vec2(p.x * 1.2, p.z * 3.5 - t * 1.4);
    vec3 ripple = normalize(vec3(gnoise(flow) * 0.012 * sheet, 1.0, gnoise(flow + 5.0) * 0.045 * sheet));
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
    // Only the upper part of a face is thin enough to glow; its foot is deep
    // water and darkens.
    float thin = smoothstep(0.55, 0.95, rel) * face;
    thin *= 0.6 + 0.4 * gnoise(p.xz * vec2(0.3, 0.5) + vec2(t * 0.1, 0.0));
    float backlit = 0.3 + 1.6 * pow(max(dot(rd, uSunDir), 0.0), 4.0);
    vec3 glow = vec3(0.04, 0.24, 0.21) * (amb * 1.3 + sunLight * backlit);
    body *= 1.0 - 0.35 * (1.0 - rel) * face;
    body = mix(body, glow, clamp(thin, 0.0, 1.0) * 0.7);

    vec3 col = mix(body, sky(r, false), min(fresnel(cosView), 0.6));

    // Sun highlight: sharp up close, broadening into a glitter path far away.
    vec3 halfway = normalize(uSunDir - rd);
    float shininess = mix(1800.0, 90.0, 1.0 - exp(-dist * 0.006));
    float specular = pow(max(dot(n, halfway), 0.0), shininess) * (shininess + 8.0) / (8.0 * PI);
    col += uSunCol * specular * 0.12 * sunAboveHorizon();

    // Foam: where waves curl and break, the whitewater they leave behind,
    // and the swash's edge: a bright frothy roll right at the front (its
    // thickness varying along the beach), denser foam just behind it,
    // thinning into lace.
    float roll = smoothstep(0.0, 0.08, intoWater) * (1.0 - smoothstep(0.25, 0.7, intoWater))
        * (0.8 + 0.4 * gnoise(vec2(p.x * 0.9, 2.3)));
    float behind = smoothstep(0.1, 0.4, intoWater) * (1.0 - smoothstep(0.6, 2.4, intoWater));
    float leadingEdge = max(roll * 1.3, behind * 0.7);
    // Thickest as the water rushes up; it thins out as the water drains back.
    float rush = fract((t * SURF_SPEED + surfOffset(p.x)) / SURF_LENGTH);
    leadingEdge *= mix(1.0, 0.5, smoothstep(0.2, 0.6, rush) * (1.0 - smoothstep(0.85, 1.0, rush)));
    // Fresh whitewater from the shader, foam that lingers and drifts from the
    // simulation (foam.js), and the swash's frothy edge.
    // The foam's pattern travels with the water that carries it: fresh
    // whitewater with the bore that made it, the swash's edge with the front
    // as it runs up and drains (stringy, drawn out along it), and lingering
    // foam where the current has taken it (foam.js moves that). Each wave's
    // foam has its own pattern. On a steep face the pattern is laid along
    // the surface, so it isn't squashed.
    // (Counted from the nearest crest, so where one wave's pattern hands over
    // to the next is halfway between them, where its foam is thinnest.)
    float psiHere = surfPhase(p.xz, t);
    float waveHere = floor(psiHere + 0.5);
    float lift = 1.5 * max(p.y - SEA_LEVEL, 0.0);
    vec2 withBore = vec2(p.x, (psiHere - waveHere) * SURF_LENGTH + waveHere * 13.7 + lift);
    vec2 withFront = vec2(p.x * 0.8, p.z + intoWater * 0.5);
    vec2 withCurrent = vec2(p.x, p.z + lift);
    float dFresh = surfFoam(p.xz, t);
    float dEdge = leadingEdge * 1.1;
    float dLinger = lingeringFoam(p.xz) * 1.05;
    // Draw the strongest; where a second is nearly as strong (the bore
    // meeting the swash), draw that too and keep whichever covers more.
    vec2 at1 = withBore;
    float d1 = dFresh;
    vec2 at2 = withFront;
    float d2 = dEdge;
    if (d2 > d1) { at2 = at1; d2 = d1; at1 = withFront; d1 = dEdge; }
    if (dLinger > d1) { at2 = at1; d2 = d1; at1 = withCurrent; d1 = dLinger; }
    else if (dLinger > d2) { at2 = withCurrent; d2 = dLinger; }
    vec3 foam = foamBody(at1, t, d1, dist);
    if (d2 > 0.6 * d1) {
        vec3 second = foamBody(at2, t, d2, dist);
        if (second.x > foam.x) foam = second;
    }
    // Thin foam shows the water through it; thick foam hides it.
    return mix(col, foamColor() * foam.z, foam.x * exp(-dist * 0.008));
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
    float peak = (0.45 + 0.4 * waveSize(n)) * (1.0 + 0.15 * gnoise(vec2(x * 0.3, n)));
    return SHORE - 0.8 - MAX_RUNUP * peak + shoreWobble(x);
}

// Swash marks: each recent wave leaves a thin wavy line of fine sand and
// froth where it stopped; a later wave that runs further up wipes it out,
// and older ones fade. 0..1.
float swashMarks(vec2 p, float t) {
    float psi = (t * SURF_SPEED + surfOffset(p.x)) / SURF_LENGTH;
    float n = floor(psi);
    float f = fract(psi);
    // How far up the water has been since each mark was left.
    float highest = f < 0.22 ? waterLine(p.x, t) : reachOf(n, p.x);
    float wiggle = 0.04 * gnoise(vec2(p.x * 3.0, 1.0));
    float marks = 0.0;
    for (int k = 0; k <= 3; k++) {
        float m = n - float(k);
        if (k == 0 && f < 0.22) continue;        // still running up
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
    float glassy = 1.0 - smoothstep(0.0, 1.8, waterLine(p.x, uTime) - p.z);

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
    vec3 flatter = normalize(mix(n, vec3(0.0, 1.0, SLOPE), mix(0.6, 0.95, glassy)));
    float fres = fresnel(dot(-rd, flatter));
    // (wet sand stays warm tan, darker; it doesn't turn grey)
    vec3 wetSand = albedo * vec3(0.62, 0.55, 0.46) * (amb + uSunCol * max(dot(flatter, uSunDir), 0.0))
        + sky(reflect(rd, flatter), false) * fres * mix(0.7, 1.0, glassy);
    vec3 halfway = normalize(uSunDir - rd);
    wetSand += uSunCol * pow(max(dot(flatter, halfway), 0.0), 300.0) * 0.5 * glassy * sunAboveHorizon();
    vec3 col = mix(dry, wetSand, max(damp, glassy));

    // Swash marks: fine pale sand and a little froth where recent waves stopped.
    float marks = swashMarks(p.xz, uTime) * smoothstep(0.1, 0.6, fbm(p.xz * 3.0) + 0.3);
    col = mix(col, mix(dry * 1.1, foamColor() * 0.8, 0.35), marks * 0.75);

    // Foam the swash left stranded on the wet sand (foam.js), fading.
    float stranded = lingeringFoam(p.xz);
    if (stranded > 0.02) {
        vec3 f = foamBody(p.xz, uTime, stranded * 1.1, dist);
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

