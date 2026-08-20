/* ================================================================
   main.js — StudyFlow router, tab switching, page transitions

   Navigation model:
     Nav tabs     →  Entry page (overview + action buttons)
     Action btn   →  Sub-page (back btn returns to entry page)
     Logo / Back  →  Dashboard
   ================================================================ */

import { init as starsInit, switchMode as starsSwitchMode } from './shared/stars/stars.js';
import { escapeHTML, getTodayStr, showToast } from './shared/js/utils.js';
import {
    getRecords, saveRecords, saveCustomSubject, getAllSubjects, PAGE_SIZE, getTasks,
} from './shared/js/storage.js';
import { Dashboard } from './dashboard/dashboard.js';
import { Pomodoro } from './pomodoro/pomodoro.js';
import { Cards } from './cards/cards.js';
import { Mindmap } from './mindmap/mindmap.js';
import { Tasks } from './tasks/tasks.js';
import { Achievements } from './achievements/achievements.js';
import { Reminders } from './reminders/reminder.js';
import { Settings, SettingsAppearance } from './settings/settings.js';

/* ================================================================
   DOM refs
   ================================================================ */
const menuToggle  = document.getElementById('menuToggle');
const navLinks    = document.getElementById('navLinks');
const tabButtons  = navLinks.querySelectorAll('button[data-tab]');
const mainContent = document.getElementById('mainContent');

/* ================================================================
   State
   ================================================================ */
let isPageSwitching = false;
let suppressHistory  = false;
let currentTab       = 'dashboard';
let currentSub       = null;    // sub-page key or null (entry page)

/* ================================================================
   Page transition animation (steps(5) fade)
   ================================================================ */
function animatePageTransition(renderFn) {
    if (isPageSwitching) return;
    isPageSwitching = true;

    const onExit = function handler() {
        mainContent.removeEventListener('animationend', handler);
        mainContent.classList.remove('page-exiting');
        renderFn();
        mainContent.classList.add('page-entering');
        const onEnter = function handler2() {
            mainContent.removeEventListener('animationend', handler2);
            mainContent.classList.remove('page-entering');
            isPageSwitching = false;
        };
        mainContent.addEventListener('animationend', onEnter);
    };
    mainContent.addEventListener('animationend', onExit);
    mainContent.classList.add('page-exiting');
}

/* ================================================================
   Module entry-page definitions
   ================================================================ */

const MODULES = {
    dashboard: {
        icon: '📊',
        title: '仪表盘',
        desc: '学习数据总览即将上线。<br>在这里查看你的学习时长统计、任务完成趋势<br>和专注度分析。',
        actions: [
            { text: '⏱ 开始专注', tab: 'pomodoro' },
            { text: '📝 查看记录', tab: 'records' },
        ],
    },
    pomodoro: {
        icon: '🍅',
        title: '番茄钟',
        desc: '番茄钟计时器即将上线。<br>25 分钟专注 + 5 分钟休息，<br>用节奏打败拖延。',
        actions: [
            { text: '⏱ 开始专注',    sub: 'timer' },
            { text: '📊 查看统计',    sub: 'stats' },
        ],
    },
    records: {
        icon: '📝',
        title: '学习记录',
        desc: '记录你的学习轨迹。<br>随时记录学习笔记、心得与收获，<br>让每一步成长有迹可循。',
        actions: [
            { text: '✍️ 写记录',     sub: 'form' },
            { text: '📋 查看历史',    sub: 'list' },
        ],
    },
    cards: {
        icon: '🃏',
        title: '知识卡片',
        desc: '知识卡片功能即将上线。<br>通过卡片式复习巩固记忆，<br>让知识真正内化。',
        actions: [
            { text: '▶️ 开始复习',    sub: 'review' },
            { text: '🗂 管理卡片',    sub: 'manage' },
        ],
    },
    tasks: {
        icon: '📋',
        title: '学习任务',
        desc: '提前规划学习任务，<br>让番茄钟与学习记录自动归属，<br>目标清晰，进度可见。',
        actions: [
            { text: '📝 新建任务',    sub: 'new' },
            { text: '📊 任务统计',    sub: 'stats' },
        ],
    },
    achievements: {
        icon: '🏆',
        title: '我的成就',
        desc: '完成学习目标、坚持打卡，<br>解锁属于你的荣誉徽章，<br>让每一次坚持都被看见。',
        actions: [
            { text: '🏠 返回仪表盘', tab: 'dashboard' },
        ],
    },
    settings: {
        icon: '⚙️',
        title: '设置',
        desc: '在这里管理你的偏好与账号信息。',
        actions: [
            { text: '🎨 主题设置',    sub: 'theme' },
            { text: '💾 数据管理',    sub: 'data' },
        ],
    },
};

