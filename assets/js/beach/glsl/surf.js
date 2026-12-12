---
# A Jekyll page, so default.html can list it for preloading.
---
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
