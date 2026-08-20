/* ================================================================
   pomodoro.js — StudyFlow Pomodoro Timer module

   Public API:
     Pomodoro.render(container)        — entry page with stats + buttons
     Pomodoro.renderTimer(container)   — focus timer sub-page
     Pomodoro.renderStats(container)   — statistics sub-page
     Pomodoro.updateEntryStats()       — in-place refresh of quick stats
     Pomodoro.startTimer()             — start / resume the timer
     Pomodoro.pauseTimer()             — pause
     Pomodoro.resetTimer()             — reset to idle

   Timer config: selectable focus (15/25/45/60 min), break 5, long 15
   Uses Date.now() for accuracy across tab switches.

   Depends on: storage.js, utils.js
   ================================================================ */

import {
    getPomodoros, savePomodoro, getPomodoroStats,
} from '../shared/js/storage.js';
import {
    getRecords, saveRecords, getAllSubjects, saveCustomSubject,
} from '../shared/js/storage.js';
import { escapeHTML, getTodayStr, showToast } from '../shared/js/utils.js';
import { PomodoroTimer } from './pomodoro-timer.js';

/* ================================================================
   Timer constants & mutable state
   ================================================================ */

const BREAK_MIN   = 5;
const LONG_MIN    = 15;
const LONG_AFTER  = 4;

const DURATION_OPTIONS = [15, 25, 45, 60];
const DEFAULT_FOCUS    = 25;

/** @type {'idle'|'focus'|'break'|'longBreak'|'paused'} */
let _phase            = 'idle';
let _focusDuration    = DEFAULT_FOCUS;   // user-chosen focus minutes
let _targetEnd        = 0;              // Date.now() timestamp when current phase ends
let _pausedRemaining  = 0;              // remaining seconds at pause time
let _rafId            = null;           // requestAnimationFrame for ring + clock
let _sessionCount     = 0;
let _totalFocusToday  = 0;
let _titleInterval    = null;           // title blink interval

/* ================================================================
   Internal helpers
   ================================================================ */

function formatClock(seconds) {
    const s = Math.max(0, seconds);
    const m = Math.floor(s / 60);
    const sec = s % 60;
    return String(m).padStart(2, '0') + ':' + String(sec).padStart(2, '0');
}

function phaseLabel(p) {
    switch (p) {
        case 'focus':      return '专注中...';
        case 'break':      return '休息中...';
        case 'longBreak':  return '长休息中...';
        case 'paused':     return '已暂停';
        default:           return '准备开始';
    }
}

const PHASE_ACCENTS = {
    focus:     '#fb923c',
    break:     '#34d399',
    longBreak: '#a78bfa',
    paused:    '#eab308',
    idle:      '#0ea5e9',
};

/** Seconds remaining in the current phase (derived from _targetEnd). */
function remainingSeconds() {
    if (_phase === 'idle') return _focusDuration * 60;
    if (_phase === 'paused') return _pausedRemaining;
    return Math.max(0, Math.ceil((_targetEnd - Date.now()) / 1000));
}

/** Total seconds for the current phase. */
function totalPhaseSeconds() {
    if (_phase === 'idle' || _phase === 'paused') return _focusDuration * 60;
    if (_phase === 'focus')  return _focusDuration * 60;
    if (_phase === 'break')  return BREAK_MIN * 60;
    if (_phase === 'longBreak') return LONG_MIN * 60;
    return _focusDuration * 60;
}

/* ================================================================
   Canvas progress ring
   ================================================================ */

