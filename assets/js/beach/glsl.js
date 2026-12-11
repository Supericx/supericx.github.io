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
// Arrival times are indexed by wave, so a page change or a still frame
// can reconstruct exactly the same surf without replaying the previous set.
// The harmonics wrap after 400 waves (one hour). Keep the centreline
// times, sizes and speed in step with surf-sound.js.
const float SURF_PERIOD = 9.0;         // mean interval, seconds
const float SURF_SPEED = 3.0;          // metres per second
const float SET_ANGLE = 2.0 * PI / 400.0;

float waveSize(float n) {
    // Short crests ride in longer groups. Some sets fade to a gentle
    // surge with too little energy to throw a lip.
    float a = SET_ANGLE * n;
    float group = 0.68 * sin(47.0 * a + 2.1) + 0.32 * sin(23.0 * a - 1.3);
    float size = 1.0 + 0.25 * sin(61.0 * a + 0.65) + 0.16 * sin(149.0 * a + 0.4);
    return size * mix(0.56, 1.0, smoothstep(-0.97, -0.09, group));
}

float breakPower(float size) {
    return smoothstep(0.46, 0.91, size);
}

// Fraction of the offshore speed retained when the front hits sand.
float runupFactor(float size) {
    return mix(0.20, 1.0, breakPower(size));
}

// Each swell approaches from a slightly different direction. Limit its
// lateral shift so adjacent arrivals stay ordered even at the far edges.
float arrival(float n, float x) {
    float delay = 1.22 * sin(93.0 * SET_ANGLE * n) + 0.53 * sin(171.0 * SET_ANGLE * n);
    float bend = x * inversesqrt(1.0 + x * x / 256.0);
    float seed = mod(n, 400.0);
    float offset = 0.10 * x + 0.23 * bend * sin(67.0 * SET_ANGLE * n + 1.1)
        + 1.45 * gnoise(vec2(x * 0.14, seed)) + 0.33 * gnoise(vec2(x * 0.56, seed + 7.0));
    return n * SURF_PERIOD + delay - offset / SURF_SPEED;
}

// Times relative to the passing front at p, in seconds. Arrivals move
// less than half a period, so only one neighbour needs to be checked.
struct Waves {
    float last;
    float since;
    float until;
};

Waves wavesAt(vec2 p, float t) {
    float atShore = t + (p.y - SHORE) / SURF_SPEED;
    float n = floor((atShore + 0.10 * p.x / SURF_SPEED) / SURF_PERIOD + 0.5);
    float age = atShore - arrival(n, p.x);
    if (age < 0.0) return Waves(n - 1.0, atShore - arrival(n - 1.0, p.x), -age);
    return Waves(n, age, arrival(n + 1.0, p.x) - atShore);
}

// Positive distances are in the aerated wake behind the front.
vec2 nearestFront(Waves w) {
    return w.since < w.until ? vec2(w.last, w.since * SURF_SPEED)
                            : vec2(w.last + 1.0, -w.until * SURF_SPEED);
}

float ridgeAt(float n, float x) {
    float peak = gnoise(vec2(x * 0.09, n * 1.7 + 3.0)) + 0.55 * gnoise(vec2(x * 0.28, n * 2.9));
    return smoothstep(-0.35, 0.35, peak);
}

// Taller sections spill first. Keep the centreline on the sound clock,
// and use the same lateral delay for the foam, spray and water surface.
float breakDistance(float n, float x) {
    float bank = 3.0 * gnoise(vec2(x * 0.085, n)) + 0.85 * gnoise(vec2(x * 0.54, n * 3.0));
    return 6.0 + 10.0 * waveSize(n) + bank + 2.8 * (ridgeAt(n, x) - ridgeAt(n, 0.0));
}

// How hard wave n breaks along the beach: peaks that pour over in places,
// gentler spilling in between.
float breakStrength(float n, vec2 p) {
    return smoothstep(-0.4, 0.3, gnoise(vec2(p.x * 0.07, n * 2.1) + vec2(0.0, p.y * 0.02)));
}

