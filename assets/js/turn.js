// Only the lifted page bends. Split the page at a travelling crease and
// project the part behind it back onto the face of the paper. Coordinates
// originate at the corner being lifted, in CSS pixels.
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let stop, turnScroll;

export function finishTurn() {
    if (stop) stop();
}

function fold(leaf, reverse, box, bottom, amount) {
    const w = box.width;
    const h = box.height;
    // Start diagonally at one corner. The bend straightens as the hand
    // draws it across the page. Foreshortening narrows the visible reverse.
    const angle = 0.76 * Math.pow(1 - amount, 1.7);
    const nx = Math.cos(angle);
    const ny = Math.sin(angle);
    const distance = amount * w * 1.025;
    const projection = 0.96 / (1 + Math.pow(amount / 0.56, 4));
    const face = [], back = [];
    const point = (u, v, offset = 0) => (w - u) + 'px ' + (offset + (bottom ? h - v : v)) + 'px';
    const corners = [[0, 0], [w, 0], [w, h], [0, h]];
    for (let i = 0; i < 4; i++) {
        const [u, v] = corners[i];
        const [x, y] = corners[(i + 1) % 4];
        const d = distance - u * nx - v * ny;
        const e = distance - x * nx - y * ny;
        if (d <= 0) face.push(point(u, v, box.offset));
        else {
            const length = d * (1 + projection);
            back.push(point(u + nx * length, v + ny * length));
        }
        if ((d > 0) !== (e > 0)) {
            const t = d / (d - e);
            const a = u + t * (x - u);
            const b = v + t * (y - v);
            face.push(point(a, b, box.offset));
            back.push(point(a, b));
        }
    }

    leaf.style.clipPath = face.length ? 'polygon(' + face.join(',') + ')' : 'inset(100%)';
    reverse.style.clipPath = back.length ? 'polygon(' + back.join(',') + ')' : 'inset(100%)';
    const degrees = 270 + (bottom ? 1 : -1) * angle * 180 / Math.PI;
    reverse.style.setProperty('--direction', degrees + 'deg');
    reverse.style.setProperty('--crease', distance + 'px');
    reverse.style.setProperty('--span', distance * projection + 'px');
}

// Pin the departing page to its old viewport coordinates before replacing
// a long document with a short one. The new page is laid out just once.
function pin(element, rect) {
    Object.assign(element.style, {
        position: 'fixed', margin: '0', left: rect.left + 'px', top: rect.top + 'px',
        width: rect.width + 'px', height: rect.height + 'px'
    });
}

export function turnPage(old, oldBox, next, returning) {
    if (reduced.matches || !CSS.supports('clip-path', 'polygon(0 0,100% 0,0 100%)')) return;
    old.inert = true;
    old.setAttribute('aria-hidden', 'true');
    old.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
    // Sticky positioning would follow the new page's scroll offset.
    const marker = old.querySelector('.bookmark');
    if (marker) {
        marker.style.position = 'relative';
        marker.style.top = Math.max(0, -oldBox.top) + 'px';
    }
    pin(old, oldBox);
    old.classList.add('departing');
    const leaf = returning ? next : old;
    // Bound the moving surface to the visible portion of long articles.
    // Otherwise an off-screen corner can spend half the turn out of sight.
    const rect = returning ? next.getBoundingClientRect() : oldBox;
    const bottom = rect.top < -10;
    const top = Math.max(-24, rect.top);
    const box = {
        top, left: rect.left, width: rect.width, offset: top - rect.top,
        height: Math.min(innerHeight + 24, rect.bottom) - top
    };
    const shadow = document.createElement('div');
    const reverse = document.createElement('div');
    shadow.className = 'fold-shadow';
    shadow.append(reverse);
    pin(shadow, box);
    document.body.append(old, shadow);
    leaf.classList.add('turning');

    const lower = returning ? old : next;
    lower.classList.add('underneath');
    let frame;
    stop = function () {
        cancelAnimationFrame(frame);
        leaf.classList.remove('turning');
        leaf.style.clipPath = '';
        lower.style.opacity = '';
        lower.classList.remove('underneath');
        shadow.remove();
        old.remove();
        stop = null;
    };

    // Ease into the fold and slow down as the corner settles on the stack.
    turnScroll = scrollY;
    const start = performance.now();
    function draw(now) {
        const time = Math.max(0, (now - start) / 505);
        if (time >= 1 || reduced.matches) return finishTurn();
        const t = returning ? 1 - time : time;
        const amount = t * t * (3 - 2 * t);
        fold(leaf, reverse, box, bottom, amount);
        // Let the edges of a larger sheet emerge without changing its position.
        lower.style.opacity = Math.min(1, t * 4);
        frame = requestAnimationFrame(draw);
    }
    draw(start);
}

addEventListener('resize', finishTurn);
addEventListener('scroll', () => {
    // The initial position is restored by pages.js before the first frame.
    // A user scroll while the sheet is lifted should move the page at once.
    if (stop && Math.abs(scrollY - turnScroll) > 1) finishTurn();
}, {passive: true});
