// Only the glass bends the image. Links, outlines and text stay in the DOM.
// Refract a crop of the finished frame rather than filtering the whole beach.
(function () {
    'use strict';

    const scene = document.querySelector('canvas.scene');
    const header = document.querySelector('.header');
    const opaque = matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)');
    const still = matchMedia('(prefers-reduced-motion: reduce)');
    if (!scene || !header || !window.SVGFEDisplacementMapElement) return;

    // Trace a ray through a rounded shoulder into glass (index 1.46).
    // Red and green store the horizontal and vertical offsets in CSS pixels.
    // This map only changes when the control changes size.
    const range = 104;
    function displacement(width, height) {
        const map = document.createElement('canvas');
        map.width = width;
        map.height = height;
        const ctx = map.getContext('2d');
        const image = ctx.createImageData(width, height);
        const radius = height / 2;
        const bevel = Math.min(12, radius);
        for (let y = 0; y < height; y++) {
            const dy = y + .5 - radius;
            for (let x = 0; x < width; x++) {
                const dx = x + .5 - Math.max(radius, Math.min(width - radius, x + .5));
                const length = Math.hypot(dx, dy);
                const depth = Math.max(0, radius - length);
                const sine = Math.pow(Math.max(0, 1 - depth / bevel), 1.5);
                const bend = Math.asin(sine) - Math.asin(sine / 1.46);
                const offset = (46 + 6 * Math.sqrt(1 - sine * sine)) * Math.tan(bend);
                const scale = 255 * offset / (range * (length || 1));
                const i = 4 * (y * width + x);
                image.data[i] = 127.5 - dx * scale;
                image.data[i + 1] = 127.5 - dy * scale;
                image.data[i + 3] = 255;
            }
        }
        ctx.putImageData(image, 0, 0);
        return map.toDataURL();
    }

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', 0);
    svg.setAttribute('height', 0);
    svg.setAttribute('aria-hidden', 'true');
    svg.style.position = 'absolute';
    header.append(svg);

    // A small sample of each surface chooses its ink. Separate thresholds
    // keep the text from flickering when a cloud crosses the boundary.
    const meter = document.createElement('canvas');
    meter.width = 12;
    meter.height = 1;
    const sample = meter.getContext('2d', { willReadFrequently: true });
    function adapt(surface, image) {
        sample.drawImage(image, 0, 0, meter.width, 1);
        const pixels = sample.getImageData(0, 0, meter.width, 1).data;
        const light = [];
        for (let i = 0; i < pixels.length; i += 4) {
            light.push(.21 * pixels[i] + .72 * pixels[i + 1] + .07 * pixels[i + 2]);
        }
        // A passing gull shouldn't change the whole bar. Use the median for
        // polarity, and only retain the previous state on continuous frames.
        light.sort((a, b) => a - b);
        const mid = light.length / 2;
        const threshold = still.matches ? 80 : surface.classList.contains('is-dark') ? 88 : 72;
        const dark = (light[mid - 1] + light[mid]) / 2 < threshold;
        // Limit the range of a mixed sky without hiding the clouds.
        const tint = dark ? Math.max(.08, 1 - 82 / Math.max(light[light.length - 1], 1))
                          : Math.max(.21, 1 - 110 / Math.max(255 - light[0], 1));
        surface.style.setProperty('--tint', tint.toFixed(2));
        surface.classList.toggle('is-dark', dark);
        surface.classList.add('has-lens');
    }

    function lens(surface, index) {
        const id = 'refraction-' + index;
        const filter = document.createElementNS(svg.namespaceURI, 'filter');
        filter.id = id;
        filter.setAttribute('color-interpolation-filters', 'sRGB');
        filter.innerHTML = '<feGaussianBlur stdDeviation="2.5" edgeMode="duplicate" result="soft"/>' +
            '<feImage x="0" y="0" width="100%" height="100%" preserveAspectRatio="none" result="map"/>' +
            '<feDisplacementMap in="soft" in2="map" scale="' + range + '" xChannelSelector="R" yChannelSelector="G"/>';
        svg.append(filter);
        const layer = document.createElement('span');
        layer.className = 'glass__lens';
        layer.setAttribute('aria-hidden', 'true');
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { alpha: false });
        canvas.style.filter = 'url(#' + id + ') saturate(1.2)';
        layer.append(canvas);
        surface.prepend(layer);

        function illuminate(event) {
            if (still.matches || opaque.matches) return;
            const rect = surface.getBoundingClientRect();
            surface.style.setProperty('--light-x', event.clientX - rect.left + 'px');
            surface.style.setProperty('--light-y', event.clientY - rect.top + 'px');
        }
        surface.addEventListener('pointermove', illuminate);
        surface.addEventListener('pointerdown', illuminate);

        let nextSample = 0;
        return function paint(sx, sy, now) {
            const rect = surface.getBoundingClientRect();
            const w = surface.offsetWidth;
            const h = surface.offsetHeight;
            if (!w || !h || (!still.matches && rect.bottom <= 0)) return;
            if (canvas.width !== w || canvas.height !== h) {
                canvas.width = w;
                canvas.height = h;
                filter.querySelector('feImage').setAttribute('href', displacement(w, h));
                nextSample = 0;
            }
            // There won't be another frame on scroll or leaving Zen in still mode.
            const top = still.matches ? header.offsetTop : rect.top;
            ctx.drawImage(scene, rect.left * sx, top * sy, rect.width * sx, rect.height * sy, 0, 0, w, h);
            if (still.matches || now >= nextSample) {
                // Wait until the GPU has finished this frame before sampling.
                requestAnimationFrame(() => adapt(surface, canvas));
                nextSample = now + 500;
            }
        };
    }

    const surfaces = Array.from(header.querySelectorAll('.glass:not([popover])'));
    const lenses = surfaces.map(lens);
    let visible = true;
    if (window.IntersectionObserver) {
        new IntersectionObserver(entries => { visible = entries[0].isIntersecting; }).observe(header);
    }
    scene.addEventListener('beach:frame', () => {
        if (!still.matches && (!visible || opaque.matches || document.documentElement.classList.contains('zen'))) return;
        const sx = scene.width / scene.clientWidth;
        const sy = scene.height / scene.clientHeight;
        const now = performance.now();
        for (const paint of lenses) paint(sx, sy, now);
    });
    scene.addEventListener('webglcontextlost', () => {
        for (const surface of surfaces) surface.classList.remove('has-lens', 'is-dark');
    });
})();
