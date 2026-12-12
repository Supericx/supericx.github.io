---
# A Jekyll page, so default.html can list it for preloading.
---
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
