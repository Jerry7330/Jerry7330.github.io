/* ================================================================
   achievements.js — StudyFlow 成就 / 激励系统

   12 个徽章，条件由实时统计驱动。解锁后写入 localStorage
   （studyflow_achievements），并弹出像素风解锁动画。

   Public API:
     Achievements.init()                  — 静默解锁已有数据已满足的成就
     Achievements.check(opts?)            — 检测并解锁新成就（触发动画）
     Achievements.getAchievements()       — 完整徽章列表（含 unlocked/unlockedAt）
     Achievements.calculateStats()        — 当前统计快照
     Achievements.getStreakWarning()      — 断签提醒文案（或 null）
     Achievements.render(container)       — 渲染「我的成就」页面

   Depends on: storage.js（getRecords/getCards/getPomodoros/getTasks/
               getAchievementState/saveAchievementState）, utils.js.
   ================================================================ */

import {
    getRecords, getCards, getPomodoros, getTasks,
    getAchievementState, saveAchievementState,
} from '../shared/js/storage.js';
import { escapeHTML, getTodayStr } from '../shared/js/utils.js';

/* ================================================================
   Badge definitions
   ================================================================ */

const ACHIEVEMENTS = [
    { id: 'first_pomodoro', name: '初出茅庐',   icon: '🌱', desc: '完成第 1 个番茄钟',            condition: s => s.pomodoroTotal >= 1 },
    { id: 'pomodoro_10',    name: '专注达人',   icon: '🍅', desc: '累计完成 10 个番茄钟',         condition: s => s.pomodoroTotal >= 10 },
    { id: 'pomodoro_50',    name: '番茄大师',   icon: '👑', desc: '累计完成 50 个番茄钟',         condition: s => s.pomodoroTotal >= 50 },
    { id: 'streak_3',       name: '连续3天',    icon: '🔥', desc: '连续学习达到 3 天',            condition: s => s.streak >= 3 },
    { id: 'streak_7',       name: '连续7天',    icon: '🌟', desc: '连续学习达到 7 天',            condition: s => s.streak >= 7 },
    { id: 'streak_30',      name: '连续30天',   icon: '💎', desc: '连续学习达到 30 天',           condition: s => s.streak >= 30 },
    { id: 'first_record',   name: '记录先锋',   icon: '📝', desc: '添加第 1 条学习记录',           condition: s => s.recordTotal >= 1 },
    { id: 'cards_10',       name: '知识收集者', icon: '🃏', desc: '创建 10 张知识卡片',           condition: s => s.cardTotal >= 10 },
    { id: 'review_100',     name: '记忆大师',   icon: '🧠', desc: '累计复习卡片 100 次',          condition: s => s.reviewTotal >= 100 },
    { id: 'tasks_10',       name: '任务达人',   icon: '📋', desc: '完成 10 个学习任务',           condition: s => s.completedTasks >= 10 },
    { id: 'week_goal',      name: '目标达成',   icon: '🎯', desc: '本周到期任务全部完成',         condition: s => s.weekGoalDone },
    { id: 'perfect_week',   name: '全勤奖',     icon: '📅', desc: '一周 7 天都有学习记录',        condition: s => s.perfectWeek },
];

/* ================================================================
   Date / formatting helpers
   ================================================================ */

function fmtDate(d) {
    return d.getFullYear() + '-' +
        String(d.getMonth() + 1).padStart(2, '0') + '-' +
        String(d.getDate()).padStart(2, '0');
}

/** Monday of the current week (YYYY-MM-DD). */
function getWeekStart() {
    const now = new Date();
    const day  = now.getDay();
    const diff = day === 0 ? -6 : 1 - day;
    const mon  = new Date(now);
    mon.setDate(now.getDate() + diff);
    return fmtDate(mon);
}

function addDays(dateStr, n) {
    const [y, m, d] = dateStr.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    dt.setDate(dt.getDate() + n);
    return fmtDate(dt);
}

/** Monday of the week containing `dateStr`. */
function getWeekStartOf(dateStr) {
    const [y, m, d] = dateStr.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    const day  = dt.getDay();
    const diff = day === 0 ? -6 : 1 - day;
    dt.setDate(dt.getDate() + diff);
    return fmtDate(dt);
}

