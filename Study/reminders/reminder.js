/* ================================================================
   reminder.js — StudyFlow 智能数据提醒

   在仪表盘首页主动提示用户今日需要处理的学习事项：
     · 艾宾浩斯到期卡片（待复习）
     · 今日到期 / 已逾期任务
     · 3 天内即将到期的任务
     · 连续学习鼓励

   能力：
     · checkReminders()      —— 检测并返回提醒列表
     · showReminders()       —— 弹窗提醒（带 1 小时稍后提醒 / 关闭）
     · renderTodaySummary()  —— 仪表盘「今日待办」快捷栏
     · updateNavBadges()     —— 导航栏小红点
     · init()                —— 启动时更新徽标 + 每 10 分钟周期检测
   ================================================================ */

import { getCards, getTasks, getRecords } from '../shared/js/storage.js';
import { escapeHTML, getTodayStr } from '../shared/js/utils.js';

const SNOOZE_KEY = 'reminder_snooze';        // 下次允许弹窗的时间戳（毫秒）
const CLOSED_KEY = 'reminder_closed_date';   // 当日已关闭弹窗的日期串

/* ================================================================
   内部工具
   ================================================================ */

function fmtDate(d) {
    return d.getFullYear() + '-' +
        String(d.getMonth() + 1).padStart(2, '0') + '-' +
        String(d.getDate()).padStart(2, '0');
}

/** dateStr 'YYYY-MM-DD' 加 n 天（本地时区，避免 UTC 偏移）。 */
function addDays(dateStr, n) {
    const d = new Date(dateStr + 'T00:00:00');
    d.setDate(d.getDate() + n);
    return fmtDate(d);
}

/** 连续学习天数：以今天（若今天无记录则昨天）为锚点向前累加。 */
function computeStreak(records) {
    const days = new Set(records.map(r => r.date));
    const todayStr = getTodayStr();

    const cursor = new Date(todayStr + 'T00:00:00');
    if (!days.has(todayStr)) cursor.setDate(cursor.getDate() - 1);

    let streak = 0;
    while (days.has(fmtDate(cursor))) {
        streak++;
        cursor.setDate(cursor.getDate() - 1);
    }
    return streak;
}

function truncate(s, n) {
    s = String(s || '');
    return s.length > n ? s.slice(0, n) + '…' : s;
}

/* ================================================================
   提醒检测
   ================================================================ */

/**
 * 检测所有需要提醒的事项。
 * @returns {Array<{type:string, priority:string, icon:string,
 *                  title:string, detail:string, action:string, onclick:string}>}
 */
function checkReminders() {
    const reminders = [];
    const today = getTodayStr();

    // 1) 艾宾浩斯到期卡片（排除已掌握）
    const cards = getCards();
    const dueCards = cards.filter(c => !c.mastered && c.nextReview && c.nextReview <= today);
    if (dueCards.length > 0) {
        reminders.push({
            type: 'review', priority: 'high', icon: '🃏',
            title: `今日有 ${dueCards.length} 张卡片待复习`,
            detail: dueCards.slice(0, 3).map(c => `· ${escapeHTML(truncate(c.front, 16))}`).join('\n'),
            action: '去复习', onclick: "switchTab('cards','review')",
        });
    }

    // 2) 今日到期 / 已逾期任务
    const tasks = getTasks();
    const dueTasks = tasks.filter(t => t.status !== 'completed' && t.deadline && t.deadline <= today);
    if (dueTasks.length > 0) {
        reminders.push({
            type: 'task', priority: 'high', icon: '📋',
            title: `今日有 ${dueTasks.length} 个任务待完成`,
            detail: dueTasks.slice(0, 3).map(t => `· ${escapeHTML(truncate(t.title, 16))}`).join('\n'),
            action: '去任务', onclick: "switchTab('tasks')",
        });
    }

    // 3) 3 天内即将到期（仅在无今日任务时单独提示，避免重复）
    const soon = addDays(today, 3);
    const upcomingTasks = tasks.filter(t =>
        t.status !== 'completed' && t.deadline && t.deadline > today && t.deadline <= soon,
    );
    if (upcomingTasks.length > 0 && dueTasks.length === 0) {
        reminders.push({
            type: 'warning', priority: 'medium', icon: '⏰',
            title: `${upcomingTasks.length} 个任务即将截止`,
            detail: upcomingTasks.slice(0, 3)
                .map(t => `· ${escapeHTML(truncate(t.title, 12))}（${t.deadline}）`)
                .join('\n'),
            action: '查看', onclick: "switchTab('tasks')",
        });
    }

    // 4) 连续学习鼓励
    const streak = computeStreak(getRecords());
    if (streak >= 3) {
        reminders.push({
            type: 'encourage', priority: 'low', icon: '🔥',
            title: `已连续学习 ${streak} 天！`,
            detail: '继续保持，今天也要加油哦！',
            action: '开始专注', onclick: "switchTab('pomodoro','timer')",
        });
    }

    return reminders;
}

/* ================================================================
   导航栏小红点
   ================================================================ */

/** 更新导航栏「任务」「知识卡片」的小红点。 */
function updateNavBadges(reminders) {
    const taskCount = reminders.filter(r => r.type === 'task' || r.type === 'warning').length;
    const cardCount = reminders.filter(r => r.type === 'review').length;
    const taskUrgent = reminders.some(r => r.type === 'task' && r.priority === 'high');

    setBadge('badge-tasks', taskCount, taskUrgent);
    setBadge('badge-cards', cardCount, cardCount >= 5);
}