function drawRing() {
    const canvas = document.getElementById('timerRingCanvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const outerR = (Math.min(w, h) / 2) - 6;
    const innerR = outerR - 8;
    const remaining = remainingSeconds();
    const total    = totalPhaseSeconds();
    const progress = total > 0 ? Math.max(0, remaining / total) : 1;

    ctx.clearRect(0, 0, w, h);

    // Outer track (dark)
    ctx.beginPath();
    ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(37,42,53,0.7)';
    ctx.stroke();

    // Progress arc
    const startAngle = -Math.PI / 2;
    const endAngle   = startAngle + (Math.PI * 2 * progress);
    ctx.beginPath();
    ctx.arc(cx, cy, outerR, startAngle, endAngle);
    ctx.lineWidth = 3;
    ctx.strokeStyle = getComputedStyle(document.documentElement)
        .getPropertyValue('--accent').trim() || '#0ea5e9';
    ctx.stroke();

    // Small dot at the head of the arc
    const dotX = cx + Math.cos(endAngle) * outerR;
    const dotY = cy + Math.sin(endAngle) * outerR;
    ctx.fillStyle = ctx.strokeStyle;
    ctx.fillRect(Math.round(dotX - 2), Math.round(dotY - 2), 5, 5);

    // Inner circle (subtle)
    ctx.beginPath();
    ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(37,42,53,0.4)';
    ctx.stroke();
}

function startRingLoop() {
    if (_rafId) cancelAnimationFrame(_rafId);
    function tick() {
        if (_phase === 'idle') { _rafId = null; return; }
        drawRing();
        _rafId = requestAnimationFrame(tick);
    }
    _rafId = requestAnimationFrame(tick);
}

function flashRing() {
    const wrap = document.getElementById('timerRingWrap');
    if (!wrap) return;
    wrap.classList.add('flash');
    setTimeout(() => wrap.classList.remove('flash'), 1200);
}

function setupRingCanvas() {
    const canvas = document.getElementById('timerRingCanvas');
    if (!canvas) return;
    const size = canvas.parentElement.clientWidth;
    const dpr  = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width  = size * dpr;
    canvas.height = size * dpr;
    canvas.style.width  = size + 'px';
    canvas.style.height = size + 'px';
    const ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.scale(dpr, dpr);
    drawRing();
}

/* ================================================================
   Web Audio beep
   ================================================================ */

function playBeep(count = 3) {
    try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        for (let i = 0; i < count; i++) {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'square';
            osc.frequency.value = 880;
            gain.gain.setValueAtTime(0.25, ctx.currentTime + i * 0.35);
            gain.gain.exponentialRampToValueAtTime(
                0.001, ctx.currentTime + i * 0.35 + 0.2);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(ctx.currentTime + i * 0.35);
            osc.stop(ctx.currentTime + i * 0.35 + 0.22);
        }
    } catch (e) { /* Audio not available */ }
}

/* ================================================================
   Page Visibility & title blink
   ================================================================ */

function startTitleBlink() {
    if (_titleInterval) return;
    let toggle = false;
    const base = 'StudyFlow';
    function blink() {
        if (document.hidden && _phase !== 'idle' && _phase !== 'paused') {
            const s = remainingSeconds();
            const time = formatClock(s);
            document.title = toggle
                ? `【番茄钟】 ${time}`
                : `🍅 ${time} - ${base}`;
            toggle = !toggle;
        } else if (!document.hidden) {
            document.title = base;
        }
    }
    _titleInterval = setInterval(blink, 1000);
    blink();
}

function stopTitleBlink() {
    if (_titleInterval) { clearInterval(_titleInterval); _titleInterval = null; }
    document.title = 'StudyFlow - 学习追踪工具';
}

document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
        // Tab is visible again → update clock from Date.now()
        if (_phase !== 'idle' && _phase !== 'paused') {
            updateClockDOM();
            drawRing();
        }
        stopTitleBlink();
    } else {
        if (_phase !== 'idle' && _phase !== 'paused') {
            startTitleBlink();
        }
    }
});

/* ================================================================
   DOM update helpers
   ================================================================ */

function updateClockDOM() {
    const clock = document.getElementById('timerClock');
    if (clock) clock.textContent = formatClock(remainingSeconds());
}

function updatePhaseDOM() {
    const el = document.getElementById('timerPhase');
    if (el) el.textContent = phaseLabel(_phase);
}

function updateSessionInfoDOM() {
    const el = document.getElementById('timerSessionInfo');
    if (el) {
        el.textContent = `本次已专注 ${_totalFocusToday} 分钟 · 共完成 ${_sessionCount} 个番茄`;
    }
}

function updateButtonStates() {
    const btnStart  = document.getElementById('btnStart');
    const btnPause  = document.getElementById('btnPause');
    const btnReset  = document.getElementById('btnReset');

    if (!btnStart || !btnPause || !btnReset) return;

    switch (_phase) {
        case 'idle':
            btnStart.style.display = '';
            btnStart.textContent   = '▶ 开始专注';
            btnPause.style.display = 'none';
            btnReset.style.display = 'none';
            break;
        case 'focus':
        case 'break':
        case 'longBreak':
            btnStart.style.display  = 'none';
            btnPause.style.display  = '';
            btnPause.textContent    = '⏸ 暂停';
            btnReset.style.display  = '';
            break;
        case 'paused':
            btnStart.style.display  = '';
            btnStart.textContent    = '▶ 继续';
            btnPause.style.display  = 'none';
            btnReset.style.display  = '';
            break;
    }
}

