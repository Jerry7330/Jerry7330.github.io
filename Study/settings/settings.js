/* ================================================================
   settings.js — StudyFlow Settings module

   Public API:
     Settings.render(container)          — entry page with buttons + about
     Settings.renderTheme(container)     — appearance sub-page
     Settings.renderData(container)      — data management sub-page
     SettingsAppearance.init(container)  — render appearance page
     SettingsAppearance.apply()          — apply saved settings (call on boot)

   Config key: "studyflow_settings"
     { theme: 'dark'|'light',
       showMascot: boolean,
       animations: boolean,
       fontSize: 'small'|'medium'|'large' }

   Depends on: storage.js, utils.js, stars.js (setPaused)
   ================================================================ */

import {
    getRecords, saveRecords,
    getCards, saveCards,
    getPomodoros,
} from '../shared/js/storage.js';
import { showToast } from '../shared/js/utils.js';
import { setPaused } from '../shared/stars/stars.js';

/* ================================================================
   Appearance config — read / write / apply
   ================================================================ */

const SETTINGS_KEY = 'studyflow_settings';

const DEFAULT_SETTINGS = {
    theme: 'dark',
    showMascot: true,
    animations: true,
    fontSize: 'medium',
    background: 'dynamic',
};

/** Human labels for the font-size levels. */
const FONT_SIZE_LABELS = { small: '小', medium: '中', large: '大' };

function getSettings() {
    try {
        const raw = localStorage.getItem(SETTINGS_KEY);
        const saved = raw ? JSON.parse(raw) : {};
        return { ...DEFAULT_SETTINGS, ...saved };
    } catch (e) {
        return { ...DEFAULT_SETTINGS };
    }
}

