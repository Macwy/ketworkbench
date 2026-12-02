/* =========================================================
   KET 备考工作台 · 数据层
   Cambridge A2 Key · 目标 140 · 零起步
   ========================================================= */

/* ---------- 工具 ---------- */
const $ = s => document.querySelector(s);
const pad = n => String(n).padStart(2, '0');
const fmt = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => fmt(new Date());
const addDays = (ds, n) => {
  const d = new Date(ds + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return fmt(d);
};
const diffDays = (a, b) => Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 9);

/* ---------- 配置 ---------- */
const STORE = 'ket_workbench_v1';

const ROUTES = [
  { id: 'home',   icon: '🏠', label: '今日' },
  { id: 'vocab',  icon: '📚', label: '词汇' },
  { id: 'write',  icon: '🎯', label: '说写' },
  { id: 'wrong',  icon: '📕', label: '错题' },
  { id: 'mock',   icon: '📈', label: '模考' },
  { id: 'parent', icon: '👨‍👩‍👧', label: '家长' }
];

/* 任务定义：目标值来自 state.goal，家长可改 */
const TASK_DEF = [
  { key: 'word',   icon: '📖', noun: '词汇',     unit: '个',   per: 0.8, desc: '今日新词 + 到期复习',        go: 'vocab' },
  { key: 'spell',  icon: '✍️', noun: '拼写',     unit: '个',   per: 0.7, desc: '家长读词，孩子写，当场对答案', go: 'vocab' },
  { key: 'listen', icon: '🎧', noun: '听力/阅读', unit: '分钟', per: 0.8, desc: '用你的书或 App，听一段或读一篇', go: null },
  { key: 'write',  icon: '📝', noun: '说写',     unit: '项',   per: 6,   desc: '写一篇邮件，或说满一个话题',  go: 'write' }
];

const DEFAULT_GOAL = { word: 6, spell: 5, listen: 10, write: 1 };

const GOAL_RANGE = {
  word:   { min: 2, max: 20, step: 1, label: '每日词汇个数' },
  spell:  { min: 2, max: 20, step: 1, label: '每日拼写个数' },
  listen: { min: 3, max: 40, step: 1, label: '每日听力/阅读分钟' },
  write:  { min: 1, max: 4,  step: 1, label: '每日说写项数' }
};

function getTasks() {
  const g = state.goal || DEFAULT_GOAL;
  return TASK_DEF.map(t => {
    const target = Math.max(1, Number(g[t.key]) || DEFAULT_GOAL[t.key]);
    return {
      ...t,
      target,
      title: `${t.noun} ${target} ${t.unit}`,
      mins: Math.max(1, Math.round(target * t.per))
    };
  });
}

function totalMins() {
  return getTasks().reduce((a, t) => a + t.mins, 0);
}

/* ---------- 每日实际进度 ---------- */
const EMPTY_PROG = () => ({ word: 0, spell: 0, listen: 0, write: 0 });

function progOf(d) {
  const p = (state.progress || {})[d];
  return p ? { ...EMPTY_PROG(), ...p } : EMPTY_PROG();
}

function ensureProg(d) {
  if (!state.progress) state.progress = {};
  if (!state.progress[d]) state.progress[d] = EMPTY_PROG();
  return state.progress[d];
}

function bumpProgress(key, n) {
  const d = today();
  const p = ensureProg(d);
  p[key] = Math.max(0, Math.round(((p[key] || 0) + n) * 10) / 10);
  if (doneCount(d) >= 4) markCheckin(d);
  save();
}

function setProgress(key, val) {
  const d = today();
  const p = ensureProg(d);
  p[key] = Math.max(0, Math.round(Number(val) || 0));
  if (doneCount(d) >= 4) markCheckin(d);
  save();
}

