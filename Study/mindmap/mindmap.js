/* ================================================================
   mindmap.js — StudyFlow Mind Map module

   Public API:
     Mindmap.render(container)         — entry page
     Mindmap.renderFromCards(container)— auto-generate radial map from cards
     Mindmap.renderEditor(container)   — blank editor
     Mindmap.renderSavedMap(container, map) — editor with a loaded map

   Editor features:
     - 4 layout types (radial / bubble / tree / flow)
     - Canvas pan (drag) + zoom (wheel)
     - Node select / dblclick-edit / drag-move / right-click menu
     - Property panel (text, color, font size, delete)
     - PNG export

   Data model (a "map"):
     { id, title, layoutType, root: node }
     node = { id, text, x, y, color, fontSize, children: [] }
   ================================================================ */

import { getCards } from '../shared/js/storage.js';
import { escapeHTML, showToast } from '../shared/js/utils.js';

const MINDMAP_KEY = 'studyflow_mindmaps';

const NODE_COLORS = [
    '#0ea5e9', '#fb923c', '#34d399', '#a78bfa',
    '#f472b6', '#fbbf24', '#22d3ee', '#f87171',
    '#a3e635', '#818cf8',
];

const LAYOUT_TYPES = [
    { id: 'radial',       name: '辐射状图' },
    { id: 'bubble',       name: '气泡图' },
    { id: 'tree',         name: '树状图' },
    { id: 'flow',         name: '流程图' },
    { id: 'circle',       name: '圆圈图' },
    { id: 'doubleBubble', name: '双重气泡图' },
    { id: 'fishbone',     name: '鱼骨图' },
    { id: 'timeline',     name: '时间轴' },
    { id: 'multiFlow',    name: '因果图' },
    { id: 'brace',        name: '括号图' },
    { id: 'bridge',       name: '桥状图' },
    { id: 'orgChart',     name: '组织结构图' },
];

const FONT_SIZES = [
    { id: 'small',  label: '小', px: 12 },
    { id: 'medium', label: '中', px: 14 },
    { id: 'large',  label: '大', px: 18 },
];

/* ================================================================
   USAGE TIPS (per layout type)
   ================================================================ */

const USAGE_TIPS = {
    radial:       { title:'辐射状图', desc:'以中心主题为核心，向四周发散分支。适合知识梳理和主题分析。', example:'中心：JavaScript → 分支：变量、函数、对象、异步…', steps:['双击中心节点输入主题','按 Tab 添加分支','拖拽调整位置'] },
    bubble:       { title:'气泡图', desc:'中心大气泡描述事物，周围小气泡描述属性特征。适合事物描述和头脑风暴。', example:'中心：苹果 → 周围：红色、圆形、甜味、水果…', steps:['输入中心事物','添加属性气泡','用形容词描述'] },
    tree:         { title:'树状图', desc:'层级分类结构，自上而下展开。适合知识体系梳理和任务分解。', example:'顶层：动物 → 中层：哺乳动物/鸟类 → 底层：猫/狗/鹰…', steps:['确定顶层分类','逐层细化子类','保持层级清晰'] },
    flow:         { title:'流程图', desc:'用方框和箭头展示步骤顺序。适合流程梳理和时间规划。', example:'开始 → 输入 → 处理 → 判断 → 输出 → 结束', steps:['确定起点和终点','按顺序添加步骤','用箭头连接'] },
    circle:       { title:'圆圈图', desc:'内圈主题 + 外圈联想。适合头脑风暴和概念定义。', example:'内圈：时间管理 → 外圈：番茄钟、清单、日历…', steps:['内圈写主题','外圈填联想词','发散思维'] },
    doubleBubble: { title:'双重气泡图', desc:'两个中心 + 中间共同点 + 两侧不同点。适合对比分析。', example:'A：猫 / B：狗 → 共同：宠物、哺乳动物 → 不同：叫声、习性', steps:['确定两个主题','中间填共同点','两侧填不同点'] },
    fishbone:     { title:'鱼骨图', desc:'鱼头朝右，鱼骨斜向分支。适合问题分析和根因追溯。', example:'问题：学习效率低 → 骨：人、机、料、法、环', steps:['鱼头写问题','主骨填分类','斜骨填原因'] },
    timeline:     { title:'时间轴', desc:'水平轴线，节点分布在轴两侧。适合历史梳理和进度规划。', example:'2024→2025→2026，事件分布在轴上下', steps:['轴线写年份','上下填事件','按时间排序'] },
    multiFlow:    { title:'因果图', desc:'中心事件，左侧原因，右侧结果。适合因果分析。', example:'中心：迟到 → 左：堵车、起床晚 → 右：扣分、被批评', steps:['中心写事件','左侧填原因','右侧填结果'] },
    brace:        { title:'括号图', desc:'大括号连接，整体到局部拆解。适合结构分解。', example:'整体：电脑 → 部分：主机、显示器、键盘', steps:['左侧写整体','右侧列部分','逐层拆解'] },
    bridge:       { title:'桥状图', desc:'类比关系，横线上下对应。适合类比记忆。', example:'A:植物 : B:动物 → 关系：生物 → C:玫瑰 : D:狮子', steps:['确定类比关系','左右填对应项','寻找共同点'] },
    orgChart:     { title:'组织结构图', desc:'严格上下层级，自动对齐。适合组织结构和家谱。', example:'CEO → 经理1/经理2 → 员工1/员工2/员工3', steps:['顶部写最高层','逐层添加下属','自动对齐'] },
};

/* ================================================================
   EXAMPLE TEMPLATES
   ================================================================ */

function buildExample(type) {
    const root = createNode('', NODE_COLORS[0]);
    switch (type) {
        case 'radial':
            root.text = '前端开发';
            ['HTML', 'CSS', 'JavaScript', '框架'].forEach((t, i) => root.children.push(createNode(t, NODE_COLORS[1])));
            root.children[0].children.push(createNode('语义化', NODE_COLORS[2]));
            root.children[1].children.push(createNode('Flexbox', NODE_COLORS[2]));
            root.children[2].children.push(createNode('ES6+', NODE_COLORS[2]));
            break;
        case 'bubble':
            root.text = '苹果';
            ['红色', '圆形', '甜味', '水果'].forEach(t => root.children.push(createNode(t, NODE_COLORS[1])));
            break;
        case 'tree':
            root.text = '动物';
            const a = createNode('哺乳动物', NODE_COLORS[1]);
            const b = createNode('鸟类', NODE_COLORS[1]);
            a.children.push(createNode('猫', NODE_COLORS[2]), createNode('狗', NODE_COLORS[2]));
            b.children.push(createNode('鹰', NODE_COLORS[2]));
            root.children.push(a, b);
            break;
        case 'flow':
            root.text = '开始';
            ['输入', '处理', '判断', '输出'].forEach(t => root.children.push(createNode(t, NODE_COLORS[1])));
            root.children.push(createNode('结束', NODE_COLORS[2]));
            break;
        case 'circle':
            root.text = '时间管理';
            ['番茄钟', '清单', '日历', '复盘'].forEach(t => root.children.push(createNode(t, NODE_COLORS[1])));
            break;
        case 'doubleBubble':
            root.text = '对比';
            const cat = createNode('猫', NODE_COLORS[1]);
            const dog = createNode('狗', NODE_COLORS[2]);
            cat.children.push(createNode('共同：宠物', NODE_COLORS[3]), createNode('不同：叫声', NODE_COLORS[4]));
            dog.children.push(createNode('共同：哺乳动物', NODE_COLORS[3]), createNode('不同：习性', NODE_COLORS[4]));
            root.children.push(cat, dog);
            break;
        case 'fishbone':
            root.text = '学习效率低';
            ['人', '机', '料', '法'].forEach((t, i) => {
                const c = createNode(t, NODE_COLORS[1]);
                c.children.push(createNode('原因' + (i + 1), NODE_COLORS[2]));
                root.children.push(c);
            });
            break;
        case 'timeline':
            root.text = '学习历程';
            ['2024', '2025', '2026', '2027'].forEach((t, i) => {
                const e = createNode(t, NODE_COLORS[1]);
                e.children.push(createNode('事件' + (i + 1), NODE_COLORS[2]));
                root.children.push(e);
            });
            break;
        case 'multiFlow':
            root.text = '迟到';
            ['堵车', '起床晚'].forEach(t => root.children.push(createNode(t, NODE_COLORS[1])));
            ['扣分', '被批评'].forEach(t => root.children.push(createNode(t, NODE_COLORS[2])));
            break;
        case 'brace':
            root.text = '电脑';
            ['主机', '显示器', '键盘'].forEach(t => root.children.push(createNode(t, NODE_COLORS[1])));
            break;
        case 'bridge':
            root.text = '生物';
            ['植物', '动物', '玫瑰', '狮子'].forEach((t, i) => root.children.push(createNode(t, i < 2 ? NODE_COLORS[1] : NODE_COLORS[2])));
            break;
        case 'orgChart':
            root.text = 'CEO';
            const m1 = createNode('经理1', NODE_COLORS[1]);
            const m2 = createNode('经理2', NODE_COLORS[1]);
            m1.children.push(createNode('员工1', NODE_COLORS[2]), createNode('员工2', NODE_COLORS[2]));
            m2.children.push(createNode('员工3', NODE_COLORS[2]));
            root.children.push(m1, m2);
            break;
        default:
            root.text = '中心主题';
    }
    return { id: Date.now(), title: USAGE_TIPS[type]?.title || '导图', layoutType: type, root };
}

/* ================================================================
   Node helpers
   ================================================================ */

let _uid = 0;
function genId() { return ++_uid; }

function createNode(text, color) {
    return {
        id: genId(),
        text: text || '新节点',
        x: 0, y: 0,
        color: color || NODE_COLORS[0],
        fontSize: 'medium',
        collapsed: false,     // expand/collapse state (children hidden when true)
        children: [],
    };
}

function walkNodes(root, fn) {
    fn(root);
    for (const c of root.children || []) walkNodes(c, fn);
}