function saveSettings(settings) {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

/* ================================================================
   BACKGROUND THEMES — 4 pixel-starfield choices
   ================================================================ */

const BG_THEMES = {
    'dynamic': {
        name: '动态星空', icon: '⭐', type: 'canvas', src: null,
        gradient: 'linear-gradient(135deg, #0b0d14, #1e293b)',
    },
    'starry-path': {
        name: '静谧归途', icon: '🌠', type: 'image', src: 'assets/images/theme1.jpg',
        gradient: 'linear-gradient(135deg, #312e81, #6d28d9)',
    },
    'forest-cabin': {
        name: '林间小屋', icon: '🏠', type: 'image', src: 'assets/images/theme2.jpg',
        gradient: 'linear-gradient(135deg, #064e3b, #0d9488)',
    },
    'vortex-nebula': {
        name: '旋涡星云', icon: '🌌', type: 'image', src: 'assets/images/theme3.jpg',
        gradient: 'linear-gradient(135deg, #1e1b4b, #db2777)',
    },
};

/**
 * Switch the full-page background between dynamic starfield and an image.
 * Falls back to the dynamic starfield if an image fails to load.
 * @param {string} bgId — one of the BG_THEMES keys
 * @param {boolean} animations — whether dynamic animation is enabled
 */
function applyBackgroundTheme(bgId, animations) {
    const theme  = BG_THEMES[bgId] || BG_THEMES.dynamic;
    const starfield = document.getElementById('starfield');
    const themeBg   = document.getElementById('theme-bg');
    const overlay   = document.getElementById('theme-overlay');

    function showCanvas() {
        if (starfield) starfield.classList.remove('hidden');
        if (themeBg)   themeBg.classList.remove('active');
        if (overlay)   overlay.classList.remove('active');
        setPaused(!animations);
    }

    function showImage(src) {
        if (starfield) starfield.classList.add('hidden');
        if (themeBg) {
            themeBg.style.backgroundImage = `url('${src}')`;
            themeBg.classList.add('active');
        }
        if (overlay) overlay.classList.add('active');
        setPaused(true);   // image background = no starfield animation
    }

    if (theme.type === 'canvas') {
        showCanvas();
        return;
    }

    // Image theme: preload first, then apply on success; fall back on failure.
    const img = new Image();
    img.onload = () => showImage(theme.src);
    img.onerror = () => {
        console.error('[Theme] 图片加载失败，回退到动态星空:', theme.src);
        showCanvas();
    };
    img.src = theme.src;
}

/** Apply a settings object to the DOM + starfield. */
function applySettings(settings) {
    const root = document.documentElement;
    const body = document.body;
    const theme = settings.theme === 'light' ? 'light' : 'dark';
    const animations = settings.animations !== false;   // default true

    // Theme — set data-theme on <html> AND toggle a body class (robust)
    root.dataset.theme = theme;
    if (body) {
        body.classList.toggle('light-theme', theme === 'light');
        body.classList.toggle('dark-theme', theme === 'dark');
    }

    // Mascot
    root.dataset.mascot = settings.showMascot ? 'true' : 'false';

    // Animations
    root.dataset.animations = animations ? 'true' : 'false';

    // Background theme (dynamic starfield vs image)
    applyBackgroundTheme(settings.background || 'dynamic', animations);

    // Font size
    root.dataset.fontSize = settings.fontSize || 'medium';
}

/* ================================================================
   PUBLIC API
   ================================================================ */

/**
 * Render the settings entry (overview) page.
 */
function render(container) {
    container.innerHTML = `
        <div class="settings-container">

            <div class="pixel-card">
                <button class="btn-back" onclick="switchTab('dashboard')">&larr; 返回仪表盘</button>

                <div class="hero">
                    <div class="hero-icon">⚙️</div>
                    <h1>设置</h1>
                    <div class="pixel-divider"></div>
                    <p>自定义你的学习体验</p>

                    <div class="settings-feature-btns">
                        <button class="settings-feature-btn primary"
                                onclick="switchTab('settings','theme')">
                            <span class="btn-title">🎨 外观设置</span>
                            <span class="btn-sub">主题与显示</span>
                        </button>
                        <button class="settings-feature-btn"
                                onclick="switchTab('settings','data')">
                            <span class="btn-title">💾 数据管理</span>
                            <span class="btn-sub">导入 / 导出 / 清除</span>
                        </button>
                    </div>

                    <div class="settings-about">
                        <div class="settings-about-title">[ 关于 ]</div>
                        <div class="settings-about-list">
                            <div class="about-row">项目名称：<span>StudyFlow</span></div>
                            <div class="about-row">版本：<span>v1.0</span></div>
                            <div class="about-row">开发者：<span>Jerry</span></div>
                            <div class="about-row">AI 工具：<span>VSCode + Claude Code + DeepSeek-v4-pro</span></div>
                        </div>
                    </div>
                </div>

                <div class="settings-bottom-actions">
                    <button class="btn btn-ghost" onclick="switchTab('dashboard')"
                            style="font-size:0.78rem;padding:8px 20px;">
                        &lt; 返回仪表盘
                    </button>
                </div>
            </div>

        </div>
    `;
}

/* ================================================================
   APPEARANCE SUB-PAGE — theme / mascot / animations / font size
   ================================================================ */

function renderTheme(container) {
    const s = getSettings();

    container.innerHTML = `
        <div class="settings-container">
            <div class="pixel-card" style="max-width:none;text-align:left;">
                <button class="btn-back" onclick="switchTab('settings')">&larr; 返回设置</button>
                <h2 class="section-title">[ 外观设置 ]</h2>

                <!-- Theme toggle -->
                <div class="settings-option-row">
                    <div>
                        <div class="settings-option-label">主题模式</div>
                        <div class="settings-option-desc">深色 / 浅色，切换立即生效</div>
                    </div>
                    <div class="settings-toggle-group" id="themeToggle">
                        <button class="settings-toggle-btn${s.theme === 'dark' ? ' active' : ''}" data-val="dark">● 深色</button>
                        <button class="settings-toggle-btn${s.theme === 'light' ? ' active' : ''}" data-val="light">○ 浅色</button>
                    </div>
                </div>

                <!-- Mascot toggle -->
                <div class="settings-option-row">
                    <div>
                        <div class="settings-option-label">像素小人</div>
                        <div class="settings-option-desc">在番茄钟页面显示 / 隐藏像素小人</div>
                    </div>
                    <div class="settings-toggle-group" id="mascotToggle">
                        <button class="settings-toggle-btn${s.showMascot ? ' active' : ''}" data-val="true">显示</button>
                        <button class="settings-toggle-btn${s.showMascot ? '' : ' active'}" data-val="false">隐藏</button>
                    </div>
                </div>

                <!-- Animation toggle -->
                <div class="settings-option-row">
                    <div>
                        <div class="settings-option-label">动画效果</div>
                        <div class="settings-option-desc">简化动画会关闭星空动态，减少 CPU 占用</div>
                    </div>
                    <div class="settings-toggle-group" id="animationToggle">
                        <button class="settings-toggle-btn${s.animations ? ' active' : ''}" data-val="true">开启</button>
                        <button class="settings-toggle-btn${s.animations ? '' : ' active'}" data-val="false">简化</button>
                    </div>
                </div>

                <!-- Font size -->
                <div class="settings-option-row">
                    <div>
                        <div class="settings-option-label">字体大小</div>
                        <div class="settings-option-desc">全局字体缩放</div>
                    </div>
                    <div class="settings-radio-group" id="fontSizeGroup">
                        <button class="settings-radio-btn${s.fontSize === 'small' ? ' active' : ''}" data-val="small">小</button>
                        <button class="settings-radio-btn${s.fontSize === 'medium' ? ' active' : ''}" data-val="medium">中</button>
                        <button class="settings-radio-btn${s.fontSize === 'large' ? ' active' : ''}" data-val="large">大</button>
                    </div>
                </div>

                <!-- Background theme -->
                <div class="settings-option-row" style="flex-direction:column;align-items:stretch;">
                    <div>
                        <div class="settings-option-label">🌌 背景主题</div>
                        <div class="settings-option-desc">选择不同的像素风星空背景</div>
                    </div>
                    <div class="settings-theme-grid" id="bgThemeGrid">
                        ${Object.entries(BG_THEMES).map(([id, t]) => `
                            <div class="settings-theme-card${s.background === id ? ' active' : ''}" data-theme="${id}">
                                <div class="settings-theme-check">✓</div>
                                <div class="settings-theme-thumb" style="background:${t.gradient};">${t.icon}</div>
                                <div class="settings-theme-name">${t.name}</div>
                            </div>
                        `).join('')}
                    </div>
                </div>

                <!-- Live preview -->
                <div class="settings-preview">
                    <div class="settings-preview-title">[ 实时预览 · ${FONT_SIZE_LABELS[s.fontSize] || '中'}字号 ]</div>
                    <div class="settings-preview-card" id="settingsPreviewCard">
                        <span class="preview-icon">📝</span>
                        <div class="preview-text">学习记录 · 25 分钟</div>
                        <div class="preview-sub">专注 · 成长 · 坚持</div>
                    </div>
                </div>
            </div>

            <div class="settings-bottom-actions">
                <button class="btn btn-ghost" onclick="switchTab('dashboard')"
                        style="font-size:0.78rem;padding:8px 20px;">
                    &lt; 返回仪表盘
                </button>
            </div>
        </div>
    `;

    // Helper: bind a toggle group
    function bindToggleGroup(groupId, key, valueType) {
        const group = document.getElementById(groupId);
        if (!group) return;
        group.querySelectorAll('.settings-toggle-btn, .settings-radio-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const raw = btn.dataset.val;
                const val = valueType === 'boolean' ? (raw === 'true') : raw;
                const settings = getSettings();
                settings[key] = val;
                saveSettings(settings);
                applySettings(settings);
                renderTheme(container);   // re-render to update active states + preview
            });
        });
    }

    bindToggleGroup('themeToggle',     'theme',      'string');
    bindToggleGroup('mascotToggle',    'showMascot', 'boolean');
    bindToggleGroup('animationToggle', 'animations', 'boolean');
    bindToggleGroup('fontSizeGroup',   'fontSize',   'string');

    // Background theme cards
    const bgGrid = document.getElementById('bgThemeGrid');
    if (bgGrid) {
        bgGrid.querySelectorAll('.settings-theme-card').forEach(card => {
            card.addEventListener('click', () => {
                const bgId = card.dataset.theme;
                const settings = getSettings();
                settings.background = bgId;
                saveSettings(settings);
                applySettings(settings);
                renderTheme(container);   // re-render to update selection state
            });
        });
    }
}