function updateAllDOM() {
    updateClockDOM();
    updatePhaseDOM();
    updateSessionInfoDOM();
    updateButtonStates();
    drawRing();
}

/* ================================================================
   Timer engine — Date.now() based, via rAF loop
   ================================================================ */

function _rafTick() {
    if (_phase === 'idle' || _phase === 'paused') {
        _rafId = null;
        return;
    }

    const remaining = remainingSeconds();
    updateClockDOM();
    drawRing();

    if (remaining <= 0) {
        // Phase complete
        cancelAnimationFrame(_rafId);
        _rafId = null;
        _onPhaseComplete();
        return;
    }

    _rafId = requestAnimationFrame(_rafTick);
}

function _startRafLoop() {
    if (_rafId) cancelAnimationFrame(_rafId);
    _rafId = requestAnimationFrame(_rafTick);
}

/* ---- Phase transition ---- */

function _switchPhase(newPhase, durationMin) {
    _phase    = newPhase;
    _targetEnd = Date.now() + durationMin * 60 * 1000;

    const accent = PHASE_ACCENTS[newPhase] || PHASE_ACCENTS.idle;
    document.documentElement.style.setProperty('--accent', accent);
}

function _onPhaseComplete() {
    playBeep(3);

    if (_phase === 'focus') {
        // Focus just finished
        _sessionCount++;
        _totalFocusToday += _focusDuration;

        // Don't save yet — modal will save with subject/note
        updateEntryStats();
        updateSessionInfoDOM();

        // Show completion modal (which handles saving)
        _showCompletionModal();

        // Move to break
        const breakType = (_sessionCount % LONG_AFTER === 0) ? 'longBreak' : 'break';
        const breakMin  = breakType === 'longBreak' ? LONG_MIN : BREAK_MIN;
        _switchPhase(breakType, breakMin);
        updateAllDOM();
        _startRafLoop();
        flashRing();

    } else {
        // Break finished → go back to focus
        showToast('休息结束！准备开始下一个番茄吧~');
        _switchPhase('focus', _focusDuration);
        updateAllDOM();
        _startRafLoop();
        flashRing();
    }
}

/* ================================================================
   COMPLETION MODAL — save as learning record
   ================================================================ */

