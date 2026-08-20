/* ================================================================
   dashboard-insights.js — StudyFlow 学习建议 / 洞察分析模块

   Turns raw dashboard data into actionable study suggestions:
     1. 科目投入分析  — week subject-time balance (imbalance warning)
     2. 薄弱知识点    — cards repeatedly failed (or overdue)
     3. 高效时段      — hour-of-day pomodoro focus (pure-CSS bar chart)
     4. 今日提醒      — due-soon tasks / due cards / streak

   Public API:
     Insights.render(container)          — render insight cards into `container`
     Insights.buildInsights()            — return the raw insight objects
     Insights.analyzeSubjectDistribution()
     Insights.detectWeakPoints()
     Insights.analyzeProductiveHours()

   Depends on: storage.js (getRecords/getCards/getPomodoros/getTasks),
               utils.js (escapeHTML/getTodayStr).
   Imported by dashboard.js — do NOT import dashboard.js back (circular).
   ================================================================ */

import { getRecords, getCards, getPomodoros, getTasks } from '../shared/js/storage.js';
import { escapeHTML, getTodayStr } from '../shared/js/utils.js';

/* ================================================================
   Date / formatting helpers (local copies — no shared date util)
   ================================================================ */

function fmtDate(d) {
    return d.getFullYear() + '-' +
        String(d.getMonth() + 1).padStart(2, '0') + '-' +
        String(d.getDate()).padStart(2, '0');
}

