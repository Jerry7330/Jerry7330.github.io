/* ================================================================
   pomodoro-timer.js — Simple pixel character + enhanced timer

   Character: 16×16 grid, scale 6 (96px), 4-color palette
   5 states × 2 frames (pause = 1 frame), 4 FPS
   Minimal design — no face, sunglasses-style head

   Public API:
     PomodoroTimer.init(container) / start() / pause() / reset()
     PomodoroTimer.getState() / PomodoroTimer.destroy()
   ================================================================ */

import {
    getRecords, saveRecords, savePomodoro, getAllSubjects, saveCustomSubject, getTasks,
} from '../shared/js/storage.js';
import { escapeHTML, getTodayStr } from '../shared/js/utils.js';
import { Tasks } from '../tasks/tasks.js';
import { Achievements } from '../achievements/achievements.js';

/* ================================================================
   CONSTANTS
   ================================================================ */

const DURATIONS    = [15, 25, 45, 60];
const DEFAULT_DUR  = 25;
const SESSION_KEY  = 'pomodoro_timer_state';
const CHAR_FPS     = 4;                          // slow, calm animation
const CHAR_MS      = Math.round(1000 / CHAR_FPS); // 250ms

const STATUS_LABELS = {
    idle:'准备开始...', focus:'专注中...', pause:'已暂停',
    rest:'休息中...',  warn:'冲刺中...',  done:'番茄完成！',
};

const PHASE_ACCENTS = {
    idle:'#0ea5e9', focus:'#fb923c', pause:'#eab308',
    rest:'#22c55e', warn:'#f97316',  done:'#34d399',
};

const ENCOURAGEMENTS = [
    '加油！💪','坚持住！🔥','你很棒！🌟',
    '再坚持一下！','每一分钟都在变强！',
    '专注的你最帅！😎','冲冲冲！🏃',
    '知识就是光！✨','Stay focused! 🎯',
];

/* ================================================================
   PALETTE — 4 colors only, shared by all sprites
   ================================================================ */

const PALETTE = {
    0: 'transparent',
    1: '#fde68a',    // skin
    2: '#0ea5e9',    // clothes blue
    3: '#1e293b',    // hair / outline / shoes
};

/* ================================================================
   SPRITE SIZE — 16 columns × 16 rows
   ================================================================ */

const CHAR_W = 16, CHAR_H = 16;

/* ================================================================
   SPRITE FRAME DATA — 5 states × 2 frames each

   Grid legend (16×16):
     Row 0-1:  hair top / ahoge
     Row 2-6:  head (cols 4-11: hair border 3, face 1; cols 6-7: eye dots 3)
     Row 7-10: body (cols 4-11: clothes 2)
     Row 11-12:arms (cols 2-3 + 12-13: skin 1)
     Row 13-15:legs (cols 5-6 + 9-10: skin 1, shoes 3)
   ================================================================ */

// Shared body builder: applies rows 7-15 (body + arms + legs)
// yOff = optional vertical offset for breathing/bobbing
function _applyBody(g, yOff, legSpread) {
    // Body: rows 7-10, cols 4-11
    for (let r = 7; r <= 10; r++) {
        for (let c = 4; c <= 11; c++) _p(g, r + yOff, c, 2);
    }
    // Arms: rows 11-12
    _fill(g, 11 + yOff, 2, 5, 1);   // left arm
    _fill(g, 11 + yOff, 12, 14, 1); // right arm
    // Legs
    _vl(g, 13 + yOff, 5, 2, 3);   // left leg
    _vl(g, 13 + yOff, 10, 2, 3);  // right leg
    if (legSpread === 1) { _vl(g, 13 + yOff, 4, 2, 3); }
    // Shoes
    _hl(g, 15 + yOff, 5, 2, 3); _hl(g, 15 + yOff, 10, 2, 3);
}

// All low-level pixel writers are bounds-checked (no out-of-range writes).
function _vl(g, y, x, n, c) { for (let i = 0; i < n; i++) _p(g, y + i, x, c); }
function _hl(g, y, x, n, c) { for (let i = 0; i < n; i++) _p(g, y, x + i, c); }
function _fill(g, y, x0, x1, c) { for (let x = x0; x <= x1; x++) _p(g, y, x, c); }
function _empty() { return Array.from({ length: CHAR_H }, () => new Array(CHAR_W).fill(0)); }