// The banks that steepen one part of a crest can leave a gap in the
// next. Keep each patch coherent as it travels, then dissipate the
// weakest parts first. Both height and foam use this same strength.
float breakingSection(float n, float x, float size, float age) {
    float bank = gnoise(vec2(x * 0.36 + 0.12 * age, n + 3.9));
    float local = 0.55 * ridgeAt(n, x) + 0.45 * breakStrength(n, vec2(x, SHORE))
                + 0.62 * bank + 0.38 * (size - 1.0);
    float spent = smoothstep(0.45, 4.5, age);
    return breakPower(size) * smoothstep(0.04 + 0.12 * spent, 0.57 + 0.08 * spent, local);
}

// The grid follows the camera's field of view. Spend most of its texels
// on the foreground. An entire camera ray has a single horizontal UV.
const float SURF_REACH = 70.0;          // metres from shore that have real waves
const float GRID_NEAR = 3.25;
const float GRID_FAR = 81.25;
const float GRID_WIDTH = 0.88;

vec2 beachUV(vec2 p) {
    float x = p.x / p.y;
    return vec2(0.5 + 0.5 * x * inversesqrt(x * x + GRID_WIDTH * GRID_WIDTH),
                log(p.y / GRID_NEAR) / log(GRID_FAR / GRID_NEAR));
}

vec2 beachPoint(vec2 uv) {
    float u = uv.x * 2.0 - 1.0;
    float z = GRID_NEAR * pow(GRID_FAR / GRID_NEAR, uv.y);
    return vec2(z * GRID_WIDTH * u * inversesqrt(1.0 - u * u), z);
}

// A breaking section has a single lip. Its position in the travelling
// wave is shared by the surface and the advancing edge of the whitewater.
struct Lip {
    float fold;
    float broken;
    float crest;
    float width;
};

Lip lipAt(float x, float n, float t, float age) {
    float fold = gnoise(vec2(x * 1.6 + t * 0.4, n + t * 1.7));
    float broken = smoothstep(0.05, 0.91, age);
    float pitch = smoothstep(-0.18, 0.33, age) * (1.0 - broken);
    float crest = mix(0.70, 0.35 + 0.3 * fold, broken) - 0.28 * pitch;
    float width = 0.34 + 0.085 * pitch;
    return Lip(fold, broken, crest, width);
}

// Height (m) of the surf above sea level. Swell builds as it nears its break
// point, its shoreward face steepening; once broken it runs in as a lower
// bore. The turbulent head and the thinner sheet underneath it continue
// climbing the beach in the surface pass (foam.js).
float surfHeightAmp(vec2 p, float t, out float amp) {
    amp = 0.0;
    float fromShore = p.y - SHORE;
    if (fromShore <= 0.0 || fromShore >= SURF_REACH) return 0.0;
    Waves waves = wavesAt(p, t);
    vec2 front = nearestFront(waves);
    float n = front.x;
    float size = waveSize(n);
    float brk = breakDistance(n, p.x);
    float shoal = 1.0 - smoothstep(brk, brk + 42.0, fromShore);
    // The whole profile tips together. The instant of the break belongs
    // to this wave, independent of where along its face a ray lands.
    float age = (brk + front.y - fromShore) / SURF_SPEED;
    Lip lip = lipAt(p.x, n, t, age);
    float power = breakingSection(n, p.x, size, age);
    float broken = lip.broken;
    float ridge = 0.47 + 0.65 * ridgeAt(n, p.x);
    float roller = (0.28 + 0.39 * smoothstep(0.0, brk, fromShore) + 0.44 * lip.fold)
                 * mix(0.18, 1.0, power);
    float envelope = smoothstep(0.0, 4.0, fromShore) * (1.0 - smoothstep(45.0, SURF_REACH, fromShore));
    // Fade far-off tails before switching to the neighbouring wave.
    envelope *= 1.0 - smoothstep(0.56, 1.0, 2.0 * min(waves.since, waves.until) / (waves.since + waves.until));
    amp = 0.54 * size * ridge * mix(mix(0.13, 1.0, shoal * shoal), roller, broken) * envelope;
    // Tilt the whole face forward. A separate peak ahead of it can
    // occlude the white crest with an unbroken wall of green water.
    float g = front.y - lip.crest;
    float slope = mix(5.0, 0.82, shoal * shoal);
    slope = mix(slope, lip.width, smoothstep(-0.84, -0.12, age) * (0.24 + 0.76 * power));
    float x = g / (g < 0.0 ? slope : mix(6.0, 3.4, shoal));
    float profile = exp(-x * x);
    if (g > 0.0) profile = mix(profile, exp(-g / 2.1), broken);

    float swell = amp * profile;

    // A shorter cross-swell travels obliquely through the larger waves.
    // The two trains interfere, lifting and lowering sections of each lip.
    // Fade the ripples before the back end of the marching volume.
    float crossSea = gnoise(p * vec2(0.26, 0.42) + vec2(-0.18, 0.91) * t);
    float ripple = 0.5 + 0.5 * sin(dot(p, vec2(0.69, 1.74)) + t * 4.29 + 2.2 * crossSea);
    float lift = (0.035 + 0.047 * crossSea) * ripple * ripple;
    lift *= smoothstep(0.0, 7.0, fromShore) * (1.0 - smoothstep(28.0, 56.0, fromShore));
    return swell + lift * (1.0 - 0.7 * profile);
}