/* 同一个词每天只自动计一次，避免反复点「认识」刷进度 */
function markOnce(kind, id) {
  const d = today();
  if (!state.log) state.log = {};
  if (!state.log[d]) state.log[d] = { word: [], spell: [] };
  const arr = state.log[d][kind] || (state.log[d][kind] = []);
  if (arr.includes(id)) return false;
  arr.push(id);
  return true;
}

const THEMES = {
  food:      { name: '食物饮料', color: '#FF9F2E' },
  animal:    { name: '动物自然', color: '#1CBB89' },
  family:    { name: '家庭朋友', color: '#FF6E9C' },
  clothes:   { name: '衣服',     color: '#8468FF' },
  weather:   { name: '天气',     color: '#38B6C9' },
  sport:     { name: '运动爱好', color: '#2E8BFF' },
  school:    { name: '学校学习', color: '#F2683C' },
  transport: { name: '交通出行', color: '#7A8CA8' },
  home:      { name: '家居',     color: '#C58B4E' },
  body:      { name: '身体健康', color: '#E2554F' },
  work:      { name: '工作职业', color: '#5B7C99' },
  place:     { name: '地点建筑', color: '#2FA8A0' },
  time:      { name: '时间日期', color: '#9478B8' },
  person:    { name: '人物称呼', color: '#8A96AA' },
  feel:      { name: '情绪感受', color: '#E86F9B' },
  verb:      { name: '常用动词', color: '#4A7BC8' },
  adj:       { name: '常用形容词', color: '#B07A3C' },
  daily:     { name: '日常用品', color: '#6E9E6E' },
  shop:      { name: '购物金钱', color: '#C97A2E' },
  basic:     { name: '数字颜色', color: '#7B8794' }
};

const ENCOURAGE = [
  '今天拼对 5 个词，考场上就少错 1 道题。',
  '零起步不丢人，停下来才可惜。',
  '单词不用一次记住，见面三次就熟了。',
  '写不出整句，先写对半句也行。',
  '20 分钟，比周末补两小时更管用。',
  '说错也没关系，敢开口就已经赢了一半。',
  'KET 只要 120 分，你盯的是 140。'
];

/* ---------- 词汇：由 vocab.js 的 VOCAB_FULL 生成 ---------- */
// 词条结构：{ id, theme, word, ph, zh, ex, box, next, seen }
// box: 0 未学 · 1-4 熟练度档位 · 5 已掌握
function vocabFromFull() {
  const src = (typeof VOCAB_FULL !== 'undefined') ? VOCAB_FULL : [];
  return src.map((r, i) => ({
    id: 'w' + i,
    theme: r[0], word: r[1], ph: r[2], zh: r[3], ex: r[4],
    box: 0, next: '', seen: 0, spMiss: 0, spOk: 0
  }));
}

/* 词库升级：按单词合并，已有记忆进度全部保留 */
function syncVocab() {
  const src = (typeof VOCAB_FULL !== 'undefined') ? VOCAB_FULL : [];
  if (!src.length) return false;

  const old = new Map();
  (state.vocab || []).forEach(v => { if (v && v.word) old.set(v.word, v); });

  const out = [];
  let changed = false;
  src.forEach((r, i) => {
    const prev = old.get(r[1]);
    if (prev) {
      if (prev.theme !== r[0] || prev.ph !== r[2] || prev.zh !== r[3] || prev.ex !== r[4]) {
        prev.theme = r[0]; prev.ph = r[2]; prev.zh = r[3]; prev.ex = r[4];
        changed = true;
      }
      out.push(prev);
      old.delete(r[1]);
    } else {
      out.push({ id: 'w' + i, theme: r[0], word: r[1], ph: r[2], zh: r[3], ex: r[4], box: 0, next: '', seen: 0, spMiss: 0, spOk: 0 });
      changed = true;
    }
  });
  // 自建词条与旧版遗留词保留在末尾，不丢
  old.forEach(v => { out.push(v); changed = true; });

  if (changed) state.vocab = out;
  return changed;
}

