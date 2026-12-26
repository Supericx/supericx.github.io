// The surface simulation writes height and foam into a two-texture grid.
// Draw the beach first so its depth can occlude birds, spray and rain.
import * as THREE from 'three';
import { createGulls } from './gulls.js';
import { toScene } from './glsl/common.js';
import { MAX_SPRAY, MAX_RAIN } from './quality.js';
import { doubleBuffer, hdrTarget, screenPass, VERTEX } from './screen.js';
import { SCENE } from './glsl/scene.js';
import { UPDATE } from './glsl/foam.js';
import { RAIN_VERTEX, RAIN_FRAGMENT, SPRAY_VERTEX, SPRAY_FRAGMENT } from './glsl/particles.js';
import { sunDirection } from '../light.js';
import { lerp3, luma, smoothstep } from '../math.js';

function createFoam(renderer, shared) {
    const grid = doubleBuffer({ count: 2 });
    const size = new THREE.Vector2();
    const pass = screenPass(renderer, new THREE.RawShaderMaterial({
        glslVersion: '300 es',
        vertexShader: '\nin vec3 position;' + VERTEX,
        fragmentShader: UPDATE,
        uniforms: {
            uTime: shared.uTime,
            uWind: shared.uWind,
            uGrid: { value: size },
            uPrev: { value: null },
            uPrevFlow: { value: null },
            uHistory: { value: 0 },
            uDt: { value: 0 }
        },
        depthTest: false,
        depthWrite: false
    }));
    let lastTime = null;

    function setGrid(dimensions) {
        size.fromArray(dimensions);
        grid.setSize(size.x, size.y);
        lastTime = null;
    }

    function update(dt) {
        const { uniforms } = pass;
        const time = shared.uTime.value;
        // Never carry foam across a pause, a new grid or an hourly clock wrap.
        const continuous = dt > 0 && lastTime !== null && Math.abs(time - lastTime) < 0.2;
        uniforms.uHistory.value = continuous ? 1 : 0;
        uniforms.uDt.value = dt;
        uniforms.uPrev.value = grid.read.textures[0];
        uniforms.uPrevFlow.value = grid.read.textures[1];
        pass.render(grid.write);
        grid.swap();
        shared.uFoamMap.value = grid.read.textures[0];
        shared.uFlowMap.value = grid.read.textures[1];
        lastTime = time;
    }

    return { scene: pass.scene, setGrid, update };
}

