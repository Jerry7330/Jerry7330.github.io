/* ================================================================
   tasks.js — StudyFlow 学习任务 / 待办计划 module

   Public API:
     Tasks.init()                  — normalize statuses on startup
     Tasks.render(container)       — entry page (list + filters + progress)
     Tasks.renderForm(container)   — create / edit form sub-page
     Tasks.renderStats(container)  — statistics sub-page (charts)
     Tasks.create / update / delete / getByStatus / getBySubject /
     Tasks.getOverdue / linkRecord / linkPomodoro / getProgress
     Tasks.setFilter / startFocus / toggleComplete / edit / remove

   Data (localStorage key "studyflow_tasks"):
     { id, title, subject, estimatedDuration, deadline, priority,
       status: pending|in-progress|overdue|completed,
       actualDuration, linkedPomodoros[], linkedRecords[],
       completedAt, createdAt }

   Depends on: storage.js, utils.js, Chart.js (global, for stats page)
   ================================================================ */

import {
    getTasks, saveTasks, getRecords, getAllSubjects,
} from '../shared/js/storage.js';
import { escapeHTML, getTodayStr, showToast } from '../shared/js/utils.js';
import { Achievements } from '../achievements/achievements.js';

/* ================================================================
   Constants
   ================================================================ */

const PRIORITIES = {
    high:   { label: '高', icon: '🔴', color: '#f87171' },
    medium: { label: '中', icon: '🟡', color: '#fbbf24' },
    low:    { label: '低', icon: '🟢', color: '#34d399' },
};

const PRIORITY_ORDER = ['high', 'medium', 'low'];

const STATUS_INFO = {
    'pending':     { label: '待完成',  icon: '○' },
    'in-progress': { label: '进行中',  icon: '◐' },
    'overdue':     { label: '已延期',  icon: '⚠' },
    'completed':   { label: '已完成',  icon: '✓' },
};

const CHART_COLORS = [
    '#0ea5e9', '#34d399', '#fb923c', '#a78bfa',
    '#f87171', '#fbbf24', '#22d3ee', '#a3e635',
    '#f472b6', '#818cf8',
];

/* ================================================================
   Module state
   ================================================================ */

let _container = null;
let _activePriority = null;      // null | 'high' | 'medium' | 'low'
let _editId = null;              // set when editing an existing task
let _charts = [];
let _resizeDebounce = null;

/* ================================================================
   Status engine
   ================================================================ */

/**
 * Recompute a task's derived status. The persisted `status === 'completed'`
 * acts as a sticky flag (never auto-reverted).
 *   completed   — actualDuration >= estimatedDuration, or sticky flag
 *   overdue     — past deadline
 *   in-progress — has any linked pomodoro / record
 *   pending     — otherwise
 */
function updateTaskStatus(task) {
    if (task.status === 'completed') {
        task.completedAt = task.completedAt || Date.now();
        return task;
    }

    if (task.estimatedDuration > 0 && task.actualDuration >= task.estimatedDuration) {
        task.status = 'completed';
        task.completedAt = task.completedAt || Date.now();
    } else if (task.deadline && getTodayStr() > task.deadline) {
        task.status = 'overdue';
        task.completedAt = null;
    } else if ((task.linkedPomodoros?.length || 0) > 0 ||
               (task.linkedRecords?.length || 0) > 0) {
        task.status = 'in-progress';
        task.completedAt = null;
    } else {
        task.status = 'pending';
        task.completedAt = null;
    }
    return task;
}

/** Read tasks from storage with freshly-normalized statuses. */
function readTasks() {
    const list = getTasks();
    let changed = false;
    for (const t of list) {
        const before = t.status;
        updateTaskStatus(t);
        if (t.status !== before) changed = true;
    }
    if (changed) saveTasks(list);
    return list;
}

/* ================================================================
   Date helpers
   ================================================================ */

function fmtDate(d) {
    return d.getFullYear() + '-' +
        String(d.getMonth() + 1).padStart(2, '0') + '-' +
        String(d.getDate()).padStart(2, '0');
}