/** Collect nodes in DFS order, stopping at collapsed nodes. */
function getVisibleNodes(root) {
    const visible = [];
    function traverse(node) {
        visible.push(node);
        if (node.collapsed) return;   // don't descend into collapsed subtree
        for (const c of node.children || []) traverse(c);
    }
    traverse(root);
    return visible;
}

function findNode(root, id) {
    let found = null;
    walkNodes(root, n => { if (n.id === id) found = n; });
    return found;
}

function removeNode(root, id) {
    if (root.children) {
        root.children = root.children.filter(c => c.id !== id);
        root.children.forEach(c => removeNode(c, id));
    }
}

/** Find the parent of a node (for sibling insertion). */
function findParent(root, id) {
    if (!root.children) return null;
    for (const c of root.children) {
        if (c.id === id) return root;
        const p = findParent(c, id);
        if (p) return p;
    }
    return null;
}

function addChildNode(node) {
    const child = createNode('新节点', node.color || NODE_COLORS[0]);
    child.x = node.x + 140;
    child.y = node.y + 60;
    node.children = node.children || [];
    node.children.push(child);
    E.selectedId = child.id;
    applyLayout(E.map.root, E.map.layoutType);
    renderCanvas();
    renderPropertyPanel();
    return child;
}

function addSiblingNode(node) {
    if (node === E.map.root) { showToast('[ ! ] 根节点无法添加兄弟节点'); return null; }
    const parent = findParent(E.map.root, node.id);
    if (!parent) return null;
    const sibling = createNode('新节点', node.color || NODE_COLORS[0]);
    sibling.x = node.x + 180;
    sibling.y = node.y;
    parent.children = parent.children || [];
    const idx = parent.children.findIndex(c => c.id === node.id);
    parent.children.splice(idx + 1, 0, sibling);
    E.selectedId = sibling.id;
    applyLayout(E.map.root, E.map.layoutType);
    renderCanvas();
    renderPropertyPanel();
    return sibling;
}

function deleteNodeById(id) {
    if (id === E.map.root.id) { showToast('[ ! ] 无法删除根节点'); return; }
    removeNode(E.map.root, id);
    if (E.selectedId === id) E.selectedId = null;
    applyLayout(E.map.root, E.map.layoutType);
    renderCanvas();
    renderPropertyPanel();
}

/** Toggle a node's collapsed state, then re-layout + re-render. */
function toggleCollapse(node) {
    if (!node.children || node.children.length === 0) return;
    node.collapsed = !node.collapsed;
    applyLayout(E.map.root, E.map.layoutType);
    renderCanvas();
    renderPropertyPanel();
}

/* ================================================================
   Layout engines — compute x/y for all nodes
   ================================================================ */

const NODE_W = 150, NODE_H = 40;   // rect node approx size
const H_GAP = 30, V_GAP = 70;

function layoutRadial(root) {
    root.x = 0; root.y = 0;
    const children = root.children || [];
    const n = children.length;
    const radius = n > 0 ? Math.max(180, n * 55) : 180;
    children.forEach((child, i) => {
        const angle = (Math.PI * 2 * i) / n - Math.PI / 2;
        child.x = Math.cos(angle) * radius;
        child.y = Math.sin(angle) * radius;
        // grandchildren fan out further
        const sub = child.children || [];
        sub.forEach((g, j) => {
            const r2 = radius + 140;
            const a2 = angle + (j - (sub.length - 1) / 2) * 0.5;
            g.x = Math.cos(a2) * r2;
            g.y = Math.sin(a2) * r2;
        });
    });
}

function layoutBubble(root) {
    root.x = 0; root.y = 0;
    root._r = 90;   // centre big bubble
    const children = root.children || [];
    const n = children.length;
    const radius = n > 0 ? Math.max(220, n * 70) : 220;
    children.forEach((child, i) => {
        const angle = (Math.PI * 2 * i) / n - Math.PI / 2;
        child.x = Math.cos(angle) * radius;
        child.y = Math.sin(angle) * radius;
        child._r = 46;   // surrounding small bubbles
    });
}

function layoutTree(root) {
    // Strict top-down hierarchy. Node radius encodes subtree weight.
    const weight = (node) => {
        const kids = node.children || [];
        if (kids.length === 0) return 1;
        return kids.reduce((s, k) => s + weight(k), 0);
    };
    root._r = 40 + Math.min(30, weight(root) * 4);

    const LEVEL_Y = { 0: -280, 1: -150, 2: -20 };
    const place = (node, x, y, level) => {
        node.x = x; node.y = y;
        node._level = level;
        const kids = node.children || [];
        const total = kids.reduce((s, k) => s + weight(k), 0) || 1;
        let cursor = x - (total * 160) / 2;
        for (const k of kids) {
            const w = weight(k);
            const childX = cursor + (w * 160) / 2;
            k._r = 28 + Math.min(20, w * 3);
            place(k, childX, LEVEL_Y[Math.min(level + 1, 2)], level + 1);
            cursor += w * 160;
        }
    };
    place(root, 0, LEVEL_Y[0], 0);
}

function layoutFlow(root) {
    // Boxes + arrows, left → right. Diamond for branch decisions.
    const chain = [];
    walkNodes(root, n => chain.push(n));
    const step = NODE_W + H_GAP + 30;
    chain.forEach((n, i) => {
        n.x = i * step - ((chain.length - 1) * step) / 2;
        n.y = 0;
        // A node with >1 child acts as a decision (diamond)
        n._shape = (n.children || []).length > 1 ? 'diamond' : 'rect';
    });
}

function layoutCircle(root) {
    // Inner circle: centre topic; outer ring: associated ideas
    root.x = 0; root.y = 0;
    root._r = 70;
    const children = root.children || [];
    const n = children.length;
    const ringR = n > 0 ? Math.max(200, n * 55) : 200;
    children.forEach((child, i) => {
        const angle = (Math.PI * 2 * i) / n - Math.PI / 2;
        child.x = Math.cos(angle) * ringR;
        child.y = Math.sin(angle) * ringR;
        child._r = 42;
    });
}

function layoutDoubleBubble(root) {
    // Two centres (A & B) + middle overlap (common) + two sides (unique)
    const kids = root.children || [];
    const A = kids[0] || createNode('主题A', NODE_COLORS[2]);
    const B = kids[1] || createNode('主题B', NODE_COLORS[3]);
    if (!kids.includes(A)) root.children.unshift(A);
    if (!kids.includes(B)) root.children.push(B);

    A.x = -240; A.y = 0;  A._r = 64;
    B.x =  240; B.y = 0;  B._r = 64;

    // Common nodes (middle) + unique nodes (sides) come from children of A/B
    const common = (A.children || []).slice(0, 2);
    const uniqueA = (A.children || []).slice(2);
    const uniqueB = (B.children || []);

    common.forEach((c, i) => {
        c.x = (i - 0.5) * 70;
        c.y = -120 - i * 20;
        c._r = 40;
    });
    uniqueA.forEach((c, i) => { c.x = -360; c.y = -80 + i * 110; c._r = 38; });
    uniqueB.forEach((c, i) => { c.x =  360; c.y = -80 + i * 110; c._r = 38; });
}

/* ---------- FISHBONE (Ishikawa) — head right, angled spine ---------- */

function layoutFishbone(root) {
    root.x = -320; root.y = 0;   // fish head on the left (problem statement)
    const categories = root.children || [];
    const n = categories.length;
    // Spine runs left → right; categories sit along the spine
    const spineStart = -240, spineEnd = 320;
    const step = (spineEnd - spineStart) / Math.max(1, n - 1);
    categories.forEach((c, i) => {
        c.x = spineStart + i * step;
        c.y = 0;
        c._branchY = 0;
        // Causes hang above (odd) / below (even) the spine
        const causes = c.children || [];
        causes.forEach((cause, j) => {
            const dir = (j % 2 === 0) ? -1 : 1;
            cause.x = c.x + 40;
            cause.y = c.y + dir * (70 + j * 30);
            cause._dir = dir;
        });
    });
}

/* ---------- TIMELINE — horizontal axis, events alternate sides ---------- */

function layoutTimeline(root) {
    root.x = 0; root.y = 0; root._axis = true;
    const events = root.children || [];
    const n = events.length;
    const step = 170;
    events.forEach((e, i) => {
        e.x = (i - (n - 1) / 2) * step;
        e.y = 0;
        e._timelineTick = true;
        // Sub-events below (or above for odd indices)
        const sub = e.children || [];
        sub.forEach((s, j) => {
            s.x = e.x;
            s.y = (j % 2 === 0 ? 1 : -1) * (90 + Math.floor(j / 2) * 70);
        });
    });
}

/* ---------- MULTI-FLOW (causal) — causes left, results right ---------- */

function layoutMultiFlow(root) {
    root.x = 0; root.y = 0;   // central event
    const kids = root.children || [];
    const causes  = kids.filter((_, i) => i % 2 === 0);   // left side
    const results = kids.filter((_, i) => i % 2 === 1);   // right side
    causes.forEach((c, i) => {
        c.x = -260;
        c.y = (i - (causes.length - 1) / 2) * 110;
        c._side = 'left';
    });
    results.forEach((r, i) => {
        r.x = 260;
        r.y = (i - (results.length - 1) / 2) * 110;
        r._side = 'right';
    });
}

/* ---------- BRACE — whole → parts, left-aligned with brackets ---------- */

function layoutBrace(root) {
    root.x = -260; root.y = 0;
    const parts = root.children || [];
    const n = parts.length;
    const startY = -(n - 1) * 55;
    parts.forEach((p, i) => {
        p.x = -60;
        p.y = startY + i * 110;
        p._braceLevel = 1;
        const subs = p.children || [];
        subs.forEach((s, j) => {
            s.x = 140;
            s.y = p.y - (subs.length - 1) * 22 + j * 44;
            s._braceLevel = 2;
        });
    });
}

/* ---------- BRIDGE — analogy pairs across a relationship ---------- */

function layoutBridge(root) {
    root.x = 0; root.y = 0;   // relationship (centre)
    const kids = root.children || [];
    const pairs = [];
    for (let i = 0; i < kids.length; i += 2) {
        pairs.push([kids[i], kids[i + 1] || null]);
    }
    pairs.forEach(([left, right], i) => {
        const y = -140 + i * 140;
        if (left)  { left.x = -220; left.y = y;  left._bridgeSide = 'left'; }
        if (right) { right.x = 220; right.y = y; right._bridgeSide = 'right'; }
    });
}

