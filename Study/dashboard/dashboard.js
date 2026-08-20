/* ================================================================
   dashboard.js — StudyFlow Dashboard module

   Public API:
     Dashboard.render(container)       — full render of dashboard entry
     Dashboard.update()                — refresh stat-cards in-place
     Dashboard.showDetail(container)   — render data-detail sub-page
     Dashboard.hideDetail()            — navigate back to dashboard entry

   Depends on: storage.js (getRecords), utils.js (escapeHTML, getTodayStr)
               Chart.js (global `Chart` — loaded via CDN in index.html)
   ================================================================ */

import { getRecords, getWeeklyGoal, saveWeeklyGoal } from '../shared/js/storage.js';
import { escapeHTML, getTodayStr, showToast } from '../shared/js/utils.js';
import { Tasks } from '../tasks/tasks.js';
import { Insights } from './dashboard-insights.js';
import { Achievements } from '../achievements/achievements.js';
import { Reminders } from '../reminders/reminder.js';

/* ================================================================
   Module state
   ================================================================ */

/** Active Chart.js instances — destroyed before each renderDetail. */
let _chartInstances = [];

/** Canvas element IDs tracked for cleanup. */
const _CHART_IDS = ['chartBar', 'chartLine', 'chartDoughnut'];

/* ================================================================
   Internal helpers — dates
   ================================================================ */

function getWeekStart() {
    const now = new Date();
    const day  = now.getDay();
    const diff = day === 0 ? -6 : 1 - day;
    const mon  = new Date(now);
    mon.setDate(now.getDate() + diff);
    return fmtDate(mon);
}

function getWeekEnd() {
    const start = new Date(getWeekStart());
    const sun   = new Date(start);
    sun.setDate(start.getDate() + 6);
    return fmtDate(sun);
}

function getWeekDays() {
    const start = new Date(getWeekStart());
    const days  = [];
    for (let i = 0; i < 7; i++) {
        const d = new Date(start);
        d.setDate(start.getDate() + i);
        days.push(fmtDate(d));
    }
    return days;
}

/** Last 7 days (today and 6 days prior) as "YYYY-MM-DD". */
function getLast7Days() {
    const days = [];
    const now = new Date();
    for (let i = 6; i >= 0; i--) {
        const d = new Date(now);
        d.setDate(now.getDate() - i);
        days.push(fmtDate(d));
    }
    return days;
}

function fmtDate(d) {
    return d.getFullYear() + '-' +
        String(d.getMonth() + 1).padStart(2, '0') + '-' +
        String(d.getDate()).padStart(2, '0');
}

/* ================================================================
   Internal helpers — stats
   ================================================================ */

function computeStreak(records) {
    if (records.length === 0) return 0;
    const dateSet = new Set(records.map(r => r.date));
    const now   = new Date();
    const today = getTodayStr();

    // Determine which day to start counting from
    let startOffset = 0; // default: start from today
    if (!dateSet.has(today)) {
        // Today has no record → check yesterday
        const y = new Date(now);
        y.setDate(now.getDate() - 1);
        if (!dateSet.has(fmtDate(y))) return 0;
        startOffset = 1; // start from yesterday
    }

    let streak = 0;
    for (let i = startOffset; i < 365; i++) {
        const d = new Date(now);
        d.setDate(now.getDate() - i);
        if (dateSet.has(fmtDate(d))) { streak++; } else { break; }
    }
    return streak;
}

function getGreeting() {
    const h = new Date().getHours();
    if (h >= 6  && h < 12) return '早上好哇😝，让我们一起开启哇塞的一天吧😍😍😍';
    if (h >= 12 && h < 18) return '下午好呀😊，今天有没有保持专注呢😏😏😏';
    if (h >= 18 && h < 24) return '晚上好哟😶‍🌫️，快来验收一下棒棒的自己😘😘😘';
    return '这么晚了还在卷呀😁，要好好休息一下哦😪😪😪';
}

function formatDateCN() {
    const now = new Date();
    const wd  = ['星期日','星期一','星期二','星期三','星期四','星期五','星期六'];
    return `${now.getFullYear()}年${String(now.getMonth()+1).padStart(2,'0')}月${String(now.getDate()).padStart(2,'0')}日 ${wd[now.getDay()]}`;
}

