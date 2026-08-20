/* ================================================================
   stars.js — Pixel-art starfield engine with 4 distinct modes

   Public API:
     stars.init(mode)      — initialise with mode, start loop
     stars.switchMode(mode) — transition to a different mode

   Mode: 'dashboard' | 'pomodoro' | 'records' | 'cards' | 'settings'
   ================================================================ */

/* ----------------------------------------------------------------
   Internal state & helpers (private to module)
   ---------------------------------------------------------------- */
let canvas, ctx;
let starsArr = [];
let meteors  = [];
let currentMode = 'dashboard';
let isTransitioning = false;
let transitionTimer = 0;
const TRANSITION_DURATION = 1.5; // seconds
let lastTime = performance.now();
let meteorTimer = 0;
let resizeDebounce;
let paused = false;      // when true, animation loop freezes (reduced CPU)

const rand   = (min, max) => min + Math.random() * (max - min);
const randInt = (min, max) => Math.floor(rand(min, max + 1));
const pick    = arr => arr[randInt(0, arr.length - 1)];

const STAR_COLORS     = ['#ffffff', '#a5f3fc', '#c4b5fd'];
const STAR_COLORS_DIM = ['rgba(255,255,255,', 'rgba(165,243,252,', 'rgba(196,181,253,'];

/* ----------------------------------------------------------------
   Tab → config mapping
   ---------------------------------------------------------------- */
const TAB_CONFIGS = {
    dashboard:    { accent:'#0ea5e9', density:300, minSize:2, maxSize:3, special:'converge'      },
    pomodoro:     { accent:'#fb923c', density:180, minSize:2, maxSize:3, special:'rotate'         },
    records:      { accent:'#34d399', density:380, minSize:2, maxSize:4, special:'rise'           },
    cards:        { accent:'#a78bfa', density:180, minSize:3, maxSize:5, special:'constellation'  },
    settings:     { accent:'#a78bfa', density:200, minSize:2, maxSize:3, special:'converge'       },
};

/**
 * Set the global accent color + a translucent variant for glows/borders.
 * @param {string} hex — e.g. '#0ea5e9'
 */
function setAccent(hex) {
    const root = document.documentElement;
    root.style.setProperty('--accent', hex);

    // Derive rgba(hex, 0.18) for --accent-dim so glows tint correctly per tab
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    root.style.setProperty('--accent-dim', `rgba(${r},${g},${b},0.18)`);
}

/* ----------------------------------------------------------------
   Star factory
   ---------------------------------------------------------------- */
function createStar(overrides = {}) {
    const W = window.innerWidth;
    const H = window.innerHeight;
    return {
        x: rand(0, W), y: rand(0, H),
        size: randInt(2, 4),
        colorIdx: randInt(0, 2),
        alpha: 0, targetAlpha: 1,
        twinkleSpeed: rand(0.4, 2.2),
        twinklePhase: rand(0, Math.PI * 2),
        twinkleAmp: rand(0.3, 0.6),
        baseAlpha: rand(0.4, 0.95),
        layer: randInt(1, 3),
        vx: 0, vy: 0,
        angularSpeed: 0, angle: 0, radius: 0,
        centerX: overrides.centerX ?? W / 2,
        centerY: overrides.centerY ?? H / 2,
        constellationPartner: null,
    };
}

/* ----------------------------------------------------------------
   Meteor factory
   ---------------------------------------------------------------- */
function createMeteor() {
    const W = window.innerWidth, H = window.innerHeight;
    const angle = rand(-0.5, 0.3);
    const speed = rand(6, 14);
    return {
        x: rand(-100, W * 0.6), y: rand(-100, H * 0.3),
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        trail: [], maxTrail: randInt(8, 20),
        life: 1, decay: rand(0.008, 0.025),
        size: randInt(1, 3),
    };
}

/* ----------------------------------------------------------------
   Generate stars for a given tab
   ---------------------------------------------------------------- */