/* ---------- ORG CHART — strict top-down hierarchy, auto-aligned ---------- */

function layoutOrgChart(root) {
    root.x = 0; root.y = -300;
    const LEVEL_Y = [0, -160, -20];
    const place = (node, x, level) => {
        node.x = x; node.y = LEVEL_Y[Math.min(level, 2)];
        node._level = level;
        const kids = node.children || [];
        const total = kids.length;
        if (total === 0) return;
        const spread = Math.max(180, total * 180);
        kids.forEach((k, i) => {
            const childX = x - spread / 2 + (spread * (i + 0.5)) / total;
            place(k, childX, level + 1);
        });
    };
    place(root, 0, 0);
}

function applyLayout(root, type) {
    switch (type) {
        case 'radial':       layoutRadial(root); break;
        case 'bubble':       layoutBubble(root); break;
        case 'tree':         layoutTree(root); break;
        case 'flow':         layoutFlow(root); break;
        case 'circle':       layoutCircle(root); break;
        case 'doubleBubble': layoutDoubleBubble(root); break;
        case 'fishbone':     layoutFishbone(root); break;
        case 'timeline':     layoutTimeline(root); break;
        case 'multiFlow':    layoutMultiFlow(root); break;
        case 'brace':        layoutBrace(root); break;
        case 'bridge':       layoutBridge(root); break;
        case 'orgChart':     layoutOrgChart(root); break;
        default:             layoutRadial(root);
    }
    // Push apart any nodes that ended up too close (anti-overlap)
    resolveOverlaps(getVisibleNodes(root));
}

/**
 * Iteratively nudge nodes apart until no two visible nodes overlap.
 * @param {Array} nodes — visible nodes (already positioned)
 */
function resolveOverlaps(nodes) {
    const minDist = 70;   // minimum centre-to-centre distance
    let moved = true;
    let guard = 0;
    while (moved && guard < 200) {
        moved = false;
        guard++;
        for (let i = 0; i < nodes.length; i++) {
            for (let j = i + 1; j < nodes.length; j++) {
                const a = nodes[i], b = nodes[j];
                const dx = b.x - a.x, dy = b.y - a.y;
                const dist = Math.hypot(dx, dy);
                if (dist > 0 && dist < minDist) {
                    const overlap = (minDist - dist) / 2;
                    const ux = dx / dist, uy = dy / dist;
                    a.x -= ux * overlap; a.y -= uy * overlap;
                    b.x += ux * overlap; b.y += uy * overlap;
                    moved = true;
                }
            }
        }
    }
}

/**
 * Point on a node's bounding-box edge at a given angle (for edge anchoring).
 * @param {Object} node
 * @param {number} angle — radians toward the connected node
 */
function getEdgePoint(node, angle) {
    const m = computeNodeMetrics(node);
    const halfW = m.w / 2, halfH = m.h / 2;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const absCos = Math.abs(cos), absSin = Math.abs(sin);
    let dx, dy;
    if (halfW * absSin <= halfH * absCos) {
        dx = halfW * Math.sign(cos);
        dy = dx * Math.tan(angle);
    } else {
        dy = halfH * Math.sign(sin);
        dx = dy / Math.tan(angle);
    }
    return { x: node.x + dx, y: node.y + dy };
}

/** Shape for a node given the current layout type. */
function shapeForLayout(type) {
    switch (type) {
        case 'bubble': case 'circle': case 'doubleBubble':
            return 'circle';
        case 'flow':
            return 'flow';   // rect or diamond (set per-node in layoutFlow)
        case 'fishbone':
            return 'fishbone';
        case 'timeline':
            return 'timeline';
        default:
            return 'rect';
    }
}

/* ================================================================
   EDITOR STATE (singleton)
   ================================================================ */

const E = {
    container: null,
    canvas: null,
    ctx: null,
    map: null,          // { id, title, layoutType, root }
    camera: { x: 0, y: 0, scale: 1 },
    selectedId: null,
    dragging: null,     // { id, dx, dy }
    panning: false,
    panStart: null,
    dpr: 1,
};

/* ================================================================
   RENDER — entry page
   ================================================================ */