function getWeekStart() {
    const now = new Date();
    const day  = now.getDay();
    const diff = day === 0 ? -6 : 1 - day;   // Monday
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

function formatDuration(mins) {
    if (!mins) return '0分钟';
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (h > 0 && m > 0) return `${h}小时${m}分钟`;
    if (h > 0) return `${h}小时`;
    return `${m}分钟`;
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
   1. 科目投入分析
   ================================================================ */

function analyzeSubjectDistribution() {
    const records   = getRecords();
    const weekStart = getWeekStart();
    const today     = getTodayStr();

    const subjectStats = {};
    for (const r of records) {
        if (r.date < weekStart || r.date > today) continue;
        const s = r.subject || '其他';
        subjectStats[s] = (subjectStats[s] || 0) + (r.duration || 0);
    }

    const sorted = Object.entries(subjectStats).sort((a, b) => b[1] - a[1]);
    if (sorted.length === 0) return { most: null, least: null, imbalance: 0, total: 0, subjectStats };
    const most  = sorted[0];
    const least = sorted[sorted.length - 1];
    const imbalance = most[1] / (least[1] || 1);
    return { most, least, imbalance, total: sorted.length, subjectStats };
}

/* ================================================================
   2. 薄弱知识点检测
   ================================================================ */

function detectWeakPoints() {
    const cards = getCards();
    const today = getTodayStr();

    // Primary signal: reviewed ≥2 times yet still on the shortest interval
    // (interval resets to 1 every time a card is marked "需复习").
    const weak = cards.filter(c =>
        (c.reviewCount || 0) >= 2 && (c.interval || 1) <= 1 && !c.mastered);

    // Fallback: overdue cards (due date strictly in the past).
    const source = weak.length > 0
        ? weak
        : cards.filter(c => !c.mastered && c.nextReview && c.nextReview < today);

    const bySubject = {};
    for (const c of source) {
        const s = c.subject || '未分类';
        (bySubject[s] = bySubject[s] || []).push(c);
    }

    const entries = Object.entries(bySubject)
        .sort((a, b) => b[1].length - a[1].length)
        .map(([subject, list]) => ({ subject, count: list.length, sample: list[0] }));

    return { entries, source: weak.length > 0 ? 'weak' : 'overdue' };
}

/* ================================================================
   3. 高效时段分析（按 completedAt 小时统计番茄专注时长）
   ================================================================ */

function analyzeProductiveHours() {
    const pomodoros = getPomodoros();

    const hours = {};
    for (let h = 6; h <= 23; h++) hours[h] = 0;

    for (const p of pomodoros) {
        if (!p.completedAt) continue;
        const h = new Date(p.completedAt).getHours();
        if (h >= 6 && h <= 23) hours[h] += (p.duration || 0);
    }

    const entries = Object.entries(hours).map(([h, mins]) => ({ hour: Number(h), mins }));
    const max = entries.reduce((m, e) => Math.max(m, e.mins), 0);
    const peak = max > 0 ? entries.filter(e => e.mins === max).map(e => e.hour) : [];

    return { entries, max, peak };
}

/** Format a set of peak hours into "20:00-22:00"-style ranges. */
function formatHourRange(hours) {
    if (!hours.length) return '暂无数据';
    const sorted = [...new Set(hours)].sort((a, b) => a - b);

    const ranges = [];
    let start = sorted[0], prev = sorted[0];
    for (let i = 1; i < sorted.length; i++) {
        if (sorted[i] === prev + 1) { prev = sorted[i]; }
        else { ranges.push([start, prev]); start = sorted[i]; prev = sorted[i]; }
    }
    ranges.push([start, prev]);

    return ranges.map(([s, e]) =>
        s === e ? `${s}:00-${s + 1}:00` : `${s}:00-${e + 1}:00`
    ).join('、');
}

/* ================================================================
   4. 今日提醒
   ================================================================ */

function buildReminders() {
    const reminders = [];
    const today = getTodayStr();
    const soon  = addDays(today, 3);

    // Due-soon tasks (not completed, deadline within the next 3 days)
    const soonTasks = getTasks().filter(t =>
        t.status !== 'completed' && t.deadline && t.deadline >= today && t.deadline <= soon);
    const taskBySub = {};
    for (const t of soonTasks) {
        const s = t.subject || '未分类';
        taskBySub[s] = (taskBySub[s] || 0) + 1;
    }
    for (const [s, n] of Object.entries(taskBySub)) {
        reminders.push(`${escapeHTML(s)}有 ${n} 个任务即将截止`);
    }

    // Due cards (review due today or overdue)
    const dueCards = getCards().filter(c => !c.mastered && c.nextReview && c.nextReview <= today);
    const cardBySub = {};
    for (const c of dueCards) {
        const s = c.subject || '未分类';
        cardBySub[s] = (cardBySub[s] || 0) + 1;
    }
    for (const [s, n] of Object.entries(cardBySub)) {
        reminders.push(`${escapeHTML(s)}有 ${n} 张卡片待复习`);
    }

    // Streak
    const streak = computeStreak(getRecords());
    if (streak > 0) reminders.push(`已连续学习 ${streak} 天，保持 streak！🔥`);

    return reminders;
}

/* ================================================================
   Assemble insights
   ================================================================ */

function buildInsights() {
    const list = [];

    // 1) 科目投入分析
    const sub = analyzeSubjectDistribution();
    if (sub.total >= 2 && sub.least && sub.most && sub.least[1] > 0 && sub.imbalance > 3) {
        list.push({
            type: 'warning', icon: '📊', title: '科目投入分析',
            text: `本周投入最多 <b>${escapeHTML(sub.most[0])}</b> ${formatDuration(sub.most[1])}，最少 <b>${escapeHTML(sub.least[0])}</b> ${formatDuration(sub.least[1])}`,
            sub: `建议：${escapeHTML(sub.least[0])}时间不足，建议增加投入`,
        });
    }

    // 2) 薄弱知识点（最多 2 个科目）
    const weak = detectWeakPoints();
    weak.entries.slice(0, 2).forEach(({ subject, count, sample }) => {
        const sampleName = sample ? (sample.front || sample.back || '相关概念') : '相关概念';
        list.push({
            type: 'danger', icon: '⚠️', title: `${escapeHTML(subject)} 有薄弱知识点`,
            text: `${count} 张卡片${weak.source === 'weak' ? '连续复习未通过' : '已到期未复习'}`,
            sub: `建议：重新学习「${escapeHTML(sampleName)}」相关概念`,
            action: { label: '去复习', onclick: "switchTab('cards','review')" },
        });
    });

    // 3) 高效时段
    const hours = analyzeProductiveHours();
    if (hours.max > 0) {
        list.push({ type: 'hours', icon: '⏰', title: '你的高效时段', hours });
    }

    // 4) 今日提醒
    const reminders = buildReminders();
    if (reminders.length) {
        list.push({ type: 'info', icon: '📢', title: '今日提醒', list: reminders });
    }

    return list;
}

/* ================================================================
   Rendering
   ================================================================ */

function hoursCardHTML(i) {
    const { entries, max, peak } = i.hours;
    const cols = entries.map(e => {
        const pct    = max > 0 ? Math.round((e.mins / max) * 100) : 0;
        const isPeak = max > 0 && e.mins === max;
        return `
            <div class="hours-col${isPeak ? ' peak' : ''}${e.mins === 0 ? ' zero' : ''}">
                <div class="hours-col-fill">
                    <div class="hours-col-bar" style="height:${pct > 0 ? pct : 2}%;"></div>
                </div>
                <span class="hours-col-label">${e.hour}</span>
            </div>`;
    }).join('');

    return `
        <div class="insight-card insight-hours">
            <div class="insight-icon">${i.icon}</div>
            <div class="insight-body insight-hours-body">
                <div class="insight-title">${i.title}</div>
                <div class="hours-chart">${cols}</div>
                <div class="insight-text">
                    黄金时段：<b>${formatHourRange(peak)}</b>
                    <span class="insight-sub">（该时段番茄专注时长最高）</span>
                </div>
            </div>
        </div>`;
}

function cardHTML(i) {
    if (i.type === 'hours') return hoursCardHTML(i);

    const inner = i.list
        ? `<ul class="insight-list">${i.list.map(x => `<li>${x}</li>`).join('')}</ul>`
        : `<div class="insight-text">${i.text}</div>${i.sub ? `<div class="insight-sub">${i.sub}</div>` : ''}`;

    const actionHTML = i.action
        ? `<button class="insight-action" onclick="${i.action.onclick}">${i.action.label}</button>`
        : '';

    return `
        <div class="insight-card insight-${i.type}">
            <div class="insight-icon">${i.icon}</div>
            <div class="insight-body">
                <div class="insight-title">${i.title}</div>
                ${inner}
            </div>
            ${actionHTML}
        </div>`;
}

function render(container) {
    if (!container) return;
    const insights = buildInsights();

    if (!insights.length) {
        container.innerHTML = `
            <div class="insight-card insight-info">
                <div class="insight-icon">📭</div>
                <div class="insight-body">
                    <div class="insight-title">暂无学习建议</div>
                    <div class="insight-text">添加学习记录、知识卡片或番茄钟后，这里会给出个性化建议</div>
                </div>
            </div>`;
        return;
    }

    container.innerHTML = insights.map(cardHTML).join('');
}

/* ================================================================
   Module export
   ================================================================ */

export const Insights = {
    render,
    buildInsights,
    analyzeSubjectDistribution,
    detectWeakPoints,
    analyzeProductiveHours,
};