/** Mon..Sun of the current week as "YYYY-MM-DD" strings. */
function getWeekDays() {
    const now = new Date();
    const day = now.getDay();
    const diff = day === 0 ? -6 : 1 - day;
    const mon = new Date(now);
    mon.setDate(now.getDate() + diff);
    const days = [];
    for (let i = 0; i < 7; i++) {
        const d = new Date(mon);
        d.setDate(mon.getDate() + i);
        days.push(fmtDate(d));
    }
    return days;
}

/** Timestamp → "YYYY-MM-DD" (empty string if null/undefined). */
function tsToDate(ts) {
    if (!ts) return '';
    return fmtDate(new Date(ts));
}

/** Add `n` days to today and return "YYYY-MM-DD". */
function todayPlus(n) {
    const d = new Date();
    d.setDate(d.getDate() + n);
    return fmtDate(d);
}

/* ================================================================
   Stats
   ================================================================ */

function getStats() {
    const list = readTasks();
    const total = list.length;
    const completed = list.filter(t => t.status === 'completed').length;
    const overdue = list.filter(t => t.status === 'overdue').length;
    const inProgress = list.filter(t => t.status === 'in-progress').length;
    const pending = list.filter(t => t.status === 'pending').length;
    const completionRate = total ? Math.round((completed / total) * 100) : 0;

    const weekSet = new Set(getWeekDays());
    const weekDue = list.filter(t => weekSet.has(t.deadline));
    const weekDone = weekDue.filter(t => t.status === 'completed').length;
    const weekProgress = weekDue.length
        ? Math.round((weekDone / weekDue.length) * 100)
        : 0;

    return {
        total, completed, overdue, inProgress, pending, completionRate,
        weekDue: weekDue.length, weekDone, weekProgress,
    };
}

function getProgress(task) {
    if (!task || !task.estimatedDuration) return 0;
    return Math.min(100, Math.round(((task.actualDuration || 0) / task.estimatedDuration) * 100));
}

/* ================================================================
   Domain operations
   ================================================================ */

function create(taskData) {
    const list = getTasks();
    const task = {
        id: Date.now(),
        title: (taskData.title || '').trim(),
        subject: taskData.subject || '',
        estimatedDuration: Math.max(0, Number(taskData.estimatedDuration) || 0),
        deadline: taskData.deadline || '',
        priority: taskData.priority || 'medium',
        status: 'pending',
        actualDuration: 0,
        linkedPomodoros: [],
        linkedRecords: [],
        completedAt: null,
        createdAt: Date.now(),
    };
    list.unshift(task);
    saveTasks(list);
    showToast('[ OK ] 任务创建成功！');
    return task;
}

function update(id, updates) {
    const list = getTasks();
    const i = list.findIndex(t => t.id === id);
    if (i === -1) return null;
    list[i] = { ...list[i], ...updates, id };
    updateTaskStatus(list[i]);
    saveTasks(list);
    showToast('[ OK ] 任务已更新！');
    return list[i];
}

function deleteTask(id) {
    saveTasks(getTasks().filter(t => t.id !== id));
    showToast('[ OK ] 任务已删除！');
}

function getByStatus(status) { return readTasks().filter(t => t.status === status); }
function getBySubject(subject) { return readTasks().filter(t => t.subject === subject); }
function getOverdue() { return readTasks().filter(t => t.status === 'overdue'); }

/**
 * Link a learning record to a task. Adds the record's duration to
 * actualDuration (idempotent by record id).
 */
function linkRecord(taskId, recordId) {
    const list = getTasks();
    const t = list.find(x => x.id === taskId);
    if (!t) return;
    t.linkedRecords = t.linkedRecords || [];
    if (t.linkedRecords.includes(recordId)) return;
    t.linkedRecords.push(recordId);
    const rec = getRecords().find(r => r.id === recordId);
    if (rec) t.actualDuration = (t.actualDuration || 0) + (rec.duration || 0);
    updateTaskStatus(t);
    saveTasks(list);
}

/**
 * Link a pomodoro to a task (reference only — duration is captured via the
 * companion record, so we do not double-count here).
 */
function linkPomodoro(taskId, pomodoroId) {
    const list = getTasks();
    const t = list.find(x => x.id === taskId);
    if (!t) return;
    t.linkedPomodoros = t.linkedPomodoros || [];
    if (t.linkedPomodoros.includes(pomodoroId)) return;
    t.linkedPomodoros.push(pomodoroId);
    updateTaskStatus(t);
    saveTasks(list);
}

