/*
 * Gulls: a few birds circling out over the surf, as three.js models.
 *
 * Each gull has a smooth body and head, and wings with a grey top, a white
 * underside and black tips. Its feathers are a physically based material
 * lit by the scene's sun and sky (lights set up in scene.js) and fade into
 * the scene's fog. The wings flap by morph targets: three modelled poses
 * (gliding, upstroke, downstroke) blended over time. They glide most of the
 * time with bursts of flapping, bank into their turns, stay away at night
 * and mostly in rain.
 */
import * as THREE from 'three';
import { toScene } from './glsl/common.js';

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

// Pose both wing joints in radians. The inner arm rotates at the shoulder
// and the outer arm adds its own angle at the elbow.
function wingPose(inner, outer) {
    const positions = [];
    const armX = Math.cos(inner);
    const armY = Math.sin(inner);
    const tipX = Math.cos(inner + outer);
    const tipY = Math.sin(inner + outer);

    return {
        positions,
        append(side, face, span, front, back) {
            const arm = Math.min(span, ELBOW) - SHOULDER;
            const tip = Math.max(span - ELBOW, 0);
            const x = side * (SHOULDER + arm * armX + tip * tipX);
            const y = arm * armY + tip * tipY + face * 0.004;
            positions.push(x, y, front, x, y, back);
        }
    };
}

function wingGeometry() {
    // All three poses must have the same vertex order for morphing.
    const glide = wingPose(0.14, -0.22);
    const upstroke = wingPose(0.75, 0.25);
    const downstroke = wingPose(-0.45, -0.2);
    const poses = [glide, upstroke, downstroke];
    const colors = [];
    const index = [];

    function addSkin(side, face) {
        const base = face > 0 ? 0.42 : 0.86;
        for (let i = 0; i <= SEGMENTS; i++) {
            const s = i / SEGMENTS;
            const span = SHOULDER + s * (SPAN - SHOULDER);
            const { front, back } = wingShape(s);
            const a = glide.positions.length / 3;
            for (const pose of poses) pose.append(side, face, span, front, back);

            // Grey above, white below and black at the tips.
            const shade = base + (0.05 - base) * THREE.MathUtils.smoothstep(s, 0.72, 0.86);
            colors.push(shade, shade, shade * 1.02, shade, shade, shade * 1.02);
            if (i === SEGMENTS) return;
            // Wind each pair of triangles outwards, reversing for the
            // underside and the mirrored wing.
            const b = a + 1, c = a + 2, d = a + 3;
            if (face * side > 0) index.push(a, b, c, b, d, c);
            else index.push(a, c, b, b, c, d);
        }
    }

    for (const side of [1, -1]) {
        addSkin(side, 1);
        addSkin(side, -1);
    }

    const [geometry, up, down] = poses.map(({ positions }) => {
        const pose = new THREE.BufferGeometry();
        pose.setIndex(index);
        pose.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        pose.computeVertexNormals();
        return pose;
    });
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.morphAttributes.position = [up.attributes.position, down.attributes.position];
    geometry.morphAttributes.normal = [up.attributes.normal, down.attributes.normal];
    return geometry;
}

function bodyGeometry() {
    // A slim, smooth body: a sphere stretched front to back, white beneath.
    const geometry = new THREE.SphereGeometry(1, 16, 10);
    geometry.scale(0.055, 0.05, 0.22);
    const head = new THREE.SphereGeometry(0.045, 12, 8);
    head.translate(0, 0.02, 0.21);
    return [geometry, head].map(g => {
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
    const [body, head] = bodyGeometry();

    const gulls = [];
    const group = new THREE.Group();
    for (let i = 0; i < COUNT; i++) {
        const gull = new THREE.Group();
        const wingMesh = new THREE.Mesh(wings, material);
        gull.add(wingMesh, new THREE.Mesh(body, material), new THREE.Mesh(head, material));
        gull.traverse(o => { o.frustumCulled = false; });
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
            visibilityThreshold: Math.random()
        });
    }

    const forward = new THREE.Vector3();
    const up = new THREE.Vector3();
    const right = new THREE.Vector3();
    const basis = new THREE.Matrix4();

    // Point along the tangent to the flight path and bank into the turn.
    function orient(gull, sin, cos) {
        const direction = Math.sign(gull.turn);
        toScene(-sin * direction, 0, cos * direction, forward);
        const bank = 0.35 * direction;
        up.set(0, 1, 0);
        right.crossVectors(up, forward).normalize();
        up.multiplyScalar(Math.cos(bank)).addScaledVector(right, Math.sin(bank)).normalize();
        right.crossVectors(up, forward).normalize();
        basis.makeBasis(right, up, forward);
        gull.object.quaternion.setFromRotationMatrix(basis);
    }

    // present ranges from 0 (no gulls) to 1 (the entire flock).
    function update(t, present) {
        for (const gull of gulls) {
            gull.object.visible = gull.visibilityThreshold < present;
            if (!gull.object.visible) continue;

            const angle = gull.phase + gull.turn * t;
            const cos = Math.cos(angle);
            const sin = Math.sin(angle);
            const x = gull.centre[0] + cos * gull.radius;
            const z = gull.centre[1] + sin * gull.radius;
            const y = gull.height + 0.8 * Math.sin(t * 0.31 + gull.phase);
            toScene(x, y, z, gull.object.position);
            orient(gull, sin, cos);

            // Glide between short bursts of flapping.
            const strength = THREE.MathUtils.smoothstep(Math.sin(t * 0.23 + gull.flap), 0.55, 0.85);
            const beat = Math.sin(t * 17 + gull.flap * 5);
            gull.wings.morphTargetInfluences[0] = strength * Math.max(0, beat);
            gull.wings.morphTargetInfluences[1] = strength * Math.max(0, -beat);
        }
    }

    return { object: group, update };
}