function _drawHead(g, yOff, eyeOpen) {
    // Hair — rows 0-1
    _hl(g, 0 + yOff, 4, 8, 3);
    _hl(g, 1 + yOff, 3, 10, 3);
    // Face border (hair) — rows 2-6, cols 3 + 12
    for (let r = 2; r <= 6; r++) { _p(g, r + yOff, 3, 3); _p(g, r + yOff, 12, 3); }
    _hl(g, 2 + yOff, 3, 10, 3);
    // Face fill
    for (let r = 3; r <= 5; r++) for (let c = 4; c <= 11; c++) _p(g, r + yOff, c, 1);
    _hl(g, 6 + yOff, 4, 4, 1); _hl(g, 6 + yOff, 10, 4, 1);
    // Eyes — 2 min pixel dots (or closed line)
    if (eyeOpen) {
        _p(g, 4 + yOff, 6, 3); _p(g, 4 + yOff, 7, 3);   // left eye dot
        _p(g, 4 + yOff, 9, 3); _p(g, 4 + yOff, 10, 3);  // right eye dot
    } else {
        _hl(g, 4 + yOff, 6, 2, 3); _hl(g, 4 + yOff, 9, 2, 3); // closed
    }
}

/* ---------- IDLE — breathing (2 frames) ---------- */

const FRAMES_IDLE = [
    // f0: normal standing
    (() => { const g = _empty(); _drawHead(g, 0, true); _applyBody(g, 0, 0); return g; })(),
    // f1: micro-squat (head bobs down 1px, legs together)
    (() => { const g = _empty(); _drawHead(g, 1, true); _applyBody(g, 0, 1); return g; })(),
];

/* ---------- FOCUS — body leans forward + book bobs (2 frames) ---------- */

const FRAMES_FOCUS = [
    // f0: normal writing pose, book high
    (() => {
        const g = _empty(); _drawHead(g, 0, true);
        _applyBody(g, 0, 0);
        _hl(g, 9, 2, 12, 2);  // arms forward
        _hl(g, 10, 3, 11, 2);
        _fill(g, 11, 5, 10, 1); // book
        return g;
    })(),
    // f1: book lower, eyes more focused
    (() => {
        const g = _empty(); _drawHead(g, 0, true);
        _applyBody(g, 0, 0);
        _hl(g, 10, 2, 12, 2);
        _hl(g, 11, 3, 11, 2);
        _fill(g, 12, 5, 10, 1);
        return g;
    })(),
];

/* ---------- PAUSE — 1 frame, completely still ---------- */

const FRAMES_PAUSE = [
    (() => { const g = _empty(); _drawHead(g, 0, false); _applyBody(g, 0, 0); return g; })(),
];

/* ---------- REST — gentle sway (2 frames) ---------- */

const FRAMES_REST = [
    // f0: lean left
    (() => {
        const g = _empty(); _drawHead(g, 0, true);
        _vl(g, 11, 2, 2, 1);   // left arm out
        _vl(g, 11, 12, 2, 1);  // right arm down
        _applyBody(g, 0, 0);
        // Override arms for lean
        g[11][2] = 1; g[12][2] = 1;
        g[11][12] = 1; g[12][12] = 1;
        return g;
    })(),
    // f1: lean right
    (() => {
        const g = _empty(); _drawHead(g, 0, true);
        _vl(g, 11, 2, 2, 1);
        _vl(g, 11, 12, 2, 1);
        _applyBody(g, 0, 0);
        g[11][2] = 1; g[11][13] = 1;
        return g;
    })(),
];

/* ---------- WARN — fast breathing + sweat drop (2 frames) ---------- */

const FRAMES_WARN = [
    (() => { const g = _empty(); _drawHead(g, 0, true); _applyBody(g, 0, 0); _p(g, 2, 0, 2); return g; })(),  // sweat
    (() => { const g = _empty(); _drawHead(g, 0, true); _applyBody(g, 0, 0); _p(g, 1, 1, 2); return g; })(),  // sweat moves
];

/* ---------- DONE — jump (2 frames) ---------- */

const FRAMES_DONE = [
    // f0: jumping up — arms raised beside head
    (() => {
        const g = _empty();
        _drawHead(g, 0, true);
        for (let r = 7; r <= 10; r++) for (let c = 4; c <= 11; c++) g[r][c] = 2;  // body
        _vl(g, 8, 2, 2, 1);   // left arm raised
        _vl(g, 8, 13, 2, 1);  // right arm raised
        _vl(g, 11, 5, 2, 3);  // left leg
        _vl(g, 11, 10, 2, 3); // right leg
        _hl(g, 12, 5, 2, 3); _hl(g, 12, 10, 2, 3);  // feet
        return g;
    })(),
    // f1: landed — normal pose
    (() => {
        const g = _empty(); _drawHead(g, 0, true); _applyBody(g, 0, 0);
        return g;
    })(),
];

function _p(g, y, x, c) { if (y >= 0 && y < CHAR_H && x >= 0 && x < CHAR_W) g[y][x] = c; }

/* ---- Frame dispatch ---- */