function generateStars(mode) {
    const cfg = TAB_CONFIGS[mode];
    const W = window.innerWidth, H = window.innerHeight;
    const cx = W / 2, cy = H / 2;
    const newStars = [];

    for (let i = 0; i < cfg.density; i++) {
        const s = createStar({ centerX: cx, centerY: cy });
        s.size = randInt(cfg.minSize, cfg.maxSize);

        switch (cfg.special) {
            case 'converge': {
                const dx = cx - s.x, dy = cy - s.y;
                const dist = Math.hypot(dx, dy) || 1;
                s.vx = (dx / dist) * rand(0.05, 0.25);
                s.vy = (dy / dist) * rand(0.05, 0.25);
                break;
            }
            case 'rotate': {
                const dx = s.x - cx, dy = s.y - cy;
                s.radius = Math.hypot(dx, dy);
                s.angle = Math.atan2(dy, dx);
                s.angularSpeed = rand(0.06, 0.3) * (Math.random() > 0.5 ? 1 : -1);
                s.centerX = cx; s.centerY = cy;
                break;
            }
            case 'rise': {
                s.vy = rand(-0.4, -0.08);
                s.vx = rand(-0.1, 0.1);
                break;
            }
            case 'constellation': {
                s.twinkleSpeed = rand(0.3, 1.0);
                s.twinkleAmp = rand(0.2, 0.5);
                s.baseAlpha = rand(0.5, 1.0);
                break;
            }
        }
        newStars.push(s);
    }

    // Constellation pairing
    if (cfg.special === 'constellation') {
        for (let i = 0; i < newStars.length; i++) {
            const a = newStars[i];
            if (a.constellationPartner) continue;
            let bestDist = 130, best = null;
            for (let j = i + 1; j < newStars.length; j++) {
                const b = newStars[j];
                if (b.constellationPartner) continue;
                const d = Math.hypot(a.x - b.x, a.y - b.y);
                if (d < bestDist) { bestDist = d; best = b; }
            }
            if (best) {
                a.constellationPartner = best;
                best.constellationPartner = a;
            }
        }
    }

    return newStars;
}

/* ----------------------------------------------------------------
   Transition between starfields
   ---------------------------------------------------------------- */
function transitionStarfield(mode) {
    if (isTransitioning && currentMode === mode) return;

    for (const s of starsArr) s.targetAlpha = 0;

    const newStars = generateStars(mode);
    for (const s of newStars) { s.alpha = 0; s.targetAlpha = 1; }

    starsArr = starsArr.concat(newStars);
    isTransitioning = true;
    transitionTimer = TRANSITION_DURATION;
    currentMode = mode;

    setAccent(TAB_CONFIGS[mode].accent);
}

/* ----------------------------------------------------------------
   Spawn meteor
   ---------------------------------------------------------------- */
function spawnMeteor() {
    if (meteors.length < 2 && Math.random() < 0.35) {
        meteors.push(createMeteor());
    }
}

/* ----------------------------------------------------------------
   UPDATE loop
   ---------------------------------------------------------------- */