/* 今日取词队列：先取到期复习，再按「话题已学数量最少」补新词 */
function todayQueue(n) {
  const t = today();
  const due = state.vocab
    .filter(v => v.box > 0 && v.next && v.next <= t)
    .sort((a, b) => {
      // 拼错过的词永远排在最前，不然会被积压的复习词挤出当天名额
      const wa = ((a.spMiss || 0) > 0 && (a.spOk || 0) < 2) ? 0 : 1;
      const wb = ((b.spMiss || 0) > 0 && (b.spOk || 0) < 2) ? 0 : 1;
      if (wa !== wb) return wa - wb;
      return a.next < b.next ? -1 : a.next > b.next ? 1 : 0;
    });

  const out = due.slice(0, n);
  if (out.length >= n) return out;

  const learned = {};
  const fresh = {};
  state.vocab.forEach(v => {
    if (v.box > 0) {
      learned[v.theme] = (learned[v.theme] || 0) + 1;
    } else {
      (fresh[v.theme] = fresh[v.theme] || []).push(v);
    }
  });

  const themes = Object.keys(fresh);
  const ptr = {};
  let guard = 0;
  while (out.length < n && guard < 5000) {
    guard++;
    let best = null, bestScore = Infinity;
    for (const k of themes) {
      const p = ptr[k] || 0;
      if (p >= fresh[k].length) continue;
      const score = (learned[k] || 0) + p;
      if (score < bestScore) { bestScore = score; best = k; }
    }
    if (!best) break;
    out.push(fresh[best][ptr[best] || 0]);
    ptr[best] = (ptr[best] || 0) + 1;
  }
  return out;
}

/* ---------- 写作任务 ---------- */
const WRITE_TASKS = [
  {
    id: 'e1', type: 'email', title: '回邮件：介绍你的学校', minWords: 25,
    prompt: '你的英国朋友 Sam 发来邮件，想了解你的学校。请回一封邮件，回答下面三个问题。',
    need: ['学校几点开始上课？', '你最喜欢的科目是什么？', '课间休息你做什么？'],
    frames: ['Dear Sam,', 'Thanks for your email.', 'My school starts at ...', 'My favourite subject is ...', 'At break time I ...', 'Best wishes,', 'Li Ming']
  },
  {
    id: 'e2', type: 'email', title: '邀请朋友来生日会', minWords: 25,
    prompt: '下周六是你的生日，你想请朋友 Anna 来参加聚会。请写一封邮件邀请她。',
    need: ['聚会是哪天、几点？', '在哪里办？', '请她带什么 / 做什么？'],
    frames: ['Dear Anna,', "I'm having a birthday party ...", 'It starts at ...', 'It is at ...', 'Could you bring ...?', 'See you then,', 'Li Ming']
  },
  {
    id: 'e3', type: 'email', title: '说说你的上个周末', minWords: 25,
    prompt: '你的笔友 Tom 问你上个周末做了什么。请回一封邮件告诉他。',
    need: ['你去了哪里？', '你和谁一起？', '你最喜欢哪一部分？'],
    frames: ['Dear Tom,', 'Last weekend I ...', 'I went there with ...', 'My favourite part was ...', 'Write back soon,', 'Li Ming']
  },
  {
    id: 's1', type: 'story', title: '看图写故事：差点迟到', minWords: 35,
    pics: ['🌧️ 🚌 ❌', '🏃 💨 ⏰', '😊 🏫 ✅'],
    prompt: '看这三张图，写一个小故事。图 1：下雨天，男孩没赶上公交车。图 2：他一路跑到学校。图 3：他赶上了，老师笑了。',
    need: ['用 First / Then / Finally 连接三张图', '写清楚天气和交通方式', '写一句结尾感受'],
    frames: ['First, ...', 'Then ...', 'Finally, ...', 'After that, ...', 'In the end, ...']
  },
  {
    id: 's2', type: 'story', title: '看图写故事：超市帮忙', minWords: 35,
    pics: ['🛒 👩 🍎', '😮 🥛 💥', '🧹 😊 🙏'],
    prompt: '看这三张图写故事。图 1：男孩和妈妈在超市买东西。图 2：他不小心把牛奶弄倒了。图 3：他帮忙收拾，妈妈夸他。',
    need: ['用 First / Then / Finally 连接三张图', '写出他打翻东西后的心情', '写一句妈妈说的话'],
    frames: ['One day, ...', 'Suddenly, ...', 'Then he ...', 'Finally, ...', 'His mum said, "..."']
  },
  {
    id: 's3', type: 'story', title: '看图写故事：公园里的狗', minWords: 35,
    pics: ['🌳 🐕 🧒', '🏃 🦴 🔍', '🏠 😄 ❤️'],
    prompt: '看这三张图写故事。图 1：女孩在公园看到一只小狗。图 2：小狗找不到主人，她帮忙找。图 3：找到主人，大家都很开心。',
    need: ['用 First / Then / Finally 连接三张图', '写出小狗长什么样', '写一句结尾'],
    frames: ['Last Sunday, ...', 'The dog looked ...', 'She decided to ...', 'Luckily, ...', 'Everyone was happy because ...']
  }
];