/* ================================================================
   Entry-page helpers
   ================================================================ */

function sortTasks(items) {
    return items.slice().sort((a, b) => {
        const ao = a.status === 'overdue' ? 1 : 0;
        const bo = b.status === 'overdue' ? 1 : 0;
        if (ao !== bo) return bo - ao;                                  // overdue first
        return (a.deadline || '').localeCompare(b.deadline || '') ||    // then by deadline
               (b.createdAt || 0) - (a.createdAt || 0);                 // then newest
    });
}

/** Group into [high, medium, low, done] sections. */
function groupedTasks(tasks) {
    const groups = [];
    for (const key of PRIORITY_ORDER) {
        const items = tasks.filter(t => t.priority === key && t.status !== 'completed');
        if (items.length) groups.push({ key, items: sortTasks(items) });
    }
    const done = tasks.filter(t => t.status === 'completed');
    if (done.length) groups.push({ key: 'done', items: sortTasks(done) });
    return groups;
}

function taskCard(t) {
    const p = PRIORITIES[t.priority] || PRIORITIES.medium;
    const info = STATUS_INFO[t.status] || STATUS_INFO.pending;
    const progress = getProgress(t);
    const done = t.status === 'completed';

    const toggleBtn = done
        ? `<button class="task-btn task-btn-reopen" onclick="Tasks.toggleComplete(${t.id})">↩ 重开</button>`
        : `<button class="task-btn task-btn-done" onclick="Tasks.toggleComplete(${t.id})">✓ 完成</button>`;

    const focusBtn = done
        ? ''
        : `<button class="task-btn task-btn-focus" onclick="Tasks.startFocus(${t.id})">▶ 专注</button>`;

    return `
        <div class="task-card ${t.status} ${done ? 'done' : ''}" data-id="${t.id}">
            <span class="task-priority-strip" style="background:${p.color};"></span>
            <div class="task-card-body">
                <div class="task-card-title">
                    <span class="task-priority-dot">${p.icon}</span>
                    <span class="task-title-text">${escapeHTML(t.title)}</span>
                    <span class="task-status-badge ${t.status}">${info.icon} ${info.label}</span>
                </div>
                <div class="task-card-meta">
                    ${escapeHTML(t.subject)} · 预计 ${t.estimatedDuration} 分钟 · 截止 ${escapeHTML(t.deadline || '—')}
                </div>
                <div class="task-progress-row">
                    <div class="task-progress-bar">
                        <div class="task-progress-fill" style="width:${progress}%;background:${p.color};"></div>
                    </div>
                    <span class="task-progress-text">${t.actualDuration}/${t.estimatedDuration} 分钟</span>
                </div>
            </div>
            <div class="task-card-actions">
                ${focusBtn}
                <button class="task-btn" onclick="Tasks.edit(${t.id})">✎ 编辑</button>
                ${toggleBtn}
                <button class="task-btn task-btn-del" onclick="Tasks.remove(${t.id})">✕ 删除</button>
            </div>
        </div>`;
}

/* ================================================================
   Render — entry page
   ================================================================ */