/* ================================================================
   DATA SUB-PAGE — overview / export CSV / export JSON / import / clear
   ================================================================ */

/** Approximate localStorage usage in KB (UTF-16 → 2 bytes per char). */
function getStorageUsageKB() {
    let total = 0;
    for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        const value = localStorage.getItem(key) || '';
        total += (key.length + value.length) * 2;
    }
    return (total / 1024).toFixed(1);
}

/** Format a date into YYYYMMDD (for filenames). */
function todayStamp() {
    const d = new Date();
    return d.getFullYear() +
        String(d.getMonth() + 1).padStart(2, '0') +
        String(d.getDate()).padStart(2, '0');
}

/** CSV escape: wrap in quotes and double internal quotes. */
function csvCell(value) {
    const s = String(value ?? '');
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function renderData(container) {
    const recordCount = getRecords().length;
    const cardCount   = getCards().length;
    const pomoCount   = getPomodoros().length;
    const usageKB     = getStorageUsageKB();
    const hasData     = recordCount > 0 || cardCount > 0 || pomoCount > 0;

    container.innerHTML = `
        <div class="settings-container">
            <div class="pixel-card" style="max-width:none;text-align:left;">
                <button class="btn-back" onclick="switchTab('settings')">&larr; 返回设置</button>
                <h2 class="section-title">[ 数据管理 ]</h2>

                <!-- Data overview -->
                <div class="settings-data-overview">
                    <div class="settings-data-stat">
                        <div class="data-stat-value">${recordCount}</div>
                        <div class="data-stat-label">学习记录</div>
                    </div>
                    <div class="settings-data-stat">
                        <div class="data-stat-value">${cardCount}</div>
                        <div class="data-stat-label">知识卡片</div>
                    </div>
                    <div class="settings-data-stat">
                        <div class="data-stat-value">${pomoCount}</div>
                        <div class="data-stat-label">番茄钟</div>
                    </div>
                    <div class="settings-data-stat">
                        <div class="data-stat-value">${usageKB} KB</div>
                        <div class="data-stat-label">占用空间</div>
                    </div>
                </div>

                ${hasData ? `
                <div class="settings-data-actions">
                    <button class="settings-data-btn" id="btnExportCSV">📥 导出学习记录 (CSV)</button>
                    <button class="settings-data-btn" id="btnExportJSON">📥 导出完整备份 (JSON)</button>
                    <button class="settings-data-btn" id="btnImportData">📤 导入备份</button>
                    <button class="settings-data-btn danger" id="btnClearData">🗑️ 清除所有数据</button>
                </div>
                <input type="file" id="importFileInput" accept=".json" style="display:none;">
                ` : `
                <div class="settings-empty">
                    <span class="empty-icon">📭</span>
                    <p>暂无数据</p>
                    <p style="font-size:0.72rem;margin-top:4px;">去添加一些学习记录吧！</p>
                    <button class="btn btn-primary" style="margin-top:12px;font-size:0.78rem;padding:8px 18px;"
                            onclick="switchTab('records','form')">✍️ 去添加记录</button>
                </div>
                `}
            </div>
            <div class="settings-bottom-actions">
                <button class="btn btn-ghost" onclick="switchTab('dashboard')"
                        style="font-size:0.78rem;padding:8px 20px;">
                    &lt; 返回仪表盘
                </button>
            </div>
        </div>
    `;

    if (!hasData) return;

    // --- Export CSV ---
    document.getElementById('btnExportCSV').addEventListener('click', () => {
        SettingsData.exportCSV();
    });

    // --- Export JSON ---
    document.getElementById('btnExportJSON').addEventListener('click', () => {
        SettingsData.exportJSON();
    });

    // --- Import ---
    const fileInput = document.getElementById('importFileInput');
    document.getElementById('btnImportData').addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
            SettingsData.importJSON(reader.result, () => renderData(container));
        };
        reader.readAsText(file);
        e.target.value = '';
    });

    // --- Clear (typed confirm modal) ---
    document.getElementById('btnClearData').addEventListener('click', () => {
        SettingsData.clearAll(() => renderData(container));
    });
}