/* ================================================================
   Build an entry-page HTML string for a given module
   ================================================================ */
function buildEntryPage(tabId) {
    const m = MODULES[tabId] || MODULES.dashboard;
    const primary = m.actions[0];
    const rest    = m.actions.slice(1);

    const primaryBtn = primary.tab
        ? `<button class="btn btn-primary" onclick="switchTab('${primary.tab}')">${primary.text}</button>`
        : `<button class="btn btn-primary" onclick="switchTab('${tabId}','${primary.sub}')">${primary.text}</button>`;

    const restBtns = rest.map(a => {
        if (a.tab) {
            return `<button class="btn btn-ghost" onclick="switchTab('${a.tab}')">${a.text}</button>`;
        }
        return `<button class="btn btn-ghost" onclick="switchTab('${tabId}','${a.sub}')">${a.text}</button>`;
    }).join('\n');

    return `
        <div class="pixel-card">
            <div class="hero">
                <div class="hero-icon">${m.icon}</div>
                <h1>${m.title}</h1>
                <div class="pixel-divider"></div>
                <p>${m.desc}</p>
                <div class="quick-actions">
                    ${primaryBtn}
                    ${restBtns}
                </div>
                ${tabId !== 'dashboard' ? `
                <div style="margin-top:18px;">
                    <button class="btn btn-ghost" onclick="switchTab('dashboard')">&lt; 返回仪表盘</button>
                </div>` : ''}
            </div>
        </div>
    `;
}

/* ================================================================
   switchTab — main navigation (global)

     switchTab('pomodoro')           → entry page
     switchTab('pomodoro', 'timer')  → sub-page
     switchTab('records', 'form')    → records form sub-page
     switchTab('records', 'list')    → records list sub-page
   ================================================================ */
window.switchTab = function (tabId, sub) {
    if (isPageSwitching) return;

    // Resolve tab — if sub is given but tabId is not a known module,
    // it may be that tabId is already the module (e.g. 'records').
    const mod = MODULES[tabId];
    if (!mod) return;

    // Update nav active highlight (only for top-level modules)
    tabButtons.forEach(b => {
        b.classList.toggle('active', b.dataset.tab === tabId);
    });

    // Transition starfield to the tab's mode
    starsSwitchMode(tabId);

    // History push
    if (!suppressHistory) {
        const state = { tab: tabId, sub: sub || null };
        const hash  = sub ? `#${tabId}/${sub}` : `#${tabId}`;
        history.pushState(state, '', hash);
    }

    currentTab = tabId;
    currentSub = sub || null;

    animatePageTransition(() => {
        if (sub) {
            renderSubPage(tabId, sub);
        } else {
            renderEntryPage(tabId);
        }
        Reminders.refresh();
    });
};

/* ================================================================
   Render entry page
   ================================================================ */
function renderEntryPage(tabId) {
    mainContent.className = 'main';

    if (tabId === 'dashboard') {
        mainContent.className = 'main dashboard-page';
        mainContent.innerHTML = '';
        Dashboard.render(mainContent);
        return;
    }

    if (tabId === 'pomodoro') {
        mainContent.className = 'main pomodoro-page';
        mainContent.innerHTML = '';
        Pomodoro.render(mainContent);
        return;
    }

    if (tabId === 'cards') {
        mainContent.className = 'main cards-page';
        mainContent.innerHTML = '';
        Cards.render(mainContent);
        return;
    }

    if (tabId === 'tasks') {
        mainContent.className = 'main tasks-page';
        mainContent.innerHTML = '';
        Tasks.render(mainContent);
        return;
    }

    if (tabId === 'achievements') {
        mainContent.className = 'main achievements-page';
        mainContent.innerHTML = '';
        Achievements.render(mainContent);
        return;
    }

    if (tabId === 'settings') {
        mainContent.className = 'main settings-page';
        mainContent.innerHTML = '';
        Settings.render(mainContent);
        return;
    }

    mainContent.innerHTML = buildEntryPage(tabId);
}

/* ================================================================
   Render sub-page (feature page reached from entry)
   ================================================================ */