function formatDuration(mins) {
    if (mins === 0) return '0m';
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (h > 0 && m > 0) return `${h}h ${m}m`;
    if (h > 0) return `${h}h`;
    return `${m}m`;
}

function buildDateMap(records) {
    const map = {};
    for (const r of records) map[r.date] = (map[r.date] || 0) + r.duration;
    return map;
}

/** Build a map of date → { subject → minutes } for the given day range. */
function buildDateSubjectMap(records, days) {
    const daySet = new Set(days);
    const map = {};
    for (const r of records) {
        if (!daySet.has(r.date)) continue;
        if (!map[r.date]) map[r.date] = {};
        map[r.date][r.subject] = (map[r.date][r.subject] || 0) + r.duration;
    }
    return map;
}

/* ================================================================
   Stat number scroll animation (requestAnimationFrame)
   ================================================================ */

/**
 * Animate a stat-card value element from 0 → target over `duration` ms.
 * Uses ease-out quad easing for a natural deceleration feel.
 * @param {HTMLElement} el      — the .stat-card-value element
 * @param {number}      target  — final numeric value
 * @param {number}      duration — ms (default 800)
 * @param {boolean}     isFloat — if true, show 1 decimal place
 */
function animateCount(el, target, duration = 800, isFloat = false) {
    if (!el || target <= 0) return;
    const startTime = performance.now();

    function tick(now) {
        const elapsed = now - startTime;
        const progress = Math.min(elapsed / duration, 1);
        // ease-out quad: decelerate toward the end
        const eased = 1 - (1 - progress) * (1 - progress);
        const current = target * eased;

        el.textContent = isFloat ? current.toFixed(1) : String(Math.floor(current));

        if (progress < 1) {
            requestAnimationFrame(tick);
        } else {
            el.textContent = isFloat ? String(target) : String(Math.floor(target));
        }
    }

    requestAnimationFrame(tick);
}

/**
 * Run count-up animation on all 4 stat cards.
 * @param {{todayMins,weekHours,streak,total}} stats
 */
function animateStats(stats) {
    animateCount(document.getElementById('stat-today'),  stats.todayMins, 800, false);
    animateCount(document.getElementById('stat-week'),  parseFloat(stats.weekHours), 800, true);
    animateCount(document.getElementById('stat-streak'), stats.streak, 800, false);
    animateCount(document.getElementById('stat-total'),  stats.total, 800, false);
}

/* ================================================================
   Compute all dashboard stats (used by render + update)
   ================================================================ */
function computeStats() {
    const records  = getRecords();
    const today    = getTodayStr();
    const weekStart = getWeekStart();

    const todayMins = records
        .filter(r => r.date === today)
        .reduce((s, r) => s + r.duration, 0);

    const weekMins = records
        .filter(r => r.date >= weekStart && r.date <= today)
        .reduce((s, r) => s + r.duration, 0);
    const weekHours = (weekMins / 60).toFixed(1);

    const streak = computeStreak(records);
    return { todayMins, weekHours, weekMins, streak, total: records.length, records };
}

/* ================================================================
   Chart.js helpers
   ================================================================ */

/** Colour palette for up to 10 subjects. */
const CHART_COLORS = [
    '#0ea5e9', '#34d399', '#fb923c', '#a78bfa',
    '#f87171', '#fbbf24', '#22d3ee', '#a3e635',
    '#f472b6', '#818cf8',
];