/* ================================================================
   SettingsData API — exportCSV / exportJSON / importJSON / clearAll
   ================================================================ */

/** Trigger a Blob download. */
function _download(content, filename, mime) {
    const blob = new Blob([content], { type: mime });
    const url  = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
}

const SettingsData = {
    /** Export study records as CSV (with UTF-8 BOM for Chinese). */
    exportCSV() {
        const records = getRecords();
        if (records.length === 0) {
            showToast('[ ! ] 暂无学习记录可导出');
            return;
        }
        const header = '日期,科目,时长(分钟),笔记';
        const rows = records.map(r =>
            [r.date, r.subject, r.duration, r.note].map(csvCell).join(',')
        );
        // UTF-8 BOM (﻿) so Excel / WPS opens Chinese without mojibake
        const csv = '﻿' + [header, ...rows].join('\r\n');
        _download(csv, `studyflow_records_${todayStamp()}.csv`, 'text/csv;charset=utf-8');
        showToast('[ OK ] 学习记录已导出');
    },

    /** Export full backup as formatted JSON. */
    exportJSON() {
        const data = {
            records: getRecords(),
            cards: getCards(),
            pomodoros: getPomodoros(),
            settings: localStorage.getItem('studyflow_settings')
                ? JSON.parse(localStorage.getItem('studyflow_settings'))
                : null,
            exportedAt: Date.now(),
        };
        _download(
            JSON.stringify(data, null, 2),
            `studyflow_backup_${todayStamp()}.json`,
            'application/json'
        );
        showToast('[ OK ] 完整备份已导出');
    },

    /**
     * Import backup JSON (with structure validation + confirm modal).
     * @param {string} raw — JSON string content
     * @param {Function} onDone — callback after success
     */
    importJSON(raw, onDone) {
        let data;
        try {
            data = JSON.parse(raw);
        } catch (err) {
            showToast('[ ! ] 文件格式不正确');
            return;
        }

        // Validate structure: must contain at least one recognized array
        const hasRecords  = Array.isArray(data.records);
        const hasCards    = Array.isArray(data.cards);
        const hasPomodoros = Array.isArray(data.pomodoros);
        if (!hasRecords && !hasCards && !hasPomodoros) {
            showToast('[ ! ] 文件格式不正确');
            return;
        }

        // Confirm modal
        _showConfirmModal('导入备份', '导入将覆盖现有数据，是否继续？', (confirmed) => {
            if (!confirmed) return;
            if (hasRecords)  saveRecords(data.records);
            if (hasCards)    saveCards(data.cards);
            if (hasPomodoros) localStorage.setItem('studyflow_pomodoros', JSON.stringify(data.pomodoros));
            if (data.settings) localStorage.setItem('studyflow_settings', JSON.stringify(data.settings));
            showToast('[ OK ] 数据已导入');
            // Full reload so every module re-reads fresh localStorage state
            if (onDone) onDone();
            setTimeout(() => location.reload(), 400);
        });
    },

    /** Clear all data (typed "DELETE" confirm modal). */
    clearAll(onDone) {
        _showClearModal((confirmed) => {
            if (!confirmed) return;
            localStorage.clear();
            showToast('[ OK ] 所有数据已清除');
            if (onDone) onDone();
            setTimeout(() => location.reload(), 400);
        });
    },
};