float surfHeight(vec2 p, float t) {
    float amp;
    return surfHeightAmp(p, t, amp);
}

// Run-up starts at the exposed sand. Weak waves lose momentum in the
// shallows and only wet a short stretch of beach.
struct Swash {
    float wave;
    float age;
    float period;
    float turn;
    float line;
    float velocity;
};

// Shallow channels cut across the slope. Both the sand relief and the
// return current use this field, so the same rivulets fill on each wave.
float channelsAt(vec2 p) {
    float bend = gnoise(p * vec2(0.65, 0.72) + 3.6);
    float x = p.x + 0.22 * bend + 0.09 * p.y;
    return gnoise(vec2(x * 2.1, p.y * 0.54)) + 0.45 * gnoise(vec2(x * 5.6, p.y * 1.6));
}

float swashPeak(float n, float x) {
    float size = waveSize(n);
    float channel = gnoise(vec2(x * 0.45, n)) + 0.35 * gnoise(vec2(x * 1.7, n + 2.6));
    return MAX_RUNUP * (0.38 + 0.44 * size) * runupFactor(size)
         * (1.0 + 0.39 * channel);
}

float shoreWobble(float x) {
    return 0.95 * fbm(vec2(x * 0.85, 1.3)) + 0.09 * fbm(vec2(x * 6.5, 0.2));
}

float restingLine(float x) {
    // The centreline sits exactly 0.8 m up the slope from SHORE,
    // matching the swash onset in surf-sound.js.
    return SHORE - 0.8 + (shoreWobble(x) - shoreWobble(0.0));
}

Swash swashAt(float x, float t) {
    float rest = restingLine(x);
    Waves w = wavesAt(vec2(x, rest), t);
    float peak = swashPeak(w.last, x);
    float speed = SURF_SPEED * runupFactor(waveSize(w.last));
    float turn = 2.0 * peak / speed;
    float period = w.since + w.until;
    float up = max(0.0, 1.0 - w.since / turn);
    // The run length sets the drain time. An early arrival can cover
    // the tail, but a late one leaves the sand exposed between waves.
    float duration = min(2.48 + 0.89 * peak, max(0.5, period - turn));
    float down = clamp((w.since - turn) / duration, 0.0, 1.0);
    float lag = 0.68 * gnoise(vec2(x * 1.28, w.last + 0.6));
    float rate = 1.0 + lag * (1.0 - 2.0 * down);
    down += lag * down * (1.0 - down);
    float reach = peak * (1.0 - up * up - smoothstep(0.0, 1.0, down));
    float velocity = -speed * up + 6.0 * peak * rate * down * (1.0 - down) / duration;
    return Swash(w.last, w.since, period, turn, rest - reach, velocity);
}