function render(container) {
    _container = container;
    _destroyCharts();

    const stats = getStats();
    const allTasks = readTasks();
    let list = allTasks;
    if (_activePriority) list = list.filter(t => t.priority === _activePriority);
    const groups = groupedTasks(list);

    const listHTML = groups.length === 0
        ? (allTasks.length === 0
            ? `
            <div class="tasks-empty">
                <span class="empty-icon">📋</span>
                <p>还没有学习任务</p>
                <button class="btn btn-primary" style="margin-top:12px;font-size:0.8rem;padding:8px 18px;"
                        onclick="switchTab('tasks','new')">📝 新建第一个任务</button>
            </div>`
            : `
            <div class="tasks-empty">
                <span class="empty-icon">🔍</span>
                <p>没有该优先级的任务</p>
            </div>`)
        : groups.map(g => `
            <div class="tasks-group-title ${g.key === 'done' ? 'done' : ''}">
                ${g.key === 'done'
                    ? '✅ 已完成'
                    : `${PRIORITIES[g.key].icon} ${PRIORITIES[g.key].label}优先级`}
                <span class="tasks-group-count">${g.items.length}</span>
            </div>
            ${g.items.map(taskCard).join('')}
        `).join('');

    container.innerHTML = `
        <div class="tasks-container">
            <div class="pixel-card" style="max-width:none;text-align:left;">
                <button class="btn-back" onclick="switchTab('dashboard')">&larr; 返回仪表盘</button>
                <h2 class="section-title">[ 学习任务 ]</h2>
                <p class="tasks-subtitle">规划你的学习，让目标更清晰</p>

                <div class="tasks-week-progress">
                    <div class="tasks-week-label">
                        <span>本周进度</span>
                        <span class="tasks-week-pct">${stats.weekProgress}%</span>
                    </div>
                    <div class="tasks-progress-track">
                        <div class="tasks-progress-bar-fill" style="width:${stats.weekProgress}%;"></div>
                    </div>
                    <div class="tasks-week-sub">
                        ${stats.weekDue > 0
                            ? `已完成 ${stats.weekDone} / ${stats.weekDue} 个本周到期任务`
                            : '本周暂无截止任务'}
                    </div>
                </div>

                <div class="tasks-actions">
                    <button class="btn btn-primary" style="font-size:0.8rem;padding:9px 18px;"
                            onclick="switchTab('tasks','new')">📝 新建任务</button>
                    <button class="btn btn-ghost" style="font-size:0.8rem;padding:9px 18px;"
                            onclick="switchTab('tasks','stats')">📊 任务统计</button>
                </div>

                <div class="tasks-filter">
                    <button class="tasks-filter-chip ${_activePriority === null ? 'active' : ''}"
                            onclick="Tasks.setFilter(null)">全部</button>
                    <button class="tasks-filter-chip high ${_activePriority === 'high' ? 'active' : ''}"
                            onclick="Tasks.setFilter('high')">🔴 高优先级</button>
                    <button class="tasks-filter-chip medium ${_activePriority === 'medium' ? 'active' : ''}"
                            onclick="Tasks.setFilter('medium')">🟡 中优先级</button>
                    <button class="tasks-filter-chip low ${_activePriority === 'low' ? 'active' : ''}"
                            onclick="Tasks.setFilter('low')">🟢 低优先级</button>
                </div>

                <div id="tasksListArea">${listHTML}</div>
            </div>

            <div class="tasks-bottom-actions">
                <button class="btn btn-ghost" onclick="switchTab('dashboard')"
                        style="font-size:0.78rem;padding:8px 20px;">
                    &lt; 返回仪表盘
                </button>
            </div>
        </div>
    `;
}

/* ================================================================
   Render — create / edit form
   ================================================================ */

function renderForm(container) {
    const editing = _editId ? readTasks().find(t => t.id === _editId) : null;
    const subjects = getAllSubjects();
    const subOptions = subjects.map(s =>
        `<option value="${escapeHTML(s)}"${editing && editing.subject === s ? ' selected' : ''}>${escapeHTML(s)}</option>`
    ).join('');

    const prio = editing ? editing.priority : 'medium';
    const deadline = editing && editing.deadline ? editing.deadline : todayPlus(3);

    container.innerHTML = `
        <div class="tasks-container">
            <button class="btn-back" onclick="switchTab('tasks')">&larr; 返回学习任务</button>

            <div class="pixel-card" style="max-width:none;text-align:left;">
                <h2 class="section-title">[ ${editing ? '编辑任务' : '新建学习任务'} ]</h2>
                <form id="taskForm" novalidate>
                    <div class="form-group" style="margin-bottom:14px;">
                        <label for="taskTitle">任务名称 *</label>
                        <input type="text" id="taskTitle" class="pixel-input"
                               placeholder="如：完成高数第三章习题" value="${escapeHTML(editing ? editing.title : '')}" required>
                        <span class="error-msg" data-for="taskTitle"></span>
                    </div>

                    <div class="form-row">
                        <div class="form-group">
                            <label for="taskSubject">科目 *</label>
                            <select id="taskSubject" class="pixel-select">
                                ${subOptions}
                            </select>
                            <span class="error-msg" data-for="taskSubject"></span>
                        </div>
                        <div class="form-group">
                            <label for="taskEstimate">预计时长 (分钟) *</label>
                            <input type="number" id="taskEstimate" class="pixel-input" min="1" max="10000"
                                   placeholder="如 60" value="${editing ? editing.estimatedDuration : ''}" required>
                            <span class="error-msg" data-for="taskEstimate"></span>
                        </div>
                    </div>

                    <div class="form-row">
                        <div class="form-group">
                            <label for="taskDeadline">截止时间 *</label>
                            <input type="date" id="taskDeadline" class="pixel-input" value="${deadline}" required>
                            <span class="error-msg" data-for="taskDeadline"></span>
                        </div>
                        <div class="form-group">
                            <label>优先级</label>
                            <div class="tasks-priority-radios">
                                <label class="task-radio high">
                                    <input type="radio" name="taskPriority" value="high" ${prio === 'high' ? 'checked' : ''}> ● 高
                                </label>
                                <label class="task-radio medium">
                                    <input type="radio" name="taskPriority" value="medium" ${prio === 'medium' ? 'checked' : ''}> ● 中
                                </label>
                                <label class="task-radio low">
                                    <input type="radio" name="taskPriority" value="low" ${prio === 'low' ? 'checked' : ''}> ● 低
                                </label>
                            </div>
                        </div>
                    </div>

                    <div class="tasks-form-actions">
                        <button type="button" class="btn btn-ghost" style="font-size:0.8rem;padding:9px 18px;"
                                onclick="switchTab('tasks')">取消</button>
                        <button type="submit" class="btn btn-primary" style="font-size:0.8rem;padding:9px 20px;">
                            ${editing ? '保存修改' : '创建任务'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    `;

    document.getElementById('taskForm').addEventListener('submit', handleFormSubmit);
}