function _showCompletionModal() {
    // Remove any existing modal
    const old = document.querySelector('.pomo-modal-overlay');
    if (old) old.remove();

    const subjects   = getAllSubjects();
    const subOptions = subjects.map(s =>
        `<option value="${escapeHTML(s)}">${escapeHTML(s)}</option>`).join('');

    const overlay = document.createElement('div');
    overlay.className = 'pomo-modal-overlay';
    overlay.innerHTML = `
        <div class="pomo-modal">
            <div class="pomo-modal-icon">🍅</div>
            <div class="pomo-modal-title">番茄完成！</div>
            <div class="pomo-modal-desc">
                专注 ${_focusDuration} 分钟达成！<br>
                要保存为学习记录吗？
            </div>

            <div class="form-group" style="margin-bottom:10px;text-align:left;">
                <label style="font-family:var(--font-mono);font-size:0.72rem;color:var(--text-secondary);">
                    科目
                </label>
                <input type="text" id="modalSubject" class="pixel-input"
                       list="modalSubjectList" placeholder="选择或输入科目..."
                       autocomplete="off" style="font-size:0.82rem;">
                <datalist id="modalSubjectList">${subOptions}</datalist>
            </div>

            <div class="form-group" style="margin-bottom:14px;text-align:left;">
                <label style="font-family:var(--font-mono);font-size:0.72rem;color:var(--text-secondary);">
                    笔记 <span style="color:var(--text-muted);">(可选)</span>
                </label>
                <textarea id="modalNote" class="pixel-textarea" rows="2"
                          placeholder="今天学了什么..."
                          style="font-size:0.82rem;min-height:56px;"
                >${_focusDuration} 分钟番茄钟</textarea>
            </div>

            <div class="pomo-modal-actions">
                <button class="btn btn-primary" id="modalSave" style="font-size:0.78rem;padding:8px 18px;">
                    💾 保存记录
                </button>
                <button class="btn btn-ghost" id="modalSkip" style="font-size:0.78rem;padding:8px 14px;">
                    跳过
                </button>
            </div>
        </div>
    `;

    document.body.appendChild(overlay);

    // Focus the subject input
    setTimeout(() => {
        const inp = document.getElementById('modalSubject');
        if (inp) inp.focus();
    }, 100);

    // Handlers
    document.getElementById('modalSave').addEventListener('click', () => {
        const subject = document.getElementById('modalSubject').value.trim() || '番茄钟';
        const note    = document.getElementById('modalNote').value.trim();

        // Save pomodoro session with subject/note
        savePomodoro({ date: getTodayStr(), duration: _focusDuration, subject, note });

        // Also save as learning record
        saveCustomSubject(subject);
        const allRecords = getRecords();
        allRecords.unshift({
            id: Date.now(),
            date: getTodayStr(),
            subject: subject,
            duration: _focusDuration,
            note: note,
            createdAt: Date.now(),
        });
        saveRecords(allRecords);

        overlay.remove();
        showToast('[ OK ] 番茄记录已保存！');
    });

    document.getElementById('modalSkip').addEventListener('click', () => {
        // Still track the pomodoro, just without subject/note
        savePomodoro({ date: getTodayStr(), duration: _focusDuration });
        overlay.remove();
    });

    // Close on overlay click (not on modal card click)
    overlay.addEventListener('click', (e) => {
        if (e.target === overlay) overlay.remove();
    });
}

/* ================================================================
   PUBLIC API
   ================================================================ */

/**
 * Render the pomodoro entry (overview) page.
 */
function render(container) {
    stopTitleBlink();
    if (_rafId) { cancelAnimationFrame(_rafId); _rafId = null; }
    _phase = 'idle';

    const stats = getPomodoroStats();

    container.innerHTML = `
        <div class="pomodoro-container">
            <div class="pixel-card">
                <button class="btn-back" onclick="switchTab('dashboard')">&larr; 返回仪表盘</button>
                <div class="hero">
                    <div class="hero-icon">🍅</div>
                    <h1>番茄钟</h1>
                    <div class="pixel-divider"></div>
                    <p>25 分钟专注 + 5 分钟休息，<br>用节奏打败拖延。</p>

                    <div class="pomo-quick-stats">
                        <div class="pomo-stat-badge" id="pomo-today-badge">
                            <div class="badge-value">${stats.todayCount}</div>
                            <div class="badge-label">今日完成</div>
                        </div>
                        <div class="pomo-stat-badge" id="pomo-week-badge">
                            <div class="badge-value">${stats.weekCount}</div>
                            <div class="badge-label">本周完成</div>
                        </div>
                        <div class="pomo-stat-badge" id="pomo-max-badge">
                            <div class="badge-value">${stats.historyMax}</div>
                            <div class="badge-label">历史最高（单日）</div>
                        </div>
                    </div>

                    <div class="pomo-actions">
                        <button class="btn btn-primary" onclick="switchTab('pomodoro','timer')">
                            ⏱ 开始专注
                        </button>
                        <button class="btn btn-ghost" onclick="switchTab('pomodoro','stats')">
                            📊 查看统计
                        </button>
                    </div>
                </div>

                <div class="pomo-bottom-actions">
                    <button class="btn btn-ghost" onclick="switchTab('dashboard')"
                            style="font-size:0.78rem;padding:8px 20px;">
                        &lt; 返回仪表盘
                    </button>
                </div>
            </div>
        </div>
    `;
}

function updateEntryStats() {
    const stats = getPomodoroStats();
    const setBadge = (id, val) => {
        const el = document.getElementById(id);
        if (el) {
            const v = el.querySelector('.badge-value');
            if (v) v.textContent = val;
        }
    };
    setBadge('pomo-today-badge', stats.todayCount);
    setBadge('pomo-week-badge', stats.weekCount);
    setBadge('pomo-max-badge',  stats.historyMax);
}

/* ================================================================
   TIMER SUB-PAGE — delegated to pomodoro-timer.js module
   ================================================================ */