// One front from the pitching crest all the way to the high-water mark.
// The same position drives the visible foam and the transport simulation.
struct Breaker {
    float wave;
    float along;
    float foam;
    float impact;
    float drop;
};

Breaker breakerAt(vec2 p, float t, Waves waves, Swash wash) {
    vec2 front = nearestFront(waves);
    float n = front.x;
    float along = front.y;
    float age = (breakDistance(n, p.x) + along - (p.y - SHORE)) / SURF_SPEED;
    float spent = 0.0;
    float fade = 1.0;
    if (n == wash.wave) {
        // The shoreward tip and the swash meet at the resting line.
        along = p.y - wash.line;
        spent = smoothstep(0.0, wash.turn + 0.25, wash.age);
        fade = 1.0 - smoothstep(wash.turn * 0.55, wash.turn + 2.1, wash.age);
    }
    float tail = 2.0 * min(waves.since, waves.until) / (waves.since + waves.until);
    fade *= 1.0 - smoothstep(0.68, 1.0, tail);
    if (age < -1.0 || along < -1.1 || fade <= 0.0) return Breaker(n, along, 0.0, 0.0, 0.0);

    Lip lip = lipAt(p.x, n, t, age);
    float size = waveSize(n);
    float power = breakingSection(n, p.x, size, age);
    float impact = smoothstep(0.10, 0.48, age) * (1.0 - smoothstep(0.55, 1.35, age));
    float fromCrest = along - lip.crest;
    float strength = breakStrength(n, p);
    // Carry the clumps down the face with the spilling lip. Once they
    // reach the foot, the roller turns back into the wake.
    float drop = 1.15 * (smoothstep(-0.04, 0.86, age) - 1.0);
    float roll = gnoise(vec2(p.x * 1.65, (along + drop) * 1.7 - t * 1.8));
    float eddy = gnoise(vec2(p.x * 0.72, along * 0.6 + n));
    // Flows converge into streaks in the shallows. Gaps open between
    // them as the same volume of bubbles spreads over more sand.
    float channels = gnoise(vec2(p.x * 2.2, n + along * 0.62));
    along += (0.09 * roll + 0.22 * eddy + 0.24 * channels) * (1.0 - spent);
    float head = smoothstep(-0.14, 0.22, along + 0.21 * roll + 0.21 * eddy + 0.06 * spent);
    float trail = max(0.0, along - 0.42 - 0.34 * eddy);
    float width = mix(1.2 + 1.75 * strength, 0.63, spent) * max(0.25, 1.0 + 0.97 * eddy + 0.71 * channels);
    float wake = exp(-trail / width);
    // Begin with a narrow feather of white on the ridge. Let it run
    // down the face with increasing speed before it becomes a bore.
    float fall = clamp((age + 0.07) / 0.65, 0.0, 1.0);
    float spill = fromCrest + lip.width * (0.08 + 1.86 * fall * fall)
                + (0.055 + 0.26 * fall) * roll;
    float cap = smoothstep(-0.085, 0.09, spill);
    head = mix(cap, head, smoothstep(0.58, 1.28, age));
    float white = smoothstep(-0.26, 0.08, age + 0.06 * strength);
    float density = (1.02 + 0.27 * strength + 0.34 * roll + 0.38 * eddy) * head * wake;
    density *= 1.0 + (0.21 + spent) * (1.14 * channels - 0.29);
    float supply = mix(power, sqrt(power), 1.0 - smoothstep(0.7, 1.9, age));
    // Even a clear section can pick up air as its foot drags on the
    // beach. Keep that froth close to the tip of the advancing sheet.
    float shallows = 1.0 - smoothstep(0.0, 3.0, p.y - SHORE);
    supply += (1.0 - supply) * shallows * breakPower(size) * exp(-trail * 2.4)
            * clamp(0.52 + 0.57 * roll + 0.31 * channels, 0.0, 0.86);
    return Breaker(n, along, density * white * fade * supply, impact * power, drop);
}
`;

// Shading the water and sand, and the spray between (scene only).
export const SHADING = /* glsl */ `
// Set by the quality level (main.js): steps through the spray, and fine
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