function clearErrors() {
    document.querySelectorAll('.pixel-input.has-error, .pixel-select.has-error')
        .forEach(el => el.classList.remove('has-error'));
    document.querySelectorAll('.error-msg.visible')
        .forEach(el => { el.classList.remove('visible'); el.textContent = ''; });
}

function showError(inputId, message) {
    const input = document.getElementById(inputId);
    const msg = document.querySelector(`.error-msg[data-for="${inputId}"]`);
    if (input) input.classList.add('has-error');
    if (msg) { msg.textContent = message; msg.classList.add('visible'); }
}

function handleFormSubmit(e) {
    e.preventDefault();
    clearErrors();

    const title = document.getElementById('taskTitle').value.trim();
    const subject = document.getElementById('taskSubject').value;
    const estimateStr = document.getElementById('taskEstimate').value.trim();
    const estimate = parseInt(estimateStr, 10);
    const deadline = document.getElementById('taskDeadline').value;
    const priority = (document.querySelector('input[name="taskPriority"]:checked') || {}).value || 'medium';

    let hasError = false;
    if (!title) { showError('taskTitle', '! 任务名称不能为空'); hasError = true; }
    if (!subject) { showError('taskSubject', '! 请选择科目'); hasError = true; }
    if (!estimateStr || isNaN(estimate) || estimate < 1) { showError('taskEstimate', '! 请输入有效时长'); hasError = true; }
    if (!deadline) { showError('taskDeadline', '! 请选择截止时间'); hasError = true; }

    if (hasError) return;

    if (_editId) {
        update(_editId, { title, subject, estimatedDuration: estimate, deadline, priority });
    } else {
        create({ title, subject, estimatedDuration: estimate, deadline, priority });
    }

    _editId = null;
    window.switchTab('tasks');
}

/* ================================================================
   Render — statistics sub-page
   ================================================================ */