const Pomodoro = {};

function renderTimer(container) {
    PomodoroTimer.init(container);
}

/* ================================================================
   STATS SUB-PAGE — charts + paginated history
   ================================================================ */

/** Chart instances for stats page — destroyed on leave. */
let _statsChartInstances = [];

/** Debounced window resize → re-layout every stats chart. */
let _statsResizeDebounce = null;
function _setupStatsResize() {
    window.removeEventListener('resize', _handleStatsResize);
    window.addEventListener('resize', _handleStatsResize);
}
function _handleStatsResize() {
    clearTimeout(_statsResizeDebounce);
    _statsResizeDebounce = setTimeout(() => {
        for (const c of _statsChartInstances) {
            try { c.resize(); } catch (e) { /* */ }
        }
    }, 200);
}

function _destroyStatsCharts() {
    window.removeEventListener('resize', _handleStatsResize);
    for (const c of _statsChartInstances) {
        try { c.destroy(); } catch (e) { /* */ }
    }
    _statsChartInstances = [];
}

function _createStatsChart(canvasId, config) {
	_destroyStatsChart(canvasId);
	const el = document.getElementById(canvasId);
	if (!el) return null;
	const chart = new Chart(el, config);
	_statsChartInstances.push(chart);
	return chart;
}

function _destroyStatsChart(canvasId) {
	const idx = _statsChartInstances.findIndex(
		c => c.canvas && c.canvas.id === canvasId);
	if (idx !== -1) {
		try { _statsChartInstances[idx].destroy(); } catch (e) { /* */ }
		_statsChartInstances.splice(idx, 1);
	}
}

function _makeStatsChartOpts(overrides = {}) {
	return {
		responsive: true,
		maintainAspectRatio: false,
		animation: { duration: 600, easing: 'linear' },
		plugins: {
			legend: {
				position: 'bottom',
				labels: {
					font: { family: "'Cascadia Code','Consolas',monospace", size: 11 },
					color: '#8890a0',
					usePointStyle: true,
					pointStyleWidth: 8,
					boxWidth: 12,
					padding: 14,
				},
			},
			tooltip: {
				titleFont: { family: "'Cascadia Code','Consolas',monospace", size: 12 },
				bodyFont:  { family: "'Cascadia Code','Consolas',monospace", size: 12 },
				backgroundColor: 'rgba(24,27,38,0.96)',
				borderColor: '#252a35',
				borderWidth: 1,
				padding: 10,
			},
		},
		// Right padding prevents the last data point / label being clipped
		layout: {
			padding: { left: 8, right: 20, top: 10, bottom: 6 },
		},
		...overrides,
	};
}