/* ================================================================
   Pixel confirm / clear modals
   ================================================================ */

function _showConfirmModal(title, desc, onResolve) {
    const overlay = document.createElement('div');
    overlay.className = 'settings-modal-overlay';
    overlay.innerHTML = `
        <div class="settings-modal">
            <div class="settings-modal-title">[ ${title} ]</div>
            <div class="settings-modal-desc">${desc}</div>
            <div class="settings-modal-actions">
                <button class="btn btn-primary" id="confirmYes" style="font-size:0.78rem;padding:8px 18px;">继续</button>
                <button class="btn btn-ghost" id="confirmNo" style="font-size:0.78rem;padding:8px 14px;">取消</button>
            </div>
        </div>
    `;
    document.body.appendChild(overlay);

    document.getElementById('confirmYes').addEventListener('click', () => { overlay.remove(); onResolve(true); });
    document.getElementById('confirmNo').addEventListener('click', () => { overlay.remove(); onResolve(false); });
    overlay.addEventListener('click', (e) => { if (e.target === overlay) { overlay.remove(); onResolve(false); } });
}

function _showClearModal(onResolve) {
    const overlay = document.createElement('div');
    overlay.className = 'settings-modal-overlay';
    overlay.innerHTML = `
        <div class="settings-modal danger-modal">
            <div class="settings-modal-title">[ 清除所有数据 ]</div>
            <div class="settings-modal-desc">
                此操作<strong style="color:var(--danger);">不可恢复</strong>！<br>
                所有学习记录、卡片、番茄钟将被删除。<br>
                请输入 <code style="color:var(--danger);font-weight:700;">DELETE</code> 确认。
            </div>
            <div class="form-group" style="margin-bottom:14px;text-align:left;">
                <input type="text" id="clearConfirmInput" class="pixel-input"
                       placeholder="DELETE" autocomplete="off" style="text-align:center;font-weight:700;">
            </div>
            <div class="settings-modal-actions">
                <button class="btn btn-ghost" id="clearConfirmBtn"
                        style="font-size:0.78rem;padding:8px 18px;color:var(--danger);border-color:var(--danger);" disabled>
                    确认清除
                </button>
                <button class="btn btn-primary" id="clearCancelBtn" style="font-size:0.78rem;padding:8px 18px;">取消</button>
            </div>
        </div>
    `;
    document.body.appendChild(overlay);

    const input = document.getElementById('clearConfirmInput');
    const confirmBtn = document.getElementById('clearConfirmBtn');

    // Enable confirm only when "DELETE" typed (exact, case-sensitive)
    input.addEventListener('input', () => {
        confirmBtn.disabled = input.value !== 'DELETE';
    });

    // Enter key triggers confirm when valid
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && input.value === 'DELETE') {
            confirmBtn.click();
        }
    });

    // Auto-focus so the user can type immediately
    setTimeout(() => input.focus(), 100);

    confirmBtn.addEventListener('click', () => {
        overlay.remove();
        onResolve(true);
    });
    document.getElementById('clearCancelBtn').addEventListener('click', () => { overlay.remove(); onResolve(false); });
    overlay.addEventListener('click', (e) => { if (e.target === overlay) { overlay.remove(); onResolve(false); } });
}

/* ================================================================
   SettingsAppearance API
   ================================================================ */

const SettingsAppearance = {
    /** Render the appearance page. */
    init: renderTheme,

    /** Apply saved settings (call once on app boot). */
    apply() {
        applySettings(getSettings());
    },
};

/* ================================================================
   Module export
   ================================================================ */

export { SettingsAppearance, SettingsData };
export const Settings = {
    render,
    renderTheme,
    renderData,
};