function renderStats(container) {
    _destroyCharts();

    const stats = getStats();
    const tasks = readTasks();
    const hasData = tasks.length > 0;

    // Week bar chart: completed tasks per day (Mon..Sun)
    const weekDays = getWeekDays();
    const dayNames = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
    const doneByDay = weekDays.map(d =>
        tasks.filter(t => t.status === 'completed' && tsToDate(t.completedAt) === d).length);

    // Doughnut: task count per subject
    const subjectMap = {};
    for (const t of tasks) subjectMap[t.subject] = (subjectMap[t.subject] || 0) + 1;
    const subLabels = Object.keys(subjectMap).sort((a, b) => subjectMap[b] - subjectMap[a]);
    const subData = subLabels.map(k => subjectMap[k]);

    // Avg estimated vs actual (completed tasks)
    const completed = tasks.filter(t => t.status === 'completed');
    const avgEst = completed.length
        ? Math.round(completed.reduce((s, t) => s + (t.estimatedDuration || 0), 0) / completed.length)
        : 0;
    const avgAct = completed.length
        ? Math.round(completed.reduce((s, t) => s + (t.actualDuration || 0), 0) / completed.length)
        : 0;
    const maxAvg = Math.max(avgEst, avgAct, 1);

    container.innerHTML = `
        <div class="tasks-container">
            <div class="pixel-card" style="max-width:none;text-align:left;">
                <button class="btn-back" onclick="switchTab('tasks')">&larr; 返回任务列表</button>
                <h2 class="section-title">[ 任务统计 ]</h2>

                <div class="tasks-stats-grid">
                    <div class="task-stat-card">
                        <span class="tsc-icon">📋</span>
                        <div class="tsc-value">${stats.total}</div>
                        <div class="tsc-label">总任务数</div>
                    </div>
                    <div class="task-stat-card">
                        <span class="tsc-icon">🎯</span>
                        <div class="tsc-value">${stats.completionRate}%</div>
                        <div class="tsc-label">完成率</div>
                    </div>
                    <div class="task-stat-card">
                        <span class="tsc-icon">⚠️</span>
                        <div class="tsc-value" style="color:${stats.overdue > 0 ? 'var(--danger)' : 'var(--accent)'};">${stats.overdue}</div>
                        <div class="tsc-label">延期数</div>
                    </div>
                </div>

                ${hasData ? `
                <div class="tasks-chart-grid">
                    <div class="task-chart-card">
                        <div class="task-chart-title">[ 本周完成任务趋势 ]</div>
                        <div class="task-chart-wrap"><canvas id="taskChartBar"></canvas></div>
                    </div>
                    <div class="task-chart-card">
                        <div class="task-chart-title">[ 各科目任务分布 ]</div>
                        <div class="task-chart-wrap"><canvas id="taskChartDoughnut"></canvas></div>
                    </div>
                </div>

                <div class="task-chart-card">
                    <div class="task-chart-title">[ 平均完成时长 vs 预计时长 ]</div>
                    <div class="task-avg-row">
                        <div class="task-avg-item">
                            <div class="task-avg-label">平均预计时长</div>
                            <div class="task-avg-bar"><div style="width:${Math.round(avgEst / maxAvg * 100)}%;"></div></div>
                            <div class="task-avg-value">${avgEst} 分钟</div>
                        </div>
                        <div class="task-avg-item">
                            <div class="task-avg-label">平均实际时长</div>
                            <div class="task-avg-bar actual"><div style="width:${Math.round(avgAct / maxAvg * 100)}%;"></div></div>
                            <div class="task-avg-value">${avgAct} 分钟</div>
                        </div>
                    </div>
                </div>
                ` : `
                <div class="tasks-empty">
                    <span class="empty-icon">📊</span>
                    <p>还没有任务数据</p>
                    <button class="btn btn-primary" style="margin-top:12px;font-size:0.8rem;padding:8px 18px;"
                            onclick="switchTab('tasks','new')">📝 新建任务</button>
                </div>
                `}
            </div>

            <div class="tasks-bottom-actions">
                <button class="btn btn-ghost" onclick="switchTab('tasks')"
                        style="font-size:0.78rem;padding:8px 20px;">
                    &lt; 返回任务列表
                </button>
            </div>
        </div>
    `;

    if (!hasData) return;

    _createChart('taskChartBar', {
        type: 'bar',
        data: {
            labels: dayNames,
            datasets: [{
                label: '完成任务数',
                data: doneByDay,
                backgroundColor: '#34d399',
                borderRadius: 0,
                borderWidth: 0,
                maxBarThickness: 36,
            }],
        },
        options: _chartOpts({
            scales: {
                x: {
                    ticks: { font: { family: "'Cascadia Code','Consolas',monospace", size: 11 }, color: '#8890a0' },
                    grid: { color: 'rgba(37,42,53,0.5)' },
                },
                y: {
                    beginAtZero: true,
                    ticks: { font: { family: "'Cascadia Code','Consolas',monospace", size: 11 }, color: '#8890a0', stepSize: 1, callback: v => v + ' 个' },
                    grid: { color: 'rgba(37,42,53,0.5)' },
                },
            },
        }),
    });

    _createChart('taskChartDoughnut', {
        type: 'doughnut',
        data: {
            labels: subLabels,
            datasets: [{
                data: subData,
                backgroundColor: subLabels.map((_, i) => CHART_COLORS[i % CHART_COLORS.length]),
                borderWidth: 0,
                hoverBorderWidth: 2,
                hoverBorderColor: '#0b0d14',
                hoverOffset: 4,
            }],
        },
        options: _chartOpts({
            cutout: '62%',
            plugins: {
                tooltip: {
                    callbacks: {
                        label: ctx => {
                            const total = ctx.dataset.data.reduce((a, b) => a + b, 0);
                            const pct = total > 0 ? Math.round((ctx.raw / total) * 100) : 0;
                            return ` ${ctx.label}: ${ctx.raw} 个 (${pct}%)`;
                        },
                    },
                },
            },
        }),
    });

    _setupResize();
}