function renderStats(container) {
	_destroyStatsCharts();
	stopTitleBlink();
	if (_rafId) { cancelAnimationFrame(_rafId); _rafId = null; }

	const stats   = getPomodoroStats();
	const list    = getPomodoros();
	const hasData = list.length > 0;

	// --- Bar chart data: this week Mon-Sun daily count ---
	const now       = new Date();
	const dayOfWeek = now.getDay();
	const monOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
	const mon = new Date(now);
	mon.setDate(now.getDate() + monOffset);
	const weekLabels = [];
	const weekData   = [];
	const dayNames   = ['周一','周二','周三','周四','周五','周六','周日'];
	for (let i = 0; i < 7; i++) {
		const d = new Date(mon);
		d.setDate(mon.getDate() + i);
		const ds = d.getFullYear() + '-' +
			String(d.getMonth()+1).padStart(2,'0') + '-' +
			String(d.getDate()).padStart(2,'0');
		weekLabels.push(dayNames[i]);
		weekData.push(list.filter(p => p.date === ds).length);
	}

	// --- Line chart data: last 30 days daily count ---
	const lineLabels30 = [];
	const lineData30   = [];
	for (let i = 29; i >= 0; i--) {
		const d = new Date(now);
		d.setDate(now.getDate() - i);
		const ds = d.getFullYear() + '-' +
			String(d.getMonth()+1).padStart(2,'0') + '-' +
			String(d.getDate()).padStart(2,'0');
		lineLabels30.push(ds.slice(5));
		lineData30.push(list.filter(p => p.date === ds).length);
	}

	// --- Paginated history ---
	const PAGE_SZ = 10;
	const totalPages = Math.ceil(list.length / PAGE_SZ) || 1;

	function renderHistoryPage(page) {
		const tbody = document.getElementById('pomoHistBody');
		const pagEl = document.getElementById('pomoHistPagination');
		if (!tbody) return;

		const start = (page - 1) * PAGE_SZ;
		const pageItems = list.slice(start, start + PAGE_SZ);

		tbody.innerHTML = pageItems.map(p => {
			const durMin = p.duration || 25;
			const durText = durMin >= 60
				? `${Math.floor(durMin/60)}h ${durMin%60 > 0 ? durMin%60+'m' : ''}`
				: `${durMin}m`;
			const sub = p.subject
				? `<span class="pomo-history-subject">${escapeHTML(p.subject)}</span>`
				: '<span style="color:var(--text-muted);">—</span>';
			const note = p.note
				? escapeHTML(p.note.length > 20 ? p.note.slice(0,20)+'...' : p.note)
				: '<span style="color:var(--text-muted);">—</span>';
			return `
				<tr class="pomo-hist-row">
					<td class="pomo-hist-date">${escapeHTML(p.date)}</td>
					<td class="pomo-hist-dur">${durText}</td>
					<td class="pomo-hist-subj">${sub}</td>
					<td class="pomo-hist-note">${note}</td>
				</tr>`;
		}).join('');

		if (pagEl) {
			if (totalPages <= 1) {
				pagEl.innerHTML = '';
			} else {
				let h = '';
				h += `<button ${page===1?'disabled':''} onclick="Pomodoro._statsGoPage(${page-1})">&lt;</button>`;
				for (let p = 1; p <= totalPages; p++) {
					if (p > 2 && p < totalPages - 1 && Math.abs(p - page) > 1) {
						if (p === page - 2 || p === page + 2) h += '<span class="page-info">...</span>';
						continue;
					}
					h += `<button class="${p===page?'active-page':''}" onclick="Pomodoro._statsGoPage(${p})">${p}</button>`;
				}
				h += `<button ${page===totalPages?'disabled':''} onclick="Pomodoro._statsGoPage(${page+1})">&gt;</button>`;
				pagEl.innerHTML = h;
			}
		}
	}

	// --- Render HTML ---
	container.innerHTML = `
		<div class="pomodoro-container">

			<div class="pixel-card" style="max-width:none;text-align:left;">
				<button class="btn-back" onclick="switchTab('pomodoro')">&larr; 返回番茄钟</button>
				<h2 class="section-title">[ 番茄统计 ]</h2>

				${hasData ? `
				<!-- Stats cards -->
				<div class="pomo-stats-grid">
					<div class="pomo-stat-card">
						<span class="psc-icon">🍅</span>
						<div class="psc-value">${stats.todayCount}</div>
						<div class="psc-label">今日番茄</div>
					</div>
					<div class="pomo-stat-card">
						<span class="psc-icon">📊</span>
						<div class="psc-value">${stats.weekCount}</div>
						<div class="psc-label">本周番茄</div>
					</div>
					<div class="pomo-stat-card">
						<span class="psc-icon">🏆</span>
						<div class="psc-value">${stats.totalCount}</div>
						<div class="psc-label">总番茄</div>
					</div>
				</div>

				<!-- Charts -->
				<div class="pomo-charts-grid">
					<div class="pomo-chart-card">
						<div class="pomo-chart-card-title">[ 本周每日番茄 ]</div>
						<div class="pomo-chart-container">
							<canvas id="pomoChartBar"></canvas>
						</div>
					</div>
					<div class="pomo-chart-card">
						<div class="pomo-chart-card-title">[ 近30天趋势 ]</div>
						<div class="pomo-chart-container">
							<canvas id="pomoChartLine"></canvas>
						</div>
					</div>
				</div>

				<!-- History table -->
				<h3 style="font-family:var(--font-mono);font-size:0.75rem;color:var(--text-secondary);
				           letter-spacing:1px;margin-bottom:8px;text-transform:uppercase;">
					[ 历史记录 ]
				</h3>
				<div style="overflow-x:auto;">
					<table class="pomo-hist-table">
						<thead>
							<tr>
								<th>日期</th>
								<th>时长</th>
								<th>科目</th>
								<th>笔记</th>
							</tr>
						</thead>
						<tbody id="pomoHistBody"></tbody>
					</table>
				</div>
				<div class="pomo-history-pagination" id="pomoHistPagination"></div>

				` : `
				<div class="pomo-empty">
					<span class="empty-icon">🍅</span>
					<p>还没有完成过番茄钟</p>
					<p style="font-size:0.72rem;margin-top:4px;">去专注一次吧！</p>
					<button class="btn btn-primary" style="margin-top:12px;font-size:0.8rem;padding:8px 18px;"
					        onclick="switchTab('pomodoro','timer')">⏱ 开始专注</button>
				</div>
				`}
			</div>

			<div class="pomo-bottom-actions">
				<button class="btn btn-ghost" onclick="Pomodoro.hideStats()"
				        style="font-size:0.78rem;padding:8px 20px;">
					&lt; 返回仪表盘
				</button>
			</div>

		</div>
	`;

	if (!hasData) return;

	// Render first page of history
	setTimeout(() => renderHistoryPage(1), 0);

	// Bar chart
	_createStatsChart('pomoChartBar', {
		type: 'bar',
		data: {
			labels: weekLabels,
			datasets: [{
				label: '番茄数',
				data: weekData,
				backgroundColor: '#fb923c',
				borderRadius: 0,
				borderWidth: 0,
				maxBarThickness: 40,
			}],
		},
		options: _makeStatsChartOpts({
			scales: {
				x: {
					ticks: {
						font: { family: "'Cascadia Code','Consolas',monospace", size: 11 },
						color: '#8890a0',
						autoSkip: true,
						maxTicksLimit: 7,
						maxRotation: 45,
						minRotation: 0,
					},
					grid: { color: 'rgba(37,42,53,0.5)' },
				},
				y: {
					beginAtZero: true,
					ticks: {
						font: { family: "'Cascadia Code','Consolas',monospace", size: 11 },
						color: '#8890a0',
						stepSize: 1,
						callback: v => v + ' 个',
					},
					grid: { color: 'rgba(37,42,53,0.5)' },
				},
			},
		}),
	});

	// Line chart
	_createStatsChart('pomoChartLine', {
		type: 'line',
		data: {
			labels: lineLabels30,
			datasets: [{
				label: '每日番茄',
				data: lineData30,
				borderColor: '#fb923c',
				backgroundColor: 'rgba(251,146,60,0.10)',
				borderWidth: 2,
				pointStyle: 'rect',
				pointRadius: 4,
				pointBackgroundColor: '#fb923c',
				pointBorderWidth: 0,
				tension: 0.3,
				fill: true,
			}],
		},
		options: _makeStatsChartOpts({
			scales: {
				x: {
					ticks: {
						font: { family: "'Cascadia Code','Consolas',monospace", size: 10 },
						color: '#8890a0',
						autoSkip: true,
						maxTicksLimit: 10,
						maxRotation: 45,
						minRotation: 0,
					},
					grid: { color: 'rgba(37,42,53,0.5)' },
				},
				y: {
					beginAtZero: true,
					ticks: {
						font: { family: "'Cascadia Code','Consolas',monospace", size: 11 },
						color: '#8890a0',
						stepSize: 1,
						callback: v => v + ' 个',
					},
					grid: { color: 'rgba(37,42,53,0.5)' },
				},
			},
		}),
	});

	// Expose page navigator for onclick
	Pomodoro._statsGoPage = function (p) {
		if (p < 1 || p > totalPages) return;
		renderHistoryPage(p);
	};

	// Re-layout charts on window resize (debounced)
	_setupStatsResize();
}

/** Navigate back — destroy charts, return to pomodoro entry. */
function hideStats() {
	_destroyStatsCharts();
	if (typeof window.switchTab === 'function') {
		window.switchTab('pomodoro');
	}
}

/* ================================================================
   Module export
   ================================================================ */

// Attach remaining public methods
Pomodoro.render          = render;
Pomodoro.renderTimer     = renderTimer;
Pomodoro.renderStats     = renderStats;
Pomodoro.showStats       = renderStats;
Pomodoro.hideStats       = hideStats;
Pomodoro.updateEntryStats = updateEntryStats;

// Expose to window for onclick handlers in HTML templates
window.Pomodoro = Pomodoro;

export { Pomodoro };