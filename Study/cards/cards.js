/* ================================================================
   cards.js — StudyFlow Knowledge Cards module

   Public API:
     Cards.render(container)         — entry page with stats + buttons
     Cards.renderReview(container)   — review sub-page
     Cards.renderManage(container)   — manage sub-page
     Cards.renderCreate(container)   — manual create sub-page
     Cards.updateEntryStats()        — in-place refresh of quick stats

   Depends on: storage.js (getCards, saveCard, getCardStats)
               utils.js  (escapeHTML, getTodayStr, showToast)
   ================================================================ */

import {
    getCards, saveCards, saveCard, getCardStats, getRecords,
} from '../shared/js/storage.js';
import { escapeHTML, getTodayStr, showToast } from '../shared/js/utils.js';
import { Achievements } from '../achievements/achievements.js';
import { MiniMindMapRenderer } from '../mindmap/mindmap.js';

/* ================================================================
   HELPERS
   ================================================================ */

/** Normalize a subject string into a clean tag array (strip leading '#'). */
function tagList(subject) {
    return (subject || '').split(/[\s,，]+/)
        .map(t => t.replace(/^#+/, ''))
        .filter(Boolean);
}

/** A card is a mind-map card when it carries a type marker or an attached mind map. */
function isMindMapCard(c) {
    return !!(c && (c.type === 'mindmap' || (c.mindMap && c.mindMap.enabled && c.mindMap.root)));
}

/** Flatten a card's mind-map (title + all node texts) into a searchable blob. */
function mindMapText(c) {
    if (!c.mindMap) return '';
    const parts = [c.mindMap.title || ''];
    (function walk(n) {
        if (!n) return;
        parts.push(n.text || '');
        (n.children || []).forEach(walk);
    })(c.mindMap.root);
    return parts.join(' ');
}

/* ================================================================
   PUBLIC API
   ================================================================ */

/**
 * Render the cards entry (overview) page.
 */
function render(container) {
    const stats = getCardStats();

    container.innerHTML = `
        <div class="cards-container">

            <div class="pixel-card">
                <button class="btn-back" onclick="switchTab('dashboard')">&larr; 返回仪表盘</button>

                <div class="hero">
                    <!-- Big icon -->
                    <div class="hero-icon">🃏</div>

                    <!-- Title -->
                    <h1>知识卡片</h1>
                    <div class="pixel-divider"></div>

                    <!-- Subtitle -->
                    <p>用间隔重复法，<br>让知识记得更牢。</p>

                    <!-- Quick stats -->
                    <div class="cards-quick-stats">
                        <div class="cards-stat-badge" id="cards-total-badge">
                            <div class="badge-value">${stats.totalCount}</div>
                            <div class="badge-label">总卡片数</div>
                        </div>
                        <div class="cards-stat-badge" id="cards-due-badge">
                            <div class="badge-value">${stats.todayReviewCount}</div>
                            <div class="badge-label">今日待复习</div>
                        </div>
                        <div class="cards-stat-badge" id="cards-mastered-badge">
                            <div class="badge-value">${stats.masteredCount}</div>
                            <div class="badge-label">已掌握</div>
                        </div>
                    </div>

                    <!-- Feature buttons -->
                    <div class="cards-feature-btns">
                        <button class="cards-feature-btn primary"
                                onclick="switchTab('cards','review')">
                            <span class="btn-title">🔄 开始复习</span>
                            <span class="btn-sub">今日 ${stats.todayReviewCount} 张待复习</span>
                        </button>
                        <button class="cards-feature-btn"
                                onclick="switchTab('cards','manage')">
                            <span class="btn-title">🗂️ 管理卡片</span>
                            <span class="btn-sub">查看所有卡片</span>
                        </button>
                        <button class="cards-feature-btn"
                                onclick="switchTab('cards','mindmap')">
                            <span class="btn-title">🧠 思维导图</span>
                            <span class="btn-sub">可视化知识网络</span>
                        </button>
                    </div>

                    <!-- Quick create -->
                    <div class="cards-quick-create">
                        <div class="cards-quick-create-title">[ 快速创建 ]</div>
                        <div class="cards-quick-links">
                            <button class="cards-quick-link"
                                    onclick="switchTab('cards','fromRecords')">
                                📝 从学习记录生成
                            </button>
                            <button class="cards-quick-link"
                                    onclick="switchTab('cards','create')">
                                ✏️ 手动创建卡片
                            </button>
                        </div>
                    </div>
                </div>

                <div class="cards-bottom-actions">
                    <button class="btn btn-ghost" onclick="switchTab('dashboard')"
                            style="font-size:0.78rem;padding:8px 20px;">
                        &lt; 返回仪表盘
                    </button>
                </div>
            </div>

        </div>
    `;
}

/**
 * Refresh quick-stat badges in-place.
 */
function updateEntryStats() {
    const stats = getCardStats();
    const setBadge = (id, val) => {
        const el = document.getElementById(id);
        if (el) {
            const v = el.querySelector('.badge-value');
            if (v) v.textContent = val;
        }
    };
    setBadge('cards-total-badge',    stats.totalCount);
    setBadge('cards-due-badge',      stats.todayReviewCount);
    setBadge('cards-mastered-badge', stats.masteredCount);
}

/* ================================================================
   REVIEW SUB-PAGE — 3D flip + Ebbinghaus spaced repetition
   ================================================================ */

function renderReview(container) {
    const cards = getCards();
    const today = getTodayStr();
    const dueCards = cards.filter(c => !c.mastered && c.nextReview <= today);

    container.innerHTML = `
        <div class="cards-container">
            <div class="pixel-card" style="max-width:none;text-align:left;">
                <button class="btn-back" onclick="switchTab('cards')">&larr; 返回知识卡片</button>
                <div id="cardsReviewArea"></div>
            </div>
            <div class="cards-bottom-actions">
                <button class="btn btn-ghost" onclick="switchTab('dashboard')"
                        style="font-size:0.78rem;padding:8px 20px;">
                    &lt; 返回仪表盘
                </button>
            </div>
        </div>
    `;

    const area = document.getElementById('cardsReviewArea');

    if (dueCards.length === 0) {
        area.innerHTML = `
            <div class="cards-empty">
                <span class="empty-icon">🎉</span>
                <p>今日没有待复习卡片 🎉</p>
                <p style="font-size:0.72rem;margin-top:4px;">去添加一些卡片吧！</p>
                <button class="btn btn-primary" style="margin-top:12px;font-size:0.78rem;padding:8px 18px;"
                        onclick="switchTab('cards','create')">✏️ 手动创建</button>
            </div>
        `;
        return;
    }

    // Build review state
    let index = 0;
    let flipped = false;
    let rememberedCount = 0;
    let againCount = 0;
    let mini = null;          // active MiniMindMapRenderer (cleaned up per card)

    const EBBINGHAUS_STEPS = [1, 3, 7, 15, 30, 60];

    function renderCard() {
        const card = dueCards[index];

        // Tear down any previous mini mind-map renderer
        if (mini) { mini.destroy(); mini = null; }

        // Guard: no card to review
        if (!card) {
            area.innerHTML = `
                <div class="cards-empty">
                    <span class="empty-icon">🎉</span>
                    <p>没有更多卡片了</p>
                    <button class="btn btn-primary" style="margin-top:12px;font-size:0.78rem;padding:8px 18px;"
                            onclick="switchTab('cards')">返回知识卡片</button>
                </div>
            `;
            return;
        }

        const remain = dueCards.length - index;
        const tags = tagList(card.subject);
        const isMindMap = isMindMapCard(card);
        const mmTitle = isMindMap ? (card.mindMap.title || card.front) : '';

        area.innerHTML = `
            <div class="cards-review-header">
                <span class="cards-review-title">今日复习</span>
                <span class="cards-review-remain">还剩 ${remain} 张</span>
            </div>

            <div class="cards-flip-scene">
                <div class="cards-flip-inner${flipped ? ' flipped' : ''}${isMindMap ? ' mindmap-mode' : ''}" id="cardsFlipInner">
                    <div class="cards-flip-face front">
                        ${isMindMap ? `
                        <div class="card-mindmap-hint">
                            <div class="mindmap-root-icon">🧠</div>
                            <div class="mindmap-root-title">${escapeHTML(mmTitle)}</div>
                            <div class="mindmap-hint-text">（点击翻转查看思维导图）</div>
                        </div>` : `
                        <div class="cards-review-front">${escapeHTML(card.front)}</div>`}
                        <div class="cards-review-tags">
                            ${tags.map(t => `<span class="cards-review-tag">#${escapeHTML(t)}</span>`).join('')}
                        </div>
                        <div class="cards-review-hint">点击翻转查看答案</div>
                    </div>
                    <div class="cards-flip-face back">
                        ${isMindMap ? `
                        <div class="card-mindmap-container">
                            <div class="mindmap-mini-header">
                                <span>🧠 思维导图</span>
                                <button class="btn-expand" id="btnExpandMindMap" type="button">⛶ 全屏查看</button>
                            </div>
                            <div class="mindmap-mini-canvas-wrapper">
                                <canvas id="mindmap-mini-canvas"></canvas>
                            </div>
                            <div class="mindmap-mini-legend">💡 拖拽移动 · 滚轮缩放</div>
                        </div>` : `
                        <div class="cards-review-back">${escapeHTML(card.back)}</div>`}
                        <div class="cards-review-actions">
                            <button class="cards-answer-btn remember" id="btn-remember">✅ 记住了</button>
                            <button class="cards-answer-btn again" id="btn-forget">❌ 需复习</button>
                        </div>
                    </div>
                </div>
            </div>
        `;

        // Bind events via addEventListener (robust, no inline onclick)
        const inner = document.getElementById('cardsFlipInner');
        if (inner) {
            inner.addEventListener('click', (e) => {
                // Ignore clicks on the answer buttons / expand button
                if (e.target.closest('.cards-answer-btn, .btn-expand')) return;
                flip();
            });
        }

        const btnRemember = document.getElementById('btn-remember');
        const btnForget   = document.getElementById('btn-forget');
        if (btnRemember) btnRemember.addEventListener('click', () => handleAnswer(true));
        if (btnForget)   btnForget.addEventListener('click', () => handleAnswer(false));

        // Mind-map card: init mini renderer + expand button
        if (isMindMap) {
            const expandBtn = document.getElementById('btnExpandMindMap');
            if (expandBtn) {
                expandBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    window.__mindMapCardId = card.id;
                    try { sessionStorage.setItem('sf_mmCardId', String(card.id)); } catch (err) {}
                    window.switchTab('cards', 'mindmap-card-edit');
                });
            }
            const canvas = document.getElementById('mindmap-mini-canvas');
            if (canvas) {
                requestAnimationFrame(() => {
                    try {
                        if (mini) { mini.destroy(); mini = null; }
                        if (!canvas.isConnected) return;   // stale rAF after fast answer
                        mini = new MiniMindMapRenderer(canvas, card.mindMap);
                        mini.resize();
                    } catch (err) {
                        console.error('[CardsReview] mini mind-map render failed', err);
                    }
                });
            }
        }
    }

    function flip() {
        if (!flipped) {
            flipped = true;
            const inner = document.getElementById('cardsFlipInner');
            if (inner) inner.classList.add('flipped');
            console.log('[CardsReview] flip() → flipped = true');
        }
    }

    function handleAnswer(remembered) {
        console.log('=== handleAnswer start ===', remembered);

        const card = dueCards[index];

        // 1. Check current card
        console.log('currentCard:', card);
        if (!card) {
            console.error('currentCard is null / undefined');
            area.innerHTML = `
                <div class="cards-empty">
                    <span class="empty-icon">🎉</span>
                    <p>没有更多卡片了</p>
                </div>
            `;
            return;
        }

        // 2. Check card array
        console.log('dueCards length:', dueCards.length);
        console.log('current index:', index);

        const MAX_INTERVAL = 60;

        // 3. Update algorithm
        if (remembered) {
            const cur = EBBINGHAUS_STEPS.indexOf(card.interval);
            const nextIdx = (cur === -1 || cur >= EBBINGHAUS_STEPS.length - 1)
                ? EBBINGHAUS_STEPS.length - 1
                : cur + 1;
            card.interval = Math.min(EBBINGHAUS_STEPS[nextIdx], MAX_INTERVAL);
            rememberedCount++;
            console.log('interval updated to:', card.interval);
        } else {
            card.interval = 1;
            againCount++;
            console.log('interval reset to 1');
        }

        if (!Number.isFinite(card.interval) || card.interval < 1) {
            card.interval = 1;
        } else if (card.interval > MAX_INTERVAL) {
            card.interval = MAX_INTERVAL;
        }

        card.reviewCount = (Number.isFinite(card.reviewCount) ? card.reviewCount : 0) + 1;

        const d = new Date();
        d.setDate(d.getDate() + card.interval);
        card.nextReview = d.getFullYear() + '-' +
            String(d.getMonth() + 1).padStart(2, '0') + '-' +
            String(d.getDate()).padStart(2, '0');
        console.log('nextReview:', card.nextReview, 'reviewCount:', card.reviewCount);

        // 4. Save data
        saveCards(cards);
        console.log('cards saved');
        Achievements.check();

        // 5. Switch to next card
        nextCard();
        console.log('=== handleAnswer end ===');
    }

    function nextCard() {
        flipped = false;
        index++;
        console.log('[CardsReview] nextCard → index:', index);
        if (index < dueCards.length) {
            renderCard();
        } else {
            finishReview();
        }
    }

    function finishReview() {
        if (mini) { mini.destroy(); mini = null; }
        area.innerHTML = `
            <div class="cards-empty">
                <span class="empty-icon">🎉</span>
                <p>今日复习完成！</p>
                <p style="font-size:0.72rem;margin-top:8px;">
                    本次复习 <span style="color:var(--accent);">${dueCards.length}</span> 张 ·
                    掌握 <span style="color:#34d399;">${rememberedCount}</span> 张 ·
                    需加强 <span style="color:var(--danger);">${againCount}</span> 张
                </p>
                <button class="btn btn-primary" style="margin-top:12px;font-size:0.78rem;padding:8px 18px;"
                        onclick="switchTab('cards')">返回知识卡片</button>
            </div>
        `;
        showToast('[ OK ] 今日复习完成！');
        updateEntryStats();
    }

    renderCard();
}

/* ================================================================
   MANAGE SUB-PAGE — filter + search + grid + pagination + edit/delete
   ================================================================ */

const MANAGE_PAGE_SIZE = 12;

function renderManage(container) {
    const cards = getCards();
    const today = getTodayStr();

    container.innerHTML = `
        <div class="cards-container">
            <div class="pixel-card" style="max-width:none;text-align:left;">
                <button class="btn-back" onclick="switchTab('cards')">&larr; 返回知识卡片</button>
                <h2 class="section-title">[ 卡片管理 ]</h2>
                <div class="cards-manage-actions">
                    <button class="btn btn-ghost" onclick="switchTab('cards','create')"
                            style="font-size:0.78rem;padding:8px 16px;">📝 新建卡片</button>
                    <button class="btn btn-ghost" onclick="window.__newMindMapCard('manage')"
                            style="font-size:0.78rem;padding:8px 16px;">🧠 新建思维导图</button>
                </div>
                <div id="cardsManageArea"></div>
            </div>
            <div class="cards-bottom-actions">
                <button class="btn btn-ghost" onclick="switchTab('dashboard')"
                        style="font-size:0.78rem;padding:8px 20px;">
                    &lt; 返回仪表盘
                </button>
            </div>
        </div>
    `;

    const area = document.getElementById('cardsManageArea');

    if (cards.length === 0) {
        area.innerHTML = `
            <div class="cards-empty">
                <span class="empty-icon">🃏</span>
                <p>还没有卡片，去创建一张吧！</p>
                <button class="btn btn-primary" style="margin-top:12px;font-size:0.78rem;padding:8px 18px;"
                        onclick="switchTab('cards','create')">✏️ 创建卡片</button>
                <button class="btn btn-ghost" style="margin-top:12px;font-size:0.78rem;padding:8px 18px;"
                        onclick="window.__newMindMapCard('manage')">🧠 新建思维导图</button>
            </div>
        `;
        return;
    }

    // Manage state
    const state = {
        activeTag: null,     // null = all
        searchQuery: '',
        page: 1,
    };

    // ---- Persistent layout: filter bar stays mounted, only the grid re-renders ----
    // (This keeps the search input focused while typing instead of re-creating it.)
    area.innerHTML = `
        <div class="cards-manage-filter" id="cardsFilterBar"></div>
        <div id="cardsGridArea"></div>
    `;

    function tagSize(count, tagCountMap) {
        // Size bucket based on frequency (relative to the most-used tag)
        const max = Math.max(...Object.values(tagCountMap), 1);
        if (count <= 1) return 'size-1';
        if (count <= Math.max(2, max * 0.34)) return 'size-2';
        if (count <= Math.max(3, max * 0.67)) return 'size-3';
        return 'size-4';
    }

    function renderFilterBar() {
        const cards = getCards();
        const tagCountMap = {};
        for (const c of cards) {
            for (const t of tagList(c.subject)) tagCountMap[t] = (tagCountMap[t] || 0) + 1;
        }
        const allTags = Object.keys(tagCountMap)
            .sort((a, b) => tagCountMap[b] - tagCountMap[a]);

        const bar = document.getElementById('cardsFilterBar');
        if (!bar) return;
        bar.innerHTML = `
            <div class="cards-tag-cloud">
                <button class="cards-tag-chip${state.activeTag === null ? ' active' : ''}"
                        onclick="CardsManage.filter(null)">全部</button>
                ${allTags.map(t => `
                    <button class="cards-tag-chip ${tagSize(tagCountMap[t], tagCountMap)}${state.activeTag === t ? ' active' : ''}"
                            onclick="CardsManage.filter('${escapeHTML(t)}')">
                        #${escapeHTML(t)}<span class="tag-count">${tagCountMap[t]}</span>
                    </button>
                `).join('')}
            </div>
            <div class="cards-manage-search">
                <input type="text" class="pixel-input" id="cardsSearch"
                       placeholder="搜索卡片（正面/背面/标签/导图）...">
            </div>
        `;

        const input = document.getElementById('cardsSearch');
        if (input) {
            input.value = state.searchQuery;
            input.addEventListener('input', debounce((e) => {
                state.searchQuery = e.target.value.trim();
                state.page = 1;
                renderGrid();
            }, 200));
        }
    }

    function renderGrid() {
        const cards = getCards();
        const gridArea = document.getElementById('cardsGridArea');
        if (!gridArea) return;

        if (cards.length === 0) {
            gridArea.innerHTML = `
                <div class="cards-empty">
                    <span class="empty-icon">🃏</span>
                    <p>还没有卡片，去创建一张吧！</p>
                    <button class="btn btn-primary" style="margin-top:12px;font-size:0.78rem;padding:8px 18px;"
                            onclick="switchTab('cards','create')">✏️ 创建卡片</button>
                    <button class="btn btn-ghost" style="margin-top:12px;font-size:0.78rem;padding:8px 18px;"
                            onclick="window.__newMindMapCard('manage')">🧠 新建思维导图</button>
                </div>`;
            return;
        }

        let list = cards;
        if (state.activeTag) {
            list = list.filter(c => tagList(c.subject).includes(state.activeTag));
        }
        if (state.searchQuery) {
            const q = state.searchQuery.toLowerCase();
            list = list.filter(c => {
                const hay = [c.front || '', c.back || '', c.subject || '', mindMapText(c)]
                    .join(' ').toLowerCase();
                return hay.includes(q);
            });
        }

        const totalPages = Math.max(1, Math.ceil(list.length / MANAGE_PAGE_SIZE));
        if (state.page > totalPages) state.page = totalPages;
        const start = (state.page - 1) * MANAGE_PAGE_SIZE;
        const pageCards = list.slice(start, start + MANAGE_PAGE_SIZE);

        gridArea.innerHTML = `
            ${pageCards.length === 0 ? `
            <div class="cards-empty" style="padding:30px 12px;">
                <span class="empty-icon">🔍</span>
                <p>没有匹配的卡片</p>
                <p style="font-size:0.72rem;margin-top:4px;">试试其他关键词或标签</p>
            </div>` : `
            <div class="cards-grid">
                ${pageCards.map(c => {
                    const due = !c.mastered && c.nextReview <= today;
                    const hasMindMap = isMindMapCard(c);
                    const metaText = due
                        ? `待复习 · ${formatIntervalCN(c)}`
                        : `${formatIntervalCN(c)}`;
                    const tags = tagList(c.subject);
                    return `
                        <div class="cards-manage-card${hasMindMap ? ' card-mindmap' : ''}" id="card-${c.id}" onclick="CardsManage._toggle(${c.id})">
                            <div class="cards-manage-card-front">${escapeHTML(c.front)}</div>
                            <div class="cards-manage-card-back">${escapeHTML(hasMindMap ? '[思维导图卡片]' : c.back)}</div>
                            <div class="cards-manage-card-tags">
                                ${hasMindMap ? '<span class="badge-mindmap">🧠 思维导图</span>' : ''}
                                ${tags.map(t => `<span class="cards-manage-card-tag">#${escapeHTML(t)}</span>`).join('')}
                            </div>
                            <div class="cards-manage-card-meta${due ? ' due' : ''}">${metaText}</div>
                            <div class="cards-manage-card-actions">
                                <button class="cards-edit-btn" onclick="event.stopPropagation();CardsManage._edit(${c.id})">编辑</button>
                                <button class="cards-mindmap-btn" onclick="event.stopPropagation();CardsManage._editMindMap(${c.id})">${hasMindMap ? '🧠 导图' : '＋ 加导图'}</button>
                                <button class="cards-del-btn" onclick="event.stopPropagation();CardsManage._confirmDelete(${c.id})">删除</button>
                            </div>
                        </div>
                    `;
                }).join('')}
            </div>`}

            ${totalPages > 1 ? `
            <div class="cards-manage-pagination">
                <button ${state.page === 1 ? 'disabled' : ''} onclick="CardsManage._goPage(${state.page - 1})">&lt;</button>
                ${Array.from({ length: totalPages }, (_, i) => i + 1).map(p => `
                    <button class="${p === state.page ? 'active-page' : ''}" onclick="CardsManage._goPage(${p})">${p}</button>
                `).join('')}
                <button ${state.page === totalPages ? 'disabled' : ''} onclick="CardsManage._goPage(${state.page + 1})">&gt;</button>
            </div>` : ''}
        `;
    }

    function refresh() {
        renderFilterBar();
        renderGrid();
        updateEntryStats();
    }

    // Expose manage API
    window.CardsManage = {
        filter(tag) {
            state.activeTag = tag;
            state.page = 1;
            renderFilterBar();
            renderGrid();
        },
        _goPage(p) {
            state.page = p;
            renderGrid();
        },
        _toggle(id) {
            const el = document.getElementById(`card-${id}`);
            if (el) el.classList.toggle('expanded');
        },
        _edit(id) {
            _openEditModal(id, refresh);
        },
        _confirmDelete(id) {
            _openDeleteModal(id, refresh);
        },
        _editMindMap(id) {
            window.__mindMapCardId = id;
            try { sessionStorage.setItem('sf_mmCardId', String(id)); } catch (err) {}
            window.switchTab('cards', 'mindmap-card-edit');
        },
    };

    renderFilterBar();
    renderGrid();
}

/** Format interval / next-review into friendly Chinese text. */
function formatIntervalCN(card) {
    const interval = card.interval || 1;
    return `下次复习：${interval}天后`;
}

/** Debounce helper. */
function debounce(fn, wait) {
    let t = null;
    return function (...args) {
        clearTimeout(t);
        t = setTimeout(() => fn.apply(this, args), wait);
    };
}

/* ================================================================
   EDIT MODAL
   ================================================================ */

function _openEditModal(id, rerender) {
    const cards = getCards();
    const card = cards.find(c => c.id === id);
    if (!card) return;

    const isMindMap = isMindMapCard(card);

    const overlay = document.createElement('div');
    overlay.className = 'cards-modal-overlay';
    overlay.innerHTML = `
        <div class="cards-modal text-left">
            <div class="cards-modal-title">[ 编辑卡片 ]</div>
            <div class="form-group" style="margin-bottom:12px;">
                <label style="font-family:var(--font-mono);font-size:0.72rem;color:var(--text-secondary);">正面${isMindMap ? '（思维导图根节点）' : ''}</label>
                <input type="text" id="editCardFront" class="pixel-input" value="${escapeHTML(card.front)}">
            </div>
            <div class="form-group" style="margin-bottom:12px;">
                <label style="font-family:var(--font-mono);font-size:0.72rem;color:var(--text-secondary);">背面</label>
                ${isMindMap
                    ? `<div class="cards-modal-mindmap-note">🧠 思维导图卡片 · 请点击「导图」按钮编辑答案</div>`
                    : `<textarea id="editCardBack" class="pixel-textarea" rows="3">${escapeHTML(card.back)}</textarea>`}
            </div>
            <div class="form-group" style="margin-bottom:4px;">
                <label style="font-family:var(--font-mono);font-size:0.72rem;color:var(--text-secondary);">科目/标签</label>
                <input type="text" id="editCardSubject" class="pixel-input" value="${escapeHTML(card.subject || '')}">
            </div>
            <div class="cards-modal-actions">
                <button class="btn btn-primary" id="editCardSave" style="font-size:0.78rem;padding:8px 18px;">保存</button>
                <button class="btn btn-ghost" id="editCardCancel" style="font-size:0.78rem;padding:8px 14px;">取消</button>
            </div>
        </div>
    `;
    document.body.appendChild(overlay);

    document.getElementById('editCardSave').addEventListener('click', () => {
        card.front   = document.getElementById('editCardFront').value.trim();
        card.subject = tagList(document.getElementById('editCardSubject').value).join(' ');
        if (isMindMap) {
            card.back = '[MINDMAP]';
            card.type = 'mindmap';
            if (card.mindMap) {
                card.mindMap.title = card.front;
                if (card.mindMap.root) card.mindMap.root.text = card.front;
            }
        } else {
            card.back = document.getElementById('editCardBack').value.trim();
        }
        if (!card.front || !card.back) {
            showToast('[ ! ] 正面和背面不能为空');
            return;
        }
        saveCards(cards);
        overlay.remove();
        showToast('[ OK ] 卡片已更新');
        rerender();
        updateEntryStats();
    });
    document.getElementById('editCardCancel').addEventListener('click', () => overlay.remove());
    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
}

/* ================================================================
   DELETE CONFIRM MODAL
   ================================================================ */

function _openDeleteModal(id, rerender) {
    const cards = getCards();
    const card = cards.find(c => c.id === id);
    if (!card) return;

    const overlay = document.createElement('div');
    overlay.className = 'cards-modal-overlay';
    overlay.innerHTML = `
        <div class="cards-modal">
            <div class="cards-modal-title">[ 确认删除 ]</div>
            <div class="cards-modal-desc">
                确定要删除这张卡片吗？<br>
                <span style="color:var(--text-primary);">「${escapeHTML(card.front)}」</span><br>
                此操作不可撤销。
            </div>
            <div class="cards-modal-actions">
                <button class="btn btn-ghost" id="delCardConfirm" style="font-size:0.78rem;padding:8px 18px;color:var(--danger);border-color:var(--danger);">删除</button>
                <button class="btn btn-primary" id="delCardCancel" style="font-size:0.78rem;padding:8px 18px;">取消</button>
            </div>
        </div>
    `;
    document.body.appendChild(overlay);

    document.getElementById('delCardConfirm').addEventListener('click', () => {
        const updated = cards.filter(c => c.id !== id);
        saveCards(updated);
        overlay.remove();
        showToast('[ OK ] 卡片已删除');
        rerender();
        updateEntryStats();
    });
    document.getElementById('delCardCancel').addEventListener('click', () => overlay.remove());
    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
}

/* ================================================================
   CREATE SUB-PAGE — manual card creation
   ================================================================ */

function renderCreate(container) {
    container.innerHTML = `
        <div class="cards-container">
            <div class="pixel-card" style="max-width:none;text-align:left;">
                <button class="btn-back" onclick="switchTab('cards')">&larr; 返回知识卡片</button>
                <h2 class="section-title">[ 创建新卡片 ]</h2>

                <form id="cardForm" novalidate>
                    <div class="form-group" style="margin-bottom:14px;">
                        <label for="cardFront">正面（问题/概念）</label>
                        <textarea id="cardFront" class="pixel-textarea" rows="3"
                                  placeholder="例如：什么是闭包？" required></textarea>
                        <span class="error-msg" data-for="cardFront"></span>
                    </div>
                    <div class="form-group" style="margin-bottom:14px;" id="cardBackGroup">
                        <label for="cardBack">背面（答案/解释）</label>
                        <textarea id="cardBack" class="pixel-textarea" rows="5"
                                  placeholder="输入答案或解释..." required></textarea>
                        <span class="error-msg" data-for="cardBack"></span>
                    </div>
                    <div class="form-group" style="margin-bottom:16px;">
                        <label class="cards-mindmap-toggle-label">
                            <input type="checkbox" id="cardUseMindMap" class="cards-mindmap-toggle">
                            <span>🧠 用思维导图展示答案</span>
                        </label>
                        <div class="cards-mindmap-toggle-hint">启用后，正面为根节点主题，背面展示完整思维导图</div>
                    </div>
                    <div class="form-group" style="margin-bottom:16px;">
                        <label for="cardTags">标签 <span style="color:var(--text-muted);">(空格分隔，自动加 #)</span></label>
                        <input type="text" id="cardTags" class="pixel-input"
                               placeholder="例如：JavaScript 前端 面试">
                    </div>
                    <button type="submit" class="btn btn-primary" style="width:auto;">[ 创建卡片 ]</button>
                </form>
            </div>
            <div class="cards-bottom-actions">
                <button class="btn btn-ghost" onclick="switchTab('dashboard')"
                        style="font-size:0.78rem;padding:8px 20px;">
                    &lt; 返回仪表盘
                </button>
            </div>
        </div>
    `;

    const useMMEl = document.getElementById('cardUseMindMap');
    const backGroupEl = document.getElementById('cardBackGroup');
    const backEl = document.getElementById('cardBack');
    useMMEl.addEventListener('change', () => {
        backGroupEl.classList.toggle('is-mindmap-hidden', useMMEl.checked);
        backEl.required = !useMMEl.checked;
    });

    document.getElementById('cardForm').addEventListener('submit', (e) => {
        e.preventDefault();
        const front = document.getElementById('cardFront').value.trim();
        const back  = document.getElementById('cardBack').value.trim();
        const rawTags = document.getElementById('cardTags').value.trim();
        const useMindMap = document.getElementById('cardUseMindMap').checked;

        // Convert space-separated tags → plain words (display sites prepend '#')
        const tags = rawTags
            ? rawTags.split(/[\s,，]+/).filter(Boolean)
                   .map(t => t.replace(/^#+/, ''))
                   .join(' ')
            : '';

        // Clear errors
        document.querySelectorAll('.pixel-input.has-error, .pixel-textarea.has-error')
            .forEach(el => el.classList.remove('has-error'));
        document.querySelectorAll('.error-msg.visible')
            .forEach(el => { el.classList.remove('visible'); el.textContent = ''; });

        let hasError = false;
        if (!front) {
            document.getElementById('cardFront').classList.add('has-error');
            const m = document.querySelector('.error-msg[data-for="cardFront"]');
            if (m) { m.textContent = '! 正面不能为空'; m.classList.add('visible'); }
            hasError = true;
        }
        if (!useMindMap && !back) {
            document.getElementById('cardBack').classList.add('has-error');
            const m = document.querySelector('.error-msg[data-for="cardBack"]');
            if (m) { m.textContent = '! 背面不能为空'; m.classList.add('visible'); }
            hasError = true;
        }
        if (hasError) return;

        if (useMindMap) {
            // Defer card creation — author the mind map first, then save the card
            window.__pendingMindMapCard = { front, back, subject: tags };
            window.__mindMapCardOrigin = 'create';
            try { sessionStorage.setItem('sf_pendingCard', JSON.stringify(window.__pendingMindMapCard)); } catch (err) {}
            try { sessionStorage.setItem('sf_mmOrigin', 'create'); } catch (err) {}
            window.switchTab('cards', 'mindmap-card-create');
            return;
        }

        CardsCreate.manual({ front, back, subject: tags });
    });
}

/* ================================================================
   FROM-RECORDS SUB-PAGE — generate cards from study records
   ================================================================ */

function renderFromRecords(container) {
    // Records with non-empty notes, newest first, capped at 20
    const records = getRecords()
        .filter(r => r.note && r.note.trim())
        .slice(0, 20);

    container.innerHTML = `
        <div class="cards-container">
            <div class="pixel-card" style="max-width:none;text-align:left;">
                <button class="btn-back" onclick="switchTab('cards')">&larr; 返回知识卡片</button>
                <h2 class="section-title">[ 从记录生成卡片 ]</h2>
                <div id="cardsFromRecordsArea"></div>
            </div>
            <div class="cards-bottom-actions">
                <button class="btn btn-ghost" onclick="switchTab('dashboard')"
                        style="font-size:0.78rem;padding:8px 20px;">
                    &lt; 返回仪表盘
                </button>
            </div>
        </div>
    `;

    const area = document.getElementById('cardsFromRecordsArea');

    if (records.length === 0) {
        area.innerHTML = `
            <div class="cards-empty">
                <span class="empty-icon">📝</span>
                <p>没有带笔记的学习记录</p>
                <p style="font-size:0.72rem;margin-top:4px;">先去记录里写点笔记吧！</p>
                <button class="btn btn-primary" style="margin-top:12px;font-size:0.78rem;padding:8px 18px;"
                        onclick="switchTab('records','form')">✍️ 写记录</button>
            </div>
        `;
        return;
    }

    area.innerHTML = records.map(r => {
        const notePreview = r.note.length > 40 ? r.note.slice(0, 40) + '...' : r.note;
        return `
            <div class="cards-from-record-item">
                <div class="cards-from-record-head">
                    <span class="cards-from-record-date">${escapeHTML(r.date)}</span>
                    <span class="cards-from-record-subject">${escapeHTML(r.subject || '无科目')}</span>
                    <button class="btn btn-primary" style="font-size:0.72rem;padding:6px 14px;width:auto;"
                            onclick="CardsCreate.fromRecord(${r.id})">生成卡片</button>
                </div>
                <div class="cards-from-record-note">${escapeHTML(notePreview)}</div>
            </div>
        `;
    }).join('');
}

/* ================================================================
   CardsCreate API — manual / from-record
   ================================================================ */

const CardsCreate = {
    /**
     * Create a card from a study record.
     * Front = first 20 chars of note, Back = full note, tag = subject.
     * @param {number} recordId
     */
    fromRecord(recordId) {
        const records = getRecords();
        const record = records.find(r => r.id === recordId);
        if (!record) return;

        const front = record.note.length > 20
            ? record.note.slice(0, 20) + '...'
            : record.note;
        const back  = record.note;
        const subject = record.subject || '';

        saveCard({ front, back, subject });
        Achievements.check();
        showToast('[ OK ] 卡片已生成！');
        updateEntryStats();
        window.switchTab('cards', 'manage');
    },

    /**
     * Create a card manually.
     * @param {{front:string, back:string, subject?:string}} data
     */
    manual(data) {
        if (!data.front || !data.back) {
            showToast('[ ! ] 正面和背面不能为空');
            return;
        }
        saveCard({ front: data.front, back: data.back, subject: data.subject || '' });
        Achievements.check();
        showToast('[ OK ] 卡片创建成功！');
        updateEntryStats();
        window.switchTab('cards', 'manage');
    },
};

// Expose to window for inline onclick handlers
window.CardsCreate = CardsCreate;

/* ================================================================
   CardsManage API — thin aliases over renderManage
   ================================================================ */

const CardsManage = {
    init: renderManage,
    render: renderManage,
    filter: (tag) => {
        // filter is handled internally by window.CardsManage in renderManage;
        // this alias just re-renders for programmatic use.
        renderManage(document.getElementById('mainContent'));
    },
};

/* ================================================================
   MIND-MAP CARD INTEGRATION hooks
   Called from mindmap.js when a card-attached map is saved.
   ================================================================ */

window.__completeMindMapCard = function (savedMap, topic) {
    let pending = window.__pendingMindMapCard;
    if (!pending) {
        try { pending = JSON.parse(sessionStorage.getItem('sf_pendingCard')); } catch (err) {}
    }
    if (!pending) { window.switchTab('cards', 'manage'); return; }
    const subject = topic !== undefined ? tagList(topic).join(' ') : tagList(pending.subject).join(' ');
    saveCard({
        type: 'mindmap',
        front: savedMap.title || pending.front || '新卡片',
        back: '[MINDMAP]',
        subject,
        mindMap: {
            enabled: true,
            title: savedMap.title || pending.front,
            layoutType: savedMap.layoutType || 'radial',
            root: savedMap.root,
        },
    });
    Achievements.check();
    window.__pendingMindMapCard = null;
    try { sessionStorage.removeItem('sf_pendingCard'); } catch (err) {}
    showToast('[ OK ] 思维导图卡片创建成功！');
    updateEntryStats();
    window.switchTab('cards', 'manage');
};

window.__completeMindMapCardEdit = function (savedMap, topic) {
    let id = window.__mindMapCardId;
    if (id == null) {
        try { id = Number(sessionStorage.getItem('sf_mmCardId')); } catch (err) {}
    }
    const cards = getCards();
    const card = cards.find(c => c.id === id);
    if (card) {
        card.mindMap = {
            enabled: true,
            title: savedMap.title || card.front,
            layoutType: savedMap.layoutType || 'radial',
            root: savedMap.root,
        };
        card.front = card.mindMap.title;
        card.back = '[MINDMAP]';
        card.type = 'mindmap';
        if (topic !== undefined) card.subject = tagList(topic).join(' ');
        saveCards(cards);
        showToast('[ OK ] 思维导图已更新');
    }
    window.__mindMapCardId = null;
    try { sessionStorage.removeItem('sf_mmCardId'); } catch (err) {}
    updateEntryStats();
    window.switchTab('cards', 'manage');
};

// Open a fresh mind-map editor to author a brand-new mind-map card.
// @param {string} [origin='manage'] where "back" should return to ('manage' | 'mindmap' | 'create').
window.__newMindMapCard = function (origin) {
    window.__mindMapCardOrigin = origin || 'manage';
    window.__pendingMindMapCard = { front: '', back: '', subject: '' };
    try { sessionStorage.setItem('sf_pendingCard', JSON.stringify(window.__pendingMindMapCard)); } catch (err) {}
    try { sessionStorage.setItem('sf_mmOrigin', window.__mindMapCardOrigin); } catch (err) {}
    window.switchTab('cards', 'mindmap-card-create');
};

/* ================================================================
   Module export
   ================================================================ */

export { CardsManage, CardsCreate };
export const Cards = {
    render,
    renderReview,
    renderManage,
    renderCreate,
    renderFromRecords,
    updateEntryStats,
};