// Dense whitewater has a soft, shaded body. Erode it into detached
// clusters with round pinholes and flecks. Distort the larger structures
// only, so the smallest bubbles stay round even in a shearing current.
vec3 foamBody(vec2 p, vec2 poresAt, float t, float density, float dist) {
    if (density < 0.055) return vec3(0.0);
    vec2 q = p * vec2(2.6, 2.9);
    vec2 twist = vec2(gnoise(q * 0.64 + t * 0.21), gnoise(q * 0.72 - t * 0.17 + 4.7));
    q += twist * 0.5;
    float mass = fbm(q);
    float froth = gnoise(q * 3.9 - t * 0.32);
    float d = density + 1.1 * mass + 0.33 * froth;
    float close = 1.0 - smoothstep(8.0, 22.0, dist);
    float bubbles = 0.0;
    if (close > 0.0 && uDetail > 0.5) {
        float pores = gnoise(poresAt * 18.0 + twist * 0.45 + 4.8);
        float fine = gnoise(poresAt * 48.0 + 2.3);
        // Larger air pockets have a translucent centre and a bright
        // curved rim. Keep the disk inside its cell to avoid seams.
        vec2 cell = poresAt * 12.0 + 0.43 * twist;
        vec2 offset = fract(cell) - 0.5 + 0.29 * (hash2(floor(cell)) - 0.5);
        float radius = 0.09 + 0.19 * hash(floor(cell) + 0.71);
        float gap = length(offset) - radius;
        float rim = 1.0 - smoothstep(0.0, 0.075, abs(gap));
        float hole = (0.35 * rim - 0.61 * (1.0 - smoothstep(-0.12, 0.0, gap)))
                   * smoothstep(-0.12, 0.19, -pores);
        bubbles = close * (0.58 * pores + 0.37 * fine + hole);
        d += bubbles - 0.2 * close * smoothstep(0.1, 0.38, -pores);
    }
    float feather = mix(0.24, 0.095, close);
    float cover = smoothstep(0.56 - feather, 0.56 + feather, d) * smoothstep(0.055, 0.34, density);
    float thickness = smoothstep(0.42, 1.22, d);
    float light = 0.48 + 0.55 * thickness + 0.31 * froth + 0.38 * twist.x + 0.54 * bubbles;
    return vec3(cover * mix(0.67, 1.0, thickness), thickness, max(0.25, light));
}

// Measure slopes on the same upper surface that occludes the scene.
// Sample in metres, compensating for the widening grid in the distance.
vec2 beachSlope(vec2 p) {
    float d = max(0.034, p.y * 0.0045);
    vec2 dx = vec2(d, 0.0);
    vec2 dz = dx.yx;
    return vec2(surfaceAt(p - dx).g - surfaceAt(p + dx).g,
                surfaceAt(p - dz).g - surfaceAt(p + dz).g) / (2.0 * d);
}

