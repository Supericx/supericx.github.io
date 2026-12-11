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

// Shading the water and sand, the spray between, and the rain (scene only).
export const SHADING = /* glsl */ `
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

    // Foam: where waves curl and break, the whitewater they leave behind,
    // and the frothy leading edge of the swash.
    float leadingEdge = smoothstep(0.0, 0.2, intoWater) * (1.0 - smoothstep(0.3, 1.8, intoWater));
    // Fresh whitewater from the shader, foam that lingers and drifts from the
    // simulation (foam.js), and the swash's frothy edge.
    float density = max(max(surfFoam(p.xz, t), lingeringFoam(p.xz) * 1.15), leadingEdge * 1.1);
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
    return smoothstep(2.0, 7.0, dist);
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
    return plume * exp(-above / rise) * wisps * 1.1 + mist;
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
`;