function render(container) {
    container.innerHTML = `
        <div class="mindmap-container">
            <div class="pixel-card">
                <button class="btn-back" onclick="switchTab('cards')">&larr; 返回知识卡片</button>
                <div class="hero">
                    <div class="hero-icon">🧠</div>
                    <h1>思维导图</h1>
                    <div class="pixel-divider"></div>
                    <p>可视化你的知识网络，<br>让知识之间的联系一目了然。</p>
                    <div class="mindmap-feature-btns">
                        <button class="mindmap-feature-btn primary"
                                onclick="switchTab('cards','mindmap-cards')">
                            <span class="btn-title">🔄 从卡片生成</span>
                            <span class="btn-sub">按标签自动分类</span>
                        </button>
                        <button class="mindmap-feature-btn"
                                onclick="window.__newMindMapCard('mindmap')">
                            <span class="btn-title">✏️ 新建导图卡片</span>
                            <span class="btn-sub">创建并保存为知识卡片</span>
                        </button>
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

/* ================================================================
   GENERATE FROM CARDS
   ================================================================ */

function generateFromCards(cards) {
    // Root node
    const root = createNode('我的知识库', NODE_COLORS[0]);

    // Collect tags → categories
    const tagMap = {};
    for (const c of cards) {
        const tags = (c.subject || '').split(/[,，\s]+/).map(t => t.replace(/^#+/, '')).filter(Boolean);
        if (tags.length === 0) {
            tags.push('未分类');
        }
        for (const t of tags) {
            if (!tagMap[t]) tagMap[t] = [];
            tagMap[t].push(c);
        }
    }

    // Build: root → tag (level 1) → card front (level 2)
    for (const [tag, tagCards] of Object.entries(tagMap)) {
        const tagNode = createNode(tag, NODE_COLORS[1]);
        for (const card of tagCards) {
            const title = card.front.length > 14 ? card.front.slice(0, 14) + '…' : card.front;
            tagNode.children.push(createNode(title, NODE_COLORS[2]));
        }
        root.children.push(tagNode);
    }

    return {
        id: Date.now(),
        title: '我的知识库',
        layoutType: 'radial',
        root,
    };
}

/* ================================================================
   RENDER EDITOR
   ================================================================ */

function renderFromCards(container) {
    const cards = getCards();
    if (cards.length === 0) {
        container.innerHTML = `
            <div class="mindmap-container">
                <div class="pixel-card">
                    <button class="btn-back" onclick="switchTab('cards','mindmap')">&larr; 返回思维导图</button>
                    <div class="hero">
                        <div class="hero-icon">🧠</div>
                        <h1>从卡片生成</h1>
                        <div class="pixel-divider"></div>
                        <p>还没有知识卡片，<br>先去创建一些卡片吧！</p>
                        <button class="btn btn-primary" style="margin-top:12px;font-size:0.8rem;padding:8px 18px;"
                                onclick="switchTab('cards','create')">✏️ 创建卡片</button>
                    </div>
                </div>
            </div>
        `;
        return;
    }
    renderEditor(container, generateFromCards(cards));
}

function renderEditor(container, map, opts = {}) {
    E.container = container;
    E.map = map || {
        id: Date.now(),
        title: '未命名导图',
        layoutType: 'radial',
        root: createNode('中心主题', NODE_COLORS[0]),
    };
    // Optional save/back overrides (used by the cards integration)
    E.onSave     = opts.onSave || null;
    E.saveLabel  = opts.saveLabel || '💾 保存';
    E.backTarget = opts.backTarget || "switchTab('cards','mindmap')";
    E.topic      = opts.topic || '';         // initial tag text (pre-fills the save modal)
    E.syncRootTitle = !!opts.syncRootTitle;  // keep root node text ↔ title in sync (card mode)
    // Re-layout on open so nodes have positions
    applyLayout(E.map.root, E.map.layoutType);
    E.selectedId = null;
    E.camera = { x: 0, y: 0, scale: 1 };

    container.className = 'main mindmap-editor';
    container.innerHTML = `
        <div class="mindmap-editor-wrap">
            <!-- Toolbar -->
            <div class="mindmap-toolbar">
                <button class="btn-back" onclick="${E.backTarget}">&larr; 返回</button>
                <input type="text" class="mindmap-title-input" id="mindmapTitle"
                       value="${escapeHTML(E.map.title)}" placeholder="导图标题">
                <select class="mindmap-layout-select" id="mindmapLayout">
                    ${LAYOUT_TYPES.map(t =>
                        `<option value="${t.id}"${t.id === E.map.layoutType ? ' selected' : ''}>${t.name}</option>`
                    ).join('')}
                </select>
                <button class="btn btn-primary" id="btnSaveMap">${E.saveLabel}</button>
                <button class="btn btn-ghost" id="btnExportPNG" title="导出 PNG 图片">PNG</button>
                <button class="btn btn-ghost" id="btnExportSVG" title="导出 SVG 矢量图">SVG</button>
                <button class="btn btn-ghost" id="btnExportJSON" title="导出 JSON 数据备份">JSON</button>
                <button class="btn btn-ghost" id="btnExample" title="加载当前类型的示例">📖 示例</button>
            </div>

            <!-- Body -->
            <div class="mindmap-body">
                <div class="mindmap-canvas-wrap" id="mindmapCanvasWrap">
                    <canvas id="mindmapCanvas"></canvas>
                </div>
                <div class="mindmap-property" id="mindmapProperty">
                    <div class="mindmap-property-title">[ 节点属性 ]</div>
                    <div class="mindmap-property-empty" id="mindmapPropEmpty">
                        点击节点查看属性<br>双击编辑 · 右键菜单 · 拖拽移动
                    </div>
                </div>
            </div>

            <!-- Usage tips bar -->
            <div class="mindmap-tips" id="mindmapTips"></div>
        </div>
    `;

    // Setup canvas
    E.canvas = document.getElementById('mindmapCanvas');
    E.ctx = E.canvas.getContext('2d');
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);

    // Toolbar events
    document.getElementById('mindmapTitle').addEventListener('input', (e) => {
        E.map.title = e.target.value.trim() || '未命名导图';
        if (E.syncRootTitle && E.map.root) {
            E.map.root.text = E.map.title;
            renderCanvas();
        }
    });
    document.getElementById('mindmapLayout').addEventListener('change', (e) => {
        E.map.layoutType = e.target.value;
        applyLayout(E.map.root, E.map.layoutType);
        renderCanvas();
        renderUsageTips();
    });
    document.getElementById('btnSaveMap').addEventListener('click', () => saveMap());
    document.getElementById('btnExportPNG').addEventListener('click', () => exportPNG());
    document.getElementById('btnExportSVG').addEventListener('click', () => exportSVG());
    document.getElementById('btnExportJSON').addEventListener('click', () => exportJSON());
    document.getElementById('btnExample').addEventListener('click', () => loadExample());

    // Canvas interactions
    bindCanvasEvents();

    renderCanvas();
    renderPropertyPanel();
    renderUsageTips();
    showFirstTimeGuide();
}

function resizeCanvas() {
    if (!E.canvas) return;
    const wrap = E.canvas.parentElement;
    E.dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = wrap.clientWidth, h = wrap.clientHeight;
    E.canvas.width = w * E.dpr;
    E.canvas.height = h * E.dpr;
    E.canvas.style.width = w + 'px';
    E.canvas.style.height = h + 'px';
    E.ctx.setTransform(1, 0, 0, 1, 0, 0);
    E.ctx.scale(E.dpr, E.dpr);
    renderCanvas();
}

/* ================================================================
   CANVAS RENDERING
   ================================================================ */

function screenToWorld(sx, sy) {
    return {
        x: (sx - E.camera.x) / E.camera.scale,
        y: (sy - E.camera.y) / E.camera.scale,
    };
}

function getNodeSize(node) {
    return computeNodeMetrics(node);
}

/** Wrap text into lines that fit within maxWidth (CJK-aware: char-by-char). */
function wrapText(text, maxWidth, ctx) {
    const chars = Array.from(String(text));
    const lines = [];
    let line = '';
    for (const ch of chars) {
        const test = line + ch;
        if (line && ctx.measureText(test).width > maxWidth) {
            lines.push(line);
            line = ch;
        } else {
            line = test;
        }
    }
    if (line) lines.push(line);
    return lines.length ? lines : [''];
}

/**
 * Measure a node's text and return its display metrics:
 * { w, h, lines } — width/height auto-fit the wrapped text.
 */
function computeNodeMetrics(node) {
    const px = FONT_SIZES.find(f => f.id === node.fontSize)?.px || 14;
    const ctx = E.ctx;
    const font = `${px}px 'Cascadia Code','Consolas',monospace`;

    if (ctx) ctx.font = font;

    const maxTextWidth = 180;                       // wrap beyond this
    const textW = ctx ? ctx.measureText(node.text).width : node.text.length * 8;
    const lines = ctx ? wrapText(node.text, maxTextWidth, ctx) : [node.text];
    const lineW = Math.max(...lines.map(l => ctx ? ctx.measureText(l).width : l.length * 8));

    const paddingX = 16, paddingY = 10;
    const lineHeight = px + 4;
    return {
        w: Math.max(60, lineW + paddingX * 2),
        h: lines.length * lineHeight + paddingY * 2,
        lines,
        px,
        lineHeight,
        paddingX,
        paddingY,
    };
}

/** Radius of a circular node (bubble / circle / doubleBubble). */
function nodeRadius(node) {
    return node._r || 48;
}

function nodeRect(node) {
    const shape = shapeForLayout(E.map ? E.map.layoutType : 'radial');
    if (shape === 'circle' || shape === 'flow' && node._shape === 'diamond') {
        const r = (shape === 'circle') ? nodeRadius(node) : Math.max(getNodeSize(node).w, getNodeSize(node).h) / 2;
        const d = r * 2;
        return { x: node.x - r, y: node.y - r, w: d, h: d, r };
    }
    const { w, h } = getNodeSize(node);
    return { x: node.x - w / 2, y: node.y - h / 2, w, h };
}

function renderCanvas() {
    const { ctx, canvas, map, camera } = E;
    if (!ctx) return;
    const w = canvas.width / E.dpr, h = canvas.height / E.dpr;
    ctx.clearRect(0, 0, w, h);

    // Deep background
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--bg-body').trim() || '#0b0d14';
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(camera.x, camera.y);
    ctx.scale(camera.scale, camera.scale);

    // Draw structural elements (spines, axes, brackets)
    drawStructure(map.root, map.layoutType);

    // Draw edges first (only among visible nodes)
    drawEdges(map.root);

    // Draw nodes (visible only) + collapse buttons
    const visible = getVisibleNodes(map.root);
    for (const n of visible) {
        drawNode(n);
        drawCollapseButton(n);
    }

    ctx.restore();

    // Refresh DOM node controls (＋ / ＋→ / ×) for the selected node
    updateNodeControls();
}

/**
 * Render DOM overlay controls (＋ add-child / ＋→ add-sibling / × delete)
 * anchored to the selected node's screen position.
 */
function updateNodeControls() {
    // Remove any existing controls
    document.querySelectorAll('.node-controls').forEach(el => el.remove());

    if (!E.selectedId || !E.canvas) return;
    const node = findNode(E.map.root, E.selectedId);
    if (!node) return;

    const canvasRect = E.canvas.getBoundingClientRect();
    const metrics = computeNodeMetrics(node);
    const wrap = document.getElementById('mindmapCanvasWrap');

    // World → screen
    const sx = canvasRect.left + (node.x * E.camera.scale + E.camera.x);
    const sy = canvasRect.top + (node.y * E.camera.scale + E.camera.y);

    const controls = document.createElement('div');
    controls.className = 'node-controls';
    controls.style.left = (sx + metrics.w / 2 * E.camera.scale + 6) + 'px';
    controls.style.top = (sy - metrics.h / 2 * E.camera.scale - 26) + 'px';

    controls.innerHTML = `
        <button class="node-btn add-child" title="添加子节点 (Tab)">＋</button>
        <button class="node-btn add-sibling" title="添加兄弟节点 (Enter)">＋→</button>
        <button class="node-btn delete" title="删除节点 (Delete)">×</button>
    `;

    controls.querySelector('.add-child').addEventListener('click', (e) => {
        e.stopPropagation();
        addChildNode(node);
    });
    controls.querySelector('.add-sibling').addEventListener('click', (e) => {
        e.stopPropagation();
        addSiblingNode(node);
    });
    controls.querySelector('.delete').addEventListener('click', (e) => {
        e.stopPropagation();
        deleteNodeById(node.id);
    });

    wrap.appendChild(controls);
}

/** Draw structural elements for layout types that need them. */
function drawStructure(root, layoutType) {
    const { ctx } = E;
    if (!ctx) return;

    ctx.strokeStyle = 'rgba(148,163,184,0.4)';
    ctx.lineWidth = 2;

    if (layoutType === 'fishbone') {
        // Horizontal spine from head (root) rightward
        const spineEnd = 340;
        ctx.beginPath();
        ctx.moveTo(root.x, root.y);
        ctx.lineTo(spineEnd, root.y);
        ctx.stroke();
        // Fish head arrow (right-pointing) — head at the LEFT here (problem first)
        ctx.fillStyle = 'rgba(148,163,184,0.6)';
        ctx.beginPath();
        ctx.moveTo(root.x - 20, root.y);
        ctx.lineTo(root.x, root.y - 10);
        ctx.lineTo(root.x, root.y + 10);
        ctx.closePath();
        ctx.fill();
        return;
    }

    if (layoutType === 'timeline') {
        // Horizontal axis through all events
        const events = root.children || [];
        if (events.length === 0) return;
        const minX = Math.min(...events.map(e => e.x));
        const maxX = Math.max(...events.map(e => e.x));
        ctx.beginPath();
        ctx.moveTo(minX - 80, root.y);
        ctx.lineTo(maxX + 80, root.y);
        ctx.stroke();
        return;
    }

    if (layoutType === 'brace') {
        // Left vertical bracket spine for parts
        const parts = root.children || [];
        if (parts.length === 0) return;
        const minY = Math.min(...parts.map(p => p.y));
        const maxY = Math.max(...parts.map(p => p.y));
        const bracketX = root.x + 40;
        ctx.beginPath();
        ctx.moveTo(bracketX, minY);
        ctx.lineTo(bracketX, maxY);
        ctx.stroke();
        // Horizontal ticks to each part
        for (const p of parts) {
            ctx.beginPath();
            ctx.moveTo(bracketX, p.y);
            ctx.lineTo(p.x, p.y);
            ctx.stroke();
        }
        return;
    }
}

function drawEdges(root) {
    const { ctx } = E;
    if (!ctx) return;
    if (root.collapsed) return;   // don't draw edges into a collapsed subtree
    for (const c of root.children || []) {
        drawEdge(root, c);
        drawEdges(c);
    }
}

function drawEdge(parent, child) {
    const { ctx } = E;
    const layoutType = E.map ? E.map.layoutType : 'radial';

    ctx.strokeStyle = 'rgba(148,163,184,0.5)';
    ctx.lineWidth = 2;

    if (layoutType === 'flow') {
        // Arrow line from parent edge to child edge (pointing right)
        const pr = nodeRect(parent), cr = nodeRect(child);
        const sx = pr.x + pr.w;           // parent right edge
        const tx = cr.x;                  // child left edge
        ctx.beginPath();
        ctx.moveTo(sx, parent.y);
        ctx.lineTo(tx, child.y);
        ctx.stroke();
        // Arrowhead
        const ang = Math.atan2(child.y - parent.y, tx - sx);
        const al = 8;
        ctx.fillStyle = 'rgba(148,163,184,0.7)';
        ctx.beginPath();
        ctx.moveTo(tx, child.y);
        ctx.lineTo(tx - al * Math.cos(ang - 0.45), child.y - al * Math.sin(ang - 0.45));
        ctx.lineTo(tx - al * Math.cos(ang + 0.45), child.y - al * Math.sin(ang + 0.45));
        ctx.closePath();
        ctx.fill();
        return;
    }

    if (layoutType === 'tree' || layoutType === 'orgChart') {
        // Orthogonal line: vertical from parent bottom, then horizontal to child top
        const pr = nodeRect(parent), cr = nodeRect(child);
        const midY = (parent.y + child.y) / 2;
        ctx.beginPath();
        ctx.moveTo(parent.x, pr.y + pr.h);   // parent bottom centre
        ctx.lineTo(parent.x, midY);
        ctx.lineTo(child.x, midY);
        ctx.lineTo(child.x, cr.y);           // child top centre
        ctx.stroke();
        return;
    }

    if (layoutType === 'timeline') {
        // Vertical tick from axis to event node
        ctx.beginPath();
        ctx.moveTo(child.x, parent.y);
        ctx.lineTo(child.x, child.y);
        ctx.stroke();
        return;
    }

    if (layoutType === 'fishbone') {
        // Angled spine from head through category, then branch to cause
        ctx.beginPath();
        ctx.moveTo(parent.x, parent.y);
        ctx.lineTo(child.x, child.y);
        ctx.stroke();
        return;
    }

    if (layoutType === 'bridge') {
        // V-shape: relationship centre up to each analogy pair
        ctx.beginPath();
        ctx.moveTo(parent.x, parent.y);
        ctx.lineTo(child.x, child.y);
        ctx.stroke();
        return;
    }

    if (layoutType === 'brace') {
        // Bracket connector: horizontal from parent to part
        ctx.beginPath();
        ctx.moveTo(parent.x, parent.y);
        ctx.lineTo(child.x, child.y);
        ctx.stroke();
        return;
    }

    if (layoutType === 'multiFlow') {
        // Straight line from cause/result into the central event
        ctx.beginPath();
        ctx.moveTo(parent.x, parent.y);
        ctx.lineTo(child.x, child.y);
        ctx.stroke();
        return;
    }

    // Default (radial / bubble / circle / doubleBubble / bridge / brace / fishbone):
    // Bezier curve anchored to node edges — softer than a straight centre line,
    // and edge-anchoring avoids lines cutting through node bodies.
    const angle = Math.atan2(child.y - parent.y, child.x - parent.x);
    const from = getEdgePoint(parent, angle);
    const to   = getEdgePoint(child, angle + Math.PI);
    const mx = (from.x + to.x) / 2, my = (from.y + to.y) / 2;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    if (Math.abs(parent.x - child.x) > Math.abs(parent.y - child.y)) {
        // Horizontal-dominant curve
        ctx.bezierCurveTo(mx, from.y, mx, to.y, to.x, to.y);
    } else {
        // Vertical-dominant curve
        ctx.bezierCurveTo(from.x, my, to.x, my, to.x, to.y);
    }
    ctx.stroke();
}

function drawNode(node) {
    const { ctx } = E;
    const layoutType = E.map ? E.map.layoutType : 'radial';
    const shape = shapeForLayout(layoutType);
    const metrics = computeNodeMetrics(node);
    const px = metrics.px;
    const selected = node.id === E.selectedId;

    ctx.fillStyle = 'rgba(15,23,42,0.9)';
    ctx.strokeStyle = node.color;
    ctx.lineWidth = selected ? 3 : 2;

    if (selected) {
        ctx.shadowColor = node.color;
        ctx.shadowBlur = 10;
    }

    if (shape === 'circle') {
        // Bubble / circle / double-bubble: circular node (radius adapts to text)
        const rad = Math.max(nodeRadius(node), Math.max(metrics.w, metrics.h) / 2 + 8);
        ctx.beginPath();
        ctx.arc(node.x, node.y, rad, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.shadowBlur = 0;
        // Accent ring
        ctx.strokeStyle = node.color;
        ctx.lineWidth = 1;
        ctx.globalAlpha = 0.35;
        ctx.beginPath();
        ctx.arc(node.x, node.y, rad - 5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
    } else if (shape === 'flow' && node._shape === 'diamond') {
        // Diamond (decision) node
        const d = Math.max(metrics.w, metrics.h) * 1.15;
        const half = d / 2;
        ctx.beginPath();
        ctx.moveTo(node.x, node.y - half);
        ctx.lineTo(node.x + half, node.y);
        ctx.lineTo(node.x, node.y + half);
        ctx.lineTo(node.x - half, node.y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.shadowBlur = 0;
    } else {
        // Rect node — auto-sized to wrapped text
        const r = nodeRect(node);
        ctx.fillRect(r.x, r.y, r.w, r.h);
        ctx.strokeRect(r.x, r.y, r.w, r.h);
        ctx.shadowBlur = 0;
        // Accent bar on the left
        ctx.fillStyle = node.color;
        ctx.fillRect(r.x, r.y, 4, r.h);
    }

    // Text (multi-line, centred)
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--text-primary').trim() || '#e0e4ed';
    ctx.font = `${px}px 'Cascadia Code','Consolas',monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const lines = metrics.lines;
    const totalH = lines.length * metrics.lineHeight;
    lines.forEach((line, i) => {
        const y = node.y - totalH / 2 + metrics.lineHeight * (i + 0.5);
        ctx.fillText(line, node.x, y);
    });
    ctx.textBaseline = 'alphabetic';
}