function update(now) {
    const dt = Math.min((now - lastTime) / 1000, 0.1);
    lastTime = now;
    const W = window.innerWidth, H = window.innerHeight;
    const cx = W / 2, cy = H / 2;

    // -- Transition --
    if (isTransitioning) {
        transitionTimer -= dt;
        if (transitionTimer <= 0) {
            isTransitioning = false;
            transitionTimer = 0;
            starsArr = starsArr.filter(s => s.targetAlpha > 0 || s.alpha > 0.01);
            for (const s of starsArr) s.targetAlpha = 1;
        }
    }

    // -- Stars --
    for (let i = starsArr.length - 1; i >= 0; i--) {
        const s = starsArr[i];
        const alphaSpeed = 2.5;
        s.alpha += (s.targetAlpha - s.alpha) * Math.min(alphaSpeed * dt, 1);

        if (s.alpha < 0.005 && s.targetAlpha === 0) {
            starsArr.splice(i, 1);
            continue;
        }

        const cfg = TAB_CONFIGS[currentMode];
        const layerSpeed = [0.04, 0.08, 0.14][s.layer - 1];

        switch (cfg.special) {
            case 'converge': {
                s.x += s.vx * dt * 60;
                s.y += s.vy * dt * 60;
                if (s.x < -20) s.x = W + 20;
                if (s.x > W + 20) s.x = -20;
                if (s.y < -20) s.y = H + 20;
                if (s.y > H + 20) s.y = -20;
                const dcx = s.x - cx, dcy = s.y - cy;
                if (Math.hypot(dcx, dcy) < 30) {
                    const edge = randInt(0, 3);
                    if (edge === 0)      { s.x = -20;     s.y = rand(0, H); }
                    else if (edge === 1) { s.x = W + 20;  s.y = rand(0, H); }
                    else if (edge === 2) { s.y = -20;     s.x = rand(0, W); }
                    else                 { s.y = H + 20;  s.x = rand(0, W); }
                    s.alpha = 0; s.targetAlpha = 1;
                }
                break;
            }
            case 'rotate': {
                s.angle += s.angularSpeed * dt;
                s.x = s.centerX + Math.cos(s.angle) * s.radius;
                s.y = s.centerY + Math.sin(s.angle) * s.radius;
                break;
            }
            case 'rise': {
                s.x += (s.vx + layerSpeed * 0.5) * dt * 60;
                s.y += s.vy * dt * 60;
                if (s.y < -20) { s.y = H + 20; s.x = rand(0, W); }
                if (s.x < -20) s.x = W + 20;
                if (s.x > W + 20) s.x = -20;
                break;
            }
            case 'constellation': {
                s.x += rand(-0.03, 0.03) * dt * 60;
                s.y += rand(-0.03, 0.03) * dt * 60;
                s.x = Math.max(-10, Math.min(W + 10, s.x));
                s.y = Math.max(-10, Math.min(H + 10, s.y));
                break;
            }
        }
    }

    // -- Meteors --
    meteorTimer += dt;
    if (meteorTimer > rand(3.5, 9.0)) { meteorTimer = 0; spawnMeteor(); }

    for (let i = meteors.length - 1; i >= 0; i--) {
        const m = meteors[i];
        m.trail.push({ x: m.x, y: m.y });
        if (m.trail.length > m.maxTrail) m.trail.shift();
        m.x += m.vx * dt * 60;
        m.y += m.vy * dt * 60;
        m.life -= m.decay * dt * 60;
        if (m.life <= 0 || m.x > W + 100 || m.y > H + 100 || m.x < -100 || m.y < -100) {
            meteors.splice(i, 1);
        }
    }
}

/* ----------------------------------------------------------------
   RENDER
   ---------------------------------------------------------------- */
