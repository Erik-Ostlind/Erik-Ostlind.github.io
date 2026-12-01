

/* Port of the Khan Academy "slide" background animation.
 * Usage: SlideAnimation.start(containerElement, THREE) -> {stop()}
 * Coloured star-shaped polygons drift, spin and wrap around the screen; some orbit a centre point
 * (spiral), some pulse in size (ungelate). Press space to regenerate.
 *
 * Rendering: each polygon is a triangle fan (fill, opaque colour) plus a black outline. Objects are
 * painted in array order using a per-object z value, so later objects cover earlier ones exactly as in
 * the original painter's-algorithm drawing. */

window.SlideAnimation = { start: function (container, THREE) {
'use strict';

const FPS = 24;               // original ran at frameRate(24); motion is per-frame
const DEG = Math.PI / 180;
const sin = a => Math.sin(a * DEG);
const cos = a => Math.cos(a * DEG);
const random = (a, b) => b === undefined ? Math.random() * a : a + Math.random() * (b - a);

/* ---------------- three.js setup ---------------- */
// The original never cleared the screen between frames (only one background(255) at startup), which is
// what creates the smearing trails. So: keep the previous frame's pixels (preserveDrawingBuffer) and
// never auto-clear; only the depth buffer is cleared per frame, to keep the in-frame painter's ordering.
const renderer = new THREE.WebGLRenderer({antialias: true, preserveDrawingBuffer: true});
renderer.autoClear = false;
renderer.setClearColor(0xffffff, 1);
renderer.domElement.style.display = 'block';
container.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.OrthographicCamera(0, 1, 0, 1, 0.1, 100);   // top=0, bottom=height -> y down
camera.position.z = 10;

const fillMaterial = new THREE.ShaderMaterial({     // raw sRGB colours, no colour-space conversion
    vertexShader: 'attribute vec3 aColor; varying vec3 vC; void main(){ vC = aColor; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec3 vC; void main(){ gl_FragColor = vec4(vC, 1.0); }',
    side: THREE.DoubleSide
});
const lineMaterial = new THREE.LineBasicMaterial({color: 0x000000});

// growable GPU buffers
function makeBatch(makeObject, hasColor) {
    const b = {cap: 0, n: 0, pos: null, col: null, mesh: null, hasColor};
    b.alloc = function (cap) {
        const pos = new Float32Array(cap * 3);
        const col = hasColor ? new Float32Array(cap * 3) : null;
        if (b.pos) { pos.set(b.pos.subarray(0, b.n * 3)); if (hasColor) col.set(b.col.subarray(0, b.n * 3)); }
        const geom = new THREE.BufferGeometry();
        geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        if (hasColor) { geom.setAttribute('aColor', new THREE.BufferAttribute(col, 3)); }
        if (!b.mesh) { b.mesh = makeObject(geom); b.mesh.frustumCulled = false; scene.add(b.mesh); }
        else { b.mesh.geometry.dispose(); b.mesh.geometry = geom; }
        b.pos = pos; b.col = col; b.cap = cap;
    };
    b.vertex = function (x, y, z, r, g, bl) {
        if (b.n >= b.cap) { b.alloc(b.cap * 2); }
        const i = b.n++ * 3;
        b.pos[i] = x; b.pos[i + 1] = y; b.pos[i + 2] = z;
        if (hasColor) { b.col[i] = r; b.col[i + 1] = g; b.col[i + 2] = bl; }
    };
    b.upload = function () {
        const g = b.mesh.geometry;
        g.attributes.position.needsUpdate = true;
        if (hasColor) { g.attributes.aColor.needsUpdate = true; }
        g.setDrawRange(0, b.n);
        b.n = 0;
    };
    b.alloc(1 << 14);
    return b;
}
const fills = makeBatch(g => new THREE.Mesh(g, fillMaterial), true);
const lines = makeBatch(g => new THREE.LineSegments(g, lineMaterial), false);

/* ---------------- animation model (ported 1:1) ---------------- */
let width = 0, height = 0, ratio = 1;
let objects = [];
let time = 1;
const cmin = 100, cmax = 255;

const linear = (t, obj) => { obj.x = obj.center.x; obj.y = obj.center.y; };
const spiral = (t, obj) => {
    obj.x = obj.center.x - obj.params.r * sin(t * obj.params.rotation + obj.params.offset);
    obj.y = obj.center.y - obj.params.r * cos(t * obj.params.rotation + obj.params.offset);
};
const ungelate = (t, obj) => {
    obj.x = obj.center.x;
    obj.y = obj.center.y;
    obj.scale = obj.params.scale * (sin((t / obj.params.p) * 360) + 2) / 2;
};

const profiles = [
    {name: 'linear', w: 25},
    {name: 'spiral', w: 10},
    {name: 'spiral-occilate', w: 10},
    {name: 'ungelate', w: 15}
];
const totalWeight = profiles.reduce((s, p) => s + p.w, 0);

function invokeModifier(t, obj) {
    switch (obj.profile) {
        case 'linear': return linear(t, obj);
        case 'spiral-occilate':
        case 'spiral': return spiral(t, obj);
        case 'ungelate': return ungelate(t, obj);
    }
}

function generateParams(profile) {
    switch (profile) {
        case 'linear': return {};
        case 'spiral-occilate':
        case 'spiral': return {r: random(10, 50), rotation: random(-10, 10), offset: 0};
        case 'ungelate': return {p: random(100, 400), scale: random(0.5, 1.5)};
    }
}

const randomColor = () => [random(cmin, cmax), random(cmin, cmax), random(cmin, cmax)];

function init() {
    renderer.clear();          // equivalent of background(255) at (re)start
    objects = [];
    time = 1;
    ratio = Math.max(Math.max(width, height) / 800, 1);

    for (let i = 0; i < random(10 * ratio, 20 * ratio); i++) {
        const x = random(0, width);
        const y = random(0, height);
        const xvel = random(-5, 5);
        const yvel = random(-5, 5);
        const rotation = random(-7, 7);

        const verts = [];
        const nVerts = random(3, 20);            // deliberately fractional, like the original
        const s = random(10, 30) * ratio;
        let maxd = 0;
        const r = 0.35;
        for (let v = 0; v < nVerts; v++) {
            const d = random(s * (1 - r), s * (1 + r));
            maxd = Math.max(maxd, d);
            verts.push({d: d, a: v / nVerts * 360});
        }

        const w = Math.floor(random(totalWeight));
        let profile = 0;
        let curWeight = 0;
        for (const p of profiles) {
            if (w >= curWeight && w < curWeight + p.w) { profile = p.name; }
            curWeight += p.w;
        }

        const make = (cx, cy, params, px, py) => ({
            x: px === undefined ? cx : px, y: py === undefined ? cy : py,
            center: {x: cx, y: cy},
            vertices: verts, xvel, yvel, rotation,
            color: randomColor(), maxd, scale: 1, profile, params
        });

        switch (profile) {
            case 'linear': {
                const n = Math.floor(random(1, 3));
                const params = generateParams(profile);
                for (let ind = 0; ind < n; ind++) {
                    const cx = (x + width / n * ind) % width;
                    objects.push(make(cx, random(0, height), params));
                }
                i += n / 2;
                break;
            }
            case 'ungelate':
                objects.push(make(x, y, generateParams(profile)));
                break;
            case 'spiral-occilate': {
                const n = Math.floor(random(2, 16));
                const params = generateParams(profile);
                for (let ind = 0; ind < n; ind++) {
                    objects.push(make(x, y, {r: params.r, rotation: params.rotation, offset: 360 / n * ind}));
                }
                i += Math.ceil(n / 4);
                break;
            }
            case 'spiral': {
                const n = Math.floor(random(1, 8));
                const params = generateParams(profile);
                for (let ind = 0; ind < n; ind++) {
                    const p = {r: params.r, rotation: params.rotation, offset: 360 / n * ind, center: {x, y}};
                    objects.push(make(x, y, p, x - p.r * sin(p.offset), y - p.r * cos(p.offset)));
                }
                i += Math.ceil(n / 4);
                break;
            }
        }
    }
}

function moveObject(obj, t) {
    invokeModifier(t, obj);
    obj.center.x += obj.xvel;
    obj.center.y += obj.yvel;
    if (obj.center.x < 0) { obj.center.x = width; }
    if (obj.center.x > width) { obj.center.x = 0; }
    if (obj.center.y < 0) { obj.center.y = height; }
    if (obj.center.y > height) { obj.center.y = 0; }
}

/* Emit one polygon (triangle fan about its centre + outline) at the given z. */
const poly = [];
function emitPolygon(obj, t, ox, oy, zFill, zLine) {
    const a = (obj.rotation * t) % 360;
    const vs = obj.vertices;
    const n = vs.length;
    poly.length = 0;
    for (let v = 0; v < n; v++) {
        poly.push(obj.x - vs[v].d * obj.scale * sin(a + vs[v].a) + ox,
                  obj.y - vs[v].d * obj.scale * cos(a + vs[v].a) + oy);
    }
    const [cr, cg, cb] = obj.color;
    const r = cr / 255, g = cg / 255, b = cb / 255;
    const cx = obj.x + ox, cy = obj.y + oy;
    for (let v = 0; v < n; v++) {
        const w = (v + 1) % n;
        fills.vertex(cx, cy, zFill, r, g, b);
        fills.vertex(poly[v * 2], poly[v * 2 + 1], zFill, r, g, b);
        fills.vertex(poly[w * 2], poly[w * 2 + 1], zFill, r, g, b);
        lines.vertex(poly[v * 2], poly[v * 2 + 1], zLine);
        lines.vertex(poly[w * 2], poly[w * 2 + 1], zLine);
    }
}

function drawObjects() {
    const dz = 0.9 / (2 * objects.length + 2);
    objects.forEach((obj, i) => {
        const reach = obj.maxd * obj.scale;
        // extra copies when the shape crosses an edge, so it wraps seamlessly (including corners)
        const xs = [0], ys = [0];
        if (obj.x - reach < 0) { xs.push(width); }
        if (obj.x + reach > width) { xs.push(-width); }
        if (obj.y - reach < 0) { ys.push(height); }
        if (obj.y + reach > height) { ys.push(-height); }
        for (const ox of xs) {
            for (const oy of ys) {
                emitPolygon(obj, time, ox, oy, (2 * i + 1) * dz, (2 * i + 2) * dz);
            }
        }
    });
}

/* ---------------- sizing, input, loop ---------------- */
function resize() {
    width = container.clientWidth || window.innerWidth;
    height = container.clientHeight || window.innerHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    camera.left = 0; camera.right = width; camera.top = 0; camera.bottom = height;
    camera.updateProjectionMatrix();
}
let resizeTimer = 0;
function onResize() {
    resize();
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(init, 200);       // regenerate for the new size (object count scales with it)
}
function onKeyUp(e) { if (e.keyCode === 32) { init(); } }      // space: restart
function onKeyDown(e) { if (e.keyCode === 32) { e.preventDefault(); } }
let resizeObserver = null;
if (window.ResizeObserver) {
    // fire only on real size changes (the observer also reports once when it starts)
    let first = true;
    resizeObserver = new ResizeObserver(() => { if (first) { first = false; return; } onResize(); });
    resizeObserver.observe(container);
} else {
    window.addEventListener('resize', onResize);
}
window.addEventListener('keyup', onKeyUp);
window.addEventListener('keydown', onKeyDown);

resize();
init();

const interval = 1000 / FPS;
let last = performance.now();
let stopped = false;
let rafId = 0;
function tick(now) {
    if (stopped) { return; }
    rafId = requestAnimationFrame(tick);
    if (now - last < interval - 1) { return; }
    last = now - ((now - last) % interval);
    for (const obj of objects) { moveObject(obj, time); }
    drawObjects();
    fills.upload();
    lines.upload();
    renderer.clearDepth();
    renderer.render(scene, camera);
    time += 1;
}
rafId = requestAnimationFrame(tick);

function stop() {
    if (stopped) { return; }
    stopped = true;
    cancelAnimationFrame(rafId);
    clearTimeout(resizeTimer);
    if (resizeObserver) { resizeObserver.disconnect(); } else { window.removeEventListener('resize', onResize); }
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('keydown', onKeyDown);
    fills.mesh.geometry.dispose();
    lines.mesh.geometry.dispose();
    fillMaterial.dispose();
    lineMaterial.dispose();
    renderer.dispose();
    if (renderer.forceContextLoss) { renderer.forceContextLoss(); }
    if (renderer.domElement.parentNode) { renderer.domElement.parentNode.removeChild(renderer.domElement); }
}

return {stop};
} };