// The shaders derive positions from a seed. Rain uses the same seed at
// both ends of each line, with a tail flag at the second vertex.
function particleGeometry(count, streaks) {
    const vertices = streaks ? count * 2 : count;
    const seeds = new Float32Array(vertices * 4);
    const stride = streaks ? 8 : 4;
    for (let start = 0; start < seeds.length; start += stride) {
        for (let i = start; i < start + 4; i++) {
            seeds[i] = Math.random();
            if (streaks) seeds[i + 4] = seeds[i];
        }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('seed', new THREE.BufferAttribute(seeds, 4));
    if (streaks) {
        const tail = new Float32Array(vertices);
        for (let i = 1; i < vertices; i += 2) tail[i] = 1;
        geometry.setAttribute('tail', new THREE.BufferAttribute(tail, 1));
    }
    return geometry;
}

function createParticles(uniforms) {
    const material = {
        uniforms,
        transparent: true,
        depthTest: true,
        depthWrite: false,
        toneMapped: false,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor
    };
    const spray = new THREE.Points(particleGeometry(MAX_SPRAY, false), new THREE.ShaderMaterial({
        ...material, vertexShader: SPRAY_VERTEX, fragmentShader: SPRAY_FRAGMENT,
        // Spray adds light to the sea without changing the sea's alpha.
        blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor
    }));
    const rain = new THREE.LineSegments(particleGeometry(MAX_RAIN, true), new THREE.ShaderMaterial({
        ...material, vertexShader: RAIN_VERTEX, fragmentShader: RAIN_FRAGMENT
    }));
    // There is no position attribute for three.js to count or bound.
    // setQuality supplies the vertex counts and the GPU clips particles.
    spray.frustumCulled = false;
    rain.frustumCulled = false;
    return { spray, rain };
}

// The ray-traced sea, spray and three.js meshes share one lighting model.
function createLighting(world, uniforms) {
    // Compensate for the division by pi in three.js's diffuse lighting.
    const sun = new THREE.DirectionalLight(0xffffff, Math.PI);
    const skyLight = new THREE.HemisphereLight(0xffffff, 0xffffff, Math.PI);
    world.add(sun, sun.target, skyLight);
    world.fog = new THREE.FogExp2(0xffffff, 0);

    return function updateLighting({ light, weatherNow }) {
        const sunDir = sunDirection(light);
        const elevation = Math.max(sunDir[1], 0);
        uniforms.uSunDir.value.fromArray(sunDir);
        uniforms.uSunCol.value.fromArray(light.sun);
        uniforms.uZenith.value.fromArray(light.zenith);
        uniforms.uHorizon.value.fromArray(light.horizon);
        uniforms.uStars.value = light.stars;
        uniforms.uCloud.value = weatherNow.cloud;
        uniforms.uRain.value = weatherNow.rain;
        uniforms.uFog.value = weatherNow.fog;
        uniforms.uWind.value = weatherNow.wind;

        // Match ambientLight and fogColor in glsl/sky.js and foamColor
        // in glsl/water.js. The particles need these only when light changes.
        const ambient = lerp3(light.horizon, light.zenith, 0.4).map(c => c * 0.5);
        const onFoam = ambient.map((c, i) => c * 1.6 + light.sun[i] * (0.25 + 0.5 * elevation));
        const grey = luma(onFoam);
        const foamColor = lerp3([grey, grey, grey], onFoam, 0.35).map(c => c * 1.4);
        uniforms.uLight.value.fromArray(foamColor).multiplyScalar(0.85);
        uniforms.uAmbient.value.fromArray(ambient);
        const haze = luma(light.horizon);
        const fogColor = lerp3(light.horizon, [haze, haze, haze], 0.5);
        uniforms.uFogColor.value.fromArray(fogColor).multiplyScalar(0.95);

        // The gulls receive both direct sunlight and light reflected by the sea.
        sun.color.fromArray(light.sun);
        sun.intensity = Math.PI * smoothstep(-0.03, 0.04, sunDir[1]);
        toScene(sunDir[0], sunDir[1], sunDir[2], sun.position).multiplyScalar(100);
        skyLight.color.fromArray(ambient).multiplyScalar(1.3);
        const bounce = ambient.map((c, i) => c * 0.7 + light.sun[i] * 0.12 * elevation);
        skyLight.groundColor.fromArray(bounce);
        world.fog.color.setFromVector3(uniforms.uFogColor.value);
        // Match three.js's exp(-(density * d)^2) fog to the shader's
        // exp(-k * d) at about 40 m, where the gulls fly.
        const k = weatherNow.fog * 0.03 + weatherNow.rain * 0.006 + 0.0006;
        world.fog.density = Math.sqrt(k / 40);
    };
}

export function createScene(renderer, frame, mask) {
    const uniforms = {
        ...frame,
        uSunCol: { value: new THREE.Vector3() },
        uZenith: { value: new THREE.Vector3() },
        uHorizon: { value: new THREE.Vector3() },
        uLight: { value: new THREE.Vector3() },
        uAmbient: { value: new THREE.Vector3() },
        uFogColor: { value: new THREE.Vector3() },
        uStars: { value: 0 },
        uCloud: { value: 0 },
        uRain: { value: 0 },
        uFog: { value: 0 },
        uWind: { value: 0 },
        uFoamMap: { value: null }, uFlowMap: { value: null },
        uSurfSteps: { value: 0 }, uSpraySteps: { value: 0 }, uDetail: { value: 0 },
        uAmount: { value: 1 }
    };
    const foam = createFoam(renderer, uniforms);
    const world = new THREE.Scene();
    const surface = new THREE.Mesh(mask, new THREE.ShaderMaterial({
        vertexShader: VERTEX, fragmentShader: SCENE, uniforms,
        depthFunc: THREE.AlwaysDepth, depthWrite: true, toneMapped: false
    }));
    surface.frustumCulled = false;
    surface.renderOrder = -1;
    const gulls = createGulls();
    const { spray, rain } = createParticles(uniforms);
    world.add(surface, gulls.object, spray);
    const weather = new THREE.Scene();
    weather.add(rain);

    const updateLighting = createLighting(world, uniforms);
    let presence = 0;

    function setLighting(current) {
        updateLighting(current);
        const { sceneNow, weatherNow } = current;
        // Fewer gulls at night and in rain or fog.
        presence = smoothstep(0.2, 0.8, luma(sceneNow.sun)) * (1 - 0.7 * weatherNow.rain) * (1 - 0.5 * weatherNow.fog);
    }

    function setQuality(level) {
        foam.setGrid(level.foam);
        uniforms.uSurfSteps.value = level.surfSteps;
        uniforms.uSpraySteps.value = level.spraySteps;
        uniforms.uDetail.value = level.detail;
        spray.geometry.setDrawRange(0, level.spray);
        rain.geometry.setDrawRange(0, level.rain * 2);
    }

    // The scene owns the depth texture. Rain reuses it without clearing it.
    const depthTexture = new THREE.DepthTexture(1, 1, THREE.FloatType);
    const target = hdrTarget({ depthTexture });
    const overlay = hdrTarget({ depthTexture });

    function resize(width, height) {
        target.setSize(width, height);
        overlay.setSize(width, height);
    }

    function render(camera, dt) {
        foam.update(dt);
        gulls.update(uniforms.uTime.value, presence);
        renderer.setRenderTarget(target);
        // Near depth rejects geometry behind the opaque sheet.
        renderer.state.buffers.depth.setClear(0);
        renderer.clear(false, true, false);
        renderer.render(world, camera);

        if (uniforms.uRain.value <= 0.001) return null;
        renderer.setRenderTarget(overlay);
        renderer.setClearColor(0x000000, 0);
        renderer.clear(true, false, false);
        renderer.render(weather, camera);
        return overlay;
    }

    return { scenes: [world, weather, foam.scene], target, setLighting, setQuality, resize, render };
}