function renderSubPage(tabId, sub) {
    switch (tabId) {
        case 'dashboard':
            mainContent.className = 'main dashboard-page';
            mainContent.innerHTML = '';
            Dashboard.renderDetail(mainContent);
            break;
        case 'records':
            renderRecordsSubPage(sub);
            break;
        case 'pomodoro':
            renderPomodoroSubPage(sub);
            break;
        case 'cards':
            renderCardsSubPage(sub);
            break;
        case 'tasks':
            renderTasksSubPage(sub);
            break;
        case 'settings':
            renderSettingsSubPage(sub);
            break;
        default:
            renderEntryPage(tabId);
    }
}

/* ================================================================
   POMODORO sub-pages — delegated to Pomodoro module
   ================================================================ */
function renderPomodoroSubPage(sub) {
    mainContent.className = 'main pomodoro-page';
    mainContent.innerHTML = '';

    if (sub === 'timer') {
        Pomodoro.renderTimer(mainContent);
    } else if (sub === 'stats') {
        Pomodoro.renderStats(mainContent);
    }
}

/* ================================================================
   CARDS sub-pages — delegated to Cards module
   ================================================================ */
function renderCardsSubPage(sub) {
    mainContent.className = 'main cards-page';
    mainContent.innerHTML = '';

    switch (sub) {
        case 'review':      Cards.renderReview(mainContent); break;
        case 'manage':      Cards.renderManage(mainContent); break;
        case 'create':      Cards.renderCreate(mainContent); break;
        case 'fromRecords': Cards.renderFromRecords(mainContent); break;
        case 'mindmap':      Mindmap.render(mainContent); break;
        case 'mindmap-new':  Mindmap.renderEditor(mainContent); break;
        case 'mindmap-cards': Mindmap.renderFromCards(mainContent); break;
        case 'mindmap-card-create': Mindmap.renderCardCreate(mainContent); break;
        case 'mindmap-card-edit':   Mindmap.renderCardEdit(mainContent); break;
        default:            Cards.render(mainContent);
    }
}

/* ================================================================
   TASKS sub-pages — delegated to Tasks module
   ================================================================ */
function renderTasksSubPage(sub) {
    mainContent.className = 'main tasks-page';
    mainContent.innerHTML = '';

    if (sub === 'new') {
        Tasks.setEditing(null);
        Tasks.renderForm(mainContent);
    } else if (sub === 'edit') {
        Tasks.renderForm(mainContent);
    } else if (sub === 'stats') {
        Tasks.renderStats(mainContent);
    } else {
        Tasks.render(mainContent);
    }
}

/* ================================================================
   SETTINGS sub-pages
   ================================================================ */
function renderSettingsSubPage(sub) {
    mainContent.className = 'main settings-page';
    mainContent.innerHTML = '';

    if (sub === 'theme') {
        Settings.renderTheme(mainContent);
    } else if (sub === 'data') {
        Settings.renderData(mainContent);
    }
}

/* ================================================================
   RECORDS sub-pages — "form" and "list"
   ================================================================ */

window.recordsPageState = { page: 1 };

