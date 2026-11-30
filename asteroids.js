/* Asteroids, ported from Khan Academy ProcessingJS to three.js.
 * Usage: AsteroidsGame.start(containerElement, THREE) -> {stop()}
 * (the returned controller stays valid across the in-game Q restart, which re-mounts a fresh game)
 * Written as loose (non-strict) JS on purpose: the game code keeps the original's semantics
 * (implicit globals, writes to primitives being ignored, ...), so do not turn this into a module. */
window.AsteroidsGame = { start: function (container, THREE, controller) {

/* =====================================================================
 *  three.js rendering layer
 *  Everything (lines, points, fills) is batched each frame into ONE
 *  dynamic triangle mesh with per-vertex RGBA, drawn by an orthographic
 *  camera whose coordinates match Processing (origin top-left, y down).
 *  Text and menu buttons go on a 2D canvas layered above the WebGL canvas.
 * ===================================================================== */
var width = 600, height = 600;     // logical playfield size
var FPS = 24;                      // original ran at frameRate(24); game logic is per-frame

var wrap = document.createElement('div');
wrap.style.cssText = 'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);';
if(window.getComputedStyle(container).position === 'static'){ container.style.position = 'relative'; }
var glCanvas = document.createElement('canvas');
var ovCanvas = document.createElement('canvas');
glCanvas.style.display = 'block';
ovCanvas.style.cssText = 'position:absolute;left:0;top:0;display:block;pointer-events:none;';
wrap.appendChild(glCanvas);
wrap.appendChild(ovCanvas);
container.appendChild(wrap);
var ov = ovCanvas.getContext('2d');

var renderer = new THREE.WebGLRenderer({canvas: glCanvas, antialias: true, preserveDrawingBuffer: true});
renderer.autoClear = false;
renderer.setClearColor(0x000000, 1);
var scene = new THREE.Scene();
var camera = new THREE.OrthographicCamera(0, width, 0, height, -1, 1);   // top=0, bottom=height -> y down
var material = new THREE.ShaderMaterial({
    vertexShader: 'attribute vec4 aColor; varying vec4 vC; void main(){ vC = aColor; gl_Position = projectionMatrix * modelViewMatrix * vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'varying vec4 vC; void main(){ gl_FragColor = vC; }',
    transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide
});
var G = {cap: 0, n: 0, pos: null, col: null, geom: null, mesh: null};

var gAlloc = function(cap){
    var pos = new Float32Array(cap * 3);
    var col = new Uint8ClampedArray(cap * 4);
    if(G.pos){ pos.set(G.pos.subarray(0, G.n * 3)); col.set(G.col.subarray(0, G.n * 4)); }
    var geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geom.setAttribute('aColor', new THREE.BufferAttribute(col, 4, true));
    if(!G.mesh){
        G.mesh = new THREE.Mesh(geom, material);
        G.mesh.frustumCulled = false;
        scene.add(G.mesh);
    }
    else{
        G.mesh.geometry.dispose();
        G.mesh.geometry = geom;
    }
    G.geom = geom; G.pos = pos; G.col = col; G.cap = cap;
};
gAlloc(1 << 16);

var gVert = function(x, y, c){
    if(G.n >= G.cap){ gAlloc(G.cap * 2); }
    var i = G.n++;
    G.pos[i*3] = x; G.pos[i*3+1] = y; G.pos[i*3+2] = 0;
    var j = i * 4;
    G.col[j] = c[0]; G.col[j+1] = c[1]; G.col[j+2] = c[2]; G.col[j+3] = c[3];
};
var gTri = function(x1, y1, x2, y2, x3, y3, c){
    if(!(isFinite(x1) && isFinite(y1) && isFinite(x2) && isFinite(y2) && isFinite(x3) && isFinite(y3))){ return; }
    gVert(x1, y1, c); gVert(x2, y2, c); gVert(x3, y3, c);
};
var gQuad = function(x1, y1, x2, y2, x3, y3, x4, y4, c){
    gTri(x1, y1, x2, y2, x3, y3, c);
    gTri(x1, y1, x3, y3, x4, y4, c);
};
var gFlush = function(){
    G.geom.attributes.position.needsUpdate = true;
    G.geom.attributes.aColor.needsUpdate = true;
    G.geom.setDrawRange(0, G.n);
    if(!trip){ renderer.clear(); }
    renderer.render(scene, camera);
    G.n = 0;
};

// CSS pixels per logical unit; set in resize()
var S_PX = 1;
var lineWidth = function(w){ return Math.max(w * Math.max(1.15, Math.sqrt(S_PX)), 1) / S_PX; };
var pointSize = function(w){ return Math.max(w * Math.max(1.2, S_PX * 0.8), 1.5) / S_PX; };

/* ---- Processing-like drawing state & primitives ---- */
var _fill = [255, 255, 255, 255];
var _stroke = [255, 255, 255, 255];
var _sw = 1;

var stroke = function(r, g, b, a){
    if(g === undefined){ g = r; b = r; a = 255; }
    else if(a === undefined){ a = 255; }
    _stroke = [r, g, b, a];
};
var fill = function(r, g, b, a){
    if(g === undefined){ g = r; b = r; a = 255; }
    else if(a === undefined){ a = 255; }
    _fill = [r, g, b, a];
};
var noStroke = function(){ _stroke = null; };
var noFill = function(){ _fill = null; };
var strokeWeight = function(w){ _sw = w; };

var gLine = function(x1, y1, x2, y2, wl, c){
    var dx = x2 - x1, dy = y2 - y1;
    var len = Math.sqrt(dx*dx + dy*dy);
    if(!(len > 0)){ return; }
    var hx = -dy / len * wl / 2, hy = dx / len * wl / 2;
    gQuad(x1 + hx, y1 + hy, x2 + hx, y2 + hy, x2 - hx, y2 - hy, x1 - hx, y1 - hy, c);
};
var gDot = function(x, y, s, c){
    var h = s / 2;
    gQuad(x - h, y - h, x + h, y - h, x + h, y + h, x - h, y + h, c);
};
var gPolyline = function(P, closed, w, c){
    var wl = lineWidth(w);
    var n = P.length;
    for(var i = 0; i < n - 1; i++){ gLine(P[i].x, P[i].y, P[i+1].x, P[i+1].y, wl, c); }
    if(closed && n > 2){ gLine(P[n-1].x, P[n-1].y, P[0].x, P[0].y, wl, c); }
    if(wl * S_PX >= 2.2){ for(var j = 0; j < n; j++){ gDot(P[j].x, P[j].y, wl, c); } }
};

// Ear-clipping triangulation (handles concave polygons; falls back to a fan if the polygon is degenerate)
var triangulate = function(P){
    var n = P.length;
    if(n < 3){ return []; }
    var area = 0;
    for(var i = 0; i < n; i++){
        var j = (i + 1) % n;
        area += P[i].x * P[j].y - P[j].x * P[i].y;
    }
    var idx = [];
    for(var k = 0; k < n; k++){ idx.push(k); }
    if(area < 0){ idx.reverse(); }
    var out = [];
    var inTri = function(p, a, b, c){
        var d1 = (p.x-b.x)*(a.y-b.y) - (a.x-b.x)*(p.y-b.y);
        var d2 = (p.x-c.x)*(b.y-c.y) - (b.x-c.x)*(p.y-c.y);
        var d3 = (p.x-a.x)*(c.y-a.y) - (c.x-a.x)*(p.y-a.y);
        var neg = d1 < 0 || d2 < 0 || d3 < 0;
        var pos = d1 > 0 || d2 > 0 || d3 > 0;
        return !(neg && pos);
    };
    while(idx.length > 3){
        var found = false;
        for(var e = 0; e < idx.length; e++){
            var a = idx[(e + idx.length - 1) % idx.length], b = idx[e], c = idx[(e + 1) % idx.length];
            var A = P[a], B = P[b], C = P[c];
            if((B.x-A.x)*(C.y-A.y) - (B.y-A.y)*(C.x-A.x) <= 0){ continue; }
            var ok = true;
            for(var m = 0; m < idx.length; m++){
                var q = idx[m];
                if(q === a || q === b || q === c){ continue; }
                if(inTri(P[q], A, B, C)){ ok = false; break; }
            }
            if(ok){ out.push(a, b, c); idx.splice(e, 1); found = true; break; }
        }
        if(!found){
            for(var f = 1; f < idx.length - 1; f++){ out.push(idx[0], idx[f], idx[f+1]); }
            return out;
        }
    }
    out.push(idx[0], idx[1], idx[2]);
    return out;
};
var gPolyFill = function(P, c){
    if(P.length > 1 && P[0].x === P[P.length-1].x && P[0].y === P[P.length-1].y){ P = P.slice(0, P.length - 1); }
    var t = triangulate(P);
    for(var i = 0; i < t.length; i += 3){
        gTri(P[t[i]].x, P[t[i]].y, P[t[i+1]].x, P[t[i+1]].y, P[t[i+2]].x, P[t[i+2]].y, c);
    }
};

var _shape = [];
var beginShape = function(){ _shape = []; };
var vertex = function(x, y){ _shape.push({x: x, y: y}); };
var endShape = function(){
    if(_fill){ gPolyFill(_shape, _fill); }
    if(_stroke){ gPolyline(_shape, false, _sw, _stroke); }
    _shape = [];
};

var line = function(x1, y1, x2, y2){
    if(_stroke){ gLine(x1, y1, x2, y2, lineWidth(_sw), _stroke); }
};
var point = function(x, y){
    if(_stroke && _sw > 0){ gDot(x, y, pointSize(_sw), _stroke); }
};
var arcPoints = function(x, y, w, h, a0, a1){
    var segs = Math.max(32, Math.min(128, Math.ceil(Math.max(w, h) * S_PX * 0.75)));
    var pts = [];
    var steps = Math.max(1, Math.ceil(segs * Math.abs(a1 - a0) / 360));
    for(var i = 0; i <= steps; i++){
        var a = a0 + (a1 - a0) * i / steps;
        pts.push({x: x + w / 2 * cos(a), y: y + h / 2 * sin(a)});
    }
    return pts;
};
var ellipse = function(x, y, w, h){
    if(!(w > 0 && h > 0)){ return; }
    var pts = arcPoints(x, y, w, h, 0, 360);
    pts.pop();
    if(_fill){
        for(var i = 0; i < pts.length; i++){
            var p2 = pts[(i + 1) % pts.length];
            gTri(x, y, pts[i].x, pts[i].y, p2.x, p2.y, _fill);
        }
    }
    if(_stroke){ gPolyline(pts, true, _sw, _stroke); }
};
var arc = function(x, y, w, h, a0, a1){
    if(!(a1 > a0)){ return; }
    var pts = arcPoints(x, y, w, h, a0, a1);
    if(_fill){
        for(var i = 0; i < pts.length - 1; i++){ gTri(x, y, pts[i].x, pts[i].y, pts[i+1].x, pts[i+1].y, _fill); }
    }
    if(_stroke){
        pts.push({x: x, y: y});
        gPolyline(pts, true, _sw, _stroke);
    }
};
var rect = function(x, y, w, h){
    if(_fill){ gQuad(x, y, x + w, y, x + w, y + h, x, y + h, _fill); }
    if(_stroke){ gPolyline([{x: x, y: y}, {x: x+w, y: y}, {x: x+w, y: y+h}, {x: x, y: y+h}], true, _sw, _stroke); }
};
var triangle = function(x1, y1, x2, y2, x3, y3){
    if(_fill){ gTri(x1, y1, x2, y2, x3, y3, _fill); }
    if(_stroke){ gPolyline([{x: x1, y: y1}, {x: x2, y: y2}, {x: x3, y: y3}], true, _sw, _stroke); }
};

/* ---- text (drawn on the 2D overlay canvas, in logical coordinates) ---- */
var CENTER = 'c', LEFT = 'l';
var _ts = 12, _bold = false, _ha = 'left', _va = 'alphabetic';
var textSize = function(s){ _ts = s; };
var textFont = function(name, size){ _bold = /bold/i.test(name); if(size){ _ts = size; } };
var textAlign = function(h, v){
    _ha = h === CENTER ? 'center' : 'left';
    _va = v === CENTER ? 'middle' : 'alphabetic';
};
var rgba = function(c){ return 'rgba(' + Math.round(c[0]) + ',' + Math.round(c[1]) + ',' + Math.round(c[2]) + ',' + (c[3] / 255) + ')'; };
var text = function(s, x, y){
    if(!_fill){ return; }
    ov.font = (_bold ? 'bold ' : '') + _ts + 'px Arial, Helvetica, sans-serif';
    ov.textAlign = _ha;
    ov.textBaseline = _va;
    ov.fillStyle = rgba(_fill);
    var lines = String(s).split('\n');
    for(var i = 0; i < lines.length; i++){ ov.fillText(lines[i], x, y + i * _ts * 1.2); }
};
var textWidth = function(s){
    ov.font = (_bold ? 'bold ' : '') + _ts + 'px Arial, Helvetica, sans-serif';
    return ov.measureText(String(s)).width;
};

/* ---- Processing math helpers (angles in DEGREES, like the original) ---- */
var PI = Math.PI, DEG = Math.PI / 180;
var sin = function(a){ return Math.sin(a * DEG); };
var cos = function(a){ return Math.cos(a * DEG); };
var asin = function(v){ return Math.asin(v) / DEG; };
var acos = function(v){ return Math.acos(v) / DEG; };
var atan = function(v){ return Math.atan(v) / DEG; };
var abs = Math.abs, sqrt = Math.sqrt, pow = Math.pow, exp = Math.exp, floor = Math.floor,
    ceil = Math.ceil, round = Math.round, min = Math.min, max = Math.max;
var sq = function(v){ return v * v; };
var dist = function(x1, y1, x2, y2){ return Math.sqrt((x2-x1)*(x2-x1) + (y2-y1)*(y2-y1)); };
var random = function(a, b){
    if(a === undefined){ return Math.random(); }
    if(b === undefined){ return Math.random() * a; }
    return a + Math.random() * (b - a);
};
var millis = function(){ return performance.now(); };

/* =====================================================================
 *  Game state (ported from the original)
 * ===================================================================== */
var asteroidIndexBound = 10000;
var forward = false;
var down = false;
var left = false;
var right = false;
var shoot = false;
var dev = false;
var debrisLifeTime = 4000;
var maxSpeed = 15;
var maxRotation = 10;
var shieldRadius = 20;
var maxNanobots = 10;
var defenseLaserRadius = 200;
var zap = 0;
var zapChain = 0;
var laserSpeed = 5;
var seed = random()*100000;
var asteroidVertices = 14;
var despawn = millis();
var dead = millis();
var powerup = millis();
var shot = millis();
var missile = millis();
var auto_tDelay = millis();
var arch = millis();
var fpsTimer = millis()+1000;
var emitterShot = millis();
var lastFrame = millis();
var defenseLaserTimer = millis();
var selectWait = millis();
var magnetCounter = 0;
var emitterAngle = 0;
var missileCount = 0;
var fps = 0;
var resolution = 30;
var rotAcc = 1.2;
var rotDamp = 3.5;
var rotVelMax = 25;
var opaq = 255;
var reset = false;
var trip = false;
var invert = false;
var menu = true;
var paused = false;
var mode = 'NORMAL';
var powerupToggle = true;
var asteroids = {};
var lasers = [];
var debris = [];
var powerups = [];
var missiles = [];
var nanobots = [];
var explosions = [];
var player = {
    x:width/2,
    y:height/2,
    xvel:0,
    yvel:0,
    angle:0,
    prev_angle:0,
    rotation:0,
    score:0,
    charge:0,
    megaLaserDist: 18,
    thrust:false,
    dead:false,
    playerPieces:[],
    powerups:{}
};
var auto_t = {
    angle:0,
    rotation: 10,
    radius: 4,
    bLength: 7,
    scale: 15,
    fire: false
};
var powerup_types = [
    {type:'shield',       letter:'S', duration: 8000,  weight: 10},
    {type:'tri',          letter:'T', duration: 8000,  weight: 20},
    {type:'reload',       letter:'R', duration: 15000, weight: 20},
    {type:'missile',      letter:'M', duration: 8000,  weight: 10},
    {type:'explosive',    letter:'X', duration: 10000, weight: 10},
    {type:'emitter',      letter:'E', duration: 10000, weight: 5},
    {type:'magnet',       letter:'U', duration: 10000, weight: 15},
    {type:'pause',        letter:'P', duration: 8000,  weight: 10},
    {type:'auto',         letter:'A', duration: 10000, weight: 15},
    {type:'laser',        letter:'L', duration: 8000,  weight: 5},
    {type:'zap',          letter:'Z', duration: 13000, weight: 5},
    {type:'nanobots',     letter:'N', duration: 18000, weight: 5},
    {type:'defenselaser', letter:'D', duration: 10000, weight: 5}
];
var presets = {
    'EASY':      {size: 3, asteroids: 6,  powerups: 5, velocity: 3},
    'NORMAL':    {size: 3, asteroids: 7,  powerups: 4, velocity: 3},
    'HARD':      {size: 3, asteroids: 9,  powerups: 3, velocity: 4},
    'INSANE':    {size: 4, asteroids: 10, powerups: 2, velocity: 5},
    'ORIGINAL':  {size: 3, asteroids: 6,  powerups: 0, velocity: 4},
    'SWARM (S)': {size: 1, asteroids: 30, powerups: 3, velocity: 4},
    'SWARM (M)': {size: 2, asteroids: 25, powerups: 3, velocity: 3},
    'GIANT':     {size: 5, asteroids: 8,  powerups: 4, velocity: 3},
    'ENORMOUS':  {size: 7, asteroids: 4,  powerups: 4, velocity: 2}
};
var spawnSize, numAsteroids, numPowerups, velocity;
var totalWeight = 0;
var modeButtons, otherButtons, secretButtons;
var buttonGroups = [];
var fpsGraph = [];
var frameTimeList = [];
var frameData = {min: 0, avg: 0, max: 0};
var frameTimer = millis();

for(var p in powerup_types){
    var seqweight = powerup_types[p].weight+totalWeight;
    totalWeight += powerup_types[p].weight;
    powerup_types[p].seqWeight = seqweight;
    player.powerups[powerup_types[p].type]=0;
}

/* =====================================================================
 *  Menu buttons (drawn on the overlay canvas)
 * ===================================================================== */
var ButtonGroup = function(){
    this.buttons = [];
    this.multiToggle = true;
    this.selected = [];
};
ButtonGroup.prototype.add = function(button){ this.buttons.push(button); };
ButtonGroup.prototype.drawAll = function(){
    for(var b = 0; b < this.buttons.length; b++){ this.buttons[b].draw(); }
};
ButtonGroup.prototype.pressed = function(x, y){
    for(var b = 0; b < this.buttons.length; b++){
        if(this.buttons[b].inside(x, y)){ this.buttons[b].pressed(); break; }
    }
};
ButtonGroup.prototype.released = function(x, y){
    for(var b = 0; b < this.buttons.length; b++){
        var btn = this.buttons[b];
        if(btn.inside(x, y)){
            btn.released();
            if(btn.toggle){
                if(!this.multiToggle){
                    var other = false;
                    for(var o = 0; o < this.buttons.length; o++){
                        if(o !== b && btn.toggled){
                            this.buttons[o].toggled = false;
                            other = true;
                        }
                    }
                    if(!other && !btn.toggled){ btn.toggled = true; }
                    if(btn.toggled){ this.selected = [b]; }
                }
                else{
                    this.selected = [];
                    for(var t = 0; t < this.buttons.length; t++){
                        if(this.buttons[t].toggled){ this.selected.push(t); }
                    }
                }
            }
        }
        else{
            btn.clicked = false;
        }
    }
};
ButtonGroup.prototype.hover = function(x, y){
    for(var b = 0; b < this.buttons.length; b++){ this.buttons[b].hover = this.buttons[b].inside(x, y); }
};
ButtonGroup.prototype.disableAll = function(state){
    for(var b = 0; b < this.buttons.length; b++){ this.buttons[b].disabled = state; }
};

var Button = function(label, x, y, w, h, func, c){
    this.text = label;
    this.x = x; this.y = y; this.width = w; this.height = h;
    this.fn = func;
    this.color = c ? c : [255, 255, 255, 252];
    var k = this.color;
    var inv = [255 - k[0], 255 - k[1], 255 - k[2], 255 - k[3]];
    this.sec_color = [k[0] + (inv[0]-k[0])*0.33, k[1] + (inv[1]-k[1])*0.33, k[2] + (inv[2]-k[2])*0.33, k[3] + (inv[3]-k[3])*0.33];
    this.hoverable = true;
    this.hover = false;
    this.clicked = false;
    this.toggle = false;
    this.toggled = false;
    this.disabled = false;
};
Button.prototype.draw = function(){
    if(this.disabled){ return; }
    var c = (this.clicked || this.toggled) ? this.sec_color : this.color;
    ov.fillStyle = rgba(c);
    ov.fillRect(this.x, this.y, this.width, this.height);
    if(this.hover && this.hoverable){
        ov.strokeStyle = 'rgb(' + Math.round(255 - c[0]) + ',' + Math.round(255 - c[1]) + ',' + Math.round(255 - c[2]) + ')';
        ov.lineWidth = 1;
        ov.strokeRect(this.x + 1.5, this.y + 1.5, this.width - 3, this.height - 3);
    }
    fill(0, 0, 0);
    textFont('Arial', 20);
    textAlign(CENTER, CENTER);
    text(this.text, this.x + this.width/2, this.y + this.height/2);
    textAlign(LEFT);
};
Button.prototype.pressed = function(){ if(!this.disabled){ this.clicked = true; } };
Button.prototype.released = function(){
    if(!this.disabled){
        this.clicked = false;
        this.toggled = this.toggle ? !this.toggled : false;
        this.fn();
    }
};
Button.prototype.inside = function(x, y){
    return x >= this.x && x <= this.x + this.width && y >= this.y && y <= this.y + this.height;
};

/* =====================================================================
 *  Utilities
 * ===================================================================== */
var RNG = function(seed){
    this.m = 0x80000000;
    this.a = 1103515245;
    this.c = 12345;
    this.state = seed ? seed : Math.floor(Math.random() * (this.m - 1));
};
RNG.prototype.nextInt = function(){
    this.state = (this.a * this.state + this.c) % this.m;
    return this.state;
};

var mod = function(n,m){ return ((n%m)+m)%m; };
var distance = function(p1, p2){ return dist(p1.x, p1.y, p2.x, p2.y); };

var condenseTable = function(table){
    var temp = [];
    var count = 0;
    for(var i in table){
        if(table[i]!==0){
            temp[count] = table[i];
            count++;
        }
    }
    return temp;
};
var condenseMap = function(map){
    var temp = {};
    for(var key in map){
        if(map[key]!==0){ temp[key] = map[key]; }
    }
    return temp;
};

var inBounds = function(p1, p2, target){
    var dx = abs(p1.x-p2.x);
    var dy = abs(p1.y-p2.y);
    return abs(target.x-p1.x)<=dx && abs(target.x-p2.x)<=dx &&
        abs(target.y-p1.y)<=dy && abs(target.y-p2.y)<=dy;
};

var sparkChain = function(chain){
    stroke(255, 255, 255);
    fill(255, 255, 255);
    for(var n = 0; n<chain.length-1;n++){
        if(random(0,10)>=2){
            var current = chain[n];
            var next = chain[n+1];
            var d = distance(next, current);
            var angle = asin((current.x-next.x)/d);
            angle += (next.y>current.y?2*((90 * (next.x>current.x?-1:1))-angle):0);
            var points = random(chain[n].points[0],chain[n].points[1])*min(1,d/chain[n].standardDist);
            var range = random(chain[n].intensity[0],chain[n].intensity[1])*min(1,d/chain[n].standardDist);
            var step = d/points;
            noFill();
            strokeWeight(random(1,3));
            beginShape();
            vertex(current.x, current.y);
            for(var i = 1;i<points;i++){
                var cPoint = {
                    x:current.x - step*i*sin(angle),
                    y:current.y - step*i*cos(angle)
                };
                var maxSmooth = points/3;
                var smooth = pow(min(1,abs(points/2-abs(i-points/2))/(maxSmooth)),2);
                vertex(cPoint.x - random(-range,range)*sin(angle+90)*smooth, cPoint.y - random(-range,range)*cos(angle+90)*smooth);
            }
            vertex(next.x, next.y);
            endShape();
        }
    }
    strokeWeight(1);
};

var addChainNode = function(chain,p,a){
    var size = 7;
    chain[chain.length] = {
        x:p.x,
        y:p.y,
        intensity:[size, size+10],
        points:[8,12],
        standardDist:50,
        index: a
    };
};

var calculateCentroid = function(points){
    if(points.length === 2){
        return {x: (points[0].x-points[1].x)/2, y: (points[0].y-points[1].y)/2};
    }
    var xsum = 0;
    var ysum = 0;
    var area = 0;
    for(var i = 0; i < points.length; i++){
        var p0 = points[i];
        var p1 = points[(i+1)%points.length];
        var areasum = p0.x*p1.y - p1.x*p0.y;
        xsum += (p0.x + p1.x) * areasum;
        ysum += (p0.y + p1.y) * areasum;
        area += areasum;
    }
    return {x: xsum / (area * 3), y: ysum / (area * 3)};
};

var calculateArea = function(points){
    var sum = 0;
    for(var i = points.length - 1; i >= 0; i--){
        sum += points[i].x*points[mod(i-1,points.length)].y - points[i].y*points[mod(i-1,points.length)].x;
    }
    return abs(sum / 2);
};

var newAsteroid = function(xpos,ypos,s, xvel, yvel){
    var temp = [];
    var minRad = 5;
    var maxRad = 10;
    var last = minRad+(maxRad-minRad)/2;
    var maxDiff = (maxRad-minRad)*0.81;
    for(var i=0;i<asteroidVertices;i++){
        last = max(minRad,min(maxRad,last+random(-maxDiff, maxDiff)));
        var d = last*s;
        temp[i] = {
            x:d*sin(360/asteroidVertices*i)+xpos,
            y:d*cos(360/asteroidVertices*i)+ypos,
            radius:d,
            angle:360/asteroidVertices*i
        };
    }
    var cm = calculateCentroid(temp);
    for(var j in temp){
        temp[j].radius = dist(cm.x, cm.y, temp[j].x ,temp[j].y);
    }
    var index;
    do{
        index = round(random(asteroidIndexBound));
    }while(index in asteroids);
    asteroids[index] = {
        x:cm.x,
        y:cm.y,
        xvel:xvel,
        yvel:yvel,
        size:s,
        rotationSpeed:random(-7,7),
        angle:0,
        vertices:temp,
        index: index
    };
};

var drawAsteroids = function(){
    var indicies = Object.keys(asteroids);
    indicies.sort(function(a,b){return asteroids[a].index-asteroids[b].index;});
    for(var index in indicies){
        var ast = asteroids[indicies[index]];
        fill(0, 0, 0);
        stroke(255, 255, 255);
        beginShape();
        for(var i in ast.vertices){
            vertex(ast.vertices[i].x,ast.vertices[i].y);
        }
        vertex(ast.vertices[0].x,ast.vertices[0].y);
        endShape();
        if(dev){
            fill(255, 0, 0);
            stroke(255, 0, 0);
            strokeWeight(1);
            line(ast.x+ast.xvel*auto_t.scale,ast.y+ast.yvel*auto_t.scale,ast.x, ast.y);
            strokeWeight(2);
            stroke(0, 255, 0);
            point(ast.vertices[0].x,ast.vertices[0].y);
            stroke(255, 0, 0);
            point(ast.vertices[1].x,ast.vertices[1].y);
            strokeWeight(1);
        }
    }
};

var newLaser = function(xpos,ypos,a){
    lasers[lasers.length] = {
        x:xpos,
        y:ypos,
        angle:a,
        xvel: laserSpeed + player.xvel,
        yvel: laserSpeed + player.yvel,
        size: player.powerups.explosive>millis()?2:1.2
    };
};

var drawPlayer = function(){
    stroke(255, 255, 255);
    strokeWeight(1);
    player.vertices = [
        {x:player.x-10*sin(player.angle),         y:player.y-10*cos(player.angle)},
        {x:player.x-7.07*sin(player.angle-135),   y:player.y-7.07*cos(player.angle-135)},
        {x:player.x,                              y:player.y},
        {x:player.x-7.07*sin(player.angle+135),   y:player.y-7.07*cos(player.angle+135)},
        {x:player.x-10*sin(player.angle),         y:player.y-10*cos(player.angle)}
    ];
    var flame = [
        {x:player.x-3.5*sin(player.angle+135),   y:player.y-3.5*cos(player.angle+135)},
        {x:player.x+5*sin(player.angle), y:player.y+5*cos(player.angle)},
        {x:player.x-3.5*sin(player.angle-135),   y:player.y-3.5*cos(player.angle-135)}
    ];

    if(player.powerups.zap > millis()){
        var size = 17;
        var skin = [];
        for(var v in player.vertices){
            skin[skin.length] = {
                x:player.vertices[v].x,
                y:player.vertices[v].y,
                intensity:[size,size+10],
                points:[8,12],
                standardDist:50
            };
        }
        skin[skin.length] = {
            x:player.vertices[0].x,
            y:player.vertices[0].y,
            intensity:[size,size+10],
            points:[8,12],
            standardDist:5
        };
        sparkChain(skin);
    }

    fill(0, 0, 0);
    beginShape();
    for(var vert in player.vertices){
        vertex(player.vertices[vert].x, player.vertices[vert].y);
    }
    endShape();
    if(player.thrust){
        beginShape();
        for(var fv in flame){
            vertex(flame[fv].x, flame[fv].y);
        }
        endShape();
    }
    noFill();
    if(player.powerups.shield > millis()){
        var c = 255 * exp((player.powerups.shield - millis()) / 8000)/Math.E;
        stroke(c, c, c);
        ellipse(player.x, player.y, shieldRadius*2, shieldRadius*2);
        stroke(255, 255, 255);
    }

    if(player.powerups.auto > millis()){
        var rad = auto_t.radius;
        var b = auto_t.bLength;
        fill(255, 255, 255);
        ellipse(player.x, player.y, rad,rad);
        strokeWeight(2);
        line(player.x-rad*sin(auto_t.angle) ,player.y-rad*cos(auto_t.angle), player.x-(rad+b)*sin(auto_t.angle), player.y-(rad+b)*cos(auto_t.angle));
        if(dev){
            stroke(255, 0, 0);
            strokeWeight(1);
            noFill();
            ellipse(player.x,player.y,120*2,120*2);
            stroke(255, 255, 255);
            fill(255, 255, 255);
        }
    }

    if(player.powerups.defenselaser > millis()){
        var dd = 5;
        fill(255, 255, 255);
        stroke(255, 255, 255);
        ellipse(player.x, player.y, dd, dd);
        if(dev){
            stroke(255, 0, 0);
            fill(181, 181, 181, 20);
            ellipse(player.x, player.y, defenseLaserRadius*2, defenseLaserRadius*2);
        }
    }

    if(player.powerups.laser > millis() && player.charge===0){
        var lr = 2;
        stroke(255, 255, 255);
        fill(255, 255, 255);
        var lx = player.x - player.megaLaserDist*sin(player.angle);
        var ly = player.y - player.megaLaserDist*cos(player.angle);
        ellipse(lx, ly, lr, lr);
        var dv = 1.5;
        if(random(1,10)>3){
            debris[debris.length] = {
                x:lx,
                y:ly,
                xvel:random(-dv,dv),
                yvel:random(-dv,dv),
                alive_time:millis()-(debrisLifeTime-150),
                size:random(1,2)
            };
        }
    }
    if(player.powerups.magnet>millis()){
        var t = magnetCounter;
        magnetCounter -= 1;
        var maxDist = 50;
        var numRings = 5;
        var inter = maxDist/numRings;
        for(var i = 0; i < numRings; i++){
            var r = mod(t + inter * i,maxDist);
            var mc = 140 * (1-r/maxDist);
            stroke(mc,mc,mc,mc);
            noFill();
            ellipse(player.x, player.y, r*3, r*3);
        }
    }else{
        magnetCounter = 0;
    }
};

var drawLasers = function(){
    stroke(255, 255, 255);
    fill(255, 255, 255);
    for(var index in lasers){
        if(!lasers[index]){ continue; }
        var r = lasers[index].size*2.5;
        ellipse(lasers[index].x + random(), lasers[index].y, random(0,r), random(0,r));
    }
};

var drawExplosions = function(){
    noStroke();
    for(var e in explosions){
        var x = explosions[e];
        if(x.t + x.d*1.5 > millis()) {
            var i = (millis() - x.t) / x.d;
            var li = 1 / (1 * i + 1);
            var ri = 1.1*(1 - 1 / (3 * i + 1));
            fill(255, 255, 255, 255*li);
            ellipse(x.x, x.y, 2*x.r * ri, 2*x.r * ri);

            i = x.li / x.d;
            li = 1 / (10 * i + 1);
            ri = 1.1*(1 - 1 / (3 * i + 1));
            fill(255, 255, 255, Math.max(255*li , 0));
            ellipse(x.x, x.y, 2*x.r * ri, 2*x.r * ri);

            explosions[e].li = (millis() - x.t) / x.d;
        }
        else {
            explosions[e] = 0;
        }
    }
    explosions = condenseTable(explosions);
};

var moveAsteroids = function(){
    for(var index in asteroids){
        asteroids[index].x+=asteroids[index].xvel;
        asteroids[index].y+=asteroids[index].yvel;
        if(asteroids[index].x>width){asteroids[index].x=0;}
        if(asteroids[index].x<0){asteroids[index].x=width;}
        if(asteroids[index].y>height){asteroids[index].y=0;}
        if(asteroids[index].y<0){asteroids[index].y=height;}
        asteroids[index].angle = (asteroids[index].angle+asteroids[index].rotationSpeed)%360;
        for(var i in asteroids[index].vertices){
            asteroids[index].vertices[i].angle = (asteroids[index].vertices[i].angle+asteroids[index].rotationSpeed)%360;
            var angle = asteroids[index].vertices[i].angle;
            var radius = asteroids[index].vertices[i].radius;
            asteroids[index].vertices[i].x =radius*sin(angle) +asteroids[index].x;
            asteroids[index].vertices[i].y =radius*cos(angle) +asteroids[index].y;
        }
    }
};

var movePlayer = function(){
    player.prev_angle = player.angle;
    player.angle = mod(player.angle + player.rotation, 360);

    if(player.rotation !== 0 && !(left || right)){
        player.rotation -= abs(player.rotation)/(player.rotation) * Math.min(rotDamp, Math.abs(player.rotation));
    }

    player.x+=player.xvel;
    player.y+=player.yvel;
    if(player.x>width){player.x=0;}
    if(player.x<0){player.x=width;}
    if(player.y>height){player.y=0;}
    if(player.y<0){player.y=height; }
};

var moveLasers = function(){
    var removed = false;
    for(var index in lasers){
        if(!lasers[index]){ continue; }
        lasers[index].x-=lasers[index].xvel*sin(lasers[index].angle);
        lasers[index].y-=lasers[index].yvel*cos(lasers[index].angle);
        if(lasers[index].x>width || lasers[index].x<0 ||
            lasers[index].y>height || lasers[index].y<0){
            lasers[index] = 0;
            removed = true;
        }
    }
    if(removed){ lasers = condenseTable(lasers); }
};

var turnTowards = function(obj, angle){
    var offset = 0;
    if(abs(obj.angle - angle) > 180){
        if(obj.angle > 180){
            offset = obj.rotation;
        }
        else{
            offset = -obj.rotation;
        }
    }
    else{
        if(obj.angle > angle){
            offset = -min(abs(obj.angle-angle), obj.rotation);
        }
        else{
            offset = min(abs(obj.angle-angle),obj.rotation);
        }
    }
    return (obj.angle + offset + 360)%360;
};

var intersection = function(x1,y1,x2,y2,x3,y3,x4,y4){
    var slope1 = (y1-y2)/(x1-x2);
    var intercept1 = slope1*(-x1)+y1;
    var slope2 = (y3-y4)/(x3-x4);
    var intercept2 = slope2*(-x3)+y3;
    if(slope1===slope2){
        return {x:0,y:0};
    }
    var intx = (intercept1-intercept2)/(slope2-slope1);
    var inty = slope1*intx+intercept1;
    return {x:intx,y:inty};
};

var getIntersections = function(p1,p2,obj){
    var ints = [];
    for(var b = 0;b<obj.length;b++){
        var p1_B = obj[b];
        var p2_B = obj[(b+1)%obj.length];
        var int = intersection(
            p1.x, p1.y, p2.x, p2.y,
            p1_B.x, p1_B.y,p2_B.x, p2_B.y);
        if(inBounds(p1, p2, int)){
            ints[ints.length] = int;
        }
    }
    return ints;
};

var project_intersect_circle = function(pA,pB,x,y,r){
    var p1 = {x:pA.x-x,y:pA.y-y};
    var p2 = {x:pB.x-x,y:pB.y-y};
    var dx = p2.x-p1.x;
    var dy = p2.y-p1.y;
    var dr = sqrt(sq(dx)+sq(dy));
    var D = p1.x*p2.y-p2.x*p1.y;
    var points = [];
    var sign = [1,-1];
    var delta = sq(r)*sq(dr)-sq(D);
    if(delta>=0){
        for(var i =0;i<2;i++){
            var int_x = (D*dy+sign[i]*(dy<0?-1:1)*dx*sqrt(delta))/sq(dr);
            var int_y = (-D*dx+sign[i]*abs(dy)*sqrt(delta))/sq(dr);
            points[points.length] = {x:int_x+x,y:int_y+y};
        }
    }
    return points;
};

var intersect_circle = function(pA,pB,x,y,r){
    var project = project_intersect_circle(pA,pB,x,y,r);
    var points = [];
    for(var p in project){
        if(inBounds(pA, pB, project[p])){
            points[points.length] = project[p];
        }
    }
    return points;
};

var checkCollisions = function(objA, objB){
    for(var a = 0; a<objA.length; a++){
        var a_p1 = objA[a];
        var a_p2 = objA[(a+1)%objA.length];
        var a_p2_h = {x:a_p1.x+1,y:a_p1.y};
        var count = 0;
        for(var b = 0; b<objB.length; b++){
            var b2 = (b+1)%objB.length;
            var b_p1 = objB[b];
            var b_p2 = objB[b2];
            var int = intersection(a_p1.x,a_p1.y,a_p2.x,a_p2.y,b_p1.x,b_p1.y,b_p2.x,b_p2.y);
            var int_h = intersection(a_p1.x,a_p1.y,a_p2_h.x,a_p2_h.y,b_p1.x,b_p1.y,b_p2.x,b_p2.y);
            if(inBounds(b_p1, b_p2, int_h) &&
                int_h.x>=a_p1.x){
                count++;
            }
            if(inBounds(a_p1, a_p2, int) &&
            inBounds(b_p1, b_p2, int)){
                return true;
            }
        }
        if(count%2===1){
            return true;
        }
    }
    return false;
};

var checkCollisions_inter = function(vertA, vertB, inter){
    for(var a = 0;a<vertA.length; a++){
        var p1_A = vertA[a];
        var p2_A = vertA[(a+1)%vertA.length];
        for(var b = 0;b<vertB.length;b++){
            var p1_B = vertB[b];
            var p2_B = vertB[(b+1)%vertB.length];
            var int = intersection(
                p1_A.x, p1_A.y,p2_A.x, p2_A.y,
                p1_B.x, p1_B.y,p2_B.x, p2_B.y);
            if(inBounds(p1_A, p2_A, int) && inBounds(p1_B, p2_B, int)){
                if(inter){
                    inter[0] = int;
                }
                return true;
            }
        }
    }
    return false;
};

var angleFromVertical = function(target, center){
    var d = distance(target, center);
    var angle = abs(asin((center.x-target.x)/d));
    if(target.x<center.x && target.y>center.y){angle = 180-angle;}
    if(target.x>center.x && target.y>center.y){angle += 180;}
    if(target.x>center.x && target.y<center.y){angle = 360-angle;}
    return Number.isNaN(angle) ? 0 : angle;
};

var angleBetween = function(a,b,c){
    var ac = {x: c.x-a.x, y: c.y-a.y};
    var bc = {x: c.x-b.x, y:c.y-b.y};
    var acbc = ac.x*bc.x + ac.y*bc.y;
    var mag = sqrt(sq(ac.x)+sq(ac.y)) * sqrt(sq(bc.x)+sq(bc.y));
    return acos(acbc/mag);
};

var getOffsetPoint = function(p1,p2,offset){
    var v = {x:p1.x-p2.x,y:p1.y-p2.y};
    var dv = dist(p1.x,p1.y,p2.x,p2.y);
    var u = {x:v.x/dv,y:v.y/dv};
    var x = p1.x + offset*u.x;
    var y = p1.y + offset*u.y;
    return {x:x,y:y};
};

var getIntersectPoints_C = function(p,ast,radius){
    var vert = ast.vertices;
    var nodes = [];
    for(var v =0; v<vert.length;v++){
        var p1 = vert[v];
        var p2 = vert[(v+1)%vert.length];
        var sd = distance(p1, p2);
        var ints = intersect_circle(p1,p2,p.x,p.y,radius);
        for(var i in ints){
            var angle = angleFromVertical(ints[i],p);
            var d = distance(ints[i], p1);
            nodes[nodes.length] = {point:ints[i], index:v, angle:angle, d:d, sd:sd, sortValue: angle};
        }
    }
    nodes.sort(function(a,b){return a.angle-b.angle;});
    return nodes;
};

var getIntersectPoints_P = function(ast,poly_v){
    var vert = ast.vertices;
    var nodes = [];
    for(var i=0; i<poly_v.length; i++){
        for(var v =0; v<vert.length;v++){
            var p1 = vert[v];
            var p2 = vert[(v+1)%vert.length];
            var p3 = poly_v[i];
            var p4 = poly_v[(i+1)%poly_v.length];
            var int = intersection(p1.x,p1.y,p2.x,p2.y,p3.x,p3.y,p4.x,p4.y);
            if(inBounds(p1,p2,int) && inBounds(p3,p4,int)){
                var slope = (p3.y-p4.y)/(p3.x-p4.x);
                var d = distance(int, p1);
                var sd = distance(p1, p2);
                nodes[nodes.length] = {point: int, index: v, slope: slope, p_index: i, d:d, sd: sd,  sortValue: i + distance(int, p3)/distance(p3,p4)};
            }
        }
    }
    nodes.sort(function(a,b){return a.sortValue - b.sortValue;});
    return nodes;
};

var createPairs_C = function(p,nodes,ast,radius){
    var pairs = [];
    var sign = [1,-1];
    var verts = ast.vertices;
    var n = 0;
    var p_count = 0;
    while(p_count < ceil(nodes.length/2)){
        var n1 = nodes[n];
        var found = false;
        for(var s in sign){
            var d = sign[s];
            var n2 = nodes[mod(n+d,nodes.length)];
            var a = angleBetween(n1.point,n2.point,p)/2;
            var test_p = [{
                x:p.x - radius*sin(n1.angle+d*a),
                y:p.y - radius*cos(n1.angle+d*a)
            }];
            if(checkCollisions(test_p,verts)){
                if(n1.index<n2.index || n1.index===n2.index && n1.d < n2.d){
                    pairs[pairs.length] = {p1:n1,p2:n2,dir:d,sortValue:n1.index+n1.d/n1.sd};
                }
                else{
                    pairs[pairs.length] = {p1:n2,p2:n1,dir:-d,sortValue:n2.index+n2.d/n2.sd};
                }
                var step = d > 0 ? 2 : 1;
                n = (n+step)%nodes.length;
                p_count++;
                found = true;
                break;
            }
        }
        if(!found){ n = (n+1)%nodes.length; p_count++;}
    }
    pairs.sort(function(a,b){return a.sortValue - b.sortValue;});
    return pairs;
};

var createPairs_P = function(nodes,ast,poly_v){
    var pairs = [];
    for(var n = 0; pairs.length < nodes.length/2;){
        var node = nodes[n];
        var next = poly_v[(node.p_index+1)%poly_v.length];
        var n2 = (n+1)%nodes.length;
        if(nodes[n2].p_index === node.p_index){
            next = nodes[n2].point;
        }
        var mid = {x: (node.point.x + next.x)/2, y: (node.point.y + next.y)/2};
        var dir = checkCollisions([mid], ast.vertices) ? 1 : -1;
        var node2 = nodes[mod(n+dir, nodes.length)];
        if(node.index<node2.index || node.index===node2.index && node.d < node2.d){
            pairs[pairs.length] = {p1: node, p2: node2 , dir: dir, sortValue: node.index + node.d/node.sd};
        }
        else{
            pairs[pairs.length] = {p1: node2, p2: node, dir: -dir, sortValue: node2.index + node2.d/node2.sd};
        }

        var step = dir > 0 ? 2 : 1;
        n = (n+step)%nodes.length;
    }
    pairs.sort(function(a,b){return a.sortValue - b.sortValue;});
    return pairs;
};

var createCut_C = function(start,end,dir,p,radius,rand){
    var step = 30;
    var diff;
    if(dir<0&&start.angle<end.angle){diff = start.angle+(360-end.angle);}
    else if(dir>0&&start.angle>end.angle){diff = end.angle+(360-start.angle);}
    else{diff = abs(start.angle-end.angle)%360;}
    var cut = [];
    cut[cut.length] = {x:start.point.x,y:start.point.y};
    for(var a=round(start.angle);diff>0; diff-=step){
        var x = p.x-(radius+random(-rand,0))*sin(a);
        var y = p.y-(radius+random(-rand,0))*cos(a);
        cut[cut.length] = {x:x,y:y};
        step = min(step,diff);
        a+=dir*step;
    }
    cut[cut.length] = {x:end.point.x,y:end.point.y};
    return cut;
};

var segmentLine = function(cut,p1,p2,rand,step){
    var d = dist(p1.x,p1.y,p2.x,p2.y);
    var iter = round(d/step);
    for(var i = 0;i<iter;i++){
        var p = getOffsetPoint(p1,p2,-step*i);
        cut[cut.length] = {x:p.x+random(-rand,rand),y:p.y+random(-rand,rand)};
    }
    return cut;
};

var createCut_P = function(start,end,dir,poly_v,rand){
    var cut = [];
    cut[cut.length] = {x:start.point.x,y:start.point.y};
    for(var i = (dir<0?start.p_index:(start.p_index+dir)%poly_v.length);
        i!==(dir<0?end.p_index:(end.p_index+dir)%poly_v.length);
        i = (i+dir<0?poly_v.length-1:(i+dir)%poly_v.length))
    {
        var p1 = cut[cut.length-1];
        var p2 = {x:poly_v[i].x,y:poly_v[i].y};
        cut = segmentLine(cut,p1,p2,rand,15);
        cut[cut.length] = p2;
    }
    var q1 = cut[cut.length-1];
    var q2 = end.point;
    cut = segmentLine(cut,q1,q2,rand);
    cut[cut.length] = {x:end.point.x,y:end.point.y};
    return cut;
};

var getClosestPoint = function(A,B,P){
    var AP = {x: P.x - A.x, y: P.y - A.y};
    var AB = {x: B.x - A.x, y: B.y - A.y};
    var magAB = sq(dist(A.x,A.y,B.x,B.y));
    var prodABAP = AP.x * AB.x + AP.y * AB.y;
    var normDist = prodABAP/magAB;
    if(normDist < 0){
        return A;
    }
    else if(normDist > 1){
        return B;
    }
    else{
        return {x: A.x + AB.x * normDist, y: A.y + AB.y * normDist};
    }
};

var optimizeBody = function(vert, tolerance){
    if(vert.length < 3){
        return vert;
    }
    if(!tolerance){
        tolerance = 1;
    }
    var newVert = [];
    var s = 0;
    var e = 2;
    for(; e <= vert.length; e++){
        var a = vert[s];
        var p = vert[e-1];
        var b = vert[e%vert.length];
        var c = getClosestPoint(a,b,p);
        var ang = angleBetween(a,b,p);
        var t = 1.05631*(-1/(pow(ang/150,12) + 1) + 1) *tolerance;
        if(dist(c.x, c.y, p.x, p.y) > t){
            newVert[newVert.length] = a;
            s = e-1;
        }
    }
    // The current anchor vertex must always be kept. The original only kept it when it was the very
    // last vertex, so a corner at the end of the list was dropped whenever the points after it
    // happened to lie along the line back to vert[0].
    newVert[newVert.length] = vert[s];
    return newVert;
};

var cutBody = function(body,cut,s,e,dir){
    var vert = [];
    var size = 0;
    if(s===e){
        var i0 = (s+1)%body.length;
        vert[vert.length] = {x:body[i0].x,y:body[i0].y};
        s++;
    }
    for(var i = (s+1)%body.length; i!==(e+1)%body.length; i = (i+1)%body.length){
        vert[vert.length] = {x:body[i].x,y:body[i].y};
    }
    for(var j = cut.length-1; j>=0; j--){
        vert[vert.length] = {x:cut[j].x,y:cut[j].y};
    }
    vert = optimizeBody(vert);
    if(vert.length>1){
        var center = calculateCentroid(vert);
        for(var v in vert){
            vert[v].radius = distance(center, vert[v]);
            vert[v].angle = angleFromVertical(center,vert[v]);
            size += vert[v].radius/10;
        }
        size /= vert.length;
        var ast = {
            x:center.x,
            y:center.y,
            xvel:0,
            yvel:0,
            rotationSpeed:0,
            vertices: vert,
            angle: 0,
            size: size
        };
        return ast;
    }
};

// Velocity a fragment must have so its centre of mass keeps following the parent's rigid-body motion:
// the parent's linear velocity plus the tangential velocity (omega x r) of the fragment's centroid
// about the parent's centre. Asteroid vertices sit at centre + r*(sin a, cos a) and a grows by
// rotationSpeed (deg/frame), so the tangential velocity of an offset (dx,dy) is omega*(dy,-dx).
// (The original computed this term but with the wrong sign and then zeroed it, so fragments of a
// spinning asteroid drifted away from where the whole rock would have carried them.)
var pieceVelocity = function(ast, cx, cy){
    var w = ast.rotationSpeed*PI/180;
    return {x: ast.xvel + w*(cy-ast.y), y: ast.yvel - w*(cx-ast.x)};
};

var deformBody = function(ast,shape,cuts,min){
    var minSize = !min ? 50 : min;
    var nodes = shape.getNodes(ast);
    var pairs = shape.getPairs(nodes,ast);
    var vert = [];
    var pair_i = 0;
    var astV = ast.vertices;
    var created = [];
    for(var v = 0;v<astV.length;v++){
        if(shape.outside(astV[v].x,astV[v].y)){
            vert[vert.length] = {x:astV[v].x,y:astV[v].y};
        }
        while(pair_i<pairs.length && pairs[pair_i].p1.index===v){
            var start = pairs[pair_i].p1;
            var end = pairs[pair_i].p2;
            var dir = pairs[pair_i].dir;
            var cut = shape.cut(start,end,dir);
            if(cuts){ cuts[cuts.length] = cut; }
            var next_p = getOffsetPoint(start.point,astV[v],0.001);
            if(shape.outside(next_p.x,next_p.y)){
                var newAst = cutBody(astV,cut,start.index,end.index,dir);
                if(newAst && calculateArea(newAst.vertices)>minSize){
                    var index;
                    do{
                        index = round(random(asteroidIndexBound));
                    }while(index in asteroids);
                    var pv = pieceVelocity(ast, newAst.x, newAst.y);
                    newAst.xvel = pv.x;
                    newAst.yvel = pv.y;
                    newAst.rotationSpeed = ast.rotationSpeed;
                    newAst.index = ast.index;
                    asteroids[index] = newAst;
                    created[created.length] = index;
                }
                v = end.index;
                if(start.index>end.index){
                    var temp = [];
                    for(var i = end.index+1; i<vert.length; i++){
                        temp[temp.length] = {x:vert[i].x,y:vert[i].y};
                    }
                    vert = temp;
                    v = astV.length;
                }
            }
            else{
                for(var ci in cut){
                    vert[vert.length] = {x:cut[ci].x,y:cut[ci].y};
                }
            }
            pair_i++;
        }
    }
    vert = optimizeBody(vert);
    if(vert.length>2){
        var center = calculateCentroid(vert);
        var size = 0;
        for(var vv in vert){
            vert[vv].radius = distance(center, vert[vv]);
            vert[vv].angle = angleFromVertical(center,vert[vv]);
            size += vert[vv].radius/10;
        }
        size /= vert.length;
        if(calculateArea(vert)>=minSize){
            var index2;
            do{
                index2 = round(random(asteroidIndexBound));
            }while(index2 in asteroids);
            var pv2 = pieceVelocity(ast, center.x, center.y);
            asteroids[index2] = {
                x:center.x,
                y:center.y,
                xvel:pv2.x,
                yvel:pv2.y,
                rotationSpeed:ast.rotationSpeed,
                vertices: vert,
                angle: ast.angle,
                size: size,
                index: ast.index
            };
            created[created.length] = index2;
        }
    }
    return created;
};

var makeExplosion = function(p,radius){
    var shape = {
        getNodes: function(a){return getIntersectPoints_C(p,a,radius);},
        getPairs: function(n,a){return createPairs_C(p,n,a,radius);},
        cut: function(s,e,d){return createCut_C(s,e,d,p,radius,8);},
        outside: function(px,py){return dist(px,py,p.x,p.y)>radius;}
    };
    for(var a in asteroids){
        var ast = asteroids[a];
        if(ast!==0){
            if(getIntersectPoints_C(p,ast,radius).length>0 || dist(ast.x, ast.y, p.x, p.y)<=radius){
                var created = deformBody(ast, shape);
                for(var ci in created){
                    var i = created[ci];
                    var mass = calculateArea(asteroids[i].vertices);
                    var force = pow(radius,3.3)/mass;
                    var vert = asteroids[i].vertices;
                    for(var v in vert){
                        var ang_b = angleBetween(p, vert[v], asteroids[i]);
                        var ang_v = angleFromVertical(p, asteroids[i]);
                        var d = dist(vert[v].x, vert[v].y, p.x, p.y);
                        var torque = vert[v].radius*radius*(1/sq(d))*sin(ang_b);
                        asteroids[i].rotationSpeed -= torque/mass;
                        asteroids[i].xvel += force*sin(ang_v)/sq(d);
                        asteroids[i].yvel += force*cos(ang_v)/sq(d);
                    }
                }
                var amount = PI*sq(radius)*0.01;
                var dv = (radius/10);
                var len = debris.length;
                for(var k = len; k<len+random(amount, amount+10); k++){
                    debris[k] = {
                        x:p.x,
                        y:p.y,
                        xvel: (player.powerups.pause>millis()?0:ast.xvel) + random(-dv,dv),
                        yvel: (player.powerups.pause>millis()?0:ast.yvel) + random(-dv,dv),
                        alive_time:millis(),
                        size:random(1,2)};
                }
                asteroids[a] = 0;
            }
        }
    }
    explosions[explosions.length] = {x: p.x, y: p.y, r: radius+2, t: millis(), d: 150, li: 0};
};

var drawPlayerPieces = function(){
    stroke(255, 255, 255);
    for(var p in player.playerPieces){
        line(player.playerPieces[p].x1, player.playerPieces[p].y1, player.playerPieces[p].x2, player.playerPieces[p].y2);
    }
};

var movePlayerPieces = function(){
    for(var i in player.playerPieces){
        var p = player.playerPieces[i];
        var rad = dist(p.x1, p.y1, p.x2, p.y2)/2;
        var center ={x:p.x1-(p.x1-p.x2)/2, y: p.y1-(p.y1-p.y2)/2};
        if(center.x<0){center.x = width;}
        if(center.x>width){center.x = 0;}
        if(center.y<0){center.y = height;}
        if(center.y>height){center.y = 0;}
        p.angle = (p.angle + p.rotation)%360;
        p.x1 = center.x-rad*sin(p.angle)+p.xvel;
        p.y1 = center.y-rad*cos(p.angle)+p.yvel;
        p.x2 = center.x-rad*sin(p.angle + 180)+p.xvel;
        p.y2 = center.y-rad*cos(p.angle + 180)+p.yvel;
        player.playerPieces[i] = p;
    }
};

var drawPlayerDeath = function(r,l){
    var piece_c = [];
    var center = {x:0,y:0};
    for(var p in player.playerPieces){
        var piece = player.playerPieces[p];
        var m_x = piece.x1-(piece.x1-piece.x2);
        var m_y = piece.y1-(piece.y1-piece.y2);
        var pc = {x:m_x, y: m_y};
        piece_c[piece_c.length] = pc;
        center.x += pc.x;
        center.y += pc.y;
    }
    center.x /= piece_c.length;
    center.y /= piece_c.length;
    var avg = 0;
    for(var q in piece_c){
        var c = [];
        var d = dist(center.x, center.y, piece_c[q].x, piece_c[q].y);
        if(d<200){
            avg += d;
            addChainNode(c,center);
            addChainNode(c,piece_c[q]);
            sparkChain(c);
        }
    }
    avg /= piece_c.length;
    var m = 6*(r/l);
    var extra = random(0,m);
    for(var i = 0; i<extra; i++){
        var c2 = [];
        var pp = {
            x:center.x+random(-m*avg,m*avg),
            y:center.y+random(-m*avg,m*avg)
        };
        addChainNode(c2,center);
        addChainNode(c2,pp);
        sparkChain(c2);
    }
    return avg > 50;
};

var moveDebris = function(){
    for(var d in debris){
        if(!debris[d]){ continue; }
        debris[d].x += debris[d].xvel;
        debris[d].y += debris[d].yvel;
        if(debris[d].x<0){debris[d].x = width;}
        if(debris[d].x>width){debris[d].x = 0;}
        if(debris[d].y<0){debris[d].y = height;}
        if(debris[d].y>height){debris[d].y = 0;}
    }
};

var despawnDebris = function(){
    for(var d in debris){
        if(debris[d]!==0 && debris[d].alive_time + debrisLifeTime + random(-2000, 2000) < millis()){
            debris[d] = 0;
        }
    }
};

var drawDebris = function(){
    for(var d in debris){
        if(!debris[d]){ continue; }
        strokeWeight(debris[d].size);
        point(debris[d].x, debris[d].y);
    }
    strokeWeight(1);
};

var newPowerup = function(){
    if(powerupToggle){
        var index = floor(random(0,totalWeight));
        var t;
        for(var p in powerup_types){
            if(powerup_types[p].seqWeight>index &&
                (powerup_types[p].seqWeight - powerup_types[p].weight)<=index){
                t = powerup_types[p];
            }
        }
        var start = [{x:0,y:random(0,height)},{x:width,y:random(0,height)},
                    {x:random(0,width),y:0},{x:random(0,width),y:height}];
        index = floor(random(0, 4));
        powerups[powerups.length] = {
            x: start[index].x,
            y: start[index].y,
            dv: 2,
            angle: random(0, 360),
            type: t.type,
            letter: t.letter,
            radius: 15
        };
    }
};

var drawPowerups = function(){
    textSize(9);
    stroke(255, 255, 255);
    for(var p in powerups){
        fill(0, 0, 0);
        ellipse(powerups[p].x, powerups[p].y, powerups[p].radius, powerups[p].radius);
        fill(255, 255, 255);
        text(powerups[p].letter, powerups[p].x-3, powerups[p].y+4);
    }
};

var drawTimers = function(){
    var x = width - 20;
    var y = 20;
    var count = 0;
    textSize(9);
    stroke(158, 158, 158);
    strokeWeight(1);
    for(var p in player.powerups){
        if(player.powerups[p]>millis()){
            fill(158, 158, 158);
            arc(x, y, 20, 20, 1, (player.powerups[p] - millis())/powerup_types[count].duration*360);
            fill(255, 255, 255);
            text(powerup_types[count].letter, x - 3, y + 4);
            if(dev){
                var t = player.powerups[p] - millis();
                fill(255, 0, 0);
                text(Math.round(t), x-textWidth(Math.round(t))-15, y+5);
            }
            y += 30;
        }
        count += 1;
    }
};

var movePowerups = function(){
    for(var p in powerups){
        var boost = 0;
        if(!player.dead && player.powerups.magnet>millis()){
            var d = dist(player.x, player.y, powerups[p].x, powerups[p].y);
            var range = 100;
            var maxR = 45;
            var strength = exp(-d/range);
            var ap = angleFromVertical(player, powerups[p]);
            powerups[p].rotation = maxR*strength;
            powerups[p].angle = turnTowards(powerups[p], ap);
            boost = strength*3;
        }
        powerups[p].x -= (powerups[p].dv+boost) * sin(powerups[p].angle);
        powerups[p].y -= (powerups[p].dv+boost) * cos(powerups[p].angle);
        if(powerups[p].x<0){powerups[p].x = width;}
        if(powerups[p].x>width){powerups[p].x = 0;}
        if(powerups[p].y<0){powerups[p].y = height;}
        if(powerups[p].y>height){powerups[p].y = 0;}
    }
};

var checkPowerupCollision = function(){
    var vert = player.vertices;
    for(var p in powerups){
        if(!powerups[p]){ continue; }
        for(var v in vert){
            if(dist(vert[v].x,vert[v].y,powerups[p].x,powerups[p].y)<powerups[p].radius/2){
                for(var t in powerup_types){
                    if(powerups[p].type === powerup_types[t].type){
                        player.powerups[powerups[p].type] = millis() + powerup_types[t].duration;
                    }
                }
                powerups[p] = 0;
                break;
            }
        }
    }
};

var newMissile = function(side){
    var ang = random(0, 360);
    var vel = 3;
    missiles[missiles.length] = {
        x: player.x,
        y: player.y,
        xvel: player.xvel - vel*sin(ang),
        yvel: player.yvel - vel*cos(ang),
        angle: ang,
        rotation: 15,
        dv: 0.5,
        vert:[]
    };
};

var moveMissiles = function(){
    var targets = asteroids;
    if(player.powerups.missile > millis()){
        var values = Object.keys(asteroids).map(function(key){
            return asteroids[key];
        });
        values = values.sort(function(a,b){return dist(a.x, a.y, player.x, player.y) - dist(b.x, b.y, player.x, player.y);});

        var r = 200;
        var n = 1;
        if(values.length > 0){
            var d = dist(player.x, player.y, values[0].x, values[0].y);
            n = max(floor(6/((r/2)/(d-(r/2))+1)+1),1);
        }

        targets = values.slice(0, min(values.length, n));

        if(dev && !player.dead && !menu){
            noFill();
            stroke(255, 0, 0);
            ellipse(player.x, player.y, r*2, r*2);
            for(var t in targets){
                stroke(0, 255, 255, 100);
                line(player.x, player.y, targets[t].x, targets[t].y);
            }
        }
    }

    for(var m in missiles){
        var target = 0;
        for(var t2 in targets){
            if(target === 0 || dist(targets[t2].x, targets[t2].y, missiles[m].x, missiles[m].y) < dist(target.x, target.y, missiles[m].x, missiles[m].y)){
                target = {x: targets[t2].x, y: targets[t2].y};
            }
        }
        var dp = {x: missiles[m].x + missiles[m].xvel, y: missiles[m].y + missiles[m].yvel};
        var ints = project_intersect_circle(target, missiles[m], dp.x, dp.y, missiles[m].dv);
        var targetAng = missiles[m].angle;
        var p;
        if(ints.length === 0){
            p = getClosestPoint(target, missiles[m], dp);
            targetAng = angleFromVertical(p, dp);
        }
        else{
            p = ints[0];
            if(ints.length > 1){
                if(dist(ints[1].x, ints[1].y, target.x, target.y) < dist(p.x, p.y, target.x, target.y)){
                    p = ints[1];
                }
            }
            targetAng = angleFromVertical(p, dp);
        }

        var angle = missiles[m].angle%360;
        if(dev){
            stroke(255, 0, 0, 100);
            line(missiles[m].x, missiles[m].y, target.x, target.y);
        }

        missiles[m].angle = turnTowards(missiles[m], targetAng);
        missiles[m].xvel += -missiles[m].dv*sin(missiles[m].angle);
        missiles[m].yvel += -missiles[m].dv*cos(missiles[m].angle);
        missiles[m].x += missiles[m].xvel;
        missiles[m].y += missiles[m].yvel;
        if(missiles[m].x<0){missiles[m].x = width;}
        if(missiles[m].x>width){missiles[m].x = 0;}
        if(missiles[m].y<0){missiles[m].y = height;}
        if(missiles[m].y>height){missiles[m].y = 0;}
        var x = missiles[m].x;
        var y = missiles[m].y;
        angle = missiles[m].angle;
        missiles[m].vert = [{x:x-5*sin(angle),y:y-5*cos(angle)},
                            {x:x-3*sin(angle-135),y:y-3*cos(angle-135)},
                            {x:x-3*sin(angle+135),y:y-3*cos(angle+135)}];
        var dv = 2;
        for(var i = 0;i<random(1,4);i++){
            debris[debris.length] = {
                x:missiles[m].x,
                y:missiles[m].y,
                xvel:random(-dv,dv)+missiles[m].dv*sin(missiles[m].angle)*2,
                yvel:random(-dv,dv)+missiles[m].dv*cos(missiles[m].angle)*2,
                alive_time:millis()-(debrisLifeTime-50),
                size:random(1,3)
            };
        }
    }
};

var drawMissiles = function(){
    fill(255,255,255);
    stroke(255, 255, 255);
    for(var m in missiles){
        beginShape();
        for(var v in missiles[m].vert){
            vertex(missiles[m].vert[v].x,missiles[m].vert[v].y);
        }
        vertex(missiles[m].vert[0].x,missiles[m].vert[0].y);
        endShape();
    }
};

var checkMissileCollisions = function(){
    var collision = false;
    for(var m in missiles){
        for(var a in asteroids){
            if(asteroids[a]!==0){
                if(dist(missiles[m].vert[0].x,missiles[m].vert[0].y,asteroids[a].x,asteroids[a].y)<= asteroids[a].size * 20){
                    if(checkCollisions(missiles[m].vert,asteroids[a].vertices)){
                        makeExplosion(missiles[m],25);
                        missiles[m] = 0;
                        player.score+=5;
                        collision = true;
                        break;
                    }
                }
            }
        }
    }
    if(collision){
        asteroids = condenseMap(asteroids);
        missiles = condenseTable(missiles);
    }
};

var checkLaserCollisions = function(){
    var collision = false;
    for(var l in lasers){
        if(!lasers[l]){ continue; }
        for(var a in asteroids){
            if(asteroids[a]!==0){
                if(dist(asteroids[a].x,asteroids[a].y,lasers[l].x,lasers[l].y) <= asteroids[a].size * 20){
                    if(checkCollisions([lasers[l]],asteroids[a].vertices)){
                        player.score += 10;
                        var radius = lasers[l].size*17;
                        makeExplosion(lasers[l],radius);
                        lasers[l] = 0;
                        collision = true;
                        break;
                    }
                }
            }
        }
    }
    if(collision){
        asteroids = condenseMap(asteroids);
        lasers = condenseTable(lasers);
    }
};

var calculateIntercept = function(target, source){
    var v_dot = function(a, b){ return a.x*b.x+a.y*b.y; };
    var v_sub = function(a, b){ return {x: a.x-b.x, y: a.y-b.y}; };
    var v_add = function(a, b){ return {x: a.x+b.x, y: a.y+b.y}; };
    var v_mult = function(a, x){ return {x: a.x*x, y: a.y*x}; };

    var t_vel = {x: target.xvel, y: target.yvel};
    var a = Math.pow(laserSpeed,2) - v_dot(t_vel, t_vel);
    var b = -2*v_dot(t_vel,v_sub(target, source));
    var c = -v_dot(v_sub(target, source), v_sub(target, source));

    var root = (-b + Math.sqrt(b*b - 4*a*c))/(2*a);
    if(root < 0){return 0;}

    return v_add(target, v_mult(t_vel, root));
};

var targetInterior = function(target, center, percent){
    var p = {x: target.vert[0].x, y: target.vert[0].y};
    var n;
    for(var v in target.vert){
        var a = target.vert[v].angle+target.rt*1;
        var tx = (target.x+target.xvel)+sin(a)*target.vert[v].radius;
        var ty = (target.y+target.yvel)+cos(a)*target.vert[v].radius;
        if(dist(p.x, p.y, center.x, center.y)> dist(tx, ty, center.x, center.y)){
            p.x = target.vert[v].x;
            p.y = target.vert[v].y;
            n = v;
        }
    }
    var c = {x:p.x, y:p.y};
    for(var w in target.vert){
        if(w!==n){
            var p1 = getOffsetPoint(p, target.vert[w], -0.1);
            var p2 = getOffsetPoint(target.vert[w], p, -0.1);
            if(checkCollisions([getOffsetPoint(p, target.vert[w], -0.1)], target.vert) && !checkCollisions_inter([p1,p2], target.vert) && dist(p.x,p.y,target.vert[w].x,target.vert[w].y) <= dist(p.x,p.y,target.x,target.y)){
                c.x = (c.x+target.vert[w].x)/2;
                c.y = (c.y+target.vert[w].y)/2;
            }
        }
    }
    return getOffsetPoint(p, target, -dist(p.x,p.y,c.x,c.y)*percent);
};

var contains = function(array, elem){
    for(var x in array){
        if(array[x] === elem){
            return true;
        }
    }
    return false;
};

var moveAuto_t = function(){
    var target = 0;
    var scale = auto_t.scale;
    var internal = 0;
    var maxRad = 0;
    var checked = [];
    var guard = 0;
    do {
        var index = -1;
        for(var a in asteroids){
            var size = asteroids[a].size*10;
            var xsign = abs(asteroids[a].xvel)/asteroids[a].xvel;
            var ysign = abs(asteroids[a].yvel)/asteroids[a].yvel;
            if(target===0 ||
            dist(target.x+target.xvel*scale, target.y+target.yvel*scale, player.x, player.y) >
            max(dist(asteroids[a].x+max(xsign*size,asteroids[a].xvel*scale), asteroids[a].y+max(ysign*size,asteroids[a].yvel*scale), player.x, player.y),asteroids[a].size*10) &&
            !contains(checked, a)){
                target = asteroids[a];
                index = a;
            }
        }
        if(index < 0 ) { return; }
        checked[checked.length+1] = index;
        target = {
            x: target.x,
            y: target.y,
            xvel: player.powerups.pause>millis()?0:target.xvel,
            yvel: player.powerups.pause>millis()?0:target.yvel,
            size: target.size,
            vert: target.vertices,
            rt: target.rotationSpeedr
        };
        target.x -= target.xvel;
        target.y -= target.yvel;

        maxRad = 0;
        for(var v in target.vert){
            maxRad = Math.max(target.vert[v].radius, maxRad);
        }

        if(dist(target.x, target.y, player.x, player.y)<120){
            var perc = 0.8;
            var p = targetInterior(target, player, perc);
            target.x = p.x;
            target.y = p.y;
            maxRad *= perc;
            internal = {x: p.x, y: p.y};
        }

        target = calculateIntercept(target, player);
    }while(target === 0 && ++guard < 20);
    if(target === 0){ return; }

    var maxerr = 0.90*maxRad;
    var aa = angleFromVertical(target,player);
    auto_t.angle = turnTowards(auto_t, aa);
    var ae = atan(maxerr/distance(target,player));
    auto_t.fire = abs(aa-auto_t.angle)<ae;
    if(dev){
        stroke(255, 0, 0);
        line(target.x-2,target.y,target.x+2,target.y);
        line(target.x,target.y-2,target.x,target.y+2);

        noFill();
        if(internal !== 0){
            strokeWeight(3);
            point(internal.x, internal.y);
            strokeWeight(1);
        }

        var l = auto_t.bLength+auto_t.radius+5;
        line(player.x, player.y, player.x-l*sin(aa-ae), player.y-l*cos(aa-ae));
        line(player.x, player.y, player.x-l*sin(aa+ae), player.y-l*cos(aa+ae));

        aa = -1*(aa-180);
        arc(player.x,player.y,l*2,l*2,(aa-ae)+90,(aa+ae)+90);

        stroke(255, 255, 255);
    }
};

var spawnInitialAsteroids = function(){
    var dv = velocity;
    for(var i=0;i<numAsteroids;i++){
        var start = [{x:0,y:random(0,height)},{x:width,y:random(0,height)},
                    {x:random(0,width),y:0},{x:random(0,width),y:height}];
        var index = floor(random(0, 4));
        newAsteroid(start[index].x,start[index].y,spawnSize,random(-dv,dv), random(-dv,dv));
    }
};

var RNG_STARS = null;
var drawBackground = function(){
    // (the WebGL clear happens in gFlush)
    stroke(255, 255, 255);
    fill(255, 255, 255);
    var rng = new RNG(seed);
    for(var i=0;i<70;i++){
        var w = rng.nextInt()%width;
        var h = rng.nextInt()%height;
        strokeWeight(rng.nextInt()%3);
        point(w,h);
    }
};

var distEdge = function(x,y,dir){
    var edges = [
        {x:0,y:0},
        {x:width+0.01,y:0},
        {x:width,y:height},
        {x:0-0.01,y:height}
    ];
    var laser = [
        {x: x, y: y},
        {x: x-1000*sin(dir), y:y-1000*cos(dir)}
    ];
    var int = [];
    checkCollisions_inter(edges, laser, int);
    if(!int[0]){ return width; }
    return dist(x, y, int[0].x, int[0].y);
};

var drawMegaLaser = function(x,y,radius,vertices){
    stroke(255, 255, 255);
    fill(255, 255, 255);
    ellipse(x, y, radius*2, radius*2);
    beginShape();
    for(var v in vertices){
        vertex(vertices[v].x,vertices[v].y);
    }
    vertex(vertices[0].x,vertices[0].y);
    endShape();
    var dv = 0.9;
    var de = distEdge(player.x,player.y, player.angle+0.001)*0.9;
    for(var i=0;i<5*de/width*2;i++){
        var d = random(0, de);
        debris[debris.length] = {
                    x:x - d*sin(player.angle),
                    y:y - d*cos(player.angle),
                    xvel:random(-dv,dv),
                    yvel:random(-dv,dv),
                    alive_time:millis()-(debrisLifeTime-900),
                    size:random(1,2)
                };
    }
};

var checkMegaLaserCollisions =function(x,y,vertices,radius){
    var condense = false;
    var pt = {x:x, y:y};
    var polygon = {
        getNodes: function(a){return getIntersectPoints_P(a,vertices);},
        getPairs: function(n,a){return createPairs_P(n,a,vertices);},
        cut: function(s,e,d){return createCut_P(s,e,d,vertices,1);},
        outside: function(px,py){return !checkCollisions([{x:px,y:py}],vertices);}
    };
    var circle = {
        getNodes: function(a){return getIntersectPoints_C(pt,a,radius);},
        getPairs: function(n,a){return createPairs_C(pt,n,a,radius);},
        cut: function(s,e,d){return createCut_C(s,e,d,pt,radius,0);},
        outside: function(px,py){return dist(px,py,x,y)>radius;}
    };
    var indexes = Object.keys(asteroids);

    for(var i in indexes){
        var ast = asteroids[indexes[i]];
        if(ast!==0 && ast!==undefined){
            var cuts = [];
            var contact = false;
            if(checkCollisions(ast.vertices, vertices)){
                deformBody(ast,polygon,cuts);
                contact = true;
            }
            else if(getIntersectPoints_C(pt,ast,shieldRadius).length>0){
                deformBody(ast,circle,cuts);
                contact = true;
            }
            if(contact){
                var dv = sqrt(sq(ast.xvel)+sq(ast.yvel))/1.5;
                var rdv = 1;
                for(var c in cuts){
                    for(var p = 0; p<cuts[c].length-1;p++){
                        var r = random(3,5);
                        var s = dist(cuts[c][p].x,cuts[c][p].y,cuts[c][p+1].x,cuts[c][p+1].y)/r;
                        var av = angleFromVertical(ast,player);
                        var angle = player.angle+(av>abs(player.angle)?-90:90) + random(-15,15);
                        for(var a = 0;a<r;a++){
                            var op= getOffsetPoint(cuts[c][p],cuts[c][p+1],-s*a);
                            debris[debris.length] = {
                                x:op.x,
                                y:op.y,
                                xvel: dv*sin(angle)+random(-rdv,rdv),
                                yvel: dv*cos(angle)+random(-rdv,rdv),
                                alive_time:millis()-3500+1000*random(-1,1),
                                size:random(1,2)
                            };
                        }
                    }
                }
                asteroids[indexes[i]] = 0;
                player.score+=5;
                condense = true;
            }
        }
    }
    if(condense){
        asteroids = condenseMap(asteroids);
    }
};

var inChain = function(index, chain){
    for(var i in chain){
        if(chain[i].index===index){
            return true;
        }
    }
    return false;
};

var cutChain = function(chain, cut){
    var temp = [];
    for(var i = 0;i<cut; i++){
        temp[i] = chain[i];
    }
    return temp;
};

var checkChain = function(chain, maxDist){
    for(var i = 0; i<chain.length; i++){
        if(!(chain[i].index in asteroids)){
            return cutChain(chain, i);
        }
        chain[i].x = asteroids[chain[i].index].x;
        chain[i].y = asteroids[chain[i].index].y;
        if(i+1<chain.length){
            if(!(chain[i+1].index in asteroids)){
                return cutChain(chain, i+1);
            }
            chain[i+1].x = asteroids[chain[i+1].index].x;
            chain[i+1].y = asteroids[chain[i+1].index].y;
            if(dist(chain[i].x, chain[i].y, chain[i+1].x, chain[i+1].y)>maxDist){
                return cutChain(chain, i+1);
            }
        }
    }
    return chain;
};

var moveZap = function(maxDist){
    if(dist(zap.x, zap.y, player.x, player.y)<maxDist){
        zap.x -= zap.dv*sin(zap.angle);
        zap.y -= zap.dv*cos(zap.angle);
        var jumpDist = 30;
        for(var a in asteroids){
            if(dist(asteroids[a].x, asteroids[a].y, zap.x, zap.y)<jumpDist*asteroids[a].size){
                if(dev){
                    var d = jumpDist*asteroids[a].size;
                    stroke(255, 0, 0);
                    noFill();
                    ellipse(asteroids[a].x,asteroids[a].y,d,d);
                }
                zapChain = [];
                addChainNode(zapChain, asteroids[a], a);
                return true;
            }
        }
    }else{
        zap = 0;
        return false;
    }
};

var zapAsteroids = function(chain){
    var cut = [{x:player.x,y:player.y}].concat(chain);
    var ang = angleFromVertical(cut[cut.length-1],cut[cut.length-2])+random(-15,15);
    var last = chain[chain.length-1];
    cut[cut.length] = {x:last.x-100*sin(ang), y: last.y-100*cos(ang)};
    for(var c = cut.length-2; c>0; c--){
        cut[cut.length] = {x: cut[c].x, y: cut[c].y};
    }
    var shape = {
        getNodes: function(a){return getIntersectPoints_P(a,cut);},
        getPairs: function(n,a){return createPairs_P(n,a,cut);},
        cut: function(s,e,d){return createCut_P(s,e,d,cut,0);},
        outside: function(px,py){return true;}
    };
    var zexplosions = [];
    var dx = 10;
    for(var k in chain){
        var ast = asteroids[chain[k].index];
        deformBody(ast,shape);
        zexplosions[zexplosions.length] = {x: ast.x + random(-dx,dx), y: ast.y + random(-dx,dx)};
        player.score+=10;
        asteroids[chain[k].index] = 0;
    }
    asteroids = condenseMap(asteroids);
    for(var e in zexplosions){
        makeExplosion(zexplosions[e], 20);
    }
    asteroids = condenseMap(asteroids);
};

var chainZaps = function(maxDist, arch){
    zapChain = checkChain(zapChain, maxDist+200);
    if(zapChain.length===0 || dist(zapChain[0].x, zapChain[0].y, player.x, player.y)>maxDist+200){
        zapChain = 0;
        zap = 0;
        return false;
    }
    if(arch<millis()){
        zapAsteroids(zapChain);
        asteroids = condenseMap(asteroids);
        zapChain = 0;
        zap = 0;
        return false;
    }
    var found = false;
    var last = zapChain[zapChain.length-1];
    for(var a in asteroids){
        var ast = asteroids[a];
        if(!inChain(a,zapChain)){
            if(dist(last.x, last.y, ast.x, ast.y) <= maxDist){
                addChainNode(zapChain, asteroids[a], a);
                found = true;
                break;
            }
        }
    }
    if(zapChain.length >= 10){
        arch = millis();
        found = false;
    }
    return found;
};

var getTotalAsteroids = function(){
    var total = 0;
    for(var a in asteroids){
        total += asteroids[a].size;
    }
    return total;
};

// Dev overlay (toggle with the near-invisible square in the bottom-right corner of the menu)
var drawGraph = function(points,res,x,y,times){
    textFont('Arial',10);
    var w = 150;
    var h = 50;
    var stats = [
        '('+times.min +', '+ times.avg+', '+ times.max +') ms',
        Object.keys(asteroids).length+' ['+round(getTotalAsteroids())+' , '+numAsteroids*spawnSize+']',
        '' + (function(){ var n = 0; for(var a in asteroids){ n += asteroids[a].vertices.length; } return n; })(),
        '' + debris.length,
        '' + lasers.length
    ];
    stroke(255, 0, 0);
    fill(255, 0, 0);
    strokeWeight(1);
    if(points.length > 0){
        var minValue = points[0];
        var avg = points[0];
        for(var i = 0; i < points.length; i++){
            avg = (avg + points[i]) / 2;
            minValue = max(0, min(minValue, points[i]));
        }
        minValue = round(min(3*avg/5, minValue));
        var maxValue = round(avg+(avg-minValue));
        avg = round(avg);

        text('FPS ['+points[points.length-1]+']',x,y);
        if(avg>0){
            text(avg,x-textWidth(avg)-1,y+h/2+4);
            line(x,y+h/2,x+4,y+h/2);
            text(maxValue,x-textWidth(avg)-1,y+4);
            line(x,y,x+4,y);
            text(minValue,x-textWidth(avg)-1,y+h+4);
            line(x,y+h,x+4,y+h);
        }
        noStroke();
        fill(255, 255, 255, 10);
        rect(x,y,w,h);
        stroke(255, 0, 0);
        noFill();
        var pts = [];
        var span = Math.max(1, maxValue - minValue);
        for(var k = 0; k < points.length && k <= res; k++){
            var v = points[points.length - 1 - k];
            var yy = Math.min(y + h, Math.max(y, y + h - h * (v - minValue) / span));
            pts.push({x: x + w - k * (w / res), y: yy});
        }
        gPolyline(pts, false, 1, _stroke);
        // red underfill beneath the curve
        if(pts.length > 1){
            var area = [{x: x + w, y: y + h}].concat(pts);
            area.push({x: pts[pts.length-1].x, y: y + h});
            gPolyFill(area, [255, 0, 0, 75]);
        }
    }
    fill(255, 0, 0);
    stroke(255, 0, 0);
    text(mode,x+w-textWidth(mode),y+h+10);
    line(x,y,x,y+h);
    line(x,y+h,x+w,y+h);
    for(var s = 0; s < stats.length; s++){
        text(stats[s],x,y+h+10+s*10);
    }
};

var disableButtons = function(state){
    for(var g in buttonGroups){
        buttonGroups[g].disableAll(true);
    }
};

var drawMenu = function(){
    fill(255,255,255);
    textFont('Arial Bold',48);
    textAlign(CENTER, CENTER);
    text('ASTEROIDS',width/2,70);
    textAlign(LEFT);
    for(var g in buttonGroups){
        buttonGroups[g].drawAll();
    }
};

var setMode = function(m){
    mode = m;
    asteroids = {};
    spawnSize = presets[m].size;
    numAsteroids = presets[m].asteroids;
    numPowerups = presets[m].powerups;
    velocity = presets[m].velocity;
    spawnInitialAsteroids();
};

var resetGame = function(){
    asteroids = {};
    lasers = [];
    debris = [];
    powerups = [];
    missiles = [];
    nanobots = [];
    explosions = [];
    zap = 0;
    zapChain = 0;
    player = {
        x:width/2,
        y:height/2,
        xvel:0,
        yvel:0,
        angle:0,
        prev_angle:0,
        rotation:0,
        score:0,
        charge:0,
        megaLaserDist: 18,
        thrust:false,
        dead:false,
        playerPieces:[],
        powerups:{}
    };
    auto_t = {
        angle:0,
        rotation: 10,
        radius: 4,
        bLength: 7,
        scale: 15,
        fire: false
    };
    for(var p in powerup_types){
        player.powerups[powerup_types[p].type]=0;
    }
    opaq = 255;
    spawnInitialAsteroids();
    reset = false;
    seed = random()*100000;
    for(var b in secretButtons.buttons){
        if(secretButtons.buttons[b].toggled && secretButtons.buttons[b].powerup){
            var type;
            for(var q in powerup_types){
                if(powerup_types[q].letter===secretButtons.buttons[b].text){
                    type = powerup_types[q].type;
                }
            }
            player.powerups[type] = millis()+10000000;
        }
    }
    powerup = millis();
};

var anonFunc = function(m){
    return function(){setMode(m);};
};

var checkPlayerCollision = function(i){
    if(checkCollisions(player.vertices,asteroids[i].vertices)){
        player.dead = true;
        var extreme = player.powerups.laser>millis() || player.powerups.zap>millis() || player.powerups.emitter>millis() || player.powerups.defenselaser>millis();
        var dv = extreme ? 5:2;
        for(var k = 0; k<4; k++){
            var j = k+1%player.vertices.length;
            var p = {x1:player.vertices[k].x, y1:player.vertices[k].y,
                    x2:player.vertices[j].x, y2:player.vertices[j].y};
            var rad = dist(p.x1, p.y1, p.x2, p.y2)/2;
            var center ={x:p.x1-(p.x1-p.x2)/2, y: p.y1-(p.y1-p.y2)/2};
            var a = asin((center.x-p.x1)/rad);
            player.playerPieces[k] = {
                x1:p.x1, y1:p.y1, x2:p.x2, y2:p.y2,
                rotation:random(-30,30),
                angle:a,
                xvel:player.xvel-(player.xvel-asteroids[i].xvel)/1.05+random(-dv,dv),
                yvel:player.yvel-(player.yvel-asteroids[i].yvel)/1.05+random(-dv,dv)
            };
        }
        var dx = player.xvel - asteroids[i].xvel;
        var dy = player.yvel - asteroids[i].yvel;
        asteroids[i].xvel = asteroids[i].xvel*(1 - 1/pow(asteroids[i].size+1,2))+player.xvel*(1/pow(asteroids[i].size+1,3));
        asteroids[i].yvel = asteroids[i].yvel*(1 - 1/pow(asteroids[i].size+1,2))+player.yvel*(1/pow(asteroids[i].size+1,3));
        var r = extreme ? 25 : max(12,20 * sqrt(sq(dx)+sq(dy))/maxSpeed);
        makeExplosion(player,r);
        asteroids = condenseTable(asteroids);
        var len = debris.length;
        for(var d = len; d<len+15; d++){
            debris[d] = {
                x:player.x,
                y:player.y,
                xvel:player.xvel+random(-dv,dv),
                yvel:player.yvel+random(-dv,dv),
                alive_time:millis(),
                size:random(1,3)};
        }
        dead = millis();
    }
};

var checkShieldCollision = function(i){
    var radius = shieldRadius+2;
    var shape = {
        getNodes: function(a){return getIntersectPoints_C(player,a,radius);},
        getPairs: function(n,a){return createPairs_C(player,n,a,radius);},
        cut: function(s,e,d){return createCut_C(s,e,d,player,radius,0);},
        outside: function(px,py){return dist(px,py,player.x,player.y)>radius;}
    };

    if(getIntersectPoints_C(player,asteroids[i],shieldRadius).length>0){
        var cuts = [];
        var newAsts = deformBody(asteroids[i],shape,cuts);
        var dv = 1.5 * sqrt(sq(player.xvel-asteroids[i].xvel)+sq(player.yvel-asteroids[i].yvel))/7;
        var fx=0;
        var fy=0;
        for(var c in cuts){
            for(var p = 0; p<cuts[c].length-2;p++){
                var r = random(1,3);
                var s = dist(cuts[c][p].x,cuts[c][p].y,cuts[c][p+1].x,cuts[c][p+1].y)/r;
                for(var a = 0;a<r;a++){
                    var op= getOffsetPoint(cuts[c][p],cuts[c][p+1],-s*a);
                    var angle = angleFromVertical(player,op)+random(-15,15);
                    debris[debris.length] = {
                        x:op.x,
                        y:op.y,
                        xvel: dv*sin(angle) + player.xvel,
                        yvel: dv*cos(angle) + player.yvel,
                        alive_time:millis()-4500+1000*random(-1,1),
                        size:random(1,2)
                    };
                }
                var resist = 80;
                var angle2 = angleFromVertical(player,cuts[c][p]);
                var p_angle = angleFromVertical(asteroids[i],cuts[c][p]);
                var v = 2*PI*dist(asteroids[i].x,asteroids[i].y,cuts[c][p].x,cuts[c][p].y)*asteroids[i].rotationSpeed/360;
                fx -= sin(angle2) * abs(player.xvel-(player.powerups.pause>millis()?0:(asteroids[i].xvel+v*sin(p_angle+90))))/resist ;
                fy -= cos(angle2) *abs(player.yvel-(player.powerups.pause>millis()?0:(asteroids[i].yvel+v*cos(p_angle+90))))/resist ;
            }
        }
        player.xvel += fx;
        player.yvel += fy;
        for(var n in newAsts){
            asteroids[newAsts[n]].xvel -= fx/(asteroids[i].size);
            asteroids[newAsts[n]].yvel -= fy/(asteroids[i].size);
        }
        asteroids[i] = 0;
        player.score+=1;
        asteroids = condenseMap(asteroids);
    }
};

var thrust = function(position, angle, offset, intensity){
    angle = angle ? angle : 0.01;
    if(random(10)> 10 * (1-intensity)){
        var dv = 4;
        debris[debris.length] = {
            x:position.x-offset*sin(angle),
            y:position.y-offset*cos(angle),
            xvel:player.xvel-sin(angle)*random(-0.5,dv),
            yvel:player.yvel-cos(angle)*random(-0.5,dv),
            alive_time:millis()-(debrisLifeTime-700),
            size:random(1,2)};
    }
};

var newNanobot = function(){
    var t = 0;
    for(var p in powerup_types){
        if(powerup_types[p].type==='nanobots'){
            t = powerup_types[p].duration;
            break;
        }
    }
    var d = random(0,360);
    var v = random(7,10);
    nanobots[nanobots.length] = {
        x: player.x,
        y: player.y,
        xvel: player.xvel + v * sin(d),
        yvel: player.yvel + v * cos(d),
        xacc: 0,
        yacc: 0,
        angle: d,
        radius: 8,
        aliveTill: millis() + t + random(-1000,1000),
        rotation: 130,
        maxVel: 6,
        acc: 1.50
    };
};

var moveNanobot = function(n){
    var nano = nanobots[n];
    nano.xacc = -nano.acc * sin(nano.angle);
    nano.yacc = -nano.acc * cos(nano.angle);
    var vx = nano.xvel + nano.xacc;
    var vy = nano.yvel + nano.yacc;
    var angle = angleFromVertical({x:0,y:0}, {x:vx,y:vy});
    angle = (angle ? angle : 0.00001);
    var mag = min(nano.maxVel, sqrt(sq(vx)+sq(vy)));
    nano.xvel = mag*sin(angle);
    nano.yvel = mag*cos(angle);
    nano.x += nano.xvel;
    nano.y += nano.yvel;
    if(nano.x>width){nano.x=0;}
    if(nano.x<0){nano.x=width;}
    if(nano.y>height){nano.y=0;}
    if(nano.y<0){nano.y=height; }
};

var controlSwarm = function(){
    if(nanobots.length !== 0){
        var notarget = true;
        var center;
        if(!player.dead){
            center = player;
        }
        else{
            center = {x:nanobots[0].x, y:nanobots[0].y};
            for(var n in nanobots){
                center.x = (center.x + nanobots[n].x)/2;
                center.y = (center.y + nanobots[n].y)/2;
            }
        }
        var targets = [];
        var range = Math.max(40 * spawnSize, 150);
        var scale = 2;
        for(var a in asteroids){
            var ast = asteroids[a];
            if(dist(ast.x + ast.xvel*scale, ast.y + ast.yvel*scale, center.x, center.y) < range){
                var t = {x:ast.x, y:ast.y, vert:ast.vertices, xvel: ast.xvel, yvel: ast.yvel};
                var pt = targetInterior(t, center, 0.0);
                t.x = pt.x;
                t.y = pt.y;
                targets[targets.length] = t;
                notarget = false;
            }
        }
        if(dev){
            stroke(255, 0, 0);
            fill(255,0,0,10);
            ellipse(center.x, center.y, range * 2, range * 2);
        }
        if(notarget){
            targets[0] = player.dead ? {x:center.x, y:center.y, xvel:0,yvel:0} : {x:player.x, y:player.y, xvel:player.xvel, yvel:player.yvel};
        }
        var mult = 0.8;
        for(var nn in nanobots){
            var nano = nanobots[nn];
            var target = targets[0];
            for(var k=1; k<targets.length; k++){
                if(dist(nano.x, nano.y, targets[k].x, targets[k].y) < Math.min(mult * dist(center.x + center.xvel, center.y + center.yvel, targets[k].x, targets[k].y), dist(nano.x, nano.y, target.x, target.y))){
                    target = targets[k];
                }
            }
            target.x += target.xvel;
            target.y += target.yvel;
            var ang = angleFromVertical(target,nano);
            nano.angle = turnTowards(nano, ang);
        }
    }
};

var drawNanobot = function(n){
    var count = random(10,30);
    for(var i = 0; i < count; i++){
        var nano = nanobots[n];
        var r = nano.radius + 5;
        var c = random(100, 250);
        strokeWeight(1);
        stroke(c, c, c);
        var rad = random(0, r);
        var ang = random(0, 360);
        point(nano.x+rad*sin(ang), nano.y+rad*cos(ang));
    }
};

var defineNanobotDeformShape = function(nano){
    return {
        getNodes: function(a){return getIntersectPoints_C(nano,a,nano.radius);},
        getPairs: function(n,a){return createPairs_C(nano,n,a,nano.radius);},
        cut: function(s,e,d){return createCut_C(s,e,d,nano,nano.radius,0);},
        outside: function(px,py){return dist(px,py,nano.x,nano.y)>nano.radius;}
    };
};

var swarmCollisions = function(){
    for(var n in nanobots){
        var nano = nanobots[n];
        var s = defineNanobotDeformShape(nano);
        var condense = false;
        for(var a in asteroids){
            var ast = asteroids[a];
            if(ast !== 0){
                if(dist(ast.x, ast.y, nano.x, nano.y) < ast.size*20 &&
                getIntersectPoints_C(nano,ast,nano.radius).length>0){
                    deformBody(ast, s, [], 25);
                    if(!player.dead){
                        player.score += 1;
                    }
                    var dv = 1;
                    var cnt = random(2,5);
                    for(var i=0;i<cnt;i++){
                        debris[debris.length] = {
                            x:nano.x,
                            y:nano.y,
                            xvel:ast.xvel + random(-dv,dv),
                            yvel:ast.yvel + random(-dv,dv),
                            alive_time:millis()-(debrisLifeTime-1500),
                            size:random(1,2)
                        };
                    }
                    var reduce = 0.9;
                    nano.xvel *= reduce;
                    nano.yvel *= reduce;
                    asteroids[a] = 0;
                    condense = true;
                }
            }
        }
        if(condense){
            asteroids = condenseMap(asteroids);
        }
    }
};

var calculateMegaLaser = function(x,y,radius, l, enda){
    // Only skip the swept wedge when the ship is effectively not rotating. (The original skipped it for
    // anything under 5 degrees/frame, which left unswept gaps between frames -> slivers of asteroid.)
    if(abs(player.prev_angle-player.angle)<0.001){
        return [
        {x:x -radius*sin(player.angle+90), y:y -radius*cos(player.angle+90)},
        {x:x -radius*sin(player.angle-90), y:y -radius*cos(player.angle-90)},
        {x:x -l*sin(player.angle-enda), y:y -l*cos(player.angle-enda)},
        {x:x -l*sin(player.angle+enda), y:y -l*cos(player.angle+enda)}
        ];
    }
    if(player.prev_angle>player.angle){
        return [
        {x:x -radius*sin(player.angle-90), y:y -radius*cos(player.angle-90)},
        {x:x -l*sin(player.angle-enda), y:y -l*cos(player.angle-enda)},
        {x:x -l*sin(player.prev_angle+enda), y:y -l*cos(player.prev_angle+enda)},
        {x:x -radius*sin(player.prev_angle+90), y:y -radius*cos(player.prev_angle+90)}
        ];
    }
    else{
        return [
        {x:x -radius*sin(player.prev_angle-90), y:y -radius*cos(player.prev_angle-90)},
        {x:x -l*sin(player.prev_angle-enda), y:y -l*cos(player.prev_angle-enda)},
        {x:x -l*sin(player.angle+enda), y:y -l*cos(player.angle+enda)},
        {x:x -radius*sin(player.angle+90), y:y -radius*cos(player.angle+90)}
        ];
    }
};

var aimDefenseLaser = function(){
    var targets = [];
    for(var a in asteroids){
        var ast = asteroids[a];
        if(dist(player.x, player.y, ast.x, ast.y)-ast.size*10 <= defenseLaserRadius){
            targets[targets.length] = ast;
        }
    }
    if(targets.length === 0){
        return 0;
    }
    targets.sort(function(b,a){return dist(a.x,a.y,player.x,player.y) - dist(b.x,b.y,player.x,player.y);});
    var d = 2*(-1/(pow(random(defenseLaserRadius)/defenseLaserRadius,7) + 1) + 1) * defenseLaserRadius;
    var target = targets[targets.length-1];
    for(var t in targets){
        if(dist(targets[t].x, targets[t].y, player.x, player.y) < d){
            target = targets[t];
            break;
        }
    }
    target = {
        x: target.x,
        y: target.y,
        xvel: player.powerups.pause>millis()?0:target.xvel,
        yvel: player.powerups.pause>millis()?0:target.yvel,
        size: target.size,
        vert: target.vertices,
        vertices: target.vertices,
        rt: 0
    };
    var pt = targetInterior(target,player,random(0.8));
    var angle = angleFromVertical(pt, player);
    var vert = [
        {x: player.x, y: player.y},
        {x: player.x - 1000*sin(angle), y: player.y - 1000*cos(angle)}
    ];
    var ints = getIntersectPoints_P(target, vert);
    if(ints.length === 0){
        return 0;
    }
    ints.sort(function(a,b){return dist(a.point.x,a.point.y,player.x,player.y) - dist(b.point.x,b.point.y,player.x,player.y);});
    return ints[0].point;
};

var drawDefenseLaser = function(p,r){
    var rad = random(0,r);
    strokeWeight(2);
    var c = random(100, 255);
    stroke(255, 255, 255);
    line(player.x+player.xvel, player.y+player.yvel, p.x, p.y);
    stroke(c, c, c);
    noFill();
    ellipse(p.x, p.y, rad*2, rad*2);
    strokeWeight(1);
};

var defenseLaserCollision = function(point,radius){
    var shape = {
        getNodes: function(a){return getIntersectPoints_C(point,a,radius);},
        getPairs: function(n,a){return createPairs_C(point,n,a,radius);},
        cut: function(s,e,d){return createCut_C(s,e,d,point,radius,0);},
        outside: function(px,py){return dist(px,py,point.x,point.y)>radius;}
    };
    var condense = false;
    for(var a in asteroids){
        var ast = asteroids[a];
        if(ast !== 0){
            if(dist(ast.x, ast.y, point.x, point.y) < ast.size*20 &&
            getIntersectPoints_C(point,ast,radius).length>0){
                deformBody(ast, shape, [], 25);
                player.score += 1;
                var dv = 3;
                var n = random(2,5);
                for(var i=0;i<n;i++){
                    var ang = random(360);
                    debris[debris.length] = {
                        x:point.x,
                        y:point.y,
                        xvel:ast.xvel*0.7 + dv*sin(ang),
                        yvel:ast.yvel*0.7 + dv*cos(ang),
                        alive_time:millis()-(debrisLifeTime-800),
                        size:random(1,2)
                    };
                }
                dv = 0.5;
                n = random(2,3);
                for(var j=0;j<n;j++){
                    var ang2 = random(360);
                    debris[debris.length] = {
                        x:point.x,
                        y:point.y,
                        xvel:ast.xvel + dv*sin(ang2),
                        yvel:ast.yvel + dv*cos(ang2),
                        alive_time:millis()-(debrisLifeTime-1500),
                        size:random(1,3)
                    };
                }
                asteroids[a] = 0;
                condense = true;
            }
        }
    }
    if(condense){
        asteroids = condenseMap(asteroids);
    }
};

/* =====================================================================
 *  Menu / button setup
 * ===================================================================== */
modeButtons = new ButtonGroup();
modeButtons.multiToggle = false;
otherButtons = new ButtonGroup();
secretButtons = new ButtonGroup();
buttonGroups[buttonGroups.length] = modeButtons;
buttonGroups[buttonGroups.length] = secretButtons;
buttonGroups[buttonGroups.length] = otherButtons;

var by = 130;
var bw = 170;
var bh = 30;
for(var pr in presets){
    var mb = new Button(pr,width/2-bw/2,by,bw,bh,anonFunc(pr));
    mb.toggle = true;
    mb.toggled = pr===mode;
    if(pr===mode){
        modeButtons.selected = [modeButtons.buttons.length];
    }
    modeButtons.add(mb);
    by+=35;
}
bw = 200;
var startGame = function(){ menu=false; disableButtons(true); resetGame(); };
var start_b = new Button('Start', width/2-bw/2, height-40, bw, bh, startGame);
otherButtons.add(start_b);

var dev_b = new Button('', width-20, height-20, 10, 10, function(){dev = !dev;}, [5, 5, 5, 255]);
dev_b.toggle = true;
dev_b.hoverable = false;
otherButtons.add(dev_b);

var secretButtonColor = [170, 170, 170, 255 * (4/5)];
by = height/2 - 25*powerup_types.length/2;
var spawnB = new Button('Spawn', width-110, by - 30, 80, 20, function(){powerupToggle = !powerupToggle;}, secretButtonColor);
spawnB.disabled = true;
spawnB.toggle = true;
spawnB.toggled = true;
secretButtons.add(spawnB);

var emptyFunc = function(){};
for(var pt2 in powerup_types){
    var sb = new Button(powerup_types[pt2].letter, width-50, by, 20, 20, emptyFunc, secretButtonColor);
    sb.disabled = true;
    sb.toggle = true;
    sb.powerup = true;
    secretButtons.add(sb);
    by += 25;
}
setMode(mode);

/* =====================================================================
 *  Main frame
 * ===================================================================== */
var draw = function(){
    if(reset && opaq===255 && !menu){
        resetGame();
    }
    else if(reset && menu){
        reset = false;
    }
    if(fpsTimer<millis()){
        while(fpsGraph.length>=resolution*2){ fpsGraph.shift(); }
        fpsGraph.push(fps);
        fps = 0;
        fpsTimer = millis()+1000;
    }
    if(frameTimer<millis()){
        var frameTotal = 0, frameMin = 9999, frameMax = 0;
        for(var c = 0; c < frameTimeList.length; c++){
            frameTotal += frameTimeList[c];
            frameMin = Math.min(frameMin, frameTimeList[c]);
            frameMax = Math.max(frameMax, frameTimeList[c]);
        }
        frameData = {
            min: Math.round(frameMin),
            avg: round(frameTotal/Math.max(1, frameTimeList.length)),
            max: Math.round(frameMax)
        };
        frameTimer = millis() + 100;
    }

    // --- frame setup: reset the 2D overlay (unless in "trip" mode, which never clears) ---
    ov.setTransform(ovCanvas.width / width, 0, 0, ovCanvas.height / height, 0, 0);
    if(!trip){ ov.clearRect(0, 0, width, height); }
    textAlign(LEFT);
    _bold = false;

    if(!trip){
        drawBackground();
    }
    if(player.powerups.emitter>millis() && emitterShot<millis() && !player.dead){
        var count = 4;
        for(var i=0;i<count;i++){
            newLaser(player.x, player.y, player.angle+(360/count*i)+ emitterAngle);
        }
        emitterShot = millis() + (player.powerups.reload > millis() ? 10 : 100);
        emitterAngle += (player.powerups.reload > millis() ? 5 : 15);
    }
    if(zap!==0 && !player.dead){
        var maxDist = 130;
        var wait = 300;
        if(zapChain===0){
            if(moveZap(maxDist+50)){
                arch = millis()+wait;
            }
            if(zap!==0){
                sparkChain([zap,{x:player.x-10*sin(player.angle), y:player.y-10*cos(player.angle)}]);
            }
        }else{
            if(chainZaps(maxDist, arch)){
                arch = millis()+wait;
            }
            if(zapChain!==0){
                zap.x = player.x-10*sin(player.angle);
                zap.y = player.y-10*cos(player.angle);
                sparkChain([zap].concat(zapChain));
            }
        }
    }
    if(player.powerups.nanobots>millis()){
        if(nanobots.length < maxNanobots){
            var nn = min(random(3,5), maxNanobots - nanobots.length);
            for(var k = 0; k < nn; k++){
                newNanobot();
            }
        }
    }
    else{
        if(nanobots.length > 0){
            nanobots = [];
        }
    }

    if(player.powerups.defenselaser > millis() && !player.dead && defenseLaserTimer<millis()){
        var dlRadius = 4;
        for(var q = 0 ; q < 4; q++){
            var impact = aimDefenseLaser();
            if(impact !== 0){
                drawDefenseLaser(impact, dlRadius);
                defenseLaserCollision(impact, dlRadius);
            }
        }
        defenseLaserTimer = millis() + 10;
    }

    strokeWeight(1);
    stroke(255, 255, 255);
    if(player.powerups.pause<millis()){
        moveAsteroids();
    }
    else{
        var opacity = 100;
        stroke(255, 255, 255, opacity);
        fill(255, 255, 255, opacity);
        if(player.powerups.pause-1000 < millis()){
            triangle(width/2 - 30, height/2 - 30, width/2 -30, height/2 + 30, width/2 + 25, height/2);
        }
        else{
            var pw = 30;
            var ph = 100;
            rect(width/2 - pw/2 - 15, height/2 - ph/2, pw, ph);
            rect(width/2 + pw/2 + 15, height/2 - ph/2, pw, ph);
        }
    }
    drawAsteroids();

    strokeWeight(1);
    stroke(255, 255, 255);
    moveDebris();
    drawDebris();

    moveLasers();
    drawLasers();

    drawExplosions();

    if(!menu){
        movePowerups();
        drawPowerups();
    }

    if(player.dead){
        var spark_l = 500;
        if(dead + 2000<millis()){
            fill(255, 255, 255);
            textSize(30);
            text("Game Over\nScore: "+player.score,width/2-70,height/2);
        }
        else if(dead + spark_l > millis() && (player.powerups.zap>millis() || player.powerups.laser>millis() || player.powerups.emitter>millis() || player.powerups.defenselaser>millis())){
            drawPlayerDeath(dead + spark_l - millis(), spark_l);
        }
    }
    else if(!menu){
        movePlayer();
        drawPlayer();
        fill(255, 255, 255);
        text(player.score,1,10);
        textSize(10);
    }

    moveMissiles();
    drawMissiles();
    checkMissileCollisions();

    controlSwarm();
    for(var nb in nanobots){
        moveNanobot(nb);
        drawNanobot(nb);
    }
    swarmCollisions();
    if(!menu){
        drawTimers();

        var delay = (player.powerups.reload > millis() ? 1 : 2)*120;

        if(!player.dead && player.powerups.missile > millis() && missile+delay*2 < millis()){
            missileCount += 1;
            newMissile(missileCount);
            missile = millis();
        }

        if(!player.dead){
            checkPowerupCollision();
            powerups = condenseTable(powerups);
        }

        if(powerup + 5000 < millis() && powerups.length<numPowerups && !player.dead){
            newPowerup();
            powerup = millis();
        }

        if(!player.dead && player.powerups.auto > millis()){
            moveAuto_t();
        }

        if(player.charge>0){
            // beam width ramps from exactly 0 on the first charge frame (charge steps by 8) up to 6
            var mlRadius = max(6*(player.charge-8)/92 + (player.charge>80?random(-0.8,0.8):0),0);
            var mx = player.x - player.megaLaserDist*sin(player.angle);
            var my = player.y - player.megaLaserDist*cos(player.angle);
            var ml = 1000;
            var enda = 90-atan(ml/mlRadius);
            if(player.prev_angle>player.angle+180){
                player.prev_angle-=360;
            }
            else if(player.prev_angle+180<player.angle){
                player.prev_angle+=360;
            }
            if(mlRadius > 0.01){
                var vertices = calculateMegaLaser(mx,my,mlRadius,ml,enda);
                drawMegaLaser(mx,my,mlRadius,vertices);
                checkMegaLaserCollisions(mx,my,vertices,mlRadius);
            }
        }

        if(!player.dead && auto_tDelay + delay * 1.5 < millis() && player.powerups.auto > millis() && auto_t.fire){
            newLaser(player.x-(auto_t.radius+auto_t.bLength)*sin(auto_t.angle),player.y-(auto_t.radius+auto_t.bLength)*cos(auto_t.angle), auto_t.angle);
            auto_tDelay = millis();
        }

        if(keyIsPressed() && !player.dead){
            if(forward){
                var vx = player.xvel + 0.35*sin(player.angle + 180);
                var vy = player.yvel + 0.35*cos(player.angle + 180);
                var angle = angleFromVertical({x:0,y:0}, {x:vx,y:vy});
                angle = (angle ? angle : 0.00001);
                var mag = min(maxSpeed, sqrt(sq(vx)+sq(vy)));
                player.xvel = mag*sin(angle);
                player.yvel = mag*cos(angle);
                thrust(player, player.angle + 180, 5, 0.7);
            }
            if(down){
                var vx2 = player.xvel + 0.35*0.2*sin(player.angle);
                var vy2 = player.yvel + 0.35*0.2*cos(player.angle);
                var angle2 = angleFromVertical({x:0,y:0}, {x:vx2,y:vy2});
                angle2 = (angle2 ? angle2 : 0.00001);
                var mag2 = min(maxSpeed, sqrt(sq(vx2)+sq(vy2)));
                player.xvel = mag2*sin(angle2);
                player.yvel = mag2*cos(angle2);
                thrust(player, player.angle, 5, 0.3);
            }
            if(left){
                player.rotation = max(-rotVelMax,min(rotVelMax, player.rotation - rotAcc));
            }
            if(right){
                player.rotation = max(-rotVelMax,min(rotVelMax, player.rotation + rotAcc));
            }
            if(shoot){
                if(player.powerups.laser > millis()){
                    player.charge = min(100, player.charge+8);
                }
                else{
                    if(player.powerups.zap > millis()){
                        if(zap === 0  && shot+delay*3 < millis()){
                            zap = {
                                x:player.x-10*sin(player.angle),
                                y:player.y-10*cos(player.angle),
                                dv:35,
                                angle:player.angle,
                                rotation: 20,
                                intensity:[5,15],
                                points:[8,12],
                                standardDist:100
                            };
                            shot = millis();
                        }
                    }
                    else{
                        if(shot+delay < millis()){
                            var lx = player.x - 10*sin(player.angle);
                            var ly = player.y - 10*cos(player.angle);
                            newLaser(lx,ly,player.angle);
                            if(player.powerups.tri > millis()){
                                newLaser(lx,ly,player.angle+15);
                                newLaser(lx,ly,player.angle-15);
                            }
                            shot = millis();
                        }
                    }
                }
            }
        }

        if(!shoot || player.dead || player.powerups.laser<millis()){
            player.charge = max(0, player.charge-30);
        }

        if(!player.dead){
            var collision = false;
            var ast = asteroids;
            for(var ai in ast){
                if(asteroids[ai]!==0 && asteroids[ai]!==undefined){
                    if(player.powerups.shield > millis()){
                        checkShieldCollision(ai);
                        collision = true;
                    }
                    else if(dist(player.x, player.y, ast[ai].x, ast[ai].y)<15*ast[ai].size){
                        checkPlayerCollision(ai);
                        break;
                    }
                }
            }
            if(collision){
                asteroids = condenseMap(asteroids);
            }
        }
        else{
            movePlayerPieces();
            drawPlayerPieces();
        }

        if(despawn + 100 < millis()){
            despawn = millis();
            despawnDebris();
            debris = condenseTable(debris);
        }

        checkLaserCollisions();

        if(getTotalAsteroids()<numAsteroids*spawnSize){
            var sdv = velocity;
            var sstart = [{x:0,y:random(0,height)},{x:width,y:random(0,height)},
                    {x:random(0,width),y:0},{x:random(0,width),y:height}];
            var sindex = floor(random(0, 4));
            newAsteroid(sstart[sindex].x,sstart[sindex].y,spawnSize,random(-sdv,sdv),random(-sdv,sdv));
        }
    }

    // flush all the batched WebGL geometry for this frame (this is the three.js render call)
    gFlush();

    // screen fade (used when restarting) - drawn on the overlay so it also dims the HUD text
    ov.fillStyle = 'rgba(0,0,0,' + (opaq / 255) + ')';
    ov.fillRect(0, 0, width, height);
    opaq = max(0,min(255,opaq+(reset?20:-20)));

    if(menu){
        drawMenu();
        despawn = millis();
        dead = millis();
        powerup = millis();
        shot = millis();
        missile = millis();
        auto_tDelay = millis();
        arch = millis();
        if(selectWait < millis()){
            if(down){
                var si = (modeButtons.selected[0]+1)%modeButtons.buttons.length;
                var sbtn = modeButtons.buttons[si];
                modeButtons.released(sbtn.x, sbtn.y);
                selectWait = millis() + 100;
            }
            else if(forward){
                var si2 = mod(modeButtons.selected[0]-1, modeButtons.buttons.length);
                var sbtn2 = modeButtons.buttons[si2];
                modeButtons.released(sbtn2.x, sbtn2.y);
                selectWait = millis() + 100;
            }
        }
    }

    if(dev){
        // the dev graph draws into the WebGL batch, so render it as a second pass on top
        drawGraph(fpsGraph, resolution, 15, 25, frameData);
        var keepTrip = trip; trip = true;
        gFlush();
        trip = keepTrip;
    }

    fps += 1;
    frameTimeList.push(millis()-lastFrame);
    while(frameTimeList.length>=100){ frameTimeList.shift(); }
    lastFrame = millis();

    var wantFilter = invert ? 'invert(1)' : '';
    if(wrap.style.filter !== wantFilter){ wrap.style.filter = wantFilter; }
};

/* =====================================================================
 *  Input
 * ===================================================================== */
var heldKeys = {};
var keyIsPressed = function(){ for(var k in heldKeys){ return true; } return false; };

var keyPressedHandler = function(keyCode){
    if(keyCode === 37){right = true;}
    if(keyCode === 39){left = true;}
    if(keyCode === 38){
        forward = true;
        player.thrust = true;
    }
    if(keyCode === 32){shoot = true;}
    if(keyCode === 40){down = true;}
};

var keyReleasedHandler = function(keyCode){
    if(keyCode === 37){ right = false; }
    if(keyCode === 39){ left = false; }
    if(keyCode === 38){
        forward = false;
        player.thrust = false;
    }
    if(keyCode === 40){ down = false; }
    if(keyCode === 32){
        shoot = false;
        if(menu){
            startGame();
        }
    }
    if(keyCode === 72 && menu){
        for(var b in secretButtons.buttons){
            secretButtons.buttons[b].disabled = !secretButtons.buttons[b].disabled;
        }
    }
    if(keyCode === 82 || (player.dead && keyCode === 32 && dead + 2000<millis())){reset = true;}
    if(keyCode === 81){ restart(); }                    // Q: restart program
    if(keyCode === 84){trip=!trip;}                    // T: trails
    if(keyCode === 80){ paused = !paused; }            // P: pause
    if(keyCode === 73){invert = !invert;}              // I: invert colours
};

var BLOCKED = {32: 1, 37: 1, 38: 1, 39: 1, 40: 1};
var onKeyDown = function(e){
    if(BLOCKED[e.keyCode]){ e.preventDefault(); }
    if(e.repeat){ return; }
    heldKeys[e.keyCode] = true;
    keyPressedHandler(e.keyCode);
};
var onKeyUp = function(e){
    if(BLOCKED[e.keyCode]){ e.preventDefault(); }
    delete heldKeys[e.keyCode];
    keyReleasedHandler(e.keyCode);
};
var onBlur = function(){
    heldKeys = {};
    forward = down = left = right = shoot = false;
    player.thrust = false;
};
var mouseXY = function(e){
    var r = wrap.getBoundingClientRect();
    return {x: (e.clientX - r.left) / r.width * width, y: (e.clientY - r.top) / r.height * height};
};
var onMouseMove = function(e){
    var m = mouseXY(e);
    for(var g in buttonGroups){ buttonGroups[g].hover(m.x, m.y); }
};
var onMouseDown = function(e){
    var m = mouseXY(e);
    for(var g in buttonGroups){ buttonGroups[g].pressed(m.x, m.y); }
};
var onMouseUp = function(e){
    var m = mouseXY(e);
    for(var g in buttonGroups){ buttonGroups[g].released(m.x, m.y); }
};
window.addEventListener('keydown', onKeyDown);
window.addEventListener('keyup', onKeyUp);
window.addEventListener('blur', onBlur);
window.addEventListener('mousemove', onMouseMove);
window.addEventListener('mousedown', onMouseDown);
window.addEventListener('mouseup', onMouseUp);

/* =====================================================================
 *  Sizing + loop + teardown
 * ===================================================================== */
var resize = function(){
    var avail = Math.min(container.clientWidth || 600, container.clientHeight || 600);
    var s = Math.max(100, Math.floor(avail));
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    wrap.style.width = s + 'px';
    wrap.style.height = s + 'px';
    renderer.setPixelRatio(dpr);
    renderer.setSize(s, s, true);
    ovCanvas.width = Math.floor(s * dpr);
    ovCanvas.height = Math.floor(s * dpr);
    ovCanvas.style.width = s + 'px';
    ovCanvas.style.height = s + 'px';
    S_PX = s / width;
};
var resizeObserver = null;
if(window.ResizeObserver){
    resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(container);
}
window.addEventListener('resize', resize);
resize();

var api = controller || {};
var stopped = false;
var rafId = 0;
var stop = function(){
    if(stopped){ return; }
    stopped = true;
    cancelAnimationFrame(rafId);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onBlur);
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('mousedown', onMouseDown);
    window.removeEventListener('mouseup', onMouseUp);
    window.removeEventListener('resize', resize);
    if(resizeObserver){ resizeObserver.disconnect(); }
    G.mesh.geometry.dispose();
    material.dispose();
    renderer.dispose();
    if(renderer.forceContextLoss){ renderer.forceContextLoss(); }
    if(wrap.parentNode){ wrap.parentNode.removeChild(wrap); }
};
var restart = function(){
    stop();
    window.AsteroidsGame.start(container, THREE, api);
};

var lastTick = performance.now();
var interval = 1000 / FPS;
var errShown = false;
var tick = function(now){
    if(stopped){ return; }
    rafId = requestAnimationFrame(tick);
    if(now - lastTick < interval - 1){ return; }
    lastTick = now - ((now - lastTick) % interval);
    if(paused){ return; }
    try{
        draw();
    }catch(e){
        G.n = 0;
        if(!errShown){ errShown = true; console.error(e); }
    }
};
rafId = requestAnimationFrame(tick);

api.stop = stop;
return api;
} };