const ALL_FRAMES = {
    idle:  FRAMES_IDLE,
    focus: FRAMES_FOCUS,
    pause: FRAMES_PAUSE,
    rest:  FRAMES_REST,
    warn:  FRAMES_WARN,
    done:  FRAMES_DONE,
};

function getFrames(state) {
    return ALL_FRAMES[state] || FRAMES_IDLE;
}

/* ================================================================
   PixelCharacter — simple Canvas renderer
   ================================================================ */

class PixelCharacter {
    constructor(canvas, frames, scale, palette, fps = CHAR_FPS) {
        this.canvas  = canvas;
        this.ctx     = canvas.getContext('2d');
        this.frames  = frames;
        this.scale   = scale;
        this.palette = palette;
        this.fps     = fps;
        this.currentFrame = 0;
        this.lastDrawTime = 0;
    }

    draw(timestamp) {
        const elapsed = timestamp - this.lastDrawTime;
        if (elapsed < 1000 / this.fps) return false;
        this.currentFrame = (this.currentFrame + 1) % this.frames.length;
        this.lastDrawTime = timestamp;
        this._render(this.frames[this.currentFrame]);
        return true;
    }

    drawStatic(idx) {
        const i = idx % this.frames.length;
        this._render(this.frames[i]);
        this.currentFrame = i;
    }

    reset() { this.currentFrame = 0; this.lastDrawTime = 0; }

    _render(grid) {
        const ctx = this.ctx, s = this.scale;
        ctx.clearRect(0, 0, CHAR_W * s, CHAR_H * s);
        for (let y = 0; y < CHAR_H; y++) {
            const row = grid[y];
            if (!row) continue;                       // guard: missing row
            for (let x = 0; x < CHAR_W; x++) {
                const pixelValue = row[x];
                const color = this.palette[pixelValue];
                if (!color || color === 'transparent') {
                    if (pixelValue !== 0) console.warn('Invalid pixel value:', pixelValue);
                    continue;                           // skip invalid / transparent pixel
                }
                ctx.fillStyle = color;
                ctx.fillRect(x * s, y * s, s, s);
            }
        }
    }
}

/* ================================================================
   ParticleSystem — Zzz, stars only
   ================================================================ */

class ParticleSystem {
    constructor() { this.particles = []; }

    emit(type, x, y, count = 1) {
        for (let i = 0; i < count; i++) {
            this.particles.push({
                type,
                x: x + (Math.random() - 0.5) * 30,
                y: y + (Math.random() - 0.5) * 20,
                vy: -0.6 - Math.random() * 1.2,
                life: 1, decay: 0.012 + Math.random() * 0.015,
                size: 2 + Math.floor(Math.random() * 2),
            });
        }
    }

    update(dt) {
        for (let i = this.particles.length - 1; i >= 0; i--) {
            const p = this.particles[i];
            p.y  += p.vy * dt * 60;
            p.life -= p.decay * dt * 60;
            if (p.life <= 0) this.particles.splice(i, 1);
        }
    }

    draw(ctx) {
        for (const p of this.particles) {
            const px = Math.round(p.x), py = Math.round(p.y), s = p.size;
            ctx.globalAlpha = p.life;
            switch (p.type) {
                case 'z':
                    ctx.fillStyle = '#ffffff'; ctx.font = '10px monospace';
                    ctx.fillText('Z', px, py); break;
                case 'star':
                    ctx.fillStyle = p.life > 0.5 ? '#fbbf24' : '#a855f7';
                    ctx.fillRect(px, py, s, s);
                    ctx.fillRect(px + s, py - 1, 1, 2);
                    ctx.fillRect(px - 1, py + s, 2, 1);
                    break;
            }
            ctx.globalAlpha = 1;
        }
    }

    clear() { this.particles = []; }
}

/* ================================================================
   STARFIELD SILHOUETTES — tiny background figures
   ================================================================ */

function _drawStarfieldDecor(now) {
    const cv = document.getElementById('starfield'); if (!cv) return;
    const ctx = cv.getContext('2d');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = cv.width / dpr, h = cv.height / dpr;
    const baseY = h * 0.72;
    for (let i = 0; i < 4; i++) {
        const x = (w * (0.15 + i * 0.22) + Math.sin(now * 0.0003 + i) * 15) % w;
        const y = baseY + Math.cos(now * 0.0006 + i * 1.6) * 6;
        ctx.fillStyle = 'rgba(255,255,255,0.04)';
        ctx.fillRect(Math.round(x + 1), Math.round(y),      2, 2);  // head
        ctx.fillRect(Math.round(x),     Math.round(y + 2),  4, 3);  // body
        ctx.fillRect(Math.round(x + 1), Math.round(y + 5),  2, 1);  // book
    }
}

/* ================================================================
   TIMER ENGINE
   ================================================================ */