/**
 * Draw a collapse/expand toggle button for nodes that have children.
 * Stores the button's world-space bounds on the node for hit-testing.
 */
function drawCollapseButton(node) {
    const { ctx } = E;
    const kids = node.children || [];
    if (kids.length === 0) return;

    const metrics = computeNodeMetrics(node);
    const isRoot = node === E.map.root;
    const btnSize = isRoot ? 20 : 16;

    // Position: below the node (root) or to the right (non-root)
    let bx, by;
    if (isRoot) {
        bx = node.x - btnSize / 2;
        by = node.y + metrics.h / 2 + 8;
    } else {
        bx = node.x + metrics.w / 2 + 6;
        by = node.y - btnSize / 2;
    }

    // Background
    ctx.fillStyle = node.collapsed ? '#fbbf24' : 'rgba(14,165,233,0.85)';
    ctx.fillRect(bx, by, btnSize, btnSize);
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 1;
    ctx.strokeRect(bx, by, btnSize, btnSize);

    // Horizontal bar (－)
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(bx + 4, by + btnSize / 2);
    ctx.lineTo(bx + btnSize - 4, by + btnSize / 2);
    ctx.stroke();

    // Vertical bar (＋) only when collapsed
    if (node.collapsed) {
        ctx.beginPath();
        ctx.moveTo(bx + btnSize / 2, by + 4);
        ctx.lineTo(bx + btnSize / 2, by + btnSize - 4);
        ctx.stroke();
    }

    // Store world-space bounds for click detection
    node._collapseBtn = { x: bx, y: by, size: btnSize };
}

/* ================================================================
   INTERACTIONS
   ================================================================ */

function bindCanvasEvents() {
    const wrap = document.getElementById('mindmapCanvasWrap');
    const canvas = E.canvas;
    if (!wrap || !canvas) return;

    let mousedown = null;

    canvas.addEventListener('mousedown', (e) => {
        const pos = getCanvasPos(e);
        const world = screenToWorld(pos.x, pos.y);

        if (e.button === 2) {
            // Right-click: context menu
            e.preventDefault();
            const node = hitTestNode(E.map.root, world.x, world.y);
            showContextMenu(e.clientX, e.clientY, node);
            return;
        }

        // 1) Collapse button hit-test (before node drag)
        const collapseTarget = hitTestCollapseButton(E.map.root, world.x, world.y);
        if (collapseTarget) {
            e.preventDefault();
            toggleCollapse(collapseTarget);
            return;
        }

        // 2) Node hit-test
        const node = hitTestNode(E.map.root, world.x, world.y);
        if (node) {
            // Select + start node drag
            E.selectedId = node.id;
            renderPropertyPanel();
            E.dragging = { id: node.id, dx: node.x - world.x, dy: node.y - world.y };
        } else {
            // Pan the canvas
            E.selectedId = null;
            renderPropertyPanel();
            E.panning = true;
            E.panStart = { x: pos.x, y: pos.y, cx: E.camera.x, cy: E.camera.y };
            canvas.classList.add('panning');
        }
        renderCanvas();
    });

    window.addEventListener('mousemove', (e) => {
        if (E.dragging) {
            const pos = getCanvasPos(e);
            const world = screenToWorld(pos.x, pos.y);
            const node = findNode(E.map.root, E.dragging.id);
            if (node) {
                node.x = world.x + E.dragging.dx;
                node.y = world.y + E.dragging.dy;
            }
            renderCanvas();
        } else if (E.panning && E.panStart) {
            const pos = getCanvasPos(e);
            E.camera.x = E.panStart.cx + (pos.x - E.panStart.x);
            E.camera.y = E.panStart.cy + (pos.y - E.panStart.y);
            renderCanvas();
        }
    });

    window.addEventListener('mouseup', () => {
        if (E.dragging) E.dragging = null;
        if (E.panning) {
            E.panning = false;
            E.panStart = null;
            canvas.classList.remove('panning');
        }
    });

    canvas.addEventListener('dblclick', (e) => {
        const pos = getCanvasPos(e);
        const world = screenToWorld(pos.x, pos.y);
        const node = hitTestNode(E.map.root, world.x, world.y);
        if (node) {
            const newText = prompt('编辑节点文字：', node.text);
            if (newText !== null && newText.trim() !== '') {
                node.text = newText.trim();
                syncTitleFromRoot(node);
                renderCanvas();
                renderPropertyPanel();
            }
        } else {
            // Double-click empty → add node at that position under root
            const child = createNode('新节点', NODE_COLORS[Math.floor(Math.random() * NODE_COLORS.length)]);
            child.x = world.x;
            child.y = world.y;
            E.map.root.children.push(child);
            renderCanvas();
            renderPropertyPanel();
        }
    });

    canvas.addEventListener('wheel', (e) => {
        e.preventDefault();
        const pos = getCanvasPos(e);
        const worldBefore = screenToWorld(pos.x, pos.y);
        const factor = e.deltaY < 0 ? 1.1 : 0.9;
        const newScale = Math.max(0.2, Math.min(3, E.camera.scale * factor));
        E.camera.scale = newScale;
        // Zoom toward cursor
        E.camera.x = pos.x - worldBefore.x * newScale;
        E.camera.y = pos.y - worldBefore.y * newScale;
        renderCanvas();
    }, { passive: false });

    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    // Keyboard shortcuts (only when a node is selected)
    window.addEventListener('keydown', (e) => {
        if (!E.selectedId) return;
        if (!E.canvas || !E.canvas.isConnected) return;   // editor not mounted
        const node = findNode(E.map.root, E.selectedId);
        if (!node) return;
        // Ignore when typing in an input/textarea/select
        const tag = (e.target && e.target.tagName) || '';
        if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;

        if (e.key === 'Tab') {
            e.preventDefault();
            addChildNode(node);
        } else if (e.key === 'Enter') {
            e.preventDefault();
            addSiblingNode(node);
        } else if (e.key === 'Delete' || e.key === 'Backspace') {
            if (node.id !== E.map.root.id) {
                e.preventDefault();
                deleteNodeById(node.id);
            }
        }
    });
}