function renderRecordsSubPage(sub) {
    if (sub === 'form') {
        mainContent.className = 'main records-page';

        const subjects = getAllSubjects();
        const subjectOptions = subjects.map(s =>
            `<option value="${escapeHTML(s)}">${escapeHTML(s)}</option>`
        ).join('');

        const taskOptions = getTasks()
            .filter(t => t.status !== 'completed')
            .map(t => `<option value="${t.id}">${escapeHTML(t.title)}</option>`)
            .join('');

        mainContent.innerHTML = `
            <div class="records-container">
                <button class="btn-back" onclick="switchTab('records')">&larr; 返回学习记录</button>

                <div class="pixel-card" style="max-width:none;text-align:left;">
                    <h2 class="section-title">[ + 新增记录 ]</h2>
                    <form id="recordForm" novalidate>
                        <div class="form-row">
                            <div class="form-group" style="flex:0 0 160px;">
                                <label for="recDate">日期</label>
                                <input type="date" id="recDate" class="pixel-input" value="${getTodayStr()}" required>
                                <span class="error-msg" data-for="recDate"></span>
                            </div>
                            <div class="form-group">
                                <label for="recSubject">科目</label>
                                <input type="text" id="recSubject" class="pixel-input"
                                       list="subjectList" placeholder="选择或输入科目..." autocomplete="off" required>
                                <datalist id="subjectList">${subjectOptions}</datalist>
                                <span class="error-msg" data-for="recSubject"></span>
                            </div>
                            <div class="form-group" style="flex:0 0 140px;">
                                <label for="recDuration">时长 (分钟)</label>
                                <input type="number" id="recDuration" class="pixel-input"
                                       min="1" max="1440" placeholder="1-1440" required>
                                <span class="error-msg" data-for="recDuration"></span>
                            </div>
                        </div>
                        <div class="form-row">
                            <div class="form-group">
                                <label for="recTask">归属任务 <span style="color:var(--text-muted);">(可选)</span></label>
                                <select id="recTask" class="pixel-select">
                                    <option value="">-- 不归属任务 --</option>
                                    ${taskOptions}
                                </select>
                            </div>
                        </div>
                        <div class="form-group" style="margin-bottom:14px;">
                            <label for="recNote">笔记 <span style="color:var(--text-muted);">(可选)</span></label>
                            <textarea id="recNote" class="pixel-textarea" rows="3"
                                      placeholder="今天学了什么..."></textarea>
                        </div>
                        <button type="submit" class="btn btn-primary" style="width:auto;">[ 提交记录 ]</button>
                    </form>
                </div>
            </div>
        `;

        document.getElementById('recordForm').addEventListener('submit', handleFormSubmit);

    } else if (sub === 'list') {
        mainContent.className = 'main records-page';

        mainContent.innerHTML = `
            <div class="records-container">
                <button class="btn-back" onclick="switchTab('records')">&larr; 返回学习记录</button>

                <div class="pixel-card" id="recordListCard" style="max-width:none;text-align:left;">
                    <div class="record-list-header">
                        <h2 class="section-title" style="margin-bottom:0;border-bottom:none;">[ 记录列表 ]</h2>
                        <span class="record-count" id="recordCount"></span>
                    </div>
                    <div id="recordList"></div>
                    <div class="pagination" id="pagination"></div>
                </div>
            </div>
        `;

        renderRecordList();
    }
}

/* ---- Form validation & submission ---- */
function clearErrors() {
    document.querySelectorAll('.pixel-input.has-error, .pixel-textarea.has-error')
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

    const subject     = document.getElementById('recSubject').value.trim();
    const durationStr = document.getElementById('recDuration').value.trim();
    const date        = document.getElementById('recDate').value;
    const note        = document.getElementById('recNote').value.trim();
    const duration    = parseInt(durationStr, 10);
    const taskSelect  = document.getElementById('recTask');
    const taskId      = taskSelect && taskSelect.value ? Number(taskSelect.value) : null;

    let hasError = false;

    if (!subject) {
        showError('recSubject', '! 科目不能为空');
        hasError = true;
    }
    if (!durationStr || isNaN(duration) || duration < 1 || duration > 1440) {
        showError('recDuration', '! 时长需在 1-1440 之间');
        hasError = true;
    }
    if (!date) {
        showError('recDate', '! 请选择日期');
        hasError = true;
    }

    if (hasError) return;

    saveCustomSubject(subject);

    const subjectList = document.getElementById('subjectList');
    if (subjectList && ![...subjectList.options].some(o => o.value === subject)) {
        const opt = document.createElement('option');
        opt.value = subject;
        subjectList.appendChild(opt);
    }

    const record = {
        id: Date.now(),
        date, subject, duration, note,
        taskId: taskId || null,
        createdAt: Date.now(),
    };

    const records = getRecords();
    records.unshift(record);
    saveRecords(records);

    // Link the record to its task (adds duration to actualDuration)
    if (taskId) Tasks.linkRecord(taskId, record.id);

    // Check for newly unlocked achievements
    Achievements.check();

    document.getElementById('recSubject').value = '';
    document.getElementById('recDuration').value = '';
    document.getElementById('recNote').value = '';
    if (taskSelect) taskSelect.value = '';

    showToast('[ OK ] 记录已保存！');
    if (currentTab === 'dashboard') Dashboard.update();
}

/* ---- Delete record ---- */
window.deleteRecord = function (id) {
    let records = getRecords();
    records = records.filter(r => r.id !== id);
    saveRecords(records);

    const totalPages = Math.ceil(records.length / PAGE_SIZE) || 1;
    if (window.recordsPageState.page > totalPages) {
        window.recordsPageState.page = totalPages;
    }
    renderRecordList();
    if (currentTab === 'dashboard') Dashboard.update();
};