function setBadge(id, count, urgent) {
    const el = document.getElementById(id);
    if (!el) return;
    if (count > 0) {
        el.textContent = count;
        el.style.display = 'flex';
        el.classList.toggle('urgent', urgent);
    } else {
        el.style.display = 'none';
        el.classList.remove('urgent');
    }
}

/* ================================================================
   弹窗提醒
   ================================================================ */

function reminderItemHTML(r) {
    return `
        <div class="reminder-item ${r.priority}">
            <div class="reminder-icon">${r.icon}</div>
            <div class="reminder-body">
                <div class="reminder-item-title">${r.title}</div>
                <div class="reminder-item-detail">${r.detail}</div>
                <button class="reminder-item-action" onclick="${r.onclick}; Reminders.close();">${r.action} →</button>
            </div>
        </div>`;
}

function renderReminderModal(reminders) {
    closeReminderModal();

    const ov = document.createElement('div');
    ov.className = 'reminder-modal';
    ov.id = 'reminder-modal';
    ov.innerHTML = `
        <div class="reminder-content pixel-card">
            <div class="reminder-header">
                <span class="reminder-title">📢 今日提醒</span>
                <button class="reminder-close" onclick="Reminders.close()" aria-label="关闭">×</button>
            </div>
            <div class="reminder-list">
                ${reminders.map(reminderItemHTML).join('')}
            </div>
            <div class="reminder-footer">
                <button class="btn btn-ghost" onclick="Reminders.snooze()">⏸ 稍后提醒（1小时）</button>
                <button class="btn btn-primary" onclick="Reminders.close()">知道了</button>
            </div>
        </div>`;

    document.body.appendChild(ov);
    // 点击遮罩关闭
    ov.addEventListener('click', (e) => {
        if (e.target === ov) Reminders.close();
    });
}

function closeReminderModal() {
    const m = document.getElementById('reminder-modal');
    if (m) m.remove();
}

/**
 * 弹窗提醒（带「稍后提醒」和「当日关闭」保护）。
 * 通常在进入仪表盘时调用。
 */
function showReminders() {
    const reminders = checkReminders();
    if (reminders.length === 0) {
        closeReminderModal();
        return;
    }

    // 稍后提醒保护：1 小时内不重复弹窗，但仍更新徽标
    try {
        const snoozeUntil = Number(localStorage.getItem(SNOOZE_KEY));
        if (snoozeUntil && Date.now() < snoozeUntil) {
            updateNavBadges(reminders);
            return;
        }
    } catch (e) { /* ignore */ }

    // 当日已关闭：仅当无高优先级提醒时不再打扰
    const closedDate = localStorage.getItem(CLOSED_KEY);
    if (closedDate === getTodayStr() && !reminders.some(r => r.priority === 'high')) {
        updateNavBadges(reminders);
        return;
    }

    renderReminderModal(reminders);
    updateNavBadges(reminders);
}

/** 关闭弹窗并记录「今日已关闭」。 */
function close() {
    closeReminderModal();
    localStorage.setItem(CLOSED_KEY, getTodayStr());
}

/** 稍后提醒：1 小时后再次允许弹窗。 */
function snooze() {
    localStorage.setItem(SNOOZE_KEY, String(Date.now() + 60 * 60 * 1000));
    closeReminderModal();
}

/* ================================================================
   仪表盘「今日待办」快捷栏
   ================================================================ */

function renderTodaySummary() {
    const container = document.getElementById('today-summary');
    if (!container) return;

    const reminders = checkReminders();
    if (reminders.length === 0) {
        container.innerHTML = `
            <div class="today-chip idle">
                <span>✅</span><span>今日无待办，休息一下吧</span>
            </div>`;
        return;
    }

    container.innerHTML = reminders.map(r => `
        <div class="today-chip ${r.priority}" onclick="${r.onclick}">
            <span>${r.icon}</span>
            <span>${r.title}</span>
        </div>`).join('');
}

/* ================================================================
   迷你 Toast + 周期检测
   ================================================================ */

function showMiniToast(message) {
    const t = document.createElement('div');
    t.className = 'mini-toast pixel-card';
    t.innerHTML = `<span>📢</span><span>${escapeHTML(message)}</span>`;
    document.body.appendChild(t);
    setTimeout(() => {
        t.classList.add('mini-toast-out');
        setTimeout(() => t.remove(), 320);
    }, 5000);
}

let _intervalId = null;
let _lastHighKeys = '';

function highKeySet(reminders) {
    return reminders.filter(r => r.priority === 'high').map(r => r.type).sort().join(',');
}

/** 仅更新导航徽标（供导航切换时调用）。 */
function refresh() {
    updateNavBadges(checkReminders());
}

/**
 * 启动：初始化徽标并注册 10 分钟周期检测。
 * 高优先级事项集合发生变化时弹迷你 Toast 提示。
 */
function init() {
    const initial = checkReminders();
    updateNavBadges(initial);
    _lastHighKeys = highKeySet(initial);

    if (_intervalId) clearInterval(_intervalId);
    _intervalId = setInterval(() => {
        const reminders = checkReminders();
        updateNavBadges(reminders);

        const keys = highKeySet(reminders);
        if (keys && keys !== _lastHighKeys) {
            const first = reminders.find(r => r.priority === 'high');
            if (first) showMiniToast(first.title);
        }
        _lastHighKeys = keys;
    }, 10 * 60 * 1000);
}

/* ================================================================
   导出
   ================================================================ */
export const Reminders = {
    init, refresh, showReminders, renderTodaySummary, checkReminders,
    close, snooze,
};
window.Reminders = Reminders;