/** Pixel-font aware Chart.js defaults applied per canvas. */
function makePixelOptions(overrides = {}) {
    return {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 800, easing: 'linear' },
        plugins: {
            legend: {
                labels: {
                    font: { family: "'Cascadia Code','Consolas',monospace", size: 11 },
                    color: '#8890a0',
                    usePointStyle: true,
                    pointStyleWidth: 8,
                    padding: 16,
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
        ...overrides,
    };
}

/** Destroy all tracked chart instances. */
function destroyCharts() {
    for (const c of _chartInstances) {
        try { c.destroy(); } catch (e) { /* already gone */ }
    }
    _chartInstances = [];
}

/**
 * Create or replace a Chart.js instance on a canvas id.
 * Destroys any previous instance on the same id before creating.
 */
function createChart(canvasId, config) {
    destroyChart(canvasId);
    const el = document.getElementById(canvasId);
    if (!el) return null;
    const chart = new Chart(el, config);
    _chartInstances.push(chart);
    return chart;
}

function destroyChart(canvasId) {
    const idx = _chartInstances.findIndex(c => c.canvas && c.canvas.id === canvasId);
    if (idx !== -1) {
        try { _chartInstances[idx].destroy(); } catch (e) { /* */ }
        _chartInstances.splice(idx, 1);
    }
}

/* ================================================================
   PUBLIC API
   ================================================================ */

/**
 * Full render of the dashboard entry page.
 */
/** Week task-progress card HTML (task stats come from Tasks.getStats). */
function taskProgressCardHTML(s) {
    return `
        <div class="task-progress-card" onclick="switchTab('tasks')" title="查看学习任务">
            <div class="task-progress-card-head">
                <span class="task-progress-card-title">📋 本周任务进度</span>
                <span class="task-progress-card-pct" id="taskProgPct">${s.weekProgress}%</span>
            </div>
            <div class="task-progress-card-track">
                <div class="task-progress-card-fill" id="taskProgFill" style="width:${s.weekProgress}%;"></div>
            </div>
            <div class="task-progress-card-sub" id="taskProgSub">
                ${s.weekDue > 0 ? `已完成 ${s.weekDone} / ${s.weekDue} 个本周到期任务` : '本周暂无截止任务'}
            </div>
        </div>`;
}

/** Achievements entry card (unlocked count + streak warning). */
function achievementsCardHTML() {
    const list = Achievements.getAchievements();
    const unlocked = list.filter(a => a.unlocked).length;
    const total = list.length;
    const pct = total ? Math.round((unlocked / total) * 100) : 0;
    const warn = Achievements.getStreakWarning();
    return `
        <div class="task-progress-card" onclick="switchTab('achievements')" title="查看我的成就">
            <div class="task-progress-card-head">
                <span class="task-progress-card-title">🏆 我的成就</span>
                <span class="task-progress-card-pct" id="achEntryPct">${unlocked} / ${total}</span>
            </div>
            <div class="task-progress-card-track">
                <div class="task-progress-card-fill" id="achEntryFill" style="width:${pct}%;"></div>
            </div>
            <div class="task-progress-card-sub" id="achEntrySub">${warn || `已解锁 ${unlocked} 个成就，保持专注`}</div>
        </div>`;
}

/* ================================================================
   WEEKLY GOAL — 本周目标 progress bar + editor modal
   ================================================================ */

function dateStrAddDays(dateStr, n) {
    const [y, m, d] = dateStr.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    dt.setDate(dt.getDate() + n);
    return fmtDate(dt);
}

/**
 * Read the weekly goal, rolling its weekStart forward if the stored goal
 * belongs to a previous week (target hours persist as a recurring target).
 */
function getNormalizedWeeklyGoal() {
    const goal = getWeeklyGoal();
    if (!goal || !Number.isFinite(goal.targetHours) || goal.targetHours <= 0) return null;
    const thisMonday = getWeekStart();
    if (goal.weekStart !== thisMonday) {
        goal.weekStart = thisMonday;
        saveWeeklyGoal(goal);
    }
    return goal;
}

function getWeeklyProgress() {
    const goal = getNormalizedWeeklyGoal();
    const records = getRecords();
    const weekEnd = dateStrAddDays(goal.weekStart, 6);
    const thisWeekMinutes = records
        .filter(r => r.date >= goal.weekStart && r.date <= weekEnd)
        .reduce((s, r) => s + (r.duration || 0), 0);

    const currentHours = Math.round((thisWeekMinutes / 60) * 10) / 10;
    const target = goal.targetHours;
    const percentage = target > 0 ? Math.min(100, Math.round((currentHours / target) * 100)) : 0;
    const remaining = Math.max(0, Math.round((target - currentHours) * 10) / 10);

    return { target, current: currentHours, percentage, remaining };
}

function getLastWeekHours() {
    const records = getRecords();
    const thisMonday = getWeekStart();
    const lastMonday = dateStrAddDays(thisMonday, -7);
    const lastSunday = dateStrAddDays(thisMonday, -1);
    const mins = records
        .filter(r => r.date >= lastMonday && r.date <= lastSunday)
        .reduce((s, r) => s + (r.duration || 0), 0);
    return Math.round((mins / 60) * 10) / 10;
}

function weeklyGoalCardHTML() {
    const goal = getNormalizedWeeklyGoal();
    if (!goal) {
        return `
            <div class="weekly-goal-card weekly-goal-empty">
                <div class="weekly-goal-head">
                    <span class="weekly-goal-title">🎯 本周目标</span>
                    <button class="weekly-goal-edit" onclick="Dashboard.editWeeklyGoal()">设定目标</button>
                </div>
                <div class="weekly-goal-sub">设定每周学习时长目标，追踪完成进度</div>
            </div>`;
    }
    const p = getWeeklyProgress();
    const done = p.percentage >= 100;
    return `
        <div class="weekly-goal-card">
            <div class="weekly-goal-head">
                <span class="weekly-goal-title">🎯 本周目标：学习 ${p.target} 小时</span>
                <button class="weekly-goal-edit" onclick="Dashboard.editWeeklyGoal()">编辑目标</button>
            </div>
            <div class="weekly-goal-track">
                <div class="weekly-goal-fill${done ? ' done' : ''}" style="width:${p.percentage}%;"></div>
            </div>
            <div class="weekly-goal-sub">
                ${p.current}h / ${p.target}h · ${p.percentage}%${done ? ' · 已达成 🎉' : ` · 还差 ${p.remaining}h`}
            </div>
        </div>`;
}

function renderWeeklyGoalCard() {
    const el = document.getElementById('weeklyGoalCard');
    if (!el) return;
    el.innerHTML = weeklyGoalCardHTML();
}

function showGoalEditor() {
    closeGoalEditor();

    const goal = getNormalizedWeeklyGoal();
    const lastWeek = getLastWeekHours();
    const currentTarget = goal
        ? goal.targetHours
        : (lastWeek > 0 ? Math.ceil(lastWeek) : 10);
    const suggestion = lastWeek > 0
        ? `根据上周学习 ${lastWeek} 小时设定`
        : '从一个小目标开始，比如 10 小时';

    const overlay = document.createElement('div');
    overlay.className = 'goal-modal-overlay';
    overlay.id = 'goalModal';
    overlay.innerHTML = `
        <div class="goal-modal">
            <h3 class="goal-modal-title">🎯 设定本周目标</h3>
            <p class="goal-modal-hint">建议目标：${suggestion}</p>
            <div class="goal-modal-row">
                <input type="number" id="goalInput" class="pixel-input" min="1" max="168" step="0.5"
                       value="${currentTarget}">
                <span class="goal-modal-unit">小时 / 周</span>
            </div>
            <div class="goal-modal-actions">
                <button class="btn btn-primary" onclick="Dashboard.saveGoal()">保存</button>
                <button class="btn btn-ghost" onclick="Dashboard.closeGoalEditor()">取消</button>
            </div>
        </div>`;
    document.body.appendChild(overlay);
    overlay.addEventListener('click', e => { if (e.target === overlay) Dashboard.closeGoalEditor(); });
    const input = document.getElementById('goalInput');
    if (input) setTimeout(() => input.focus(), 0);
}

function closeGoalEditor() {
    const m = document.getElementById('goalModal');
    if (m) m.remove();
}

function saveGoal() {
    const input = document.getElementById('goalInput');
    const val = parseFloat(input ? input.value : '');
    if (!Number.isFinite(val) || val < 1 || val > 168) {
        if (input) input.classList.add('has-error');
        showToast('[ ! ] 请输入 1-168 之间的目标时长');
        return;
    }
    saveWeeklyGoal({ targetHours: val, weekStart: getWeekStart() });
    closeGoalEditor();
    showToast('[ OK ] 本周目标已保存！');
    renderWeeklyGoalCard();
}

function render(container) {
    destroyCharts();
    const stats   = computeStats();
    const taskStats = Tasks.getStats();
    const greeting = getGreeting();
    const today    = getTodayStr();

    const todayRecords = stats.records
        .filter(r => r.date === today)
        .slice(0, 3);

    container.innerHTML = `
        <div class="dashboard-container">

            <div class="welcome-card">
                <span class="welcome-logo">
                    <span class="logo-diamond">◆</span>StudyFlow
                </span>
                <p class="welcome-greeting">${escapeHTML(greeting)}</p>
                <p class="welcome-date">${escapeHTML(formatDateCN())}</p>
            </div>

            <div class="stats-grid">
                <div class="stat-card">
                    <span class="stat-card-icon">⏱️</span>
                    <div class="stat-card-value" id="stat-today">
                        ${stats.todayMins > 0 ? stats.todayMins : '<span class="empty">--</span>'}
                    </div>
                    ${stats.todayMins > 0 ? '<div class="stat-card-unit">分钟</div>' : ''}
                    <div class="stat-card-label">今日时长</div>
                </div>

                <div class="stat-card clickable" id="stat-week-card"
                     onclick="switchTab('dashboard','detail')" title="查看本周详情">
                    <span class="stat-card-icon">📊</span>
                    <div class="stat-card-value" id="stat-week">
                        ${stats.weekMins > 0 ? stats.weekHours : '<span class="empty">--</span>'}
                    </div>
                    ${stats.weekMins > 0 ? '<div class="stat-card-unit">小时</div>' : ''}
                    <div class="stat-card-label">本周时长</div>
                </div>

                <div class="stat-card">
                    <span class="stat-card-icon">🔥</span>
                    <div class="stat-card-value" id="stat-streak">
                        ${stats.streak > 0 ? stats.streak : '<span class="empty">--</span>'}
                    </div>
                    ${stats.streak > 0 ? '<div class="stat-card-unit">天</div>' : ''}
                    <div class="stat-card-label">连续天数</div>
                </div>

                <div class="stat-card">
                    <span class="stat-card-icon">📝</span>
                    <div class="stat-card-value" id="stat-total">
                        ${stats.total > 0 ? stats.total : '<span class="empty">--</span>'}
                    </div>
                    ${stats.total > 0 ? '<div class="stat-card-unit">条</div>' : ''}
                    <div class="stat-card-label">总记录</div>
                </div>
            </div>

            <div id="today-summary" class="today-summary-bar"></div>

            <div id="weeklyGoalCard"></div>

            <div class="insights-wrap" id="dashboard-insights"></div>

            ${taskProgressCardHTML(taskStats)}

            ${achievementsCardHTML()}

            <div class="activity-card">
                <div class="activity-title">[ 今日动态 ]</div>
                ${todayRecords.length > 0
                    ? todayRecords.map(r => {
                        const dur = formatDuration(r.duration);
                        const np = r.note
                            ? escapeHTML(r.note.length > 35 ? r.note.slice(0, 35) + '...' : r.note)
                            : '<span style="color:var(--text-muted)">—</span>';
                        return `
                            <div class="activity-mini-item" onclick="switchTab('records','list')">
                                <span class="activity-mini-subject">${escapeHTML(r.subject)}</span>
                                <span class="activity-mini-duration">${dur}</span>
                                <span class="activity-mini-note">${np}</span>
                                <span class="activity-mini-time">${escapeHTML(r.date)}</span>
                            </div>`;
                    }).join('')
                    : `<div class="activity-empty">
                        <span class="empty-icon">📚</span>
                        <p>今天还没有学习记录📚</p>
                        <button class="btn btn-primary" style="font-size:0.8rem;padding:8px 18px;"
                                onclick="switchTab('records','form')">🌟 我们去写一条吧</button>
                    </div>`
                }
            </div>

        </div>
    `;

    // Render the weekly-goal card and insights (学习建议) section
    renderWeeklyGoalCard();
    Insights.render(document.getElementById('dashboard-insights'));

    // Render the 今日待办 summary bar + popup reminders on entry
    Reminders.renderTodaySummary();
    Reminders.showReminders();

    // Trigger count-up animation on all stat values
    if (stats.todayMins > 0 || stats.weekMins > 0 || stats.streak > 0 || stats.total > 0) {
        requestAnimationFrame(() => animateStats(stats));
    }
}

/**
 * In-place refresh of stat card values.
 */
function update() {
    const stats = computeStats();

    /**
     * Update a single stat card: show "--" for zero, animate for non-zero.
     * Reads the current displayed value as the animation starting point
     * so repeated updates don't always start from 0.
     */
    const setVal = (id, value, isFloat = false) => {
        const el = document.getElementById(id);
        if (!el) return;
        const parent   = el.parentElement;
        const unitEl   = parent?.querySelector('.stat-card-unit');

        if (value === null || value === 0 || value === '0.0') {
            // Zero → show empty placeholder
            el.innerHTML = '<span class="empty">--</span>';
            if (unitEl) unitEl.style.display = 'none';
        } else {
            // Non-zero → ensure unit is visible and animate
            if (unitEl) unitEl.style.display = '';
            // Read the numeric value currently shown (0 if it was "--")
            const raw = parseFloat(el.textContent) || 0;
            const from = isNaN(raw) ? 0 : raw;
            const target = isFloat ? parseFloat(value) : value;

            // If value changed, animate; otherwise skip
            if (Math.abs(target - from) > 0.05) {
                // Set the element to show the starting number
                el.textContent = isFloat ? from.toFixed(1) : String(Math.floor(from));
                animateCount(el, target, 600, isFloat);
            }
        }
    };

    setVal('stat-today',  stats.todayMins,  false);
    setVal('stat-week',  stats.weekHours,  true);
    setVal('stat-streak', stats.streak,    false);
    setVal('stat-total',  stats.total,     false);

    // Refresh the week task-progress card in place
    const taskStats = Tasks.getStats();
    const pctEl = document.getElementById('taskProgPct');
    const fillEl = document.getElementById('taskProgFill');
    const subEl = document.getElementById('taskProgSub');
    if (pctEl) pctEl.textContent = taskStats.weekProgress + '%';
    if (fillEl) fillEl.style.width = taskStats.weekProgress + '%';
    if (subEl) subEl.textContent = taskStats.weekDue > 0
        ? `已完成 ${taskStats.weekDone} / ${taskStats.weekDue} 个本周到期任务`
        : '本周暂无截止任务';

    // Refresh the weekly-goal card and insights (学习建议) section in place
    renderWeeklyGoalCard();
    const insEl = document.getElementById('dashboard-insights');
    if (insEl) Insights.render(insEl);

    // Refresh the achievements entry card in place
    const achList = Achievements.getAchievements();
    const achUnlocked = achList.filter(a => a.unlocked).length;
    const achTotal = achList.length;
    const achPct = achTotal ? Math.round((achUnlocked / achTotal) * 100) : 0;
    const achWarn = Achievements.getStreakWarning();
    const achPctEl = document.getElementById('achEntryPct');
    const achFillEl = document.getElementById('achEntryFill');
    const achSubEl = document.getElementById('achEntrySub');
    if (achPctEl) achPctEl.textContent = `${achUnlocked} / ${achTotal}`;
    if (achFillEl) achFillEl.style.width = achPct + '%';
    if (achSubEl) achSubEl.textContent = achWarn || `已解锁 ${achUnlocked} 个成就，保持专注`;

    // Refresh the 今日待办 summary bar
    Reminders.renderTodaySummary();
}

/* ================================================================
   DATA DETAIL SUB-PAGE — charts + data table
   ================================================================ */

/**
 * Render the data-detail sub-page with Chart.js charts.
 * @param {HTMLElement} container
 */
function renderDetail(container) {
    destroyCharts();

    const records    = getRecords();
    const weekDays   = getWeekDays();
    const last7      = getLast7Days();
    const dateMap    = buildDateMap(records);
    const weekStart  = getWeekStart();
    const weekEnd    = getWeekEnd();
    const today      = getTodayStr();

    // --- Compute chart data ---

    // 1) Bar chart: this week's subject × total minutes
    const weekRecords = records.filter(r => r.date >= weekStart && r.date <= weekEnd);
    const subjectMap = {};
    for (const r of weekRecords) {
        subjectMap[r.subject] = (subjectMap[r.subject] || 0) + r.duration;
    }
    const barLabels  = Object.keys(subjectMap).sort((a,b) => subjectMap[b] - subjectMap[a]);
    const barData    = barLabels.map(k => subjectMap[k]);
    const barColors  = barLabels.map((_, i) => CHART_COLORS[i % CHART_COLORS.length]);

    // 2) Line chart: last 7 days total minutes
    const lineLabels = last7.map(d => d.slice(5)); // "MM-DD"
    const lineData   = last7.map(d => dateMap[d] || 0);

    // 3) Doughnut chart: subject proportion (same as bar chart)
    const hasAnyData = Object.keys(subjectMap).length > 0;

    // --- Week daily table ---
    const dateSubMap = buildDateSubjectMap(records, weekDays);
    const dayNames   = ['周一','周二','周三','周四','周五','周六','周日'];
    const weekTotal  = weekDays.reduce((s, d) => s + (dateMap[d] || 0), 0);

    const tableRows = weekDays.map((d, idx) => {
        const mins    = dateMap[d] || 0;
        const isToday = d === today;
        const daySub  = dateSubMap[d] || {};
        // main subject = subject with max minutes for this day
        let mainSub = '—';
        let mainMin = 0;
        for (const [sub, min] of Object.entries(daySub)) {
            if (min > mainMin) { mainMin = min; mainSub = sub; }
        }
        return `
            <tr${isToday ? ' style="background:var(--bg-elevated);"' : ''}>
                <td class="col-date">
                    ${d}<span class="col-dow">${dayNames[idx]}</span>
                    ${isToday ? '<span class="col-today-tag">TODAY</span>' : ''}
                </td>
                <td class="col-duration">${mins > 0 ? formatDuration(mins) : '—'}</td>
                <td class="col-subject">${mins > 0 ? escapeHTML(mainSub) : '—'}</td>
            </tr>`;
    }).join('');

    // --- Render HTML ---
    container.innerHTML = `
        <div class="detail-page">

            <div class="detail-top-bar">
                <button class="btn-back" onclick="switchTab('dashboard')">&larr; 返回</button>
                <span class="detail-page-title">学习数据统计</span>
            </div>

            ${hasAnyData ? `
            <!-- Charts row -->
            <div class="charts-grid">

                <!-- Bar: weekly subject hours -->
                <div class="chart-card">
                    <div class="chart-card-title">[ 本周各科目时长 ]</div>
                    <div style="position:relative;height:250px;">
                        <canvas id="chartBar"></canvas>
                    </div>
                </div>

                <!-- Doughnut: subject proportion -->
                <div class="chart-card">
                    <div class="chart-card-title">[ 科目占比 ]</div>
                    <div style="position:relative;height:250px;">
                        <canvas id="chartDoughnut"></canvas>
                    </div>
                </div>

                <!-- Line: 7-day trend (full width) -->
                <div class="chart-card full-width">
                    <div class="chart-card-title">[ 近7天学习趋势 ]</div>
                    <div style="position:relative;height:240px;">
                        <canvas id="chartLine"></canvas>
                    </div>
                </div>

            </div>

            <!-- Data table -->
            <div class="pixel-card" style="max-width:none;text-align:left;">
                <h2 class="section-title">[ 每日明细 ]</h2>
                <p style="font-family:var(--font-mono);font-size:0.75rem;color:var(--text-secondary);
                          margin-bottom:10px;letter-spacing:0.5px;">
                    本周合计：<span style="color:var(--accent);font-weight:700;">${formatDuration(weekTotal)}</span>
                    · ${weekStart} ~ ${weekEnd}
                </p>
                <table class="detail-data-table">
                    <thead>
                        <tr>
                            <th>日期</th>
                            <th style="text-align:right;">总时长</th>
                            <th>主要科目</th>
                        </tr>
                    </thead>
                    <tbody>${tableRows}</tbody>
                </table>
            </div>

            ` : `
            <!-- Empty state -->
            <div class="pixel-card" style="max-width:none;text-align:center;">
                <div class="detail-empty">
                    <span class="empty-icon">📭</span>
                    <p>本周暂无学习数据</p>
                    <p style="font-size:0.72rem;margin-top:4px;">添加几条记录后再来看看吧！</p>
                    <button class="btn btn-primary" style="margin-top:14px;font-size:0.8rem;padding:8px 18px;"
                            onclick="switchTab('records','form')">🌟 去添加记录</button>
                </div>
            </div>
            `}

            <div class="detail-bottom-actions">
                <button class="btn btn-ghost" onclick="switchTab('dashboard')"
                        style="font-size:0.78rem;padding:8px 20px;">
                    &lt; 返回仪表盘
                </button>
            </div>

        </div>
    `;

    // --- Create Chart.js instances (only if data exists) ---
    if (!hasAnyData) return;

    // Bar chart
    createChart('chartBar', {
        type: 'bar',
        data: {
            labels: barLabels,
            datasets: [{
                label: '分钟',
                data: barData,
                backgroundColor: barColors,
                borderRadius: 0,
                borderWidth: 0,
            }],
        },
        options: makePixelOptions({
            scales: {
                x: {
                    ticks: { font: { family: "'Cascadia Code','Consolas',monospace", size: 11 }, color: '#8890a0' },
                    grid: { color: 'rgba(37,42,53,0.5)' },
                },
                y: {
                    beginAtZero: true,
                    ticks: {
                        font: { family: "'Cascadia Code','Consolas',monospace", size: 11 },
                        color: '#8890a0',
                        callback: v => v + ' min',
                    },
                    grid: { color: 'rgba(37,42,53,0.5)' },
                },
            },
        }),
    });

    // Line chart
    createChart('chartLine', {
        type: 'line',
        data: {
            labels: lineLabels,
            datasets: [{
                label: '学习时长',
                data: lineData,
                borderColor: '#0ea5e9',
                backgroundColor: 'rgba(14,165,233,0.12)',
                borderWidth: 2,
                pointStyle: 'rect',
                pointRadius: 5,
                pointBackgroundColor: '#0ea5e9',
                pointBorderWidth: 0,
                tension: 0.3,
                fill: true,
            }],
        },
        options: makePixelOptions({
            scales: {
                x: {
                    ticks: { font: { family: "'Cascadia Code','Consolas',monospace", size: 11 }, color: '#8890a0' },
                    grid: { color: 'rgba(37,42,53,0.5)' },
                },
                y: {
                    beginAtZero: true,
                    ticks: {
                        font: { family: "'Cascadia Code','Consolas',monospace", size: 11 },
                        color: '#8890a0',
                        callback: v => v + ' min',
                    },
                    grid: { color: 'rgba(37,42,53,0.5)' },
                },
            },
            plugins: {
                legend: { labels: { font: { family: "'Cascadia Code','Consolas',monospace", size: 11 }, color: '#8890a0' } },
            },
        }),
    });

    // Doughnut chart
    createChart('chartDoughnut', {
        type: 'doughnut',
        data: {
            labels: barLabels,
            datasets: [{
                data: barData,
                backgroundColor: barColors,
                borderWidth: 0,
                hoverBorderWidth: 2,
                hoverBorderColor: '#0b0d14',
                hoverOffset: 4,
            }],
        },
        options: makePixelOptions({
            cutout: '60%',
            plugins: {
                tooltip: {
                    callbacks: {
                        label: ctx => {
                            const total = ctx.dataset.data.reduce((a, b) => a + b, 0);
                            const pct   = total > 0 ? Math.round((ctx.raw / total) * 100) : 0;
                            return ` ${ctx.label}: ${ctx.raw} min (${pct}%)`;
                        },
                    },
                },
            },
        }),
    });
}

/**
 * Public entry point — render the detail sub-page.
 * @param {HTMLElement} container
 */
function showDetail(container) {
    renderDetail(container);
}

/**
 * Navigate back to dashboard entry.
 * Uses the global switchTab so the router / history stays in sync.
 */
function hideDetail() {
    if (typeof window.switchTab === 'function') {
        window.switchTab('dashboard');
    }
}

/* ================================================================
   Module export
   ================================================================ */
export const Dashboard = {
    render, update, renderDetail, showDetail, hideDetail,
    editWeeklyGoal: showGoalEditor,
    saveGoal,
    closeGoalEditor,
};
window.Dashboard = Dashboard;