vec3 seaNormal(vec2 p, float t, float dist, vec2 slope) {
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
    // Wind ripples sit on top of the longer gravity waves. Break up
    // reflections into short facets, suppressing unresolved distant waves.
    vec2 wind = p * vec2(2.4, 6.3) + vec2(t * 0.46, t * 2.5);
    vec2 small = vec2(gnoise(wind + 1.4), gnoise(wind));
    chop += (small + 0.5 * vec2(gnoise(wind * 2.9), gnoise(wind * 2.4 + 3.7)))
        * vec2(0.085, 0.16) * (0.62 + uWind) * exp(-dist * 0.021);
    slope += chop;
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

// A raised clump blocks skylight in the hollow beside it. Two distances
// towards the sun pick up both small tufts and the whole folding lip.
float beachShadow(vec3 p) {
    vec2 sun = uSunDir.xz;
    float h = p.y - SEA_LEVEL;
    float a = surfaceAt(p.xz + sun * 0.105).g - h - uSunDir.y * 0.105;
    float b = surfaceAt(p.xz + sun * 0.38).g - h - uSunDir.y * 0.38;
    return smoothstep(0.002, 0.067, max(a, b * 0.59)) * sunAboveHorizon();
}

// A patch can run aground, then float again. Keep the same holes and
// clumps on both sides of the edge as the last few millimetres drain.
vec3 residualFoam(vec2 p, vec2 drift, float t, float density, float dist) {
    // The grid carries the entire raft. Limit the distortion *within*
    // it to a clump's width, and to a bubble's diameter for the pores.
    vec2 bend = drift * inversesqrt(1.0 + 49.0 * dot(drift, drift));
    float old = density * (0.87 + 1.04 * gnoise((p + bend) * vec2(1.6, 1.1)));
    return foamBody(p + bend, p + 0.14 * bend, t * 0.18, old, dist);
}

vec3 shadeWater(vec3 p, vec3 rd, float dist, vec4 state, vec4 transport, Swash wash, float t, float shadow) {
    float depth = state.b;
    Waves waves = wavesAt(p.xz, t);
    Breaker wave = breakerAt(p.xz, t, waves, wash);
    float height = state.g;
    float amp;
    surfHeightAmp(p.xz, t, amp);
    vec2 slope = beachSlope(p.xz);
    vec3 n = seaNormal(p.xz, t, dist, slope);
    // On a standing wave face, water draining down it leaves fine streaks.
    float rel = min(1.0, height / max(amp, 0.02));           // 0 at its foot, 1 at the crest
    float face = smoothstep(0.05, 0.5, -n.z) * smoothstep(0.12, 0.3, amp);
    float streaks = gnoise(vec2(p.x * 7.0, rel * 3.0 - t * 1.5)) + 0.5 * gnoise(vec2(p.x * 19.0, rel * 6.0 - t * 2.0));
    n = normalize(n + vec3(streaks * 0.12 * face, 0.0, 0.0));
    // Water folds back on itself when the next breaker runs into the
    // retreating sheet. Move the ripples with that sheet and superpose
    // short crossing ripples where the opposing currents collide.
    float sheet = smoothstep(0.002, 0.095, depth);
    float shallow = 1.0 - smoothstep(0.03, 0.48, depth);
    float backwash = transport.b * (1.0 - smoothstep(5.0, 10.0, p.z - SHORE));
    float energy = wave.wave == wash.wave ? 1.0 - smoothstep(wash.turn, wash.turn + 1.6, wash.age) : 1.0;
    float push = energy * exp(-abs(wave.along) * 0.75) * breakPower(waveSize(wave.wave));
    vec2 flow = vec2(p.x * 3.2 - t * 0.24, (p.z - 0.44 * wash.line) * 9.0 - t * 1.1);
    float crosswind = gnoise(flow * 0.26 + 3.4);
    flow += 1.2 * crosswind;
    vec2 ripples = vec2(gnoise(flow), gnoise(flow + 5.0)) +
        0.54 * vec2(gnoise(flow * 2.8 + t), gnoise(flow * 2.3 - t));
    ripples *= vec2(0.049, 0.099) * (0.38 + sheet + crosswind * 0.7) * (0.65 + uWind);
    float rip = gnoise(vec2(p.x * 1.85, p.z * 4.5 + t * 3.3) + 1.4 * crosswind);
    float returning = gnoise(vec2(p.x * 2.8, p.z * 5.3 - t * 7.2) + 1.4 * crosswind);
    ripples += vec2(0.6 * crosswind, rip) * (0.024 + 0.115 * push + 0.14 * transport.a) * sheet;
    ripples += vec2(0.46 * crosswind, returning) * (0.086 * backwash + 0.09 * transport.a) * sheet;
    ripples *= smoothstep(0.001, 0.018, depth);
    // Even the last centimetres of water retain the slope of the roller.
    vec3 ripple = normalize(vec3(slope.x + ripples.x, 1.0, slope.y + ripples.y));
    n = normalize(mix(n, ripple, shallow));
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
    float thin = smoothstep(0.40, 0.96, rel) * face;
    thin *= 0.78 + 0.36 * gnoise(p.xz * vec2(0.3, 0.5) + vec2(t * 0.1, 0.0));
    float backlit = 0.3 + 1.9 * pow(max(dot(rd, uSunDir), 0.0), 4.0);
    // Near sunset, light travelling almost horizontally still penetrates
    // the lip even when the sun barely illuminates a flat patch of water.
    vec3 through = uSunCol * (0.18 + 0.86 * max(0.0, uSunDir.y));
    vec3 glow = vec3(0.058, 0.36, 0.285) * (amb * 1.45 + through * backlit);
    body *= 1.0 - 0.35 * (1.0 - rel) * face;
    body = mix(body, glow, clamp(thin, 0.0, 1.0) * 0.85);
    // Light can pass through the last handspan of a clear lip, even
    // at sunset. Foam and the shadow of taller sections cut it off.
    float transmission = smoothstep(0.67, 1.0, rel) * (1.0 - smoothstep(0.04, 0.55, state.r));
    body += vec3(0.052, 0.24, 0.21) * through * backlit * thin * transmission * (1.0 - shadow);

    // Entrained air clouds the water below the white caps. The soft halo
    // survives in holes in the cap and is carried away with the wake.
    float bubbles = smoothstep(0.0, 0.052, depth) * smoothstep(0.06, 0.88, state.r);
    vec3 milky = foamColor() * vec3(0.36, 0.55, 0.57);
    body = mix(body, milky, bubbles * (0.46 + 0.22 * push));
    vec3 col = mix(body, sky(r, false), min(fresnel(cosView), 0.8) * (1.0 - 0.54 * bubbles));
    if (uStars > 0.0 && abs(rd.x - POINT_X) < 0.12) {
        // Long, broken trail of the lantern on the far water.
        vec2 delta = (r.xy - vec2(POINT_X, 0.018)) * vec2(97.0, 42.0);
        col += vec3(0.44, 0.21, 0.06) * beacon() * exp(-dot(delta, delta)) * smoothstep(20.0, 65.0, dist);
    }
    // The trough is shadowed just ahead of each incoming wave.
    float toCrest = waves.until * SURF_SPEED;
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
    col += uSunCol * specular * 0.071 * (1.0 - 0.93 * shadow) * (1.0 - 0.8 * bubbles) * sunAboveHorizon() * (1.0 - smoothstep(0.62, 1.0, uCloud));

    // The head rolls forward with the breaker. The wake stretches along
    // its path, slows with the film, then sticks where the sand emerges.
    float fresh = min(wave.foam + transport.a, 1.26 * state.r);
    float wake = max(0.0, wave.along);
    vec2 bore = vec2(p.x, wave.along + wave.drop + 0.68 * height + hash(vec2(wave.wave, 3.5)) * 40.0);
    bore += vec2(0.26, -0.19) * gnoise(vec2(p.x * 1.4, wave.along - t * 0.7))
          * smoothstep(0.0, 1.8, wake);
    vec3 foam = foamBody(bore, bore, t, fresh, dist);
    if (state.r > 0.055 && foam.x < 0.99) {
        vec3 patches = residualFoam(p.xz, transport.rg, t, state.r, dist);
        float alpha = patches.x * (1.0 - foam.x);
        foam.yz = (foam.yz * foam.x + patches.yz * alpha) / max(foam.x + alpha, 0.001);
        foam.x += alpha;
    }

    col *= 1.0 - 0.22 * shadow;
    col *= 1.0 - 0.32 * wave.impact * exp(-abs(wave.along - 0.15) * 3.0);
    // The broken whitewater has its own diffuse response. The irregular
    // ridges catch the sun, with cooler, darker light between them.
    vec3 frothNormal = normalize(vec3(slope.x, 1.0, slope.y));
    float up = max(0.0, uSunDir.y);
    float direct = max(0.0, dot(frothNormal, uSunDir)) - up;
    float shelter = 0.48 * shadow + 0.46 * (1.0 - frothNormal.y)
                  + 0.16 * smoothstep(0.0, 0.32, -frothNormal.z);
    float rim = pow(1.0 - max(0.0, dot(-rd, frothNormal)), 3.0);
    vec3 white = foamColor() * foam.z;
    white *= 1.0 + 0.86 * direct * daylight() + 0.15 * rim;
    white *= mix(vec3(1.0), vec3(0.29, 0.43, 0.55), min(1.0, shelter));
    white *= mix(0.71, 1.03, foam.y);
    col = mix(col, white, foam.x * exp(-dist * 0.004));
    // Bioluminescence is triggered by agitation. Only the turning lip and
    // the rush of the new wave light up, in scattered patches of plankton.
    if (uStars > 0.28 && dist < 38.0) {
        float bloom = smoothstep(0.28, 1.0, uStars) * (1.0 - smoothstep(26.0, 38.0, dist));
        float plankton = smoothstep(-0.24, 0.36, fbm(p.xz * 0.54 + t * 0.042));
        float churn = fresh + 0.28 * push * foam.x;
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
    return restingLine(x) - swashPeak(n, x);
}

// Swash marks: each recent wave leaves a thin wavy line of fine sand and
// froth where it stopped; a later wave that runs further up wipes it out,
// and older ones fade. 0..1.
float swashMarks(vec2 p, Swash wash) {
    float n = wash.wave;
    float highest = wash.age < wash.turn ? wash.line : reachOf(n, p.x);
    float wiggle = 0.04 * gnoise(vec2(p.x * 3.0, 1.0));
    float marks = 0.0;
    for (int k = 0; k <= 3; k++) {
        float m = n - float(k);
        if (k == 0 && wash.age < wash.turn) continue;        // still running up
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

vec3 shadeSand(vec3 p, vec3 rd, float dist, Swash wash, vec4 state) {
    vec3 amb = ambientLight();

    // Wet to dry: glassy where the water has only just drained, dark and
    // damp up to the high-water mark of the last big wave, then pale dry sand.
    float wetLine = restingLine(p.x) - MAX_RUNUP * 1.05;
    float damp = max(smoothstep(wetLine - 1.5, wetLine + 0.4, p.z), uRain * 0.75);
    float channels = channelsAt(p.xz);
    float gloss = 1.0 - smoothstep(-0.15, 1.16, wash.line - p.z - 0.65 * channels);
    float glassy = max(0.67 * gloss, state.a);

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
    vec3 flatter = normalize(mix(n, vec3(0.0, 1.0, SLOPE), mix(0.59, 0.94, glassy)));
    vec2 drained = vec2(channels, gnoise(p.xz * vec2(3.7, 4.4))) * vec2(0.019, 0.028);
    flatter = normalize(flatter + vec3(drained.x, 0.0, drained.y));
    // A few millimetres of standing water reflect the sky at a flatter
    // angle than the grains around them. The glint shrinks as they drain.
    float pool = smoothstep(0.0012, 0.009, state.b);
    flatter = normalize(mix(flatter, vec3(0.0, 1.0, 0.0), 0.83 * pool));
    float fres = fresnel(dot(-rd, flatter));
    // (wet sand stays warm tan, darker; it doesn't turn grey)
    vec3 wetSand = albedo * vec3(0.62, 0.55, 0.46) * (amb + uSunCol * max(dot(flatter, uSunDir), 0.0))
        + sky(reflect(rd, flatter), false) * fres * (mix(0.81, 1.32, glassy) + 0.37 * pool);
    vec3 halfway = normalize(uSunDir - rd);
    wetSand += uSunCol * pow(max(dot(flatter, halfway), 0.0), 325.0)
        * 0.48 * glassy * sunAboveHorizon() * (1.0 - smoothstep(0.62, 1.0, uCloud));
    vec3 col = mix(dry, wetSand, max(damp, glassy));

    // Swash marks: fine pale sand and a little froth where recent waves stopped.
    float marks = swashMarks(p.xz, wash) * smoothstep(0.1, 0.6, fbm(p.xz * 3.0) + 0.3);
    col = mix(col, mix(dry * 1.1, foamColor() * 0.8, 0.35), marks * 0.75);

    return col;
}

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