/* ---- Render list with pagination ---- */
function renderRecordList() {
    const listEl       = document.getElementById('recordList');
    const countEl      = document.getElementById('recordCount');
    const paginationEl = document.getElementById('pagination');
    if (!listEl || !countEl || !paginationEl) return;

    const records    = getRecords();
    const taskMap    = {};
    for (const t of getTasks()) taskMap[t.id] = t.title;
    const totalPages = Math.ceil(records.length / PAGE_SIZE) || 1;
    const page       = Math.min(window.recordsPageState.page, totalPages);
    window.recordsPageState.page = page;

    const start       = (page - 1) * PAGE_SIZE;
    const pageRecords = records.slice(start, start + PAGE_SIZE);
    const today       = getTodayStr();

    countEl.innerHTML = `共 <span>${records.length}</span> 条记录`;

    if (records.length === 0) {
        listEl.innerHTML = `
            <div class="empty-state">
                <span class="empty-icon">📋</span>
                <p>暂无学习记录</p>
                <p style="font-size:0.72rem;margin-top:4px;">
                    <button class="btn btn-ghost" style="font-size:0.75rem;padding:6px 14px;"
                            onclick="switchTab('records','form')">✍️ 去写记录</button>
                </p>
            </div>`;
        paginationEl.innerHTML = '';
        return;
    }

    listEl.innerHTML = pageRecords.map(r => {
        const isToday = r.date === today;
        const notePreview = r.note
            ? escapeHTML(r.note.length > 40 ? r.note.slice(0, 40) + '...' : r.note)
            : '<span style="color:var(--text-muted)">—</span>';
        const hours = Math.floor(r.duration / 60);
        const mins  = r.duration % 60;
        const durationText = hours > 0
            ? `${hours}h ${mins > 0 ? mins + 'm' : ''}`
            : `${mins}m`;
        const taskTag = r.taskId && taskMap[r.taskId]
            ? `<span class="record-task">📋 ${escapeHTML(taskMap[r.taskId])}</span>`
            : '';

        return `
            <div class="record-item${isToday ? ' today' : ''}">
                <span class="record-date">${escapeHTML(r.date)}</span>
                <span class="record-subject">${escapeHTML(r.subject)}</span>
                <span class="record-duration">${durationText}</span>
                ${taskTag}
                <span class="record-note" title="${escapeHTML(r.note)}">${notePreview}</span>
                <button class="btn-delete" onclick="deleteRecord(${r.id})">[X]</button>
            </div>`;
    }).join('');

    if (totalPages <= 1) { paginationEl.innerHTML = ''; return; }

    let html = '';
    html += `<button ${page === 1 ? 'disabled' : ''}
        onclick="window.recordsPageState.page=${page - 1};renderRecordList();">&lt; 上一页</button>`;

    for (let p = 1; p <= totalPages; p++) {
        if (p > 2 && p < totalPages - 1 && Math.abs(p - page) > 1) {
            if (p === page - 2 || p === page + 2) html += '<span class="page-info">...</span>';
            continue;
        }
        html += `<button class="${p === page ? 'active-page' : ''}"
            onclick="window.recordsPageState.page=${p};renderRecordList();">${p}</button>`;
    }

    html += `<button ${page === totalPages ? 'disabled' : ''}
        onclick="window.recordsPageState.page=${page + 1};renderRecordList();">下一页 &gt;</button>`;
    paginationEl.innerHTML = html;
}

/* ================================================================
   NAV EVENT HANDLERS
   ================================================================ */
document.getElementById('logoBtn').addEventListener('click', () => {
    window.switchTab('dashboard');
});

menuToggle.addEventListener('click', () => {
    navLinks.classList.toggle('open');
    menuToggle.textContent = navLinks.classList.contains('open') ? '[X]' : '☰';
});

document.addEventListener('click', (e) => {
    if (!e.target.closest('.navbar')) {
        navLinks.classList.remove('open');
        menuToggle.textContent = '☰';
    }
});

tabButtons.forEach(btn => {
    btn.addEventListener('click', () => {
        window.switchTab(btn.dataset.tab);
        navLinks.classList.remove('open');
        menuToggle.textContent = '☰';
    });
});

/* ================================================================
   BROWSER HISTORY — back / forward support
   ================================================================ */
history.replaceState(
    { tab: 'dashboard', sub: null },
    '',
    window.location.hash || window.location.pathname,
);

window.addEventListener('popstate', (e) => {
    if (e.state && e.state.tab) {
        suppressHistory = true;
        window.switchTab(e.state.tab, e.state.sub || undefined);
        suppressHistory = false;
    }
});

/* ================================================================
   BOOTSTRAP
   ================================================================ */
// Apply saved appearance settings (theme / mascot / animations / font size)
SettingsAppearance.apply();
Tasks.init();
Achievements.init();
Reminders.init();
starsInit('dashboard');