/* ---------- 口语看图说话 ---------- */
const SPEAK_CARDS = [
  { id: 'room',    title: '我的房间',     pics: '🛏️ 📚 🪟 🧸', tips: [
    'In my room, there is a bed and a desk.',
    'My desk is next to the window.',
    'I keep my books on the shelf.',
    'There is a teddy bear on my bed.',
    'I like my room because it is quiet.'
  ]},
  { id: 'park',    title: '一家人在公园', pics: '👨‍👩‍👧‍👦 🌳 ⚽ 🧺', tips: [
    'This is my family in the park.',
    'My father is playing football with my brother.',
    'My mother is sitting under a tree.',
    'We are having a picnic today.',
    'The weather is sunny and warm.'
  ]},
  { id: 'rest',    title: '在餐厅点餐',   pics: '🍽️ 👩‍🍳 🍕 🥤', tips: [
    'We are in a restaurant.',
    "I would like a pizza, please.",
    'My sister wants some juice.',
    'The waiter is very friendly.',
    'The food here is delicious.'
  ]},
  { id: 'school',  title: '在学校',       pics: '📚 ✏️ 🧑‍🏫 🏫', tips: [
    'This is my classroom.',
    'There are thirty students in my class.',
    'My teacher is writing on the board.',
    'We have English in the morning.',
    'I sit next to my best friend.'
  ]},
  { id: 'market',  title: '在超市',       pics: '🛒 🍎 🥛 💰', tips: [
    'My mum and I are at the supermarket.',
    'We need some apples and milk.',
    'The supermarket is very big.',
    'We pay at the front of the shop.',
    'I help my mum carry the bags.'
  ]},
  { id: 'birth',   title: '过生日',       pics: '🎂 🎈 🎁 🎉', tips: [
    'Today is my birthday party.',
    'I am nine years old today.',
    'There is a big cake on the table.',
    'My friends gave me some presents.',
    'I feel very happy today.'
  ]},
  { id: 'zoo',     title: '去动物园',     pics: '🦁 🐘 🐒 🎫', tips: [
    'Last week I went to the zoo.',
    'I saw a big elephant and two lions.',
    'The monkeys were very funny.',
    'We took a lot of photos.',
    'I want to go there again.'
  ]},
  { id: 'bus',     title: '等公交',       pics: '🚏 🚌 ⌚ 🌧️', tips: [
    'I am waiting for the bus.',
    'The bus stop is near my home.',
    'The bus is late today.',
    'It is raining, so I have an umbrella.',
    'I go to school by bus every day.'
  ]}
];

