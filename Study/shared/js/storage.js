/* ================================================================
   storage.js — localStorage CRUD interface for StudyFlow records
   ================================================================ */

const STORAGE_KEY  = 'studyflow_records';
const SUBJECTS_KEY = 'studyflow_subjects';

/** @type {string[]} */
const DEFAULT_SUBJECTS = ['数学', '英语', '专业课', '编程', '其他'];

/** Records per page for client-side pagination */
const PAGE_SIZE = 10;

/* ================================================================
   Records CRUD
   ================================================================ */

/**
 * Get all records from localStorage.
 * @returns {Array<{id:number, date:string, subject:string, duration:number, note:string, createdAt:number}>}
 */
export function getRecords() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        return raw ? JSON.parse(raw) : [];
    } catch (e) { return []; }
}

/**
 * Persist the full records array to localStorage.
 * @param {Array} records
 */
export function saveRecords(records) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
}

/* ================================================================
   Custom subjects
   ================================================================ */

/**
 * Get user-added custom subjects (does NOT include defaults).
 * @returns {string[]}
 */
export function getCustomSubjects() {
    try {
        const raw = localStorage.getItem(SUBJECTS_KEY);
        const saved = raw ? JSON.parse(raw) : [];
        return Array.isArray(saved) ? saved : [];
    } catch (e) { return []; }
}

/**
 * Add a custom subject if it's new (not already in defaults or custom list).
 * @param {string} subject
 */
export function saveCustomSubject(subject) {
    const subs = getCustomSubjects();
    if (!subs.includes(subject) && !DEFAULT_SUBJECTS.includes(subject)) {
        subs.push(subject);
        localStorage.setItem(SUBJECTS_KEY, JSON.stringify(subs));
    }
}

/**
 * Get the full merged subject list (defaults + custom).
 * @returns {string[]}
 */
export function getAllSubjects() {
    return [...new Set([...DEFAULT_SUBJECTS, ...getCustomSubjects()])];
}

/* ================================================================
   Exports for convenience
   ================================================================ */
export { DEFAULT_SUBJECTS, PAGE_SIZE, STORAGE_KEY, SUBJECTS_KEY };

/* ================================================================
   Pomodoro sessions
   ================================================================ */

const POMODORO_KEY = 'studyflow_pomodoros';

/**
 * Get all completed pomodoro sessions.
 * @returns {Array<{id:number, date:string, duration:number, completedAt:number}>}
 */
export function getPomodoros() {
    try {
        const raw = localStorage.getItem(POMODORO_KEY);
        return raw ? JSON.parse(raw) : [];
    } catch (e) { return []; }
}

/**
 * Append a completed pomodoro session.
 * @param {{date:string, duration:number, subject?:string, note?:string}} session
 */
export function savePomodoro(session) {
    const list = getPomodoros();
    const entry = {
        id: Date.now(),
        date: session.date,
        duration: session.duration || 25,
        subject: session.subject || '',
        note: session.note || '',
        completedAt: Date.now(),
    };
    list.unshift(entry);
    localStorage.setItem(POMODORO_KEY, JSON.stringify(list));
    return entry;
}

/**
 * Count pomodoros for a specific date.
 */
export function countPomodorosByDate(date) {
    return getPomodoros().filter(p => p.date === date).length;
}

/**
 * Get pomodoro stats: today, this week, history max (single day).
 */
export function getPomodoroStats() {
    const list = getPomodoros();
    const today = new Date();
    const todayStr = today.getFullYear() + '-' +
        String(today.getMonth() + 1).padStart(2, '0') + '-' +
        String(today.getDate()).padStart(2, '0');

    // Week start (Monday)
    const day = today.getDay();
    const diff = day === 0 ? -6 : 1 - day;
    const mon = new Date(today);
    mon.setDate(today.getDate() + diff);
    const weekStart = mon.getFullYear() + '-' +
        String(mon.getMonth() + 1).padStart(2, '0') + '-' +
        String(mon.getDate()).padStart(2, '0');

    // Today count
    const todayCount = list.filter(p => p.date === todayStr).length;

    // Week count
    const weekCount = list.filter(p => p.date >= weekStart && p.date <= todayStr).length;

    // History max: group by date, find max
    const dateMap = {};
    for (const p of list) {
        dateMap[p.date] = (dateMap[p.date] || 0) + 1;
    }
    let historyMax = 0;
    for (const v of Object.values(dateMap)) {
        if (v > historyMax) historyMax = v;
    }

    return { todayCount, weekCount, historyMax, totalCount: list.length };
}

