// Water refracts the sand below it. Both surfaces use the same foam
// colour and clumps where a wave meets the sand.
export const WATER = /* glsl */ `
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
`;