/* ================================================================
   Chart helpers
   ================================================================ */

function _chartOpts(overrides = {}) {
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
                bodyFont: { family: "'Cascadia Code','Consolas',monospace", size: 12 },
                backgroundColor: 'rgba(24,27,38,0.96)',
                borderColor: '#252a35',
                borderWidth: 1,
                padding: 10,
            },
        },
        layout: { padding: { left: 8, right: 20, top: 10, bottom: 6 } },
        ...overrides,
    };
}

function _createChart(canvasId, config) {
    _destroyChart(canvasId);
    const el = document.getElementById(canvasId);
    if (!el) return null;
    const chart = new Chart(el, config);
    _charts.push(chart);
    return chart;
}

function _destroyChart(canvasId) {
    const idx = _charts.findIndex(c => c.canvas && c.canvas.id === canvasId);
    if (idx !== -1) {
        try { _charts[idx].destroy(); } catch (e) { /* */ }
        _charts.splice(idx, 1);
    }
}

function _destroyCharts() {
    for (const c of _charts) { try { c.destroy(); } catch (e) { /* */ } }
    _charts = [];
    window.removeEventListener('resize', _handleResize);
}

function _setupResize() {
    window.removeEventListener('resize', _handleResize);
    window.addEventListener('resize', _handleResize);
}

function _handleResize() {
    clearTimeout(_resizeDebounce);
    _resizeDebounce = setTimeout(() => {
        for (const c of _charts) { try { c.resize(); } catch (e) { /* */ } }
    }, 200);
}

/* ================================================================
   Action handlers (exposed on window for inline onclick)
   ================================================================ */

function setFilter(priority) {
    _activePriority = priority;
    if (_container) render(_container);
}

function startFocus(id) {
    window.__pomodoroTaskId = id;
    try { sessionStorage.setItem('sf_pomodoro_task', String(id)); } catch (err) { /* */ }
    window.switchTab('pomodoro', 'timer');
}

function toggleComplete(id) {
    const list = getTasks();
    const t = list.find(x => x.id === id);
    if (!t) return;
    if (t.status === 'completed') {
        t.status = 'pending';
        t.completedAt = null;
    } else {
        t.status = 'completed';
        t.completedAt = Date.now();
    }
    updateTaskStatus(t);
    saveTasks(list);
    Achievements.check();
    if (_container) render(_container);
}

function edit(id) {
    _editId = id;
    window.switchTab('tasks', 'edit');
}

function setEditing(id) {
    _editId = id || null;
}

function remove(id) {
    const t = readTasks().find(x => x.id === id);
    const label = t ? t.title : '此任务';
    if (!window.confirm(`确定删除任务「${label}」吗？`)) return;
    deleteTask(id);
    if (_container) render(_container);
}

/* ================================================================
   Module export
   ================================================================ */

const Tasks = {
    init: () => { readTasks(); },
    render,
    renderForm,
    renderStats,
    create,
    update,
    delete: deleteTask,
    getByStatus,
    getBySubject,
    getOverdue,
    linkRecord,
    linkPomodoro,
    getProgress,
    getStats,
    setFilter,
    startFocus,
    toggleComplete,
    edit,
    setEditing,
    remove,
};

window.Tasks = Tasks;

export { Tasks };