/* ================================================================
   Knowledge cards (flashcards)
   ================================================================ */

const CARDS_KEY = 'studyflow_cards';

/**
 * Get all knowledge cards.
 * @returns {Array<{id:number, front:string, back:string, subject:string,
 *                  mastered:boolean, nextReview:string, createdAt:number}>}
 */
export function getCards() {
    try {
        const raw = localStorage.getItem(CARDS_KEY);
        return raw ? JSON.parse(raw) : [];
    } catch (e) { return []; }
}

/**
 * Persist the full cards array.
 * @param {Array} cards
 */
export function saveCards(cards) {
    localStorage.setItem(CARDS_KEY, JSON.stringify(cards));
}

/**
 * Add a new card.
 * @param {{front:string, back:string, subject?:string}} card
 */
export function saveCard(card) {
    const list = getCards();
    const today = new Date();
    const todayStr = today.getFullYear() + '-' +
        String(today.getMonth() + 1).padStart(2, '0') + '-' +
        String(today.getDate()).padStart(2, '0');
    list.unshift({
        id: Date.now(),
        type: card.type || 'text',      // 'text' | 'mindmap'
        front: card.front,
        back: card.back,
        subject: card.subject || '',
        mindMap: card.mindMap || null,   // optional attached mind map
        mastered: false,
        nextReview: todayStr,      // due immediately (today)
        interval: 1,               // Ebbinghaus interval (days)
        reviewCount: 0,            // total times reviewed
        createdAt: Date.now(),
    });
    saveCards(list);
}

/**
 * Get card stats: total, due-today for review, mastered.
 */
export function getCardStats() {
    const list = getCards();
    const today = new Date();
    const todayStr = today.getFullYear() + '-' +
        String(today.getMonth() + 1).padStart(2, '0') + '-' +
        String(today.getDate()).padStart(2, '0');

    const dueToday = list.filter(c => !c.mastered && c.nextReview <= todayStr).length;
    const mastered  = list.filter(c => c.mastered).length;

    return { totalCount: list.length, todayReviewCount: dueToday, masteredCount: mastered };
}

/* ================================================================
   Study tasks (todo / plan)
   ================================================================ */

const TASKS_KEY = 'studyflow_tasks';

/**
 * Get all study tasks.
 * @returns {Array<{id:number, title:string, subject:string, estimatedDuration:number,
 *                  deadline:string, priority:string, status:string,
 *                  actualDuration:number, linkedPomodoros:number[],
 *                  linkedRecords:number[], completedAt:number|null, createdAt:number}>}
 */
export function getTasks() {
    try {
        const raw = localStorage.getItem(TASKS_KEY);
        return raw ? JSON.parse(raw) : [];
    } catch (e) { return []; }
}

/**
 * Persist the full tasks array.
 * @param {Array} tasks
 */
export function saveTasks(tasks) {
    localStorage.setItem(TASKS_KEY, JSON.stringify(tasks));
}

/* ================================================================
   Achievements (badges / motivation)
   ================================================================ */

const ACHIEVEMENTS_KEY = 'studyflow_achievements';

/**
 * Get the raw unlocked-achievement state.
 * @returns {Object<string, number>}  id → unlockedAt timestamp
 */
export function getAchievementState() {
    try {
        const raw = localStorage.getItem(ACHIEVEMENTS_KEY);
        return raw ? JSON.parse(raw) : {};
    } catch (e) { return {}; }
}

/**
 * Persist the unlocked-achievement state.
 * @param {Object<string, number>} state  id → unlockedAt timestamp
 */
export function saveAchievementState(state) {
    localStorage.setItem(ACHIEVEMENTS_KEY, JSON.stringify(state));
}

/* ================================================================
   Weekly study goal
   ================================================================ */

const WEEKLY_GOAL_KEY = 'studyflow_weekly_goal';

/**
 * Get the saved weekly goal.
 * @returns {{targetHours:number, weekStart:string}|null}
 */
export function getWeeklyGoal() {
    try {
        const raw = localStorage.getItem(WEEKLY_GOAL_KEY);
        return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
}

/**
 * Persist the weekly goal.
 * @param {{targetHours:number, weekStart:string}} goal
 */
export function saveWeeklyGoal(goal) {
    localStorage.setItem(WEEKLY_GOAL_KEY, JSON.stringify(goal));
}