function getCanvasPos(e) {
    const rect = E.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
}

function hitTestNode(root, wx, wy) {
    const shape = shapeForLayout(E.map ? E.map.layoutType : 'radial');
    let found = null;
    // Only visible nodes are hit-testable (collapsed subtrees are hidden)
    for (const n of getVisibleNodes(root)) {
        if (shape === 'circle') {
            const rad = nodeRadius(n);
            const dist = Math.hypot(wx - n.x, wy - n.y);
            if (dist <= rad) found = n;
        } else {
            const r = nodeRect(n);
            if (wx >= r.x && wx <= r.x + r.w && wy >= r.y && wy <= r.y + r.h) {
                found = n;
            }
        }
    }
    return found;
}

/** Hit-test collapse buttons (return the node owning the clicked button). */
function hitTestCollapseButton(root, wx, wy) {
    for (const n of getVisibleNodes(root)) {
        const btn = n._collapseBtn;
        if (!btn) continue;
        const pad = 3;   // small tolerance around the button
        if (wx >= btn.x - pad && wx <= btn.x + btn.size + pad &&
            wy >= btn.y - pad && wy <= btn.y + btn.size + pad) {
            return n;
        }
    }
    return null;
}

function showContextMenu(x, y, node) {
    closeContextMenu();
    const menu = document.createElement('div');
    menu.className = 'mindmap-context-menu';
    menu.style.left = x + 'px';
    menu.style.top = y + 'px';
    menu.id = 'mindmapContextMenu';

    if (node) {
        menu.innerHTML = `
            <button id="mmAddChild">➕ 添加子节点</button>
            <button id="mmDeleteNode" class="danger">🗑 删除节点</button>
        `;
    } else {
        menu.innerHTML = `
            <button id="mmAddRootChild">➕ 添加分支</button>
            <button id="mmResetView">🔍 重置视图</button>
        `;
    }
    document.body.appendChild(menu);

    if (node) {
        document.getElementById('mmAddChild').addEventListener('click', () => {
            const child = createNode('新节点', node.color);
            child.x = node.x + 140;
            child.y = node.y + 60;
            node.children.push(child);
            closeContextMenu();
            renderCanvas();
        });
        document.getElementById('mmDeleteNode').addEventListener('click', () => {
            if (node === E.map.root) {
                showToast('[ ! ] 无法删除根节点');
            } else {
                removeNode(E.map.root, node.id);
                if (E.selectedId === node.id) E.selectedId = null;
                closeContextMenu();
                renderCanvas();
                renderPropertyPanel();
            }
        });
    } else {
        document.getElementById('mmAddRootChild').addEventListener('click', () => {
            const child = createNode('新分支', NODE_COLORS[Math.floor(Math.random() * NODE_COLORS.length)]);
            child.x = 160;
            child.y = 0;
            E.map.root.children.push(child);
            closeContextMenu();
            renderCanvas();
        });
        document.getElementById('mmResetView').addEventListener('click', () => {
            E.camera = { x: 0, y: 0, scale: 1 };
            closeContextMenu();
            renderCanvas();
        });
    }
}

function closeContextMenu() {
    const m = document.getElementById('mindmapContextMenu');
    if (m) m.remove();
}
window.addEventListener('click', () => closeContextMenu());

/* ================================================================
   PROPERTY PANEL
   ================================================================ */

function renderPropertyPanel() {
    const panel = document.getElementById('mindmapProperty');
    if (!panel) return;
    const node = E.selectedId ? findNode(E.map.root, E.selectedId) : null;

    if (!node) {
        panel.innerHTML = `
            <div class="mindmap-property-title">[ 节点属性 ]</div>
            <div class="mindmap-property-empty">点击节点查看属性<br>双击编辑 · 右键菜单 · 拖拽移动</div>
        `;
        return;
    }

    const px = FONT_SIZES.find(f => f.id === node.fontSize)?.px || 14;

    panel.innerHTML = `
        <div class="mindmap-property-title">[ 节点属性 ]</div>

        <div class="mindmap-prop-group">
            <label>文字内容</label>
            <textarea class="pixel-textarea" id="propText" rows="2">${escapeHTML(node.text)}</textarea>
        </div>

        <div class="mindmap-prop-group">
            <label>背景颜色</label>
            <div class="mindmap-color-swatches" id="propColors">
                ${NODE_COLORS.map(c =>
                    `<div class="mindmap-color-swatch${c === node.color ? ' active' : ''}" data-color="${c}" style="background:${c};"></div>`
                ).join('')}
            </div>
        </div>

        <div class="mindmap-prop-group">
            <label>字体大小</label>
            <div class="mindmap-fontsize-group" id="propFontsize">
                ${FONT_SIZES.map(f =>
                    `<button class="mindmap-fontsize-btn${f.id === node.fontSize ? ' active' : ''}" data-size="${f.id}">${f.label}</button>`
                ).join('')}
            </div>
        </div>

        <div class="mindmap-prop-group">
            <label>字体大小：${px}px</label>
        </div>

        <button class="btn btn-ghost" id="propDelete"
                style="font-size:0.72rem;padding:8px;color:var(--danger);border-color:var(--danger);width:100%;">
            🗑 删除节点
        </button>
    `;

    // Text
    document.getElementById('propText').addEventListener('input', (e) => {
        node.text = e.target.value || ' ';
        syncTitleFromRoot(node);
        renderCanvas();
    });

    // Colors
    document.getElementById('propColors').querySelectorAll('.mindmap-color-swatch').forEach(sw => {
        sw.addEventListener('click', () => {
            node.color = sw.dataset.color;
            renderPropertyPanel();
            renderCanvas();
        });
    });

    // Font size
    document.getElementById('propFontsize').querySelectorAll('.mindmap-fontsize-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            node.fontSize = btn.dataset.size;
            renderPropertyPanel();
            renderCanvas();
        });
    });

    // Delete
    document.getElementById('propDelete').addEventListener('click', () => {
        if (node === E.map.root) {
            showToast('[ ! ] 无法删除根节点');
            return;
        }
        removeNode(E.map.root, node.id);
        E.selectedId = null;
        renderPropertyPanel();
        renderCanvas();
    });
}

/* ================================================================
   TIPS / EXAMPLES / FIRST-TIME GUIDE
   ================================================================ */

/** Render the usage-tips bar for the current layout type. */
function renderUsageTips() {
    const el = document.getElementById('mindmapTips');
    if (!el) return;
    const tip = USAGE_TIPS[E.map.layoutType] || USAGE_TIPS.radial;
    el.innerHTML = `
        <div class="mindmap-tips-title">📖 ${tip.title}</div>
        <div class="mindmap-tips-desc">${tip.desc}</div>
        <div class="mindmap-tips-example">例：${tip.example}</div>
        <div class="mindmap-tips-steps">${tip.steps.map(s => `<span>${s}</span>`).join('')}</div>
    `;
}

/** Load the example template for the current layout type. */
function loadExample() {
    E.map = buildExample(E.map.layoutType);
    applyLayout(E.map.root, E.map.layoutType);
    E.selectedId = null;
    E.camera = { x: 0, y: 0, scale: 1 };
    const titleInput = document.getElementById('mindmapTitle');
    if (titleInput) titleInput.value = E.map.title;
    renderCanvas();
    renderPropertyPanel();
    showToast('[ OK ] 已加载示例，可在此基础上编辑');
}

/** Show a first-time guide modal once. */
function showFirstTimeGuide() {
    let seen = false;
    try { seen = localStorage.getItem('mindmap_guide_seen') === 'true'; } catch (e) {}
    if (seen) return;

    const overlay = document.createElement('div');
    overlay.className = 'mindmap-guide-overlay';
    overlay.innerHTML = `
        <div class="mindmap-guide-modal">
            <div class="mindmap-guide-icon">🧠</div>
            <div class="mindmap-guide-title">欢迎使用思维导图</div>
            <div class="mindmap-guide-body">
                <p><strong>快速上手：</strong></p>
                <ul>
                    <li>双击节点编辑文字</li>
                    <li>选中节点后按 <kbd>Tab</kbd> 添加子节点</li>
                    <li>选中节点后按 <kbd>Enter</kbd> 添加兄弟节点</li>
                    <li>拖拽节点调整位置，滚轮缩放画布</li>
                    <li>选中节点显示 ＋ / ＋→ / × 按钮</li>
                    <li>点击工具栏「📖 示例」查看用法演示</li>
                </ul>
            </div>
            <button class="btn btn-primary" id="mindmapGuideClose">开始使用</button>
        </div>
    `;
    document.body.appendChild(overlay);
    document.getElementById('mindmapGuideClose').addEventListener('click', () => {
        overlay.remove();
        try { localStorage.setItem('mindmap_guide_seen', 'true'); } catch (e) {}
    });
    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
}

/* ================================================================
   SAVE / EXPORT
   ================================================================ */