/* ---------- 状态 ---------- */
function seed() {
  return {
    examDate: '2027-06-15',
    target: 140,
    startDate: today(),
    stage: 'zero',
    vocab: vocabFromFull(),
    wrongs: [],
    mocks: [],
    tasks: {},
    progress: {},
    goal: { ...DEFAULT_GOAL },
    pin: '',
    checkins: [],
    speaks: {},
    writings: [],
    spell: { streak: 0, best: 0, history: [] }
  };
}

let state;
try {
  const raw = localStorage.getItem(STORE);
  state = raw ? JSON.parse(raw) : seed();
} catch (e) {
  state = seed();
}
// 兼容旧数据
if (!state.startDate) state.startDate = today();
if (!state.stage) state.stage = 'zero';
if (!Array.isArray(state.writings)) state.writings = [];
if (!state.spell) state.spell = { streak: 0, best: 0, history: [] };
if (!Array.isArray(state.spell.history)) state.spell.history = [];
if (!state.goal) state.goal = { ...DEFAULT_GOAL };
if (!state.progress) state.progress = {};

/* 词库升级到完整词表：补入新词，已有记忆进度与自建词条全部保留 */
if (syncVocab()) save();

/* 拼写错词字段（老数据补默认值） */
let spPatched = false;
state.vocab.forEach(v => {
  if (v.spMiss == null) { v.spMiss = 0; spPatched = true; }
  if (v.spOk == null) { v.spOk = 0; spPatched = true; }
});
if (spPatched) save();

/* 旧版按勾选记任务，迁移成「实际进度 = 目标值」 */
if (state.tasks && Object.keys(state.tasks).length) {
  Object.keys(state.tasks).forEach(d => {
    if (state.progress[d]) return;
    const old = state.tasks[d] || {};
    const p = EMPTY_PROG();
    Object.keys(old).forEach(k => {
      if (old[k]) p[k] = state.goal[k] || DEFAULT_GOAL[k] || 1;
    });
    state.progress[d] = p;
  });
  state.tasks = {};
  if (typeof save === 'function') save();
}

/* ---------- 家长密码 ---------- */
function hashPin(s) {
  let h = 5381, h2 = 0;
  const str = 'ket::' + s + '::wb';
  for (let i = 0; i < str.length; i++) {
    h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
    h2 = ((h2 << 5) - h2 + str.charCodeAt(i) * 31) >>> 0;
  }
  return h.toString(36) + '-' + h2.toString(36);
}

function save() {
  try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (e) {}
}

/* ---------- 分数换算（剑桥量表分近似，仅供自评参考） ---------- */
function interp(raw, pts) {
  raw = Number(raw) || 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [r1, s1] = pts[i], [r2, s2] = pts[i + 1];
    if (raw <= r2) return Math.round(s1 + (raw - r1) * (s2 - s1) / (r2 - r1));
  }
  return pts[pts.length - 1][1];
}

const PTS_RW = [[0, 82], [10, 100], [15, 110], [20, 120], [26, 133], [30, 140], [32, 150]];
const PTS_L  = [[0, 82], [8, 100], [12, 110], [17, 120], [21, 133], [23, 140], [25, 150]];
const PTS_S  = [[0, 82], [6, 100], [8, 110], [10, 120], [14, 133], [17, 140], [20, 150]];

function mockScore(m) {
  const rw = interp(m.rw, PTS_RW), l = interp(m.l, PTS_L), s = interp(m.s, PTS_S);
  const total = Math.round((rw + l + s) / 3);
  let level, cls;
  if (total >= 140)      { level = 'A 优秀 · 达 B1'; cls = 'a'; }
  else if (total >= 133) { level = 'B 良好';        cls = 'b'; }
  else if (total >= 120) { level = 'C 通过';        cls = 'c'; }
  else                   { level = '尚未通过';      cls = 'd'; }
  return { rw, l, s, total, level, cls };
}

/* ---------- 统计 ---------- */
function taskOf(d) { return state.tasks[d] || {}; }

