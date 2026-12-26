import * as THREE from 'three';
import { session } from '../../storage.js';
import { halton, smoothstep } from '../math.js';
import { CAM_HEIGHT } from './glsl/common.js';

// Eye height over the sand, facing out to sea along the negative z axis.
const PITCH = 0.03;
const FOCAL = 1.5; // focal length in screen heights
const LOOK_YAW = 0.03;
const LOOK_PITCH = 0.015;
const SCROLL_PITCH = 0.035;

// Sub-pixel offsets for temporal anti-aliasing, using a Halton (2, 3) sequence.
const JITTER = Array.from({ length: 8 }, (_, i) => [halton(i + 1, 2) - 0.5, halton(i + 1, 3) - 0.5]);

function scrollPitch() {
    if (document.documentElement.classList.contains('zen')) return 0;
    const scrollable = document.documentElement.scrollHeight - innerHeight;
    return scrollable > 0 ? (scrollY / scrollable) * SCROLL_PITCH : 0;
}

export function createBeachCamera({ uRes, uSunDir }, paused) {
    const camera = new THREE.PerspectiveCamera(2 * Math.atan(0.5 / FOCAL) * 180 / Math.PI, 1, 0.1, 70000);
    camera.position.set(0, CAM_HEIGHT, 0);
    camera.rotation.order = 'YXZ';
    const look = { x: 0, y: 0, targetX: 0, targetY: 0 };
    const viewProjection = new THREE.Matrix4();
    let frame = 0;

    // Carry the camera's angle across a page reload.
    const saved = session.getJSON('beach-look');
    if (!paused() && Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) {
        look.x = saved.x;
        look.y = saved.y;
    }
    addEventListener('pagehide', () => {
        if (!paused()) session.set('beach-look', JSON.stringify({ x: look.x, y: look.y }));
    });
    addEventListener('pointermove', event => {
        if (paused()) return;
        look.targetX = (event.clientX / innerWidth - 0.5) * LOOK_YAW;
        look.targetY = (0.5 - event.clientY / innerHeight) * LOOK_PITCH;
    });

    function update(animate) {
        if (animate) {
            look.x += (look.targetX - look.x) * 0.06;
            look.y += (look.targetY - scrollPitch() - look.y) * 0.06;
        }

        // A portrait screen sees only a narrow slice of the sea, so it turns
        // towards the sun or moon until its reflection sits in the outer third.
        const portrait = 1 - smoothstep(0.75, 1.0, camera.aspect);
        let yaw = 0;
        if (portrait > 0) {
            const toSun = uSunDir.value;
            const azimuth = Math.atan2(toSun.x, toSun.z);
            const outerThird = Math.atan(0.6 * camera.aspect * 0.5 / FOCAL);
            yaw = portrait * Math.sign(azimuth) * Math.max(Math.abs(azimuth) - outerThird, 0);
        }
        camera.rotation.set(-(PITCH + look.y), -(look.x + yaw), 0);
        const width = uRes.value.x;
        const height = uRes.value.y;
        if (animate) {
            const j = JITTER[frame++ % JITTER.length];
            camera.setViewOffset(width, height, j[0], j[1], width, height);
        } else {
            camera.clearViewOffset();
        }
        // Both view-offset methods update the projection in place.
        camera.updateMatrixWorld();
        viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    }

    // three.js updates the existing matrices, so the shader can use them directly.
    const matrices = {
        uProjectionInverse: { value: camera.projectionMatrixInverse },
        uCameraWorld: { value: camera.matrixWorld },
        uViewProjection: { value: viewProjection }
    };
    return { camera, matrices, update };
}