const S = {
    phase: 'idle', subject: '', focusDuration: DEFAULT_DUR,
    targetEnd: 0, pausedRemaining: 0, startedAt: 0, taskId: null,
};

let _rafId = null, _charLoop = null, _titleIntv = null, _channel = null, _container = null;
let _encTime = 0, _mainChar = null, _particles = new ParticleSystem(), _pSpawn = 0;

const $id = id => document.getElementById(id);

function remSec() {
    if (S.phase === 'idle' || S.phase === 'done') return S.focusDuration * 60;
    if (S.phase === 'pause' || S.phase === 'rest') return S.pausedRemaining;
    return Math.max(0, Math.ceil((S.targetEnd - Date.now()) / 1000));
}
function totSec()  { return S.focusDuration * 60; }
function fmtClock(s) { const sec = Math.max(0,s), m = Math.floor(sec/60), se = sec%60; return String(m).padStart(2,'0')+':'+String(se).padStart(2,'0'); }
function fmtHHMM(ms) { const d = new Date(ms); return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0'); }

/* ---- UI ---- */

function _updateUI() {
    const rem = remSec();
    const acc = PHASE_ACCENTS[S.phase] || PHASE_ACCENTS.idle;
    document.documentElement.style.setProperty('--accent', acc);
    const clk = $id('timerClock'); if (clk) clk.textContent = fmtClock(rem);
    const ph  = $id('timerPhase'); if (ph)  ph.textContent  = STATUS_LABELS[S.phase] || '';
    const st  = $id('timerStatus'); if (st) st.textContent  = STATUS_LABELS[S.phase] || '';
    const f = $id('timerProgressFill'), e = $id('timerProgressEmpty');
    if (f && e) { const n = Math.round(Math.max(0, totSec() - rem) / totSec() * 20); f.textContent = '█'.repeat(Math.min(n, 20)); e.textContent = '░'.repeat(20 - n); }
    _drawRing(); _updateButtons(); _updateSubjStat();
}

function _updateButtons() {
    const bs = $id('btnStart'), bp = $id('btnPause'), br = $id('btnReset');
    if (!bs || !bp || !br) return;
    switch (S.phase) {
        case 'idle': bs.style.display='';bs.textContent='▶ 开始专注';bs.disabled=!S.subject;bs.title=S.subject?'':'请先选择学习科目';bp.style.display='none';br.style.display='none';break;
        case 'focus':case 'warn': bs.style.display='none';bp.style.display='';bp.textContent='⏸ 暂停';bp.disabled=false;br.style.display='';break;
        case 'pause':case 'rest': bs.style.display='';bs.textContent='▶ 继续';bs.disabled=!S.subject;bp.style.display='none';br.style.display='';break;
        case 'done': bs.style.display='none';bp.style.display='none';br.style.display='';break;
    }
}

function _updateSubjStat() {
    const el = $id('timerSubjectStat'); if (!el || !S.subject) { if (el) el.textContent = ''; return; }
    const mins = getRecords().filter(r => r.date === getTodayStr() && r.subject === S.subject).reduce((s, r) => s + r.duration, 0);
    el.innerHTML = mins > 0 ? `今日 <span>${escapeHTML(S.subject)}</span>：<span>${mins}</span> 分钟` : `今日 <span>${escapeHTML(S.subject)}</span>：暂无记录`;
}

function _setDuration(m) {
    if (S.phase !== 'idle') return; S.focusDuration = m;
    document.querySelectorAll('.timer-dur-btn').forEach(b => b.classList.toggle('active', +b.dataset.dur === m));
    const clk = $id('timerClock'); if (clk) clk.textContent = fmtClock(m * 60);
    _updateUI(); _saveSession();
}

/* ---- Controls ---- */

function start() {
    if (S.phase === 'focus' || S.phase === 'warn') return;
    if (!S.subject) { const h = $id('timerSubjectHint'); if (h) h.classList.add('visible'); return; }
    const h = $id('timerSubjectHint'); if (h) h.classList.remove('visible');
    if (S.phase === 'idle' || S.phase === 'done') {
        S.startedAt = Date.now(); S.phase = 'focus'; _particles.clear();
        S.targetEnd = Date.now() + S.focusDuration * 60 * 1000; S.pausedRemaining = S.focusDuration * 60;
        if (_mainChar) { _mainChar.frames = getFrames('focus'); _mainChar.reset(); }
    } else if (S.phase === 'pause' || S.phase === 'rest') {
        S.phase = 'focus'; S.targetEnd = Date.now() + S.pausedRemaining * 1000;
        if (_mainChar) { _mainChar.frames = getFrames('focus'); _mainChar.reset(); }
    }
    document.documentElement.style.setProperty('--accent', PHASE_ACCENTS.focus);
    _updateUI(); _startAll(); _saveSession();
}

function pause() {
    if (S.phase !== 'focus' && S.phase !== 'warn') return;
    S.pausedRemaining = remSec(); S.phase = 'pause';
    _stopRaf(); _stopCharLoop(); _stopTitleBlink();
    document.documentElement.style.setProperty('--accent', PHASE_ACCENTS.pause);
    _updateUI(); _saveSession();
    if (_mainChar) { _mainChar.frames = getFrames('pause'); _mainChar.drawStatic(0); }
}

function reset() {
    _stopAll(); S.phase = 'idle'; S.targetEnd = 0; S.pausedRemaining = 0; S.startedAt = 0;
    _particles.clear();
    document.documentElement.style.setProperty('--accent', PHASE_ACCENTS.idle);
    _updateUI(); const clk = $id('timerClock'); if (clk) clk.textContent = fmtClock(S.focusDuration * 60);
    _clearSession();
    if (_mainChar) { _mainChar.frames = getFrames('idle'); _mainChar.drawStatic(0); }
}

/* ---- Tick ---- */

function _tick() {
    const rem = remSec();
    if (S.phase === 'focus' && rem <= 120 && rem > 0) {
        S.phase = 'warn';
        if (_mainChar) { _mainChar.frames = getFrames('warn'); _mainChar.reset(); }
    }
    if (rem <= 0) { _stopAll(); _onDone(); return; }
    _updateUI();
    _pSpawn++;
    if (_pSpawn >= 8) { _pSpawn = 0; _autoParticle(); }
    _particles.update(0.016);
    _rafId = requestAnimationFrame(_tick);
}

function _startRaf() { if (_rafId) cancelAnimationFrame(_rafId); _rafId = requestAnimationFrame(_tick); }
function _stopRaf()  { if (_rafId) { cancelAnimationFrame(_rafId); _rafId = null; } }

function _autoParticle() {
    if (!_mainChar) return;
    const cv = _mainChar.canvas; const rect = cv.getBoundingClientRect();
    if (rect.width === 0) return;
    const cx = rect.left + rect.width / 2, cy = rect.top + 10;
    if (S.phase === 'idle' && Math.random() < 0.4) _particles.emit('z', cx + 10, cy, 1);
    if (S.phase === 'done') _particles.emit('star', cx, cy + 10, 1);
}

/* ---- Character loop ---- */

function _startCharLoop() {
    if (_charLoop) return;
    _charLoop = setInterval(() => {
        const now = performance.now();
        if (_mainChar) { _mainChar.draw(now); _particles.draw(_mainChar.ctx); }
        _drawStarfieldDecor(Date.now());
    }, CHAR_MS);
}
function _stopCharLoop() { if (_charLoop) { clearInterval(_charLoop); _charLoop = null; } }
function _startAll()  { _startRaf(); _startCharLoop(); _startTitleBlink(); }
function _stopAll()   { _stopRaf(); _stopCharLoop(); _stopTitleBlink(); }

/* ---- Encouragement ---- */

function _showEncouragement() {
    if (Date.now() - _encTime < 2000) return;
    _encTime = Date.now();
    const quote = ENCOURAGEMENTS[Math.floor(Math.random() * ENCOURAGEMENTS.length)];
    const el = document.createElement('div'); el.className = 'pomo-encouragement'; el.textContent = quote;
    document.body.appendChild(el); setTimeout(() => el.remove(), 1800);
}

/* ---- Ring ---- */

function _setupRingCanvas() {
    const cv = $id('timerRingCanvas'); if (!cv) return;
    const wrap = cv.parentElement, sz = wrap ? wrap.clientWidth : 220;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    cv.width = sz * dpr; cv.height = sz * dpr;
    cv.style.width = sz + 'px'; cv.style.height = sz + 'px';
    cv.getContext('2d').setTransform(1, 0, 0, 1, 0, 0); cv.getContext('2d').scale(dpr, dpr);
}

function _drawRing() {
    const cv = $id('timerRingCanvas'); if (!cv) return;
    const ctx = cv.getContext('2d'), dpr = Math.min(devicePixelRatio || 1, 2);
    const w = cv.width / dpr, h = cv.height / dpr, cx = w / 2, cy = h / 2, or = (Math.min(w, h) / 2) - 6;
    const p = Math.max(0, remSec() / totSec());
    ctx.clearRect(0, 0, w, h);
    ctx.beginPath(); ctx.arc(cx, cy, or, 0, Math.PI * 2); ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(37,42,53,0.7)'; ctx.stroke();
    const a0 = -Math.PI / 2, a1 = a0 + Math.PI * 2 * p;
    ctx.beginPath(); ctx.arc(cx, cy, or, a0, a1); ctx.lineWidth = 3;
    ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#0ea5e9'; ctx.stroke();
    const dx = cx + Math.cos(a1) * or, dy = cy + Math.sin(a1) * or;
    ctx.fillStyle = ctx.strokeStyle; ctx.fillRect(Math.round(dx - 2.5), Math.round(dy - 2.5), 5, 5);
}

/* ---- Title blink ---- */

function _startTitleBlink() {
    if (_titleIntv) return; let toggle = false;
    _titleIntv = setInterval(() => {
        if (S.phase !== 'idle' && S.phase !== 'done' && S.phase !== 'pause' && S.phase !== 'rest') {
            document.title = toggle ? `【${fmtClock(remSec())}】番茄钟 - StudyFlow` : `🍅 ${fmtClock(remSec())} - StudyFlow`;
            toggle = !toggle;
        }
    }, 1000);
}
function _stopTitleBlink() { if (_titleIntv) { clearInterval(_titleIntv); _titleIntv = null; } document.title = 'StudyFlow - 学习追踪工具'; }

/* ---- Completion ---- */

function _onDone() {
    S.phase = 'done'; _clearSession();
    if (_mainChar) { _mainChar.frames = getFrames('done'); _mainChar.reset(); }
    _particles.clear();
    const cv = _mainChar ? _mainChar.canvas : null;
    if (cv) { const r = cv.getBoundingClientRect(); _particles.emit('star', r.left + r.width / 2, r.top + 20, 8); }
    document.documentElement.style.setProperty('--accent', PHASE_ACCENTS.done);
    _updateUI();
    const startT = fmtHHMM(S.startedAt), endT = fmtHHMM(Date.now()), note = `番茄钟专注时段：${startT} - ${endT}`;
    const recordId = Date.now();
    const pomo = savePomodoro({ date: getTodayStr(), duration: S.focusDuration, subject: S.subject, note });
    saveCustomSubject(S.subject);
    const recs = getRecords();
    recs.unshift({ id: recordId, date: getTodayStr(), subject: S.subject, duration: S.focusDuration, note, source: 'pomodoro', taskId: S.taskId || null, createdAt: Date.now() });
    saveRecords(recs);
    if (S.taskId) {
        Tasks.linkPomodoro(S.taskId, pomo.id);
        Tasks.linkRecord(S.taskId, recordId);
    }
    Achievements.check();
    if (_channel) _channel.postMessage({ type: 'done', subject: S.subject, duration: S.focusDuration });
    window.dispatchEvent(new CustomEvent('pomodoro-updated'));
    _showDoneModal();
}

function _showDoneModal() {
    const old = document.querySelector('.pomo-modal-overlay'); if (old) old.remove();
    const ov = document.createElement('div'); ov.className = 'pomo-modal-overlay';
    ov.innerHTML = `
        <div class="pomo-modal">
            <div class="pomo-modal-icon">🎉</div>
            <div class="pomo-modal-title">番茄钟完成！</div>
            <div class="pomo-modal-detail">本次专注：<strong>${S.focusDuration} 分钟</strong><br>科目：<strong>${escapeHTML(S.subject)}</strong></div>
            <div class="pomo-modal-saved-tag">✔ 已自动保存到学习记录</div>
            <div class="pomo-modal-actions">
                <button class="btn btn-primary" id="modalDetail" style="font-size:0.78rem;padding:8px 16px;">📝 添加详细笔记</button>
                <button class="btn btn-ghost" id="modalSkip" style="font-size:0.78rem;padding:8px 14px;">完成</button>
            </div>
        </div>`;
    document.body.appendChild(ov);
    document.getElementById('modalDetail').addEventListener('click', () => {
        ov.remove();
        if (window.switchTab) { window.switchTab('records', 'form'); setTimeout(() => { const se = $id('recSubject'), de = $id('recDuration'), ne = $id('recNote'), te = $id('recTask'); if (se) se.value = S.subject; if (de) de.value = S.focusDuration; if (ne) ne.value = `番茄钟专注时段：${fmtHHMM(S.startedAt)} - ${fmtHHMM(Date.now())}`; if (te && S.taskId) te.value = String(S.taskId); }, 200); }
    });
    document.getElementById('modalSkip').addEventListener('click', () => { ov.remove(); reset(); });
    ov.addEventListener('click', e => { if (e.target === ov) { ov.remove(); reset(); } });
}

/* ---- sessionStorage ---- */

function _saveSession() {
    try { sessionStorage.setItem(SESSION_KEY, JSON.stringify({ phase: S.phase, subject: S.subject, focusDuration: S.focusDuration, targetEnd: S.targetEnd, pausedRemaining: S.pausedRemaining, startedAt: S.startedAt, taskId: S.taskId, savedAt: Date.now() })); } catch (e) {}
}
function _clearSession() { try { sessionStorage.removeItem(SESSION_KEY); } catch (e) {} }
function _restoreSession() {
    try {
        const raw = sessionStorage.getItem(SESSION_KEY); if (!raw) return false;
        const d = JSON.parse(raw); if (!d || d.phase === 'done' || d.phase === 'idle') return false;
        const elapsed = (Date.now() - d.savedAt) / 1000;
        S.phase = d.phase; S.subject = d.subject; S.focusDuration = d.focusDuration; S.startedAt = d.startedAt; S.taskId = d.taskId ?? null;
        if (d.phase === 'pause' || d.phase === 'rest') { S.pausedRemaining = d.pausedRemaining; S.targetEnd = 0; }
        else { S.targetEnd = d.targetEnd - elapsed * 1000; if (Date.now() >= S.targetEnd) { _onDone(); return false; } }
        return true;
    } catch (e) { return false; }
}

function _beforeUnload(e) {
    if (S.phase === 'focus' || S.phase === 'warn') { e.preventDefault(); e.returnValue = '计时进行中，确定离开？'; return e.returnValue; }
}
function _setupChannel() {
    try { _channel = new BroadcastChannel('studyflow_pomodoro'); _channel.addEventListener('message', e => { if (e.data?.type === 'done') { _updateSubjStat(); window.dispatchEvent(new CustomEvent('pomodoro-updated')); } }); } catch (e) {}
}

/* ---- Canvas setup ---- */

function _setupPixelCanvas(id, w, h, scale) {
    const cv = document.getElementById(id); if (!cv) return null;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = w * scale * dpr; cv.height = h * scale * dpr;
    cv.style.width = (w * scale) + 'px'; cv.style.height = (h * scale) + 'px';
    cv.getContext('2d').setTransform(1, 0, 0, 1, 0, 0); cv.getContext('2d').scale(dpr, dpr);
}

/* ================================================================
   RENDER — single cleaned-up timer page
   ================================================================ */

function _pendingTaskId() {
    const id = window.__pomodoroTaskId;
    if (id) { window.__pomodoroTaskId = null; try { sessionStorage.removeItem('sf_pomodoro_task'); } catch (e) {} return Number(id); }
    try {
        const raw = sessionStorage.getItem('sf_pomodoro_task');
        if (raw) { sessionStorage.removeItem('sf_pomodoro_task'); return Number(raw); }
    } catch (e) {}
    return null;
}

function render(container) {
    _container = container; _stopAll(); _stopTitleBlink();
    const restored = _restoreSession();
    if (!restored) { S.phase = 'idle'; S.subject = ''; S.focusDuration = DEFAULT_DUR; S.targetEnd = 0; S.pausedRemaining = 0; S.startedAt = 0; S.taskId = _pendingTaskId(); _particles.clear(); }
    document.documentElement.style.setProperty('--accent', PHASE_ACCENTS[S.phase] || PHASE_ACCENTS.idle);

    const subs = getAllSubjects();
    const subOpts = subs.map(s => `<option value="${escapeHTML(s)}"${s === S.subject ? ' selected' : ''}>${escapeHTML(s)}</option>`).join('');
    const tasks = getTasks().filter(t => t.status !== 'completed');
    const taskOpts = tasks.map(t => `<option value="${t.id}"${t.id === S.taskId ? ' selected' : ''}>${escapeHTML(t.title)}</option>`).join('');
    const noTasks = tasks.length === 0;
    const clockTxt = (S.phase === 'idle' || S.phase === 'done') ? fmtClock(S.focusDuration * 60) : fmtClock(remSec());

    // 16×6=96px desktop, 16×5=80px mobile
    const isMobile = window.innerWidth <= 480;
    const mainScale = isMobile ? 5 : 6;

    container.innerHTML = `
        <div class="pomodoro-container">
            <div class="pixel-card">

                <button class="btn-back" id="btnBackToEntry">&larr; 返回番茄钟</button>

                <div class="timer-task-row">
                    <div class="timer-task-select">
                        <select class="pixel-select" id="timerTaskSelect" style="font-size:0.82rem;">
                            <option value="">-- 选择任务（可选）--</option>${taskOpts}
                        </select>
                        <div class="timer-task-hint" id="timerTaskHint">${noTasks ? '暂无进行中的任务，去创建一个吧' : ''}</div>
                    </div>
                </div>

                <div class="timer-subject-row">
                    <div class="timer-subject-select">
                        <select class="pixel-select" id="timerSubjectSelect" style="font-size:0.82rem;">
                            <option value="">-- 选择学习科目 --</option>${subOpts}
                        </select>
                        <div class="timer-subject-hint" id="timerSubjectHint">! 请先选择学习科目</div>
                    </div>
                    <div class="timer-subject-stat" id="timerSubjectStat"></div>
                </div>

                <div class="timer-durations" id="timerDurations">
                    ${DURATIONS.map(d => `<button class="timer-dur-btn${d === S.focusDuration ? ' active' : ''}" data-dur="${d}" onclick="PomodoroTimer._setDuration(${d})">${d} 分钟</button>`).join('')}
                </div>

                <div class="timer-character-wrap" id="timerCharacterWrap" onclick="PomodoroTimer._onCharClick(event)">
                    <canvas id="pixelCharCanvas"></canvas>
                </div>

                <div class="timer-ring-wrap" id="timerRingWrap">
                    <canvas id="timerRingCanvas"></canvas>
                    <div class="timer-ring-inner">
                        <div class="timer-clock" id="timerClock">${clockTxt}</div>
                        <div class="timer-phase" id="timerPhase">${STATUS_LABELS[S.phase] || ''}</div>
                    </div>
                </div>

                <div class="timer-progress-bar">
                    <span class="timer-progress-fill" id="timerProgressFill"></span>
                    <span class="timer-progress-empty" id="timerProgressEmpty"></span>
                </div>

                <div class="timer-controls" id="timerControls">
                    <button class="btn btn-start" id="btnStart" onclick="PomodoroTimer.start()"
                            ${!S.subject ? 'disabled title="请先选择学习科目"' : ''}>
                        ${S.phase === 'pause' || S.phase === 'rest' ? '▶ 继续' : '▶ 开始专注'}
                    </button>
                    <button class="btn btn-pause" id="btnPause" onclick="PomodoroTimer.pause()"
                            ${S.phase !== 'focus' && S.phase !== 'warn' ? 'style="display:none;"' : ''}>
                        ⏸ 暂停
                    </button>
                    <button class="btn btn-reset" id="btnReset" onclick="PomodoroTimer.reset()"
                            ${S.phase === 'idle' ? 'style="display:none;"' : ''}>
                        ↺ 重置
                    </button>
                </div>

                <div class="timer-status" id="timerStatus">${STATUS_LABELS[S.phase] || ''}</div>

            </div>
        </div>`;

    // Wire events
    const tsel = $id('timerTaskSelect');
    if (tsel) tsel.addEventListener('change', () => {
        S.taskId = tsel.value ? Number(tsel.value) : null;
        // Auto-fill the subject from the chosen task when subject is empty
        if (S.taskId && !S.subject) {
            const task = getTasks().find(t => t.id === S.taskId);
            if (task && task.subject) {
                S.subject = task.subject;
                const subSel = $id('timerSubjectSelect');
                if (subSel) subSel.value = S.subject;
                const h = $id('timerSubjectHint'); if (h) h.classList.remove('visible');
                _updateSubjStat();
            }
        }
        _updateButtons();
        if (S.phase === 'idle') _saveSession();
    });
    const sel = $id('timerSubjectSelect');
    if (sel) sel.addEventListener('change', () => { S.subject = sel.value; const h = $id('timerSubjectHint'); if (h) h.classList.remove('visible'); _updateButtons(); _updateSubjStat(); if (S.phase === 'idle') _saveSession(); });
    const back = $id('btnBackToEntry');
    if (back) back.addEventListener('click', () => { destroy(); window.switchTab?.('pomodoro'); });

    // Setup canvases
    setTimeout(() => {
        _setupPixelCanvas('pixelCharCanvas', CHAR_W, CHAR_H, mainScale);
        _setupRingCanvas();
        _mainChar = new PixelCharacter($id('pixelCharCanvas'), getFrames(S.phase), mainScale, PALETTE, CHAR_FPS);
        _mainChar.drawStatic(0);
        _updateUI();
        if (S.phase === 'focus' || S.phase === 'warn') _startAll();
    }, 50);
}

/* ---- Lifecycle ---- */

function destroy() { _stopAll(); cleanup(); }
function cleanup() {
    _stopAll(); if (_channel) { try { _channel.close(); } catch (e) {} } _channel = null;
    window.removeEventListener('beforeunload', _beforeUnload); _clearSession();
}
function getState() { return { phase: S.phase, subject: S.subject, duration: S.focusDuration, remaining: remSec() }; }

const PomodoroTimer = {
    start: () => start(), pause: () => pause(), resume: () => start(), reset: () => reset(),
    _setDuration: m => _setDuration(m),
    _onCharClick: () => _showEncouragement(),
    init: c => { window.addEventListener('beforeunload', _beforeUnload); _setupChannel(); render(c); },
    getState, destroy, drawRing: _drawRing,
};
window.PomodoroTimer = PomodoroTimer;
export { PomodoroTimer };