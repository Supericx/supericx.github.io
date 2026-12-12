---
# Jekyll stamps the build into the imports below, so a browser never
# mixes modules from two versions of the site.
---
/*
 * Gulls: a few birds circling out over the surf, as three.js models.
 *
 * Each gull has a smooth body and head, and wings with a grey top, a white
 * underside and black tips. Its feathers are a physically based material
 * lit by the scene's sun and sky (lights set up in main.js) and fade into
 * the scene's fog. The wings flap by morph targets: three modelled poses
 * (gliding, upstroke, downstroke) blended over time. They glide most of the
 * time with bursts of flapping, bank into their turns, stay away at night
 * and mostly in rain.
 */
import * as THREE from 'three';
import { toScene } from './util.js?v={{ site.time | date: "%s" }}';

const COUNT = 6;
const SHOULDER = 0.07;                   // metres from the body's centre line
const ELBOW = 0.33;
const SPAN = 0.64;                       // half the wingspan
const SEGMENTS = 14;                     // along the span

// The wing's outline: chord (front to back) and sweep at a point along the
// span, 0 at the shoulder to 1 at the tip.
function wingShape(s) {
    const chord = 0.24 * (1 - 0.15 * s) * Math.sqrt(Math.max(0, 1 - Math.pow(s, 3)));
    const front = 0.1 - 0.08 * s * s;      // the leading edge sweeps back towards the tip
    return { front, back: front - Math.max(chord, 0.012) };
}

// A wing pose: the inner wing raised by `inner` (radians) at the shoulder,
// the outer wing by a further `outer` at the elbow.
function bend(x, inner, outer) {
    const side = Math.sign(x) || 1;
    const d = Math.abs(x);
    if (d <= SHOULDER) return [x, 0];
    const a = Math.min(d, ELBOW) - SHOULDER;
    let px = SHOULDER + a * Math.cos(inner);
    let py = a * Math.sin(inner);
    if (d > ELBOW) {
        const b = d - ELBOW;
        px += b * Math.cos(inner + outer);
        py += b * Math.sin(inner + outer);
    }
    return [px * side, py];
}

// Both wings as one geometry: a top and an underside surface, posed.
function wingPositions(inner, outer) {
    const out = [];
    [1, -1].forEach((side) => {
        [1, -1].forEach((face) => {                // top, underside
            for (let i = 0; i <= SEGMENTS; i++) {
                const s = i / SEGMENTS;
                const x = side * (SHOULDER + s * (SPAN - SHOULDER));
                const shape = wingShape(s);
                const p = bend(x, inner, outer);
                const lift = face * 0.004;                 // the two skins, just apart
                out.push(p[0], p[1] + lift, shape.front, p[0], p[1] + lift, shape.back);
            }
        });
    });
    return out;
}