function saveMap() {
    if (E.onSave) {
        openTagModal(E.topic, (tags) => E.onSave(E.map, tags));
        return;
    }
    try {
        const list = getSavedMaps();
        const idx = list.findIndex(m => m.id === E.map.id);
        if (idx >= 0) list[idx] = E.map;
        else list.push(E.map);
        localStorage.setItem(MINDMAP_KEY, JSON.stringify(list));
        showToast('[ OK ] 导图已保存');
    } catch (e) {
        showToast('[ ! ] 保存失败');
    }
}

function getSavedMaps() {
    try {
        const raw = localStorage.getItem(MINDMAP_KEY);
        return raw ? JSON.parse(raw) : [];
    } catch (e) { return []; }
}

/* ================================================================
   TAG MODAL — shown when saving a card-attached mind map
   ================================================================ */

const QUICK_TAGS = ['JavaScript', '前端', '后端', '算法', '数学', '英语', '专业课', '面试'];

/** Split a free-text tag input into a clean array (strip leading '#'). */
function normalizeTags(input) {
    return (input || '')
        .split(/[\s,，]+/)
        .map(t => t.replace(/^#+/, '').trim())
        .filter(Boolean);
}

/** Pop a tag-input modal; calls onConfirm(plainTagString) on save. */
function openTagModal(initialTags, onConfirm) {
    const current = normalizeTags(initialTags);

    const overlay = document.createElement('div');
    overlay.className = 'mindmap-tag-overlay';
    overlay.innerHTML = `
        <div class="mindmap-tag-modal pixel-card">
            <div class="mindmap-tag-modal-title">🏷️ 添加话题标签</div>
            <p class="mindmap-tag-modal-hint">为这张思维导图卡片添加标签，方便分类和复习</p>
            <div class="mindmap-tag-input-area">
                <input type="text" id="mindmapTagInput" class="pixel-input"
                       placeholder="输入标签，空格分隔（如：JavaScript 前端 闭包）"
                       value="${escapeHTML(current.join(' '))}">
                <div class="mindmap-tag-preview" id="mindmapTagPreview"></div>
            </div>
            <div class="mindmap-quick-tags">
                <span class="mindmap-quick-tags-label">快速选择：</span>
                ${QUICK_TAGS.map(t =>
                    `<button type="button" class="mindmap-quick-tag" data-tag="${escapeHTML(t)}">#${escapeHTML(t)}</button>`
                ).join('')}
            </div>
            <div class="mindmap-tag-modal-actions">
                <button type="button" class="btn btn-ghost" id="mindmapTagCancel">取消</button>
                <button type="button" class="btn btn-primary" id="mindmapTagConfirm">💾 保存</button>
            </div>
        </div>
    `;
    document.body.appendChild(overlay);

    const input = document.getElementById('mindmapTagInput');
    const preview = document.getElementById('mindmapTagPreview');

    function refreshPreview() {
        const tags = normalizeTags(input.value);
        preview.innerHTML = tags.map(t => `<span class="mindmap-tag-chip">#${escapeHTML(t)}</span>`).join('');
    }
    refreshPreview();

    input.addEventListener('input', refreshPreview);

    overlay.querySelectorAll('.mindmap-quick-tag').forEach(btn => {
        btn.addEventListener('click', () => {
            const tags = normalizeTags(input.value);
            const tag = btn.dataset.tag;
            if (!tags.includes(tag)) tags.push(tag);
            input.value = tags.join(' ');
            refreshPreview();
        });
    });

    function close() { overlay.remove(); }

    document.getElementById('mindmapTagConfirm').addEventListener('click', () => {
        const tags = normalizeTags(input.value).join(' ');
        close();
        onConfirm(tags);
    });
    document.getElementById('mindmapTagCancel').addEventListener('click', close);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
}

/** Keep the title input in sync when the root node text is edited (card mode). */
function syncTitleFromRoot(node) {
    if (!E.syncRootTitle || !E.map || node !== E.map.root) return;
    E.map.title = node.text || '未命名导图';
    const titleInput = document.getElementById('mindmapTitle');
    if (titleInput) titleInput.value = E.map.title;
}

function exportPNG() {
    const canvas = E.canvas;
    if (!canvas) return;
    const link = document.createElement('a');
    link.download = 'mindmap_' + Date.now() + '.png';
    link.href = canvas.toDataURL('image/png');
    link.click();
    showToast('[ OK ] 导图已导出 PNG');
}