/* 完成任务数：按「实际值 ≥ 目标值」判定 */
function doneCount(d) {
  const p = progOf(d);
  return getTasks().filter(t => (p[t.key] || 0) >= t.target).length;
}

function isDone(d, key) {
  const t = getTasks().find(x => x.key === key);
  const p = progOf(d);
  return !!t && (p[key] || 0) >= t.target;
}

function markCheckin(d) {
  if (!state.checkins.includes(d)) state.checkins.push(d);
}

function calcStreak() {
  const set = new Set(state.checkins);
  let d = new Date();
  if (!set.has(fmt(d))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (set.has(fmt(d))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

function totalPoints() {
  let p = 0;
  Object.keys(state.progress || {}).forEach(k => {
    const c = doneCount(k);
    p += c * 2;
    if (c >= 4) p += 5;
  });
  return p;
}

function dueVocab() {
  const t = today();
  return state.vocab.filter(v => v.box > 0 && v.next && v.next <= t);
}

/* 未学词数量 */
function freshCount() {
  return state.vocab.filter(v => v.box === 0).length;
}

/* 拼错过、还没连续拼对两次的词（顽固词） */
function weakWords() {
  return state.vocab.filter(v => (v.spMiss || 0) > 0 && (v.spOk || 0) < 2);
}

const BOX_GAP = [0, 1, 2, 4, 7, 15];

function setVocabLevel(id, lv) {
  const v = state.vocab.find(x => x.id === id);
  if (!v) return;
  if (lv === 1) v.box = 1;
  else if (lv === 2) v.box = Math.max(1, Math.min(v.box, 3));
  else v.box = Math.min(5, v.box + 1);
  v.next = addDays(today(), BOX_GAP[v.box] || 1);
  // 拼错过的词还在观察期：别因为点了「认识」就把回访推得太远
  if ((v.spMiss || 0) > 0 && (v.spOk || 0) < 2) {
    const cap = addDays(today(), 2);
    if (v.next > cap) v.next = cap;
  }
  v.seen = (v.seen || 0) + 1;
  save();
}

const BADGES = [
  { id: 'first', name: '第一次打卡', icon: '🌱', on: () => state.checkins.length >= 1 },
  { id: 'five',  name: '连打 5 天',  icon: '🔥', on: () => calcStreak() >= 5 },
  { id: 'week',  name: '连打 7 天',  icon: '🏅', on: () => calcStreak() >= 7 },
  { id: 'full',  name: '全勤一天',   icon: '⭐', on: () => Object.keys(state.progress || {}).some(k => doneCount(k) >= 4) },
  { id: 'sp10',  name: '拼对 10 个', icon: '✍️', on: () => (state.spell.best || 0) >= 10 },
  { id: 'v10',   name: '掌握 10 词', icon: '📚', on: () => state.vocab.filter(v => v.box >= 3).length >= 10 },
  { id: 'v20',   name: '词汇全通',   icon: '🏆', on: () => state.vocab.filter(v => v.box >= 4).length >= state.vocab.length },
  { id: 'w1',    name: '第一篇作文', icon: '📝', on: () => state.writings.length >= 1 },
  { id: 'w6',    name: '写满 6 篇',  icon: '🖋️', on: () => state.writings.length >= 6 },
  { id: 's8',    name: '说满 8 话题', icon: '🎤', on: () => Object.keys(state.speaks).reduce((a, k) => a + (state.speaks[k] || []).length, 0) >= 8 },
  { id: 'mock',  name: '首次模考',   icon: '📝', on: () => state.mocks.length >= 1 },
  { id: 'pass',  name: '模考破 120', icon: '🎯', on: () => state.mocks.some(m => mockScore(m).total >= 120) },
  { id: 'goal',  name: '摸到 140',   icon: '👑', on: () => state.mocks.some(m => mockScore(m).total >= 140) }
];