function wingGeometry() {
    const geometry = new THREE.BufferGeometry();
    const colors = [];
    const index = [];
    const rows = SEGMENTS + 1;
    let block = 0;
    [1, -1].forEach((side) => {
        [1, -1].forEach((face) => {
            for (let i = 0; i <= SEGMENTS; i++) {
                const s = i / SEGMENTS;
                // Grey on top, white beneath, black at the tips.
                const tip = THREE.MathUtils.smoothstep(s, 0.72, 0.86);
                const base = face > 0 ? 0.42 : 0.86;
                const c = base + (0.05 - base) * tip;
                colors.push(c, c, c * 1.02, c, c, c * 1.02);
            }
            for (let j = 0; j < SEGMENTS; j++) {
                const a = block + j * 2;
                const b = a + 1;
                const c2 = a + 2;
                const d = a + 3;
                // Wind each skin so its front faces out of the wing.
                if (face * side > 0) index.push(a, b, c2, b, d, c2);
                else index.push(a, c2, b, b, c2, d);
            }
            block += rows * 2;
        });
    });
    geometry.setIndex(index);
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(wingPositions(0.14, -0.22), 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.computeVertexNormals();

    // Morph targets: the upstroke and the downstroke.
    function pose(inner, outer) {
        const g = new THREE.BufferGeometry();
        g.setIndex(index);
        g.setAttribute('position', new THREE.Float32BufferAttribute(wingPositions(inner, outer), 3));
        g.computeVertexNormals();
        return g;
    }
    const upstroke = pose(0.75, 0.25);
    const downstroke = pose(-0.45, -0.2);
    geometry.morphAttributes.position = [upstroke.attributes.position, downstroke.attributes.position];
    geometry.morphAttributes.normal = [upstroke.attributes.normal, downstroke.attributes.normal];
    return geometry;
}

function bodyGeometry() {
    // A slim, smooth body: a sphere stretched front to back, white beneath.
    const geometry = new THREE.SphereGeometry(1, 16, 10);
    geometry.scale(0.055, 0.05, 0.22);
    const head = new THREE.SphereGeometry(0.045, 12, 8);
    head.translate(0, 0.02, 0.21);
    return [geometry, head].map((g) => {
        const colors = [];
        const position = g.attributes.position;
        for (let i = 0; i < position.count; i++) {
            const c = position.getY(i) > 0.02 ? 0.7 : 0.88;
            colors.push(c, c, c * 1.02);
        }
        g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
        return g;
    });
}

export function createGulls() {
    const material = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.85,
        metalness: 0,
        side: THREE.DoubleSide           // each skin lights from whichever side you see
    });
    const wings = wingGeometry();
    const body = bodyGeometry();

    const gulls = [];
    const group = new THREE.Group();
    for (let i = 0; i < COUNT; i++) {
        const gull = new THREE.Group();
        const wingMesh = new THREE.Mesh(wings, material);
        gull.add(wingMesh, new THREE.Mesh(body[0], material), new THREE.Mesh(body[1], material));
        gull.traverse((o) => { o.frustumCulled = false; });
        group.add(gull);
        const radius = 6 + 10 * Math.random();
        gull.scale.setScalar(0.9 + 0.25 * Math.random());
        gulls.push({
            object: gull,
            wings: wingMesh,
            centre: [-22 + 44 * Math.random(), 16 + 26 * Math.random()],   // x, z out to sea
            radius,
            height: 4 + 8 * Math.random(),
            turn: (5 + 3 * Math.random()) / radius * (Math.random() < 0.5 ? -1 : 1),
            phase: Math.random() * 6.283,
            flap: Math.random() * 6.283,
            out: Math.random()           // compared with how many are about
        });
    }

    const forward = new THREE.Vector3();
    const up = new THREE.Vector3();
    const right = new THREE.Vector3();
    const basis = new THREE.Matrix4();
    const where = new THREE.Vector3();

    return {
        object: group,
        // t: seconds; present: 0..1, how many gulls are about.
        update: function (t, present) {
            gulls.forEach((g) => {
                g.object.visible = g.out < present;
                if (!g.object.visible) return;
                // Flying in a circle, bobbing gently.
                const angle = g.phase + g.turn * t;
                const x = g.centre[0] + Math.cos(angle) * g.radius;
                const z = g.centre[1] + Math.sin(angle) * g.radius;
                const y = g.height + 0.8 * Math.sin(t * 0.31 + g.phase);
                g.object.position.copy(toScene(x, y, z, where));
                // Heading along the circle, banked into the turn.
                const dir = Math.sign(g.turn);
                toScene(-Math.sin(angle) * dir, 0, Math.cos(angle) * dir, forward);
                const bank = 0.35 * dir;
                up.set(0, 1, 0);
                right.crossVectors(up, forward).normalize();
                up.multiplyScalar(Math.cos(bank)).addScaledVector(right, Math.sin(bank)).normalize();
                right.crossVectors(up, forward).normalize();
                basis.makeBasis(right, up, forward);
                g.object.quaternion.setFromRotationMatrix(basis);
                // Gliding, with bursts of flapping now and then.
                const flapping = THREE.MathUtils.smoothstep(Math.sin(t * 0.23 + g.flap), 0.55, 0.85);
                const beat = Math.sin(t * 17 + g.flap * 5);
                g.wings.morphTargetInfluences[0] = flapping * Math.max(0, beat);
                g.wings.morphTargetInfluences[1] = flapping * Math.max(0, -beat);
            });
        }
    };
}