function render() {
    const W = window.innerWidth, H = window.innerHeight;
    ctx.clearRect(0, 0, W, H);

    // -- Constellation lines --
    if (TAB_CONFIGS[currentMode]?.special === 'constellation') {
        const time = performance.now() / 1000;
        const drawn = new Set();
        for (const s of starsArr) {
            if (s.constellationPartner && s.alpha > 0.1 && s.constellationPartner.alpha > 0.1) {
                const key = [Math.min(starsArr.indexOf(s), starsArr.indexOf(s.constellationPartner)),
                             Math.max(starsArr.indexOf(s), starsArr.indexOf(s.constellationPartner))].join(',');
                if (drawn.has(key)) continue;
                drawn.add(key);
                const pulse = 0.3 + 0.15 * Math.sin(time * 0.7 + s.x * 0.01);
                const alpha = Math.min(s.alpha, s.constellationPartner.alpha) * pulse;
                ctx.strokeStyle = `rgba(167,139,250,${alpha})`;
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.moveTo(Math.round(s.x), Math.round(s.y));
                ctx.lineTo(Math.round(s.constellationPartner.x), Math.round(s.constellationPartner.y));
                ctx.stroke();
            }
        }
    }

    // -- Stars --
    for (const s of starsArr) {
        if (s.alpha < 0.01) continue;
        const twinkle = 1 + Math.sin(performance.now() / 1000 * s.twinkleSpeed + s.twinklePhase) * s.twinkleAmp;
        const alpha = Math.max(0, Math.min(1, s.alpha * s.baseAlpha * twinkle));
        const hex = STAR_COLORS[s.colorIdx];
        const r = parseInt(hex.slice(1,3),16), g = parseInt(hex.slice(3,5),16), b = parseInt(hex.slice(5,7),16);
        ctx.fillStyle = `rgba(${r},${g},${b},${alpha})`;
        ctx.fillRect(Math.round(s.x), Math.round(s.y), s.size, s.size);
        if (s.size >= 4 && alpha > 0.6) {
            ctx.fillStyle = `rgba(${r},${g},${b},${alpha * 0.25})`;
            ctx.fillRect(Math.round(s.x - 1), Math.round(s.y - 1), s.size + 2, s.size + 2);
        }
    }

    // -- Meteors --
    for (const m of meteors) {
        for (let i = 0; i < m.trail.length; i++) {
            const t = m.trail[i];
            ctx.fillStyle = `rgba(255,255,255,${(i/m.trail.length)*m.life*0.7})`;
            ctx.fillRect(Math.round(t.x), Math.round(t.y), m.size, m.size);
        }
        ctx.fillStyle = `rgba(255,255,255,${m.life})`;
        ctx.fillRect(Math.round(m.x), Math.round(m.y), m.size + 1, m.size + 1);
    }
}

/* ----------------------------------------------------------------
   Resize — re-render the canvas pixel ratio
   ---------------------------------------------------------------- */
function resizeCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width  = window.innerWidth * dpr;
    canvas.height = window.innerHeight * dpr;
    canvas.style.width  = window.innerWidth + 'px';
    canvas.style.height = window.innerHeight + 'px';
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.scale(dpr, dpr);
}

/* ----------------------------------------------------------------
   MAIN LOOP (raf)
   ---------------------------------------------------------------- */
function loop(now) {
    if (paused) {
        // Frozen: keep the last frame, skip update/render to save CPU.
        requestAnimationFrame(loop);
        return;
    }
    update(now);
    render();
    requestAnimationFrame(loop);
}

/**
 * Pause / resume the starfield animation (simplified animation mode).
 * @param {boolean} value
 */
export function setPaused(value) {
    paused = !!value;
}

/* ================================================================
   PUBLIC API
   ================================================================ */

/**
 * Initialise the starfield engine.
 * Creates canvas, starts the animation loop, generates initial stars.
 * @param {string} mode — 'dashboard' | 'pomodoro' | 'records' | 'cards' | 'settings'
 */
export function init(mode = 'dashboard') {
    canvas = document.getElementById('starfield');
    if (!canvas) {
        console.error('stars.init: #starfield canvas not found');
        return;
    }
    ctx = canvas.getContext('2d');
    resizeCanvas();
    starsArr = generateStars(mode);
    for (const s of starsArr) s.alpha = s.baseAlpha;
    currentMode = mode;
    setAccent(TAB_CONFIGS[mode].accent);
    requestAnimationFrame(loop);

    window.addEventListener('resize', () => {
        resizeCanvas();
        clearTimeout(resizeDebounce);
        resizeDebounce = setTimeout(() => {
            for (const s of starsArr) s.targetAlpha = 0;
            isTransitioning = true;
            transitionTimer = 0.6;
            const fresh = generateStars(currentMode);
            for (const s of fresh) { s.alpha = 0; s.targetAlpha = 1; }
            starsArr = starsArr.concat(fresh);
        }, 300);
    });
}

/**
 * Switch the starfield to a different mode with fade transition.
 * @param {string} mode — 'dashboard' | 'pomodoro' | 'records' | 'cards' | 'settings'
 */
export function switchMode(mode) {
    if (!TAB_CONFIGS[mode]) {
        console.warn(`stars.switchMode: unknown mode "${mode}"`);
        return;
    }
    transitionStarfield(mode);
}