function fmtDateShort(ts) {
    const d = new Date(ts);
    return String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function computeStreak(records) {
    if (!records.length) return 0;
    const dateSet = new Set(records.map(r => r.date));
    const now   = new Date();
    const today = getTodayStr();

    let startOffset = 0;
    if (!dateSet.has(today)) {
        const y = new Date(now);
        y.setDate(now.getDate() - 1);
        if (!dateSet.has(fmtDate(y))) return 0;
        startOffset = 1;
    }

    let streak = 0;
    for (let i = startOffset; i < 365; i++) {
        const d = new Date(now);
        d.setDate(now.getDate() - i);
        if (dateSet.has(fmtDate(d))) { streak++; } else { break; }
    }
    return streak;
}

/* ================================================================
   Stats snapshot
   ================================================================ */

/** Week tasks due this week (Mon..Sun) — used for the 目标达成 badge. */
function getWeekTaskStats(tasks) {
    const weekStart = getWeekStart();
    const weekEnd   = addDays(weekStart, 6);
    const weekTasks = tasks.filter(t => t.deadline && t.deadline >= weekStart && t.deadline <= weekEnd);
    const weekDone  = weekTasks.filter(t => t.status === 'completed').length;
    return { weekDue: weekTasks.length, weekDone };
}

/** True if any Mon–Sun week has records on all 7 days. */
function hasPerfectWeek(records) {
    const weeks = {};
    for (const r of records) {
        const ws = getWeekStartOf(r.date);
        (weeks[ws] = weeks[ws] || new Set()).add(r.date);
    }
    for (const days of Object.values(weeks)) {
        if (days.size >= 7) return true;
    }
    return false;
}

function calculateStats() {
    const records   = getRecords();
    const cards     = getCards();
    const tasks     = getTasks();
    const pomodoros = getPomodoros();

    const reviewTotal   = cards.reduce((s, c) => s + (Number.isFinite(c.reviewCount) ? c.reviewCount : 0), 0);
    const completedTasks = tasks.filter(t => t.status === 'completed').length;
    const weekStats     = getWeekTaskStats(tasks);

    return {
        pomodoroTotal: pomodoros.length,
        streak:        computeStreak(records),
        recordTotal:   records.length,
        cardTotal:     cards.length,
        reviewTotal,
        completedTasks,
        weekGoalDone:  weekStats.weekDue > 0 && weekStats.weekDone >= weekStats.weekDue,
        perfectWeek:   hasPerfectWeek(records),
    };
}

/* ================================================================
   Achievement list + unlock
   ================================================================ */

function getAchievements() {
    const state = getAchievementState();
    return ACHIEVEMENTS.map(a => ({
        ...a,
        unlocked:   !!state[a.id],
        unlockedAt: state[a.id] || null,
    }));
}

function check(opts = {}) {
    const stats = calculateStats();
    const state = getAchievementState();
    const newUnlocks = [];

    for (const a of ACHIEVEMENTS) {
        if (!state[a.id] && a.condition(stats)) {
            state[a.id] = Date.now();
            newUnlocks.push(a);
        }
    }

    if (newUnlocks.length) {
        saveAchievementState(state);
        if (!opts.silent) showUnlockAnimation(newUnlocks);
    }
    return newUnlocks;
}

function init() { check({ silent: true }); }

/* ================================================================
   Unlock animation (stacked pixel toasts)
   ================================================================ */

function showUnlockAnimation(list) {
    let host = document.querySelector('.achievement-toast-host');
    if (!host) {
        host = document.createElement('div');
        host.className = 'achievement-toast-host';
        document.body.appendChild(host);
    }

    list.forEach((a, i) => {
        setTimeout(() => {
            const t = document.createElement('div');
            t.className = 'achievement-toast pixel-card';
            t.innerHTML = `
                <div class="achievement-toast-icon">${a.icon}</div>
                <div>
                    <div class="achievement-toast-title">🏆 解锁成就</div>
                    <div class="achievement-toast-name">${escapeHTML(a.name)}</div>
                </div>`;
            host.appendChild(t);
            setTimeout(() => {
                t.classList.add('out');
                setTimeout(() => t.remove(), 400);
            }, 3000);
        }, i * 550);
    });
}

/* ================================================================
   Streak warning (断签提醒)
   ================================================================ */

function getStreakWarning() {
    const records = getRecords();
    const streak  = computeStreak(records);
    if (streak === 0) return null;
    const hasToday = records.some(r => r.date === getTodayStr());
    if (!hasToday) return `已连续学习 ${streak} 天，今天还没学习，别断签！🔥`;
    return null;
}

/* ================================================================
   Render — 「我的成就」页面
   ================================================================ */

function badgeHTML(a) {
    return `
        <div class="ach-badge ${a.unlocked ? 'unlocked' : 'locked'}"
             title="${a.unlocked ? `${escapeHTML(a.name)} · 已解锁` : escapeHTML(a.desc)}">
            <div class="ach-badge-icon">${a.icon}</div>
            ${a.unlocked ? '' : '<span class="ach-badge-lock">🔒</span>'}
            <div class="ach-badge-name">${escapeHTML(a.name)}</div>
            <div class="ach-badge-meta">${a.unlocked ? `${fmtDateShort(a.unlockedAt)} 解锁` : escapeHTML(a.desc)}</div>
        </div>`;
}

function render(container) {
    const list     = getAchievements();
    const unlocked = list.filter(a => a.unlocked).length;
    const total    = list.length;
    const pct      = total ? Math.round((unlocked / total) * 100) : 0;
    const streakWarn = getStreakWarning();

    container.innerHTML = `
        <div class="ach-container">
            <div class="pixel-card" style="max-width:none;text-align:left;">
                <button class="btn-back" onclick="switchTab('dashboard')">&larr; 返回仪表盘</button>
                <h2 class="section-title">[ 我的成就 ]</h2>
                <p class="ach-subtitle">保持专注，解锁属于你的荣誉徽章</p>

                <div class="ach-summary">
                    <div class="ach-summary-row">
                        <span class="ach-summary-title">🏆 成就进度</span>
                        <span class="ach-summary-pct">${unlocked} / ${total}</span>
                    </div>
                    <div class="ach-progress-track">
                        <div class="ach-progress-fill" style="width:${pct}%;"></div>
                    </div>
                    <div class="ach-summary-sub">已解锁 ${pct}% 的成就</div>
                </div>

                ${streakWarn ? `<div class="ach-streak-warn">${escapeHTML(streakWarn)}</div>` : ''}

                <div class="ach-grid">
                    ${list.map(badgeHTML).join('')}
                </div>
            </div>

            <div class="ach-bottom-actions">
                <button class="btn btn-ghost" onclick="switchTab('dashboard')"
                        style="font-size:0.78rem;padding:8px 20px;">
                    &lt; 返回仪表盘
                </button>
            </div>
        </div>
    `;
}

/* ================================================================
   Module export
   ================================================================ */

export const Achievements = {
    init,
    check,
    getAchievements,
    calculateStats,
    getStreakWarning,
    render,
};
window.Achievements = Achievements;