/** Escape text for XML/SVG output. */
function svgEscape(s) {
    return String(s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}

/** Build an SVG string from the current map (rect nodes + straight lines). */
function buildSVG(map) {
    const nodes = [];
    walkNodes(map.root, n => nodes.push(n));

    // Compute bounds
    const xs = nodes.map(n => n.x), ys = nodes.map(n => n.y);
    const minX = Math.min(...xs) - 120, minY = Math.min(...ys) - 120;
    const maxX = Math.max(...xs) + 120, maxY = Math.max(...ys) + 120;
    const w = maxX - minX, h = maxY - minY;

    const px = 14;
    const nodeW = 150, nodeH = 40;

    let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${minX} ${minY} ${w} ${h}">\n`;
    svg += `  <rect x="${minX}" y="${minY}" width="${w}" height="${h}" fill="#0b0d14"/>\n`;

    // Edges (straight lines parent→child)
    const drawEdgesSVG = (root) => {
        for (const c of root.children || []) {
            svg += `  <line x1="${root.x}" y1="${root.y}" x2="${c.x}" y2="${c.y}" stroke="#94a3b8" stroke-opacity="0.5" stroke-width="2"/>\n`;
            drawEdgesSVG(c);
        }
    };
    drawEdgesSVG(map.root);

    // Nodes
    for (const n of nodes) {
        const cx = n.x - nodeW / 2, cy = n.y - nodeH / 2;
        svg += `  <rect x="${cx}" y="${cy}" width="${nodeW}" height="${nodeH}" fill="#0f172a" stroke="${n.color}" stroke-width="2"/>\n`;
        svg += `  <text x="${n.x}" y="${n.y + 5}" text-anchor="middle" font-family="'Cascadia Code',monospace" font-size="${px}" fill="#e0e4ed">${svgEscape(n.text)}</text>\n`;
    }

    svg += `</svg>`;
    return svg;
}

function exportSVG() {
    if (!E.map) return;
    const svg = buildSVG(E.map);
    const blob = new Blob([svg], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = 'mindmap_' + Date.now() + '.svg';
    link.href = url;
    link.click();
    URL.revokeObjectURL(url);
    showToast('[ OK ] 导图已导出 SVG');
}

function exportJSON() {
    if (!E.map) return;
    const json = JSON.stringify(E.map, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = 'mindmap_' + Date.now() + '.json';
    link.href = url;
    link.click();
    URL.revokeObjectURL(url);
    showToast('[ OK ] 导图已导出 JSON');
}

/* ================================================================
   CARD-INTEGRATED EDITOR (create / edit a mind map attached to a card)
   ================================================================ */

/** Open the editor to author a NEW mind map for a card being created.
 *  Reads window.__pendingMindMapCard (set by cards.js). */
function renderCardCreate(container) {
    let pending = window.__pendingMindMapCard;
    if (!pending) {
        try { pending = JSON.parse(sessionStorage.getItem('sf_pendingCard')); } catch (err) {}
    }
    pending = pending || {};
    const title = pending.front || '新卡片';
    const map = {
        id: Date.now(),
        title,
        layoutType: 'radial',
        root: createNode(title, NODE_COLORS[0]),
    };
    // Where should "back" return to? (mindmap entry / manage page / create form)
    let origin = window.__mindMapCardOrigin;
    if (!origin) { try { origin = sessionStorage.getItem('sf_mmOrigin'); } catch (err) {} }
    origin = origin || 'create';
    const backTarget = origin === 'mindmap' ? "switchTab('cards','mindmap')"
                     : origin === 'manage' ? "switchTab('cards','manage')"
                     : "switchTab('cards','create')";
    renderEditor(container, map, {
        saveLabel: '✅ 完成创建',
        backTarget,
        syncRootTitle: true,
        topic: pending.subject || '',
        onSave: (savedMap, topic) => {
            if (window.__completeMindMapCard) window.__completeMindMapCard(savedMap, topic);
        },
    });
}

/** Open the editor to view / edit the mind map of an existing card.
 *  Reads window.__mindMapCardId (set by cards.js). */
function renderCardEdit(container) {
    const cards = getCards();
    let id = window.__mindMapCardId;
    if (id == null) {
        try { id = Number(sessionStorage.getItem('sf_mmCardId')); } catch (err) {}
    }
    const card = cards.find(c => c.id === id);

    let map;
    if (card && card.mindMap && card.mindMap.root) {
        map = {
            id: card.id,
            title: card.mindMap.title || card.front,
            layoutType: card.mindMap.layoutType || 'radial',
            root: card.mindMap.root,
        };
    } else {
        const title = card ? card.front : '新卡片';
        map = {
            id: card ? card.id : Date.now(),
            title,
            layoutType: 'radial',
            root: createNode(title, NODE_COLORS[0]),
        };
    }

    renderEditor(container, map, {
        saveLabel: '💾 保存到卡片',
        backTarget: "switchTab('cards','manage')",
        syncRootTitle: true,
        topic: (card && card.subject) || '',
        onSave: (savedMap, topic) => {
            if (window.__completeMindMapCardEdit) window.__completeMindMapCardEdit(savedMap, topic);
        },
    });
}

/* ================================================================
   MINI MIND-MAP RENDERER (read-only, self-contained)
   Embeds a small pan/zoom-able mind map — e.g. on a flashcard back.
   ================================================================ */

class MiniMindMapRenderer {
    constructor(canvas, data) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        this.data = data || {};

        this.dpr = Math.min(window.devicePixelRatio || 1, 2);
        this.scale = 1;
        this.offsetX = 0;
        this.offsetY = 0;

        this._nodes = [];
        this._depthMap = new Map();
        this._dragging = false;
        this._pinch = null;
        this._last = { x: 0, y: 0 };

        this._onDown       = this._onDown.bind(this);
        this._onMove       = this._onMove.bind(this);
        this._onUp         = this._onUp.bind(this);
        this._onWheel      = this._onWheel.bind(this);
        this._onTouchStart = this._onTouchStart.bind(this);
        this._onTouchMove  = this._onTouchMove.bind(this);
        this._onTouchEnd   = this._onTouchEnd.bind(this);

        this._layout();
        this._bind();
    }

    /* ----- layout: assign radial positions + fit to canvas ----- */
    _collect(node, depth) {
        this._nodes.push(node);
        this._depthMap.set(node, depth);
        for (const c of node.children || []) this._collect(c, depth + 1);
    }

    _layout() {
        const root = this.data.root;
        this._nodes = [];
        this._depthMap = new Map();
        if (!root) return;
        this._collect(root, 0);

        root.x = 0; root.y = 0;
        const children = root.children || [];
        const n = children.length;
        const R = n > 0 ? Math.max(150, n * 52) : 150;
        children.forEach((c, i) => {
            const angle = (Math.PI * 2 * i) / n - Math.PI / 2;
            c.x = Math.cos(angle) * R;
            c.y = Math.sin(angle) * R;
            const subs = c.children || [];
            subs.forEach((g, j) => {
                const a2 = angle + (j - (subs.length - 1) / 2) * 0.55;
                g.x = Math.cos(a2) * (R + 120);
                g.y = Math.sin(a2) * (R + 120);
            });
        });
    }

    _nodeSize(node) {
        const level = this._depthMap.get(node) || 0;
        const px = level === 0 ? 13 : 11;
        const font = `${px}px 'Cascadia Code','Consolas',monospace`;
        this.ctx.font = font;
        const maxW = level === 0 ? 150 : 118;
        const chars = Array.from(String(node.text || ''));
        const lines = [];
        let line = '';
        for (const ch of chars) {
            if (line && this.ctx.measureText(line + ch).width > maxW) {
                lines.push(line);
                line = ch;
            } else {
                line += ch;
            }
        }
        if (line || lines.length === 0) lines.push(line);
        const lineW = Math.max(...lines.map(l => this.ctx.measureText(l).width), 12);
        const padX = level === 0 ? 12 : 8;
        const padY = level === 0 ? 8 : 6;
        const lineH = px + 3;
        return { w: lineW + padX * 2, h: lines.length * lineH + padY * 2, lines, px, lineH };
    }

    _fit() {
        const pad = 48;
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (const n of this._nodes) {
            const s = this._nodeSize(n);
            minX = Math.min(minX, n.x - s.w / 2);
            maxX = Math.max(maxX, n.x + s.w / 2);
            minY = Math.min(minY, n.y - s.h / 2);
            maxY = Math.max(maxY, n.y + s.h / 2);
        }
        const wrap = this.canvas.parentElement;
        const availW = wrap ? wrap.clientWidth : (this.canvas.clientWidth || 380);
        const availH = wrap ? wrap.clientHeight : (this.canvas.clientHeight || 240);
        if (!this._nodes.length || !availW || !availH) {
            this.scale = 1; this.offsetX = 0; this.offsetY = 0; return;
        }
        const contentW = maxX - minX, contentH = maxY - minY;
        const sx = availW / (contentW + pad * 2);
        const sy = availH / (contentH + pad * 2);
        this.scale = Math.max(0.3, Math.min(sx, sy, 1.5));
        this.offsetX = availW / 2 - (minX + contentW / 2) * this.scale;
        this.offsetY = availH / 2 - (minY + contentH / 2) * this.scale;
    }

    resize() {
        const wrap = this.canvas.parentElement;
        const w = wrap ? wrap.clientWidth : this.canvas.clientWidth;
        const h = wrap ? wrap.clientHeight : this.canvas.clientHeight;
        if (!w || !h) return;
        this.canvas.width = Math.round(w * this.dpr);
        this.canvas.height = Math.round(h * this.dpr);
        this.canvas.style.width = w + 'px';
        this.canvas.style.height = h + 'px';
        this._fit();
        this.render();
    }

    render() {
        const ctx = this.ctx;
        const w = this.canvas.width / this.dpr;
        const h = this.canvas.height / this.dpr;
        if (!w || !h) return;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.scale(this.dpr, this.dpr);
        ctx.clearRect(0, 0, w, h);

        ctx.fillStyle = 'rgba(15,23,42,0.5)';
        ctx.fillRect(0, 0, w, h);

        ctx.save();
        ctx.translate(this.offsetX, this.offsetY);
        ctx.scale(this.scale, this.scale);

        this._drawEdges();
        for (const n of this._nodes) this._drawNode(n);

        ctx.restore();
    }

    _drawEdges() {
        const ctx = this.ctx;
        const root = this.data.root;
        if (!root) return;
        ctx.strokeStyle = 'rgba(148,163,184,0.45)';
        ctx.lineWidth = 1.5;
        const walk = (node) => {
            for (const c of node.children || []) {
                const mx = (node.x + c.x) / 2, my = (node.y + c.y) / 2;
                ctx.beginPath();
                ctx.moveTo(node.x, node.y);
                if (Math.abs(node.x - c.x) > Math.abs(node.y - c.y)) {
                    ctx.bezierCurveTo(mx, node.y, mx, c.y, c.x, c.y);
                } else {
                    ctx.bezierCurveTo(node.x, my, c.x, my, c.x, c.y);
                }
                ctx.stroke();
                walk(c);
            }
        };
        walk(root);
    }

    _drawNode(node) {
        const ctx = this.ctx;
        const s = this._nodeSize(node);
        const x = node.x - s.w / 2, y = node.y - s.h / 2;
        const isRoot = node === this.data.root;
        const color = node.color || '#0ea5e9';

        ctx.fillStyle = isRoot ? 'rgba(14,165,233,0.22)' : 'rgba(30,41,59,0.92)';
        ctx.fillRect(x, y, s.w, s.h);
        ctx.strokeStyle = isRoot ? '#0ea5e9' : 'rgba(148,163,184,0.5)';
        ctx.lineWidth = isRoot ? 2 : 1;
        ctx.strokeRect(x, y, s.w, s.h);
        if (!isRoot) {
            ctx.fillStyle = color;
            ctx.fillRect(x, y, 3, s.h);
        }

        ctx.fillStyle = isRoot ? '#7dd3fc' : '#e2e8f0';
        ctx.font = `${s.px}px 'Cascadia Code','Consolas',monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const totalH = s.lines.length * s.lineH;
        s.lines.forEach((line, i) => {
            const ly = node.y - totalH / 2 + s.lineH * (i + 0.5);
            ctx.fillText(line, node.x, ly);
        });
        ctx.textBaseline = 'alphabetic';
    }

    /* ----- interactions: pan (drag) + zoom (wheel / pinch) ----- */
    _onDown(e) {
        this._dragging = true;
        this._last = { x: e.clientX, y: e.clientY };
        this.canvas.style.cursor = 'grabbing';
    }
    _onMove(e) {
        if (!this._dragging) return;
        const dx = e.clientX - this._last.x;
        const dy = e.clientY - this._last.y;
        this.offsetX += dx; this.offsetY += dy;
        this._last = { x: e.clientX, y: e.clientY };
        this.render();
    }
    _onUp() {
        this._dragging = false;
        this.canvas.style.cursor = 'grab';
    }
    _onWheel(e) {
        e.preventDefault();
        const w = this.canvas.width / this.dpr, h = this.canvas.height / this.dpr;
        this._zoomBy(e.deltaY < 0 ? 1.12 : 0.89, w / 2, h / 2);
    }
    _zoomBy(factor, ax, ay) {
        const old = this.scale;
        const next = Math.max(0.25, Math.min(3, old * factor));
        if (next === old) return;
        const wx = (ax - this.offsetX) / old;
        const wy = (ay - this.offsetY) / old;
        this.offsetX = ax - wx * next;
        this.offsetY = ay - wy * next;
        this.scale = next;
        this.render();
    }

    _onTouchStart(e) {
        if (e.touches.length === 1) {
            this._dragging = true;
            this._last = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        } else if (e.touches.length === 2) {
            this._dragging = false;
            this._pinch = {
                dist: Math.hypot(e.touches[0].clientX - e.touches[1].clientX,
                                 e.touches[0].clientY - e.touches[1].clientY),
                scale: this.scale,
            };
        }
        if (e.cancelable) e.preventDefault();
    }
    _onTouchMove(e) {
        if (this._pinch && e.touches.length === 2) {
            const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX,
                                 e.touches[0].clientY - e.touches[1].clientY);
            this.scale = Math.max(0.25, Math.min(3, this._pinch.scale * (d / this._pinch.dist)));
            this.render();
            if (e.cancelable) e.preventDefault();
        } else if (this._dragging && e.touches.length === 1) {
            const dx = e.touches[0].clientX - this._last.x;
            const dy = e.touches[0].clientY - this._last.y;
            this.offsetX += dx; this.offsetY += dy;
            this._last = { x: e.touches[0].clientX, y: e.touches[0].clientY };
            this.render();
            if (e.cancelable) e.preventDefault();
        }
    }
    _onTouchEnd() {
        this._dragging = false;
        this._pinch = null;
    }

    _bind() {
        this.canvas.style.cursor = 'grab';
        this.canvas.addEventListener('mousedown', this._onDown);
        window.addEventListener('mousemove', this._onMove);
        window.addEventListener('mouseup', this._onUp);
        this.canvas.addEventListener('wheel', this._onWheel, { passive: false });
        this.canvas.addEventListener('touchstart', this._onTouchStart, { passive: false });
        window.addEventListener('touchmove', this._onTouchMove, { passive: false });
        window.addEventListener('touchend', this._onTouchEnd);
    }

    destroy() {
        this.canvas.removeEventListener('mousedown', this._onDown);
        window.removeEventListener('mousemove', this._onMove);
        window.removeEventListener('mouseup', this._onUp);
        this.canvas.removeEventListener('wheel', this._onWheel);
        this.canvas.removeEventListener('touchstart', this._onTouchStart);
        window.removeEventListener('touchmove', this._onTouchMove);
        window.removeEventListener('touchend', this._onTouchEnd);
    }
}

/* ================================================================
   Module export
   ================================================================ */

export const Mindmap = {
    render,
    renderEditor,
    renderFromCards,
    renderCardCreate,
    renderCardEdit,
    getSavedMaps,
    saveMap,
    exportPNG,
    exportSVG,
    exportJSON,
};

export { MiniMindMapRenderer };