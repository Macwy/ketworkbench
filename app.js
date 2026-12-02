/* =========================================================
   KET 备考工作台 · 视图与交互
   ========================================================= */

let route = 'home';
let vocabTab = 'words';   // words | spell
let writeTab = 'write';   // write | speak
let vocabFilter = 'all';
let vocabView = 'today';  // today | all
let vocabQuery = '';
let vocabPage = 1;
const VOCAB_PAGE = 48;
let writeSel = null;      // 当前写作任务 id
let spellSession = null;
let wordModalId = null;   // 单词放大弹窗当前展示的词
let timers = {};

/* 家长密码 */
let parentUnlocked = false;
let pinBuf = '';
let pinStage = 'set';     // set | confirm | enter
let pinFirst = '';
let pinErr = '';
let pinFail = 0;

/* ---------- 提示 ---------- */
let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), 1900);
}

function sparkle(x, y) {
  const set = ['✨', '⭐', '🌟', '💫'];
  for (let i = 0; i < 7; i++) {
    const s = document.createElement('div');
    s.className = 'spark';
    s.textContent = set[i % 4];
    s.style.left = x + 'px';
    s.style.top = y + 'px';
    s.style.setProperty('--dx', (Math.random() * 130 - 65) + 'px');
    s.style.setProperty('--dy', (-40 - Math.random() * 80) + 'px');
    document.body.appendChild(s);
    setTimeout(() => s.remove(), 760);
  }
}

/* ---------- 发音 ----------
   两条通道：先试浏览器本地语音合成（离线可用），
   900ms 内没真的出声就切在线英式音频兜底。 */
const PRON = {
  supported: typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined',
  voice: null,
  audio: null
};
let saySeq = 0;

function pickEnVoice() {
  if (!PRON.supported) return null;
  let list = [];
  try { list = speechSynthesis.getVoices() || []; } catch (e) { return null; }
  if (!list.length) return null;
  let best = null, bestScore = -1;
  list.forEach(v => {
    const lang = String(v.lang || '').toLowerCase().replace('_', '-');
    if (lang.indexOf('en') !== 0) return;
    // 剑桥考试是英音，优先 en-GB
    let s = lang === 'en-gb' ? 12 : lang === 'en-us' ? 8 : 5;
    if (/natural|neural|enhanced|premium/i.test(v.name)) s += 4;
    if (/google/i.test(v.name)) s += 3;
    if (/kate|serena|libby|sonia|hazel|samantha/i.test(v.name)) s += 1;
    if (s > bestScore) { bestScore = s; best = v; }
  });
  return best;
}

function syncVoice() { PRON.voice = pickEnVoice(); }
if (PRON.supported) {
  syncVoice();
  try { speechSynthesis.addEventListener('voiceschanged', syncVoice); }
  catch (e) { try { speechSynthesis.onvoiceschanged = syncVoice; } catch (e2) {} }
}

function playNet(word) {
  try {
    if (!PRON.audio) PRON.audio = new Audio();
    const a = PRON.audio;
    a.pause();
    a.src = 'https://dict.youdao.com/dictvoice?type=1&audio=' + encodeURIComponent(word);
    const p = a.play();
    if (p && p.catch) p.catch(() => {});
    return true;
  } catch (e) { return false; }
}

function flashSay(btn) {
  if (!btn || !btn.classList) return;
  btn.classList.remove('speaking');
  void btn.offsetWidth;
  btn.classList.add('speaking');
  setTimeout(() => btn.classList.remove('speaking'), 700);
}

function say(word, btn, rate) {
  const w = String(word || '').trim();
  if (!w) return;
  flashSay(btn);
  const r = Number(rate) > 0 ? Number(rate) : 0.9;
  const seq = ++saySeq;   // 每次发音一个序号，防止旧定时器打断新语音

  if (PRON.supported) {
    let list = [];
    try { list = speechSynthesis.getVoices() || []; } catch (e) {}
    const v = PRON.voice || pickEnVoice();
    // 装了语音包但没有英文的：本地合成会读成中文腔，直接用在线英音
    if (v || !list.length) {
      try {
        speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(w);
        if (v) { u.voice = v; u.lang = v.lang; } else { u.lang = 'en-GB'; }
        u.rate = r; u.pitch = 1; u.volume = 1;
        let started = false;
        u.onstart = () => { started = true; };
        speechSynthesis.speak(u);
        // 没安装英文语音时会「静默失败」，兜底走在线音频
        setTimeout(() => {
          if (seq !== saySeq || started) return;
          try { speechSynthesis.cancel(); } catch (e) {}
          if (!playNet(w)) toast('这台设备暂时发不出声音，检查一下网络或音量');
        }, 900);
        return;
      } catch (e) {}
    }
  }
  if (!playNet(w)) toast('这台设备暂时发不出声音，检查一下网络或音量');
}

function modal(title, body, onOk, okText) {
  const box = $('#modalBox');
  box.innerHTML = `<h3>${esc(title)}</h3>${body}
    <div class="modal-act">
      <button class="btn gray" data-x="cancel">取消</button>
      <button class="btn" data-x="ok">${esc(okText || '保存')}</button>
    </div>`;
  $('#modal').classList.add('on');
  box.querySelector('[data-x="cancel"]').onclick = closeModal;
  box.querySelector('[data-x="ok"]').onclick = () => { if (onOk() !== false) closeModal(); };
}
function closeModal() { $('#modal').classList.remove('on'); wordModalId = null; }
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });

/* 调整某项任务的今日实际进度 */
function openTaskModal(key) {
  const tk = getTasks().find(x => x.key === key);
  if (!tk) return;
  const step = tk.unit === '分钟' ? 5 : 1;
  const auto = key === 'word' || key === 'spell';
  const cur = progOf(today())[key] || 0;

  modal(tk.noun + ' · 今日实际进度', `
    <div style="text-align:center;padding:4px 0 6px">
      <div id="tmNum" style="font-size:48px;font-weight:800;color:var(--blue);line-height:1.05;letter-spacing:-2px">${cur}</div>
      <div style="font-size:12.5px;color:var(--ink3);margin-top:4px">目标 ${tk.target} ${tk.unit}</div>
      <div style="display:flex;gap:8px;justify-content:center;margin-top:18px">
        <button class="btn gray" data-act="tstep" data-v="${key}" data-s="${-step}" style="min-width:74px">− ${step}</button>
        <button class="btn" data-act="tstep" data-v="${key}" data-s="${step}" style="min-width:74px">+ ${step}</button>
      </div>
      <button class="btn ghost sm" data-act="tfull" data-v="${key}" style="margin-top:10px">直接记为完成</button>
      ${auto ? `<div style="font-size:11.5px;color:var(--ink3);margin-top:16px;line-height:1.6">
        这一项在${key === 'word' ? '词汇岛' : '拼写训练'}里会自动往上加，<br>这里只用来修正或补记。
      </div>` : `<div style="font-size:11.5px;color:var(--ink3);margin-top:16px;line-height:1.6">
        这一项没法自动统计，靠家长按实际投入记账。
      </div>`}
    </div>
  `, () => { render(); }, '完成');
}

/* ---------- 路由与外壳 ---------- */
function go(id) {
  route = id;
  render();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderChrome() {
  const days = Math.max(0, diffDays(today(), state.examDate));
  const totalSpan = Math.max(1, Math.abs(diffDays(state.startDate, state.examDate)));
  const used = Math.abs(diffDays(state.startDate, today()));
  const pct = clamp(Math.round(used / totalSpan * 100), 0, 100);
  const due = dueVocab().length;
  const last = state.mocks.length ? state.mocks[state.mocks.length - 1] : null;
  const cur = last ? mockScore(last).total : null;

  $('#nav').innerHTML = ROUTES.map(r => `
    <button class="nav-i ${route === r.id ? 'on' : ''}" data-act="go" data-v="${r.id}">
      <em>${r.icon}</em>${r.label}
      ${r.id === 'vocab' && due ? `<span class="badge">${due}</span>` : ''}
    </button>`).join('');

  $('#tabbar').innerHTML = ROUTES.map(r => `
    <button class="tab ${route === r.id ? 'on' : ''}" data-act="go" data-v="${r.id}">
      <em>${r.icon}</em>${r.label}
    </button>`).join('');

  $('#sideCard').innerHTML = `
    <div class="sc-label">距离考试还有</div>
    <div class="sc-num">${days}<span>天</span></div>
    <div class="sc-bar"><i style="width:${pct}%"></i></div>
    <div class="sc-tip">
      目标 <b>${state.target}</b> 分${cur ? ` · 当前约 <b>${cur}</b> 分` : ' · 还没模考过'}
    </div>`;
}

function render() {
  renderChrome();
  const map = { home: viewHome, vocab: viewVocab, write: viewWrite, wrong: viewWrong, mock: viewMock, parent: viewParent };
  $('#view').innerHTML = (map[route] || viewHome)();
}

/* ---------- 首页 ---------- */
function stageOf() {
  const days = diffDays(today(), state.examDate);
  const total = Math.abs(diffDays(state.startDate, state.examDate));
  if (days <= 42) return 3;
  const p = 1 - days / Math.max(1, total);
  if (state.mocks.length === 0 && state.vocab.filter(v => v.box >= 3).length < 10) return 0;
  if (p < 0.45) return 1;
  return 2;
}

function viewHome() {
  const t = today();
  const done = doneCount(t);
  const pct = done / 4 * 100;
  const days = Math.max(0, diffDays(t, state.examDate));
  const idx = (new Date().getDate() + new Date().getMonth()) % ENCOURAGE.length;
  const st = stageOf();
  const stages = ['打基础', '攻词汇拼写', '四技能并进', '模考冲刺'];

  const weeks = [];
  for (let i = 6; i >= 0; i--) {
    const d = addDays(t, -i);
    weeks.push({
      d, n: doneCount(d),
      label: ['日', '一', '二', '三', '四', '五', '六'][new Date(d + 'T00:00:00').getDay()],
      isToday: d === t
    });
  }
  const weekDone = weeks.reduce((a, b) => a + b.n, 0);
  const gotBadges = BADGES.filter(b => b.on());

  return `
  <div class="hero">
    <div>
      <div class="hero-kicker">距离 KET 考试还有</div>
      <div class="hero-days"><b>${days}</b><span>天</span></div>
      <div class="hero-tip">「${ENCOURAGE[idx]}」</div>
    </div>
    <div class="hero-r">
      <div class="ring" style="--p:${pct}%">
        <div class="ring-in"><b>${done}/4</b><i>今日</i></div>
      </div>
    </div>
  </div>

  <div class="stat-row">
    <div class="stat">
      <div class="ic" style="background:var(--orange-soft)">🔥</div>
      <div><b>${calcStreak()}</b><span>连续打卡（天）</span></div>
    </div>
    <div class="stat">
      <div class="ic" style="background:var(--green-soft)">⭐</div>
      <div><b>${totalPoints()}</b><span>累计积分</span></div>
    </div>
    <div class="stat">
      <div class="ic" style="background:var(--purple-soft)">📚</div>
      <div><b>${state.vocab.filter(v => v.box >= 3).length}<small>/${state.vocab.length}</small></b><span>已掌握词汇</span></div>
    </div>
  </div>

  <div class="card" style="margin-bottom:14px">
    <div class="sec-t"><h2>今天的 4 件小事</h2><span>约 ${totalMins()} 分钟</span></div>
    <div class="task-list">
      ${getTasks().map(x => {
        const val = progOf(t)[x.key] || 0;
        const pct = clamp(val / x.target * 100, 0, 100);
        const done = val >= x.target;
        return `
        <div class="task ${done ? 'done' : ''}">
          <div class="tk-ic">${x.icon}</div>
          <div class="task-b" data-act="tadj" data-v="${x.key}" style="cursor:pointer">
            <div class="t-head">
              <b>${x.title}</b>
              <span class="t-num ${done ? 'ok' : ''}">${val}<i>/${x.target}</i></span>
            </div>
            <span>${x.desc}</span>
            <div class="t-bar"><i class="${done ? 'ok' : ''}" style="width:${pct}%"></i></div>
          </div>
          ${x.go && !done ? `<button class="btn sm ghost" data-act="taskgo" data-v="${x.go}" data-k="${x.key}">去完成</button>` : ''}
          <button class="ck ${done ? 'on' : ''}" data-act="task" data-v="${x.key}">✓</button>
        </div>`;
      }).join('')}
    </div>
  </div>

  <div class="card" style="margin-bottom:14px">
    <div class="sec-t"><h2>从零到 ${state.target} 分的四步</h2><span>你现在在第 ${st + 1} 步</span></div>
    <div style="display:flex;gap:8px">
      ${stages.map((s, i) => `
        <div style="flex:1;padding:12px 10px;border-radius:14px;text-align:center;
          background:${i === st ? 'var(--blue)' : i < st ? 'var(--green-soft)' : 'var(--line2)'};
          color:${i === st ? '#fff' : i < st ? 'var(--green)' : 'var(--ink3)'}">
          <div style="font-size:11px;font-weight:700;opacity:.85">第 ${i + 1} 步</div>
          <div style="font-size:12.5px;font-weight:800;margin-top:2px">${s}</div>
        </div>`).join('')}
    </div>
    <div style="margin-top:12px;font-size:12.5px;color:var(--ink2);line-height:1.6">
      ${[
        '现在只做三件事：<b>认词、拼词、听一句</b>。不碰真题，先把词库里最常用的 300 个词混个脸熟。',
        '词汇扩到 800 个，开始固定拼写训练。这时可以每两周做一次阅读小测。',
        '四部分同时推，每两周一次完整模考。写作从背句式开始。',
        '以模考为主，找出最能提分的一部分集中补。别开新东西。'
      ][st]}
    </div>
  </div>

  <div class="grid g2" style="margin-bottom:14px">
    <div class="card">
      <div class="sec-t"><h2>最近 7 天</h2><span>每格 = 1 个任务</span></div>
      <div class="heat">
        ${weeks.map(w => `
          <div class="heat-col">
            <div class="heat-dots">
              ${[0, 1, 2, 3].map(i => `<div class="hd ${i < w.n ? 'on' : ''} ${w.n === 4 ? 'full' : ''}"></div>`).join('')}
            </div>
            <div class="heat-lb ${w.isToday ? 'today' : ''}">${w.label}</div>
          </div>`).join('')}
      </div>
      <div style="margin-top:14px;font-size:12.5px;color:var(--ink2);line-height:1.6">
        本周完成 <b style="color:var(--blue)">${weekDone}</b> / 28 个任务。
        ${weekDone === 0 ? '今天是第一天，先完成任意一个就行。' : weekDone < 14 ? '先别管质量，把频率稳住。' : '节奏不错，保持这个速度。'}
      </div>
    </div>

    <div class="card">
      <div class="sec-t"><h2>徽章墙</h2><span>${gotBadges.length}/${BADGES.length}</span></div>
      <div class="badges">
        ${BADGES.map(b => `<div class="badge-i ${b.on() ? 'got' : ''}"><em>${b.icon}</em>${b.name}</div>`).join('')}
      </div>
      <div style="margin-top:14px;padding:12px 14px;background:var(--orange-soft);border-radius:14px;font-size:12.5px;color:#A96A00;line-height:1.55">
        当前 <b>${totalPoints()}</b> 积分，可兑换 <b>${Math.floor(totalPoints() / 30)}</b> 次「30 分钟自由时间」。
      </div>
    </div>
  </div>`;
}

/* ---------- 词汇页 ---------- */
function viewVocab() {
  return `
  <div class="page-h">
    <div>
      <h1>词汇与拼写</h1>
      <p>已掌握 <b style="color:var(--green)">${state.vocab.filter(v => v.box >= 3).length}</b> / ${state.vocab.length} · 今天计划 <b style="color:var(--orange)">${todayQueue(Math.max(1, Number(state.goal.word) || 6)).length}</b> 个</p>
    </div>
    <div class="seg">
      <button class="seg-i ${vocabTab === 'words' ? 'on' : ''}" data-act="vtab" data-v="words">词汇岛</button>
      <button class="seg-i ${vocabTab === 'spell' ? 'on' : ''}" data-act="vtab" data-v="spell">拼写训练</button>
    </div>
  </div>
  ${vocabTab === 'words' ? viewVocabWords() : viewSpell()}`;
}

function vocabCard(v) {
  const t = today();
  // 只有「学过且到期」的词才高亮，未学的不加边框，列表才不会一片黄
  const isDue = v.box > 0 && v.next && v.next <= t;
  const th = THEMES[v.theme] || { name: '其他', color: '#888' };
  return `
  <div class="v-card ${isDue ? 'due' : ''}" data-act="vopen" data-v="${v.id}" title="点开看大卡片">
    <div class="v-top">
      <div style="min-width:0">
        <div class="v-word">${esc(v.word)}<button class="v-say" data-act="say" data-w="${esc(v.word)}" title="听发音">🔊</button></div>
        ${v.ph ? `<div class="v-ph">${esc(v.ph)}</div>` : ''}
      </div>
      <div class="v-tag" style="background:${th.color}18;color:${th.color}">${th.name}</div>
    </div>
    <div class="v-zh">${esc(v.zh)}</div>
    ${v.ex ? `<div class="v-ex">${esc(v.ex)}</div>` : ''}
    <div class="v-lv">
      <button class="${v.box >= 4 ? 'a' : ''}" data-act="vlv" data-v="${v.id}" data-lv="3">认识</button>
      <button class="${v.box >= 1 && v.box < 4 ? 'b' : ''}" data-act="vlv" data-v="${v.id}" data-lv="2">模糊</button>
      <button class="${v.box === 1 ? 'c' : ''}" data-act="vlv" data-v="${v.id}" data-lv="1">不认识</button>
    </div>
    <div class="v-meta">${[1, 2, 3, 4, 5].map(i => `<i class="${v.box >= i ? 'f' : ''}"></i>`).join('')}</div>
  </div>`;
}

/* 单词放大弹窗：大字 + 发音 + 直接评级 */
function markWord(sentence, word) {
  const w = String(word || '');
  if (!w) return esc(sentence);
  const re = new RegExp('(' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'ig');
  return String(sentence).split(re)
    .map((p, i) => (i % 2 ? `<b class="wm-hl">${esc(p)}</b>` : esc(p)))
    .join('');
}

function openWord(id) {
  const v = state.vocab.find(x => x.id === id);
  if (!v) return;
  wordModalId = id;
  const th = THEMES[v.theme] || { name: '其他', color: '#888' };
  const t = today();
  const isDue = v.box > 0 && v.next && v.next <= t;
  let boxTxt;
  if (!v.box) boxTxt = '还没学过 · 评级后加入复习轮转';
  else boxTxt = `第 ${v.box} 档${v.next ? ' · 下次见面 ' + v.next.slice(5) : ''}`;

  $('#modalBox').innerHTML = `
    <div class="wm">
      <div class="wm-top">
        <span class="wm-tag" style="background:${th.color}18;color:${th.color}">${th.name}</span>
        ${isDue ? `<span class="wm-due">今天该复习</span>` : ''}
      </div>
      <div class="wm-word">${esc(v.word)}</div>
      ${v.ph ? `<div class="wm-ph">${esc(v.ph)}</div>` : ''}
      <div class="wm-acts">
        <button class="wm-say" data-act="say" data-w="${esc(v.word)}" data-rate="0.9"><em>🔊</em> 听发音</button>
        <button class="wm-say slow" data-act="say" data-w="${esc(v.word)}" data-rate="0.5"><em>🐢</em> 慢速</button>
      </div>
      <div class="wm-zh">${esc(v.zh)}</div>
      ${v.ex ? `<div class="wm-ex">${markWord(v.ex, v.word)}</div>` : ''}
      <div class="wm-split"></div>
      <div class="wm-ask">这个词你记住了吗？</div>
      <div class="v-lv wm-lv">
        <button class="${v.box >= 4 ? 'a' : ''}" data-act="vlv" data-v="${v.id}" data-lv="3">认识</button>
        <button class="${v.box >= 1 && v.box < 4 ? 'b' : ''}" data-act="vlv" data-v="${v.id}" data-lv="2">模糊</button>
        <button class="${v.box === 1 ? 'c' : ''}" data-act="vlv" data-v="${v.id}" data-lv="1">不认识</button>
      </div>
      <div class="wm-box">${boxTxt}${(v.spMiss || 0) > 0
        ? ` · 听写错过 ${v.spMiss} 次${(v.spOk || 0) >= 2 ? '（已连对 2 次）' : '（还要再连对 ' + (2 - (v.spOk || 0)) + ' 次）'}`
        : ''}</div>
    </div>
    <div class="modal-act">
      <button class="btn gray" data-act="mclose">关闭</button>
    </div>`;
  $('#modal').classList.add('on');
}

function vocabFiltered() {
  let list = state.vocab;
  if (vocabFilter !== 'all') list = list.filter(v => v.theme === vocabFilter);
  const q = vocabQuery.trim().toLowerCase();
  if (q) list = list.filter(v => v.word.toLowerCase().indexOf(q) >= 0 || String(v.zh).indexOf(q) >= 0);
  return list;
}

function vocabGridHTML() {
  if (vocabView === 'today') {
    const n = Math.max(1, Number(state.goal.word) || 6);
    const q = todayQueue(n);
    if (!q.length) {
      return `<div class="card empty"><div class="e-ic">🏆</div><p>这 ${state.vocab.length} 个词都过了一遍。<br>去「全部」里挑几个回头复习吧。</p></div>`;
    }
    const dueN = q.filter(v => v.box > 0).length;
    return `
    <div class="vw-note">
      今天这 <b>${q.length}</b> 个词里，<b>${dueN}</b> 个到了复习日，<b>${q.length - dueN}</b> 个是新词。
      每天从不同话题各挑一个，比一口气背完整个话题记得牢。
    </div>
    <div class="vocab-grid">${q.map(vocabCard).join('')}</div>`;
  }

  const list = vocabFiltered();
  if (!list.length) {
    return `<div class="card empty"><div class="e-ic">🔍</div><p>没找到这个词。<br>换个拼写试试，或者切换话题。</p></div>`;
  }
  const show = list.slice(0, vocabPage * VOCAB_PAGE);
  const rest = list.length - show.length;
  return `
  <div class="vocab-grid">${show.map(vocabCard).join('')}</div>
  <div style="text-align:center;margin-top:18px">
    ${rest > 0
      ? `<button class="btn ghost" data-act="vmore">再显示 ${Math.min(VOCAB_PAGE, rest)} 个 · 还剩 ${rest} 个</button>`
      : `<span style="font-size:12px;color:var(--ink3)">已经到底了，共 ${list.length} 个词</span>`}
  </div>`;
}

function viewVocabWords() {
  const mastered = state.vocab.filter(v => v.box >= 3).length;
  return `
  <div class="vw-bar">
    <div class="seg vw-seg">
      <button class="seg-i ${vocabView === 'today' ? 'on' : ''}" data-act="vview" data-v="today">今日词</button>
      <button class="seg-i ${vocabView === 'all' ? 'on' : ''}" data-act="vview" data-v="all">全部 ${state.vocab.length}</button>
    </div>
    ${vocabView === 'all' ? `
    <div class="vw-search">
      <input type="search" id="vocabSearch" placeholder="搜单词或中文…" value="${esc(vocabQuery)}" autocomplete="off">
    </div>` : ''}
  </div>

  ${vocabView === 'all' ? `
  <div class="vw-chips">
    <button class="chip ${vocabFilter === 'all' ? 'on' : ''}" data-act="vfilter" data-v="all">全部话题</button>
    ${Object.keys(THEMES).map(k => `
      <button class="chip ${vocabFilter === k ? 'on' : ''}" data-act="vfilter" data-v="${k}">${THEMES[k].name}</button>`).join('')}
  </div>` : ''}

  <div id="vocabGrid">${vocabGridHTML()}</div>

  <div class="vw-foot">
    记忆节奏：选「不认识」明天再见；「模糊」1-2 天后；「认识」4 天、7 天、15 天，见满 5 次才算真正记住。${vocabView === 'all' ? `<br>已掌握 <b style="color:var(--green)">${mastered}</b> 个，还有 <b>${freshCount()}</b> 个没见过。` : ''}
  </div>`;
}

/* ---------- 拼写训练 ---------- */
function pickSpellQueue(n) {
  // 与词汇任务同源：先拼今天该见面的词，学完立刻拼，记忆最深
  return todayQueue(Math.max(1, n)).map(v => v.id);
}

function viewSpell() {
  const best = state.spell.best || 0;
  const hist = state.spell.history || [];
  const avg = hist.length ? Math.round(hist.reduce((a, b) => a + b.right / b.total, 0) / hist.length * 100) : 0;

  if (!spellSession) {
    const weak = weakWords();
    return `
    <div class="spell-wrap">
      <div class="spell-stage">
        <div style="font-size:38px;margin-bottom:8px">✍️</div>
        <h2 style="font-size:19px;font-weight:800;margin-bottom:6px">${Math.max(1, Number(state.goal.spell) || 5)} 个词，2 分钟</h2>
        <p style="font-size:13.5px;color:var(--ink2);line-height:1.65;margin-bottom:20px">
          点 <b>🔊 听发音</b>，把听到的词拼出来。<br>
          听不清就按「慢速」，也可以看中文和音标辅助。<br>
          KET 阅读 Part 5 是填空，<b style="color:var(--pink)">拼错一个字母就是 0 分</b>。
        </p>
        <button class="btn green" data-act="spstart" style="font-size:15px;padding:13px 30px">开始听写</button>
        ${weak.length ? `<button class="btn gray" data-act="spweak" style="margin-left:8px">只练错过的 ${weak.length} 个</button>` : ''}
        <div class="sp-foot">
          历史最佳连对 <b style="color:var(--blue)">${best}</b> 个
          ${hist.length ? ` · 平均正确率 <b style="color:var(--green)">${avg}%</b> · 已练 ${hist.length} 次` : ' · 还没练过'}
        </div>
        ${weak.length ? `<div class="sp-weak">
          有 <b>${weak.length}</b> 个词拼错过、还没连续拼对两次，会自动排进每天的听写；
          拼错一次隔 1 天、再隔 2 天、再隔 4 天回访，连对两次才回到正常复习。
        </div>` : ''}
      </div>
    </div>`;
  }

  if (spellSession.done) {
    const r = spellSession.results;
    const right = r.filter(x => x.ok).length;
    const badIds = r.filter(x => !x.ok).map(x => x.id);
    return `
    <div class="spell-wrap">
      <div class="spell-stage">
        <div style="font-size:40px;margin-bottom:6px">${right === r.length ? '🎉' : right >= Math.ceil(r.length / 2) ? '👍' : '💪'}</div>
        <div class="sp-result-num">${right} / ${r.length}</div>
        <p style="font-size:14px;color:var(--ink2);margin:8px 0 18px">
          ${right === r.length
            ? `全对！这 ${r.length} 个词可以往后排了。`
            : '错的已经记进错题本，明天会先来一次，之后隔 2 天、4 天再回访，连对两次才算过关。'}
        </p>
        <div style="display:flex;flex-direction:column;gap:7px;text-align:left;max-width:360px;margin:0 auto 20px">
          ${r.map(x => {
            const v = state.vocab.find(y => y.id === x.id);
            return `<div class="sp-rrow" style="background:${x.ok ? 'var(--green-soft)' : 'var(--pink-soft)'}">
              <span class="sp-rword" style="color:${x.ok ? '#0E9169' : '#D63B68'}">${esc(v.word)}</span>
              <span class="sp-rzh">${esc(v.zh)}</span>
              <button class="sp-rsay" data-act="say" data-w="${esc(v.word)}" title="听发音">🔊</button>
            </div>`;
          }).join('')}
        </div>
        ${badIds.length ? `<button class="btn" data-act="spretry" data-v="${badIds.join(',')}">再听写这 ${badIds.length} 个</button>
        <button class="btn gray" data-act="spstart" style="margin-left:8px">换一组</button>` : `<button class="btn" data-act="spstart">再来一组</button>`}
        <button class="btn gray" data-act="spclose" style="margin-left:8px">先到这</button>
      </div>
    </div>`;
  }

  const i = spellSession.i;
  const v = state.vocab.find(x => x.id === spellSession.ids[i]);

  return `
  <div class="spell-wrap">
    <div class="spell-stage">
      <div class="sp-bar">
        ${spellSession.ids.map((_, k) => {
          const res = spellSession.results[k];
          const cls = res ? (res.ok ? 'ok' : 'no') : (k === i ? 'cur' : '');
          return `<i class="${cls}"></i>`;
        }).join('')}
      </div>
      <div class="sp-idx">第 ${i + 1} / ${spellSession.ids.length} 个</div>
      <div class="sp-zh">${esc(v.zh)}</div>
      <div class="sp-ph">${esc(v.ph)}</div>
      <div class="sp-listen">
        <button class="sp-play" data-act="say" data-w="${esc(v.word)}" data-rate="0.9"><em>🔊</em> 听发音</button>
        <button class="sp-slow" data-act="say" data-w="${esc(v.word)}" data-rate="0.5">听不清？点这里慢速播放</button>
      </div>
      <div class="sp-hint">首字母：${v.word[0].toUpperCase()} · ${v.word.length} 个字母</div>
      <input class="sp-input" id="spInput" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="拼出来…">
      <div class="sp-fb" id="spFb"></div>
      <div class="sp-act">
        <button class="btn" data-act="spsubmit">确认</button>
        <button class="btn gray" data-act="spskip">不会，看答案</button>
      </div>
      <div class="sp-foot">回车也可以提交</div>
    </div>
  </div>`;
}

function startSpell() {
  const n = Math.max(1, Number(state.goal.spell) || 5);
  spellSession = { ids: pickSpellQueue(n), i: 0, results: [], done: false, locked: false, retry: false };
  render();
  setTimeout(() => { const el = $('#spInput'); if (el) el.focus(); }, 60);
  autoSayCurrent();
}

/* 当场重练：只拼刚才错的几个 */
function retrySpell(ids) {
  const list = String(ids || '').split(',').filter(id => state.vocab.some(v => v.id === id));
  if (!list.length) { startSpell(); return; }
  spellSession = { ids: list, i: 0, results: [], done: false, locked: false, retry: true };
  render();
  setTimeout(() => { const el = $('#spInput'); if (el) el.focus(); }, 60);
  autoSayCurrent();
}

/* 只练顽固词：拼错过、还没连对两次的 */
function startWeakSpell() {
  const n = Math.max(1, Number(state.goal.spell) || 5);
  const ids = weakWords().slice(0, n).map(v => v.id);
  if (!ids.length) { toast('没有待重听的词'); return; }
  retrySpell(ids.join(','));
}

/* 每个词出现时自动读一遍：这才是真正的「听写」 */
function autoSayCurrent() {
  if (!spellSession || spellSession.done) return;
  const v = state.vocab.find(x => x.id === spellSession.ids[spellSession.i]);
  if (!v) return;
  setTimeout(() => say(v.word, null, 0.9), 300);
}

function submitSpell(skip) {
  if (!spellSession || spellSession.done || spellSession.locked) return;
  const v = state.vocab.find(x => x.id === spellSession.ids[spellSession.i]);
  const input = $('#spInput');
  const ans = skip ? '' : (input.value || '').trim().toLowerCase();
  if (!skip && !ans) return;

  const ok = !skip && ans === v.word.toLowerCase();
  spellSession.locked = true;
  spellSession.results.push({ id: v.id, ok, mine: skip ? '' : (input ? input.value.trim() : '') });
  if (markOnce('spell', v.id)) bumpProgress('spell', 1);

  if (input) {
    input.classList.add(ok ? 'ok' : 'no');
    input.value = skip ? v.word : input.value;
  }
  const fb = $('#spFb');
  if (fb) {
    fb.textContent = ok ? '✓ 拼对了！' : `✗ 正确拼写是 ${v.word}`;
    fb.className = 'sp-fb ' + (ok ? 'ok' : 'no');
  }

  setTimeout(() => {
    spellSession.i++;
    spellSession.locked = false;
    if (spellSession.i >= spellSession.ids.length) finishSpell();
    else {
      render();
      setTimeout(() => { const el = $('#spInput'); if (el) el.focus(); }, 60);
      autoSayCurrent();
    }
  }, ok ? 720 : 1500);
}

/* 找出和正确拼写的具体差异，写进错题本 */
function spellDiff(mine, right) {
  const a = String(mine || '').trim().toLowerCase();
  const b = String(right || '').trim().toLowerCase();
  if (!b) return '';
  if (!a) return '整个词没写出来。先跟着读两遍，拆成音节再拼。';
  if (a === b) return '';

  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let s = 0;
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  const midA = a.slice(p, a.length - s);
  const midB = b.slice(p, b.length - s);

  if (!midA) return `少了 ${midB.length} 个字母：中间还差「${midB}」。`;
  if (!midB) return `多了 ${midA.length} 个字母：「${midA}」是多余的。`;
  if (midA.length === midB.length) return `第 ${p + 1} 个字母不对：应是「${midB}」，你写成了「${midA}」。`;
  return `中间写错了：你写「${midA}」，正确是「${midB}」。`;
}

/* 拼写错误自动进错题本，同一个词只留一条，累积错误次数 */
function recordSpellWrong(v, mine) {
  if (!Array.isArray(state.wrongs)) state.wrongs = [];
  const why = spellDiff(mine, v.word) || '拼写不对，注意字母顺序。';
  const exist = state.wrongs.find(x =>
    x.type === '拼写' && String(x.right).toLowerCase() === String(v.word).toLowerCase());

  if (exist) {
    exist.date = today();
    exist.mine = mine || '（没写出来）';
    exist.times = (exist.times || 1) + 1;
    exist.why = `${why}（已错 ${exist.times} 次）`;
  } else {
    state.wrongs.push({
      id: uid(), date: today(), type: '拼写',
      q: `听写：${v.zh}${v.ph ? ' ' + v.ph : ''}`,
      mine: mine || '（没写出来）',
      right: v.word,
      why,
      times: 1
    });
  }
}

function finishSpell() {
  const r = spellSession.results;
  const right = r.filter(x => x.ok).length;
  let streak = 0;
  r.forEach(x => { if (x.ok) { streak++; state.spell.best = Math.max(state.spell.best || 0, streak); } else streak = 0; });

  r.forEach(x => {
    const v = state.vocab.find(y => y.id === x.id);
    if (!v) return;
    v.spMiss = v.spMiss || 0;
    v.spOk = v.spOk || 0;
    v.seen = (v.seen || 0) + 1;

    if (x.ok) {
      v.box = Math.min(5, v.box + 1);
      if (v.spMiss > 0 && v.spOk < 2) {
        // 错词回访：拼对一次隔 2 天，再拼对一次隔 4 天，然后交回正常轮转
        v.spOk++;
        v.next = addDays(today(), v.spOk === 1 ? 2 : 4);
      } else {
        v.next = addDays(today(), BOX_GAP[v.box] || 1);
      }
    } else {
      v.spMiss++;
      v.spOk = 0;
      v.lastMiss = today();
      // 拼不出来就别继续挂着「已掌握」，最多降到第 2 档，不一路清零
      v.box = Math.max(1, Math.min(v.box, 2));
      v.next = addDays(today(), 1);
      recordSpellWrong(v, x.mine);
    }
  });

  if (!spellSession.retry) {
    state.spell.history.push({ date: today(), right, total: r.length });
    if (state.spell.history.length > 60) state.spell.history.shift();
  }

  spellSession.done = true;
  save();
  render();
}

/* ---------- 说写页 ---------- */
function viewWrite() {
  return `
  <div class="page-h">
    <div>
      <h1>说与写</h1>
      <p>${writeTab === 'write' ? 'KET 两篇小作文：25 词邮件 + 35 词看图故事' : '口语 Part 2 是看图说话，不是背话题'}</p>
    </div>
    <div class="seg">
      <button class="seg-i ${writeTab === 'write' ? 'on' : ''}" data-act="wtab" data-v="write">写作角</button>
      <button class="seg-i ${writeTab === 'speak' ? 'on' : ''}" data-act="wtab" data-v="speak">看图说话</button>
    </div>
  </div>
  ${writeTab === 'write' ? viewWriting() : viewSpeak()}`;
}

function countWords(s) {
  return (String(s).trim().match(/[A-Za-z][A-Za-z'’-]*/g) || []).length;
}

function viewWriting() {
  const t = WRITE_TASKS.find(x => x.id === writeSel);
  if (!t) {
    const doneMap = {};
    state.writings.forEach(w => doneMap[w.task] = w);
    return `
    <div style="padding:13px 16px;background:var(--blue-soft);border-radius:16px;font-size:12.5px;color:#1A63C9;line-height:1.65;margin-bottom:16px">
      <b>怎么写：</b>先照着句式把句子填满，再连起来读一遍。不用追求漂亮，先把「回答问题」写全 —— KET 写作是按内容点给分的。
    </div>
    <div style="display:flex;flex-direction:column;gap:11px">
      ${WRITE_TASKS.map(t => {
        const w = doneMap[t.id];
        return `
        <div class="wt-card" style="display:flex;align-items:center;gap:14px;padding:16px 18px;margin:0;cursor:pointer" data-act="wsel" data-v="${t.id}">
          <div style="width:42px;height:42px;flex:0 0 42px;border-radius:13px;display:grid;place-items:center;font-size:19px;background:${t.type === 'email' ? 'var(--blue-soft)' : 'var(--purple-soft)'}">
            ${t.type === 'email' ? '✉️' : '🖼️'}
          </div>
          <div style="flex:1;min-width:0">
            <div style="font-size:14.5px;font-weight:700">${esc(t.title)}</div>
            <div style="font-size:12px;color:var(--ink3);margin-top:2px">${t.type === 'email' ? '邮件 / 便条' : '看图写故事'} · 至少 ${t.minWords} 词${w ? ` · 已写 ${countWords(w.text)} 词` : ''}</div>
          </div>
          <div style="font-size:12px;color:${w ? 'var(--green)' : 'var(--blue)'};font-weight:700">${w ? '✓ 已写' : '开始 ›'}</div>
        </div>`;
      }).join('')}
    </div>`;
  }

  const prev = state.writings.filter(w => w.task === t.id).slice(-1)[0];
  return `
  <button class="btn gray sm" data-act="wback" style="margin-bottom:12px">‹ 换一个题目</button>
  <div class="wt-card">
    <div class="wt-label">题目要求 · 至少 ${t.minWords} 词</div>
    <div class="wt-prompt">${esc(t.prompt)}</div>
    ${t.pics ? `<div class="s-pic" style="text-align:center">${t.pics.join('&nbsp;&nbsp;→&nbsp;&nbsp;')}</div>` : ''}
    <div class="wt-label">要回答的点（一个都不能漏）</div>
    <ul class="wt-need">${t.need.map(n => `<li>${esc(n)}</li>`).join('')}</ul>
    <div class="wt-label">可以直接套的句子</div>
    <div class="wt-frames">${t.frames.map(f => `<span>${esc(f)}</span>`).join('')}</div>
    <textarea class="wt-area" id="wtArea" placeholder="${t.type === 'email' ? 'Dear Sam,  ...  Thanks for your email.  ...' : 'First, ...  Then ...  Finally, ...'}">${esc(prev ? prev.text : '')}</textarea>
    <div class="wt-meta">
      <span class="wt-count" id="wtCount">${countWords(prev ? prev.text : '')} 词 / 需 ${t.minWords} 词</span>
      <button class="btn sm" data-act="wsave" data-v="${t.id}" style="margin-left:auto">保存这一篇</button>
    </div>
  </div>`;
}

function viewSpeak() {
  const t = today();
  const doneToday = state.speaks[t] || [];
  return `
  <div style="padding:13px 16px;background:var(--pink-soft);border-radius:16px;font-size:12.5px;color:#B33A62;line-height:1.65;margin-bottom:16px">
    <b>怎么练：</b>先看这 5 句，把空格填成自己的 → 点「开始 30 秒」连续说，卡住别停，用 "um… well…" 顶过去 → 让家长用手机录下来回放听一遍。
  </div>
  <div class="speak-grid">
    ${SPEAK_CARDS.map((c, i) => {
      const done = doneToday.includes(c.id);
      return `
      <div class="s-card ${done ? 'done' : ''}" data-scard="${c.id}">
        <div class="s-head" data-act="stoggle" data-v="${c.id}">
          <div class="s-num">${done ? '✓' : (i + 1)}</div>
          <div style="flex:1;min-width:0">
            <b>${esc(c.title)}</b>
            <span>${done ? '今天已完成' : '点开看 5 个可套用的句子'}</span>
          </div>
          <div class="s-arrow">▾</div>
        </div>
        <div class="s-body">
          <div class="s-pic" style="text-align:center">${c.pics}</div>
          <ul class="s-tips">${c.tips.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
          <div class="s-act">
            <button class="btn sm pink" data-act="srec" data-v="${c.id}">开始 30 秒</button>
            <span class="s-timer" data-timer="${c.id}">00:30</span>
            <button class="btn sm ghost" data-act="sdone" data-v="${c.id}" style="margin-left:auto">说完了 ✓</button>
          </div>
        </div>
      </div>`;
    }).join('')}
  </div>`;
}

/* ---------- 错题本 ---------- */
function viewWrong() {
  const list = [...state.wrongs].sort((a, b) => (a.date < b.date ? 1 : -1));
  const byType = {};
  state.wrongs.forEach(w => byType[w.type] = (byType[w.type] || 0) + 1);

  return `
  <div class="page-h">
    <div>
      <h1>错题本</h1>
      <p>共 ${state.wrongs.length} 道${Object.keys(byType).length ? ' · ' + Object.keys(byType).map(k => k + ' ' + byType[k]).join(' · ') : ''}</p>
    </div>
    <button class="btn" data-act="wadd">＋ 记一道错题</button>
  </div>

  ${list.length === 0 ? `
    <div class="card empty">
      <div class="e-ic">📕</div>
      <p>还没有错题。<br>刚开始没关系，做到哪记到哪，错题本比多刷十套卷子有用。</p>
    </div>` : `
    <div style="padding:12px 16px;background:var(--orange-soft);border-radius:16px;font-size:12.5px;color:#A96A00;line-height:1.6;margin-bottom:14px">
      <b>拼写错的会自动记进来</b>，并算好差在哪几个字母。其余错题手动记三样：我选了什么、正确答案、为什么错——第三样最重要。
    </div>
    ${list.map(w => {
      const tc = { 阅读: '#2E8BFF', 语法: '#8468FF', 听力: '#FF9E2E', 拼写: '#FF6E9C', 写作: '#1CBB89' }[w.type] || '#2E8BFF';
      return `
      <div class="w-item">
        <button class="w-del" data-act="wdel" data-v="${w.id}">✕</button>
        <div class="w-head">
          <span class="w-type" style="background:${tc}1A;color:${tc}">${esc(w.type)}</span>
          <span class="w-date">${esc(w.date)}</span>
        </div>
        <div class="w-q">${esc(w.q)}</div>
        <div class="w-ans">
          <span class="w-a">${w.type === '拼写' ? '我写' : '我选'}：<b>${esc(w.mine)}</b></span>
          <span class="w-a ok">正确：<b>${esc(w.right)}</b></span>
        </div>
        <div class="w-why">💡 ${esc(w.why)}</div>
      </div>`;
    }).join('')}`}`;
}

/* ---------- 模考 ---------- */
function trendSVG() {
  const mocks = [...state.mocks].sort((a, b) => (a.date < b.date ? -1 : 1)).slice(-6);
  if (mocks.length === 0) return '';

  const W = 660, H = 200, PL = 40, PR = 14, PT = 16, PB = 26;
  const yMin = 100, yMax = 155;
  const x = i => mocks.length === 1 ? (W - PL - PR) / 2 + PL : PL + i * (W - PL - PR) / (mocks.length - 1);
  const y = v => PT + (1 - (v - yMin) / (yMax - yMin)) * (H - PT - PB);

  const grid = [120, 140].map(v => `
    <line x1="${PL}" y1="${y(v)}" x2="${W - PR}" y2="${y(v)}" stroke="${v === 140 ? '#B9E7D6' : '#EDF2FA'}" stroke-width="1" ${v === 140 ? 'stroke-dasharray="5 4"' : ''}/>
    <text x="${PL - 7}" y="${y(v) + 4}" text-anchor="end" font-size="10" fill="${v === 140 ? '#1CBB89' : '#9AA8C4'}">${v}</text>`).join('');

  const pts = mocks.map((m, i) => ({ x: x(i), y: y(mockScore(m).total), v: mockScore(m).total, d: m.date.slice(5) }));
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  return `
  <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto">
    ${grid}
    <path d="${path}" fill="none" stroke="#2E8BFF" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
    ${pts.map(p => `
      <circle cx="${p.x}" cy="${p.y}" r="4.5" fill="#fff" stroke="#2E8BFF" stroke-width="2.5"/>
      <text x="${p.x}" y="${p.y - 11}" text-anchor="middle" font-size="11" font-weight="700" fill="#2E8BFF">${p.v}</text>
      <text x="${p.x}" y="${H - 8}" text-anchor="middle" font-size="10" fill="#9AA8C4">${p.d}</text>`).join('')}
  </svg>`;
}

function viewMock() {
  const sorted = [...state.mocks].sort((a, b) => (a.date < b.date ? -1 : 1));
  const last = sorted[sorted.length - 1];
  const s = last ? mockScore(last) : null;
  const gap = s ? state.target - s.total : null;

  return `
  <div class="page-h">
    <div>
      <h1>模考成绩</h1>
      <p>${state.mocks.length ? `已记录 ${state.mocks.length} 次 · 目标 ${state.target} 分` : `目标 ${state.target} 分 · 还没模考过，正常`}</p>
    </div>
    <button class="btn" data-act="madd">＋ 录入一次模考</button>
  </div>

  ${!s ? `
  <div class="card empty" style="margin-bottom:14px">
    <div class="e-ic">📈</div>
    <p>现在还没有模考记录，这是对的。<br>
    零起步直接做真题只会打击信心 —— 先把词汇量拉到 300 以上，再开始测。</p>
    <div style="font-size:12.5px;color:var(--ink3);margin-top:14px;line-height:1.7">
      想先看看换算长什么样？点右上角「录入一次模考」，随便填一组数就行。
    </div>
  </div>` : `
  <div class="mock-top">
    <div class="card">
      <div class="sec-t"><h2>最近一次</h2><span>${esc(last.date)}</span></div>
      <div class="score-big">
        <b>${s.total}</b><span>/ 150</span>
      </div>
      <div class="lv-pill ${s.cls}">${s.level}</div>
      <div style="margin-top:14px;font-size:13px;color:var(--ink2);line-height:1.6">
        ${gap > 0
          ? `距目标 <b>${state.target}</b> 还差 <b style="color:var(--orange)">${gap}</b> 分。`
          : `已超过目标 <b>${state.target}</b> 分，接下来是稳住。`}
      </div>
    </div>
    <div class="card">
      <div class="sec-t"><h2>三部分拆解</h2></div>
      ${[
        { n: '阅读与写作', v: s.rw, raw: `${last.rw}/32`, c: '#2E8BFF' },
        { n: '听力', v: s.l, raw: `${last.l}/25`, c: '#1CBB89' },
        { n: '口语', v: s.s, raw: `${last.s}/20`, c: '#FF9E2E' }
      ].map(r => `
        <div class="m-row">
          <div class="nm">${r.n}</div>
          <div class="m-bar"><i style="width:${clamp((r.v - 100) / 50 * 100, 3, 100)}%;background:${r.c}"></i></div>
          <div class="m-sc" style="color:${r.c}">${r.v}</div>
          <div class="m-raw">${r.raw}</div>
        </div>`).join('')}
      <div style="margin-top:12px;font-size:11.5px;color:var(--ink3);line-height:1.6">
        分数按剑桥量表近似换算，只用于自评进度，不是官方成绩。
      </div>
    </div>
  </div>

  <div class="card" style="margin-bottom:14px">
    <div class="sec-t"><h2>总分趋势</h2><span>绿线 = 140 目标</span></div>
    ${trendSVG()}
  </div>`}

  ${sorted.length ? `
  <div class="card">
    <div class="sec-t"><h2>全部记录</h2></div>
    ${[...sorted].reverse().map(m => {
      const x = mockScore(m);
      return `
      <div class="m-row">
        <div class="nm" style="color:var(--ink2);font-weight:500">${esc(m.date)}</div>
        <div class="m-bar"><i style="width:${clamp((x.total - 100) / 50 * 100, 3, 100)}%;background:${x.total >= 140 ? '#1CBB89' : '#2E8BFF'}"></i></div>
        <div class="m-sc">${x.total}</div>
        <div class="m-raw">${m.rw}/${m.l}/${m.s}</div>
        <button class="w-del" style="position:static;opacity:1" data-act="mdel" data-v="${m.id}">✕</button>
      </div>`;
    }).join('')}
  </div>` : ''}`;
}

/* ---------- 家长面板 ---------- */
function advice() {
  const t = today();
  const due = dueVocab().length;
  const last = state.mocks.length ? mockScore([...state.mocks].sort((a, b) => (a.date < b.date ? -1 : 1)).slice(-1)[0]) : null;
  const week = [];
  for (let i = 0; i < 7; i++) week.push(doneCount(addDays(t, -i)));
  const weekTotal = week.reduce((a, b) => a + b, 0);
  const rate = weekTotal / 28;

  if (state.checkins.length < 3) {
    return '刚起步，先别看分数。这周只要做到一件事：连续 5 天完成任意 2 个任务，把「每天打开它」变成习惯。习惯立住了，后面才有得谈。';
  }
  if (rate < 0.5) {
    return `本周完成率 ${Math.round(rate * 100)}%，说明目标定高了。到下面「每日任务量」把词汇和拼写各调低 2 个，先把完成率拉回 70% 以上 —— 完成比完成得多重要。`;
  }
  if (due > 6) {
    return `有 ${due} 个词到了复习日还没见。别急着学新词，今晚花 5 分钟把这 ${due} 个过一遍 —— 词汇的进步在「重复」，不在「新增」。`;
  }
  if (!last) {
    return '词汇和拼写已经在跑了。这个时候可以开始每周做一次 10 分钟的阅读小测，让孩子第一次感受「考试长什么样」，不必算分。';
  }
  if (last.total < state.target) {
    const parts = [['阅读与写作', last.rw], ['听力', last.l], ['口语', last.s]];
    const lowest = parts.sort((a, b) => a[1] - b[1])[0];
    return `最近模考 ${last.total} 分，距 ${state.target} 还差 ${state.target - last.total} 分。三部分里最弱的是「${lowest[0]}」（${lowest[1]} 分），这周把额外的时间全放在这一项上，别再平均分配。`;
  }
  return `已经摸到 ${last.total} 分了，超过目标。接下来不要加新内容，只做两件事：保持每天 20 分钟的手感，以及每周一次完整模考稳住状态。`;
}

/* ---------- 家长：密码 ---------- */
function viewPin() {
  const conf = {
    set:     { icon: '🔐', title: '设置家长密码', sub: '4 位数字，只有家长知道' },
    confirm: { icon: '🔐', title: '再输一次',     sub: '确认刚才输入的密码' },
    enter:   { icon: '🔒', title: '家长验证',     sub: '输入 4 位密码' }
  }[pinStage] || { icon: '🔒', title: '家长验证', sub: '输入 4 位密码' };

  return `
  <div class="pin-wrap">
    <div class="pin-card">
      <div class="pin-lock">${conf.icon}</div>
      <h2>${conf.title}</h2>
      <p>${conf.sub}</p>
      <div class="pin-dots">
        ${[0, 1, 2, 3].map(i => `<i class="${i < pinBuf.length ? 'on' : ''}"></i>`).join('')}
      </div>
      <div class="pin-err ${pinErr ? 'on' : ''}">${esc(pinErr)}</div>
      ${(pinStage === 'enter' && pinFail >= 3)
        ? `<div class="pin-forgot-wrap"><button class="pin-forgot" data-act="pinforgot">忘记密码了？</button></div>`
        : ''}
      <div class="pin-pad">
        ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button data-act="pin" data-n="${n}">${n}</button>`).join('')}
        <span></span>
        <button data-act="pin" data-n="0">0</button>
        <button class="ghost" data-act="pindel">⌫</button>
      </div>
      <div class="pin-foot">
        ${pinStage === 'enter'
          ? '密码保存在这台设备上，孩子看不到家长面板里的设置和明细。'
          : '设好之后，孩子点「家长」只会看到密码键盘。'}
      </div>
    </div>
  </div>`;
}

function handlePin() {
  if (pinStage === 'set') {
    pinFirst = pinBuf;
    pinBuf = ''; pinStage = 'confirm'; pinErr = '';
    render();
    return;
  }
  if (pinStage === 'confirm') {
    if (pinBuf === pinFirst) {
      state.pin = hashPin(pinBuf);
      save();
      parentUnlocked = true;
      pinBuf = ''; pinFirst = ''; pinStage = 'enter'; pinErr = ''; pinFail = 0;
      render();
      toast('密码已设置');
    } else {
      pinBuf = ''; pinFirst = ''; pinStage = 'set';
      pinErr = '两次不一致，请重新设置';
      render();
    }
    return;
  }
  if (hashPin(pinBuf) === state.pin) {
    parentUnlocked = true;
    pinBuf = ''; pinErr = ''; pinFail = 0;
    render();
  } else {
    pinFail++;
    pinBuf = '';
    pinErr = pinFail >= 3 ? '密码不对。三次了，核对一下？' : '密码不对，再试一次';
    render();
  }
}

function viewParent() {
  if (!state.pin) {
    if (pinStage !== 'set' && pinStage !== 'confirm') pinStage = 'set';
    return viewPin();
  }
  if (!parentUnlocked) {
    if (pinStage !== 'enter') pinStage = 'enter';
    return viewPin();
  }
  return viewParentMain();
}

/* ---------- 自建词条 ---------- */
function addWords(theme, raw) {
  const lines = String(raw).split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  if (!lines.length) { toast('先输入要添加的单词'); return false; }

  let ok = 0, skip = 0;
  lines.forEach(line => {
    const parts = line.split(/[,，|\t]/).map(s => s.trim());
    const word = parts[0] || '';
    const zh = parts[1] || '';
    const ph = parts[2] || '';
    const ex = parts.slice(3).join('，');

    if (!/^[A-Za-z][A-Za-z0-9'’\- ]*$/.test(word) || !zh) { skip++; return; }
    if (state.vocab.some(v => v.word.toLowerCase() === word.toLowerCase())) { skip++; return; }

    state.vocab.push({
      id: 'u' + uid(), theme, word, ph, zh, ex,
      box: 0, next: '', seen: 0, custom: true
    });
    ok++;
  });

  if (ok) save();
  if (skip) toast(ok ? `加了 ${ok} 个，跳过 ${skip} 个` : `跳过 ${skip} 个：格式不对或已经存在`);
  else if (ok) toast(`已添加 ${ok} 个词`);
  return true;
}

function openAddWord() {
  const keys = Object.keys(THEMES);
  modal('添加单词', `
    <div class="fld">
      <label>归到哪个话题</label>
      <select id="awTheme">
        ${keys.map(k => `<option value="${k}" ${k === 'basic' ? 'selected' : ''}>${THEMES[k].name}</option>`).join('')}
      </select>
    </div>
    <div class="fld">
      <label>每行一个词</label>
      <textarea id="awText" style="min-height:150px;font-family:ui-monospace,Menlo,monospace;font-size:13px" placeholder="apple, 苹果&#10;bike, 自行车, /baɪk/, I ride my bike to school.&#10;library|图书馆"></textarea>
    </div>
    <div style="font-size:12px;color:var(--ink3);line-height:1.7">
      最简格式 <b>单词, 中文</b> 就行，音标和例句可以省略。<br>
      逗号、顿号、竖线都能分隔；已经存在的词会自动跳过。
    </div>
  `, () => {
    return addWords($('#awTheme').value, $('#awText').value);
  }, '添加');
}

/* ---------- 家长：主面板 ---------- */
function viewParentMain() {
  const t = today();
  const tasks = getTasks();
  let weekTotal = 0;
  for (let i = 0; i < 7; i++) weekTotal += doneCount(addDays(t, -i));
  const rate = Math.round(weekTotal / 28 * 100);
  const last = state.mocks.length ? mockScore([...state.mocks].sort((a, b) => (a.date < b.date ? -1 : 1)).slice(-1)[0]) : null;

  const modStat = tasks.map(x => {
    let val = 0, tgt = 0, hit = 0;
    for (let i = 0; i < 7; i++) {
      const d = addDays(t, -i);
      const pv = progOf(d)[x.key] || 0;
      val += pv;
      tgt += x.target;
      if (pv >= x.target) hit++;
    }
    return { ...x, val, tgt, hit, pct: tgt ? Math.min(100, val / tgt * 100) : 0 };
  }).sort((a, b) => a.pct - b.pct);

  const rows = [];
  for (let i = 0; i < 14; i++) {
    const d = addDays(t, -i);
    rows.push({ d, p: progOf(d), done: doneCount(d), isToday: d === t });
  }

  const cell = (val, target) => val >= target
    ? `<span class="ok">${val}</span>`
    : `<span class="${val > 0 ? 'part' : 'zero'}">${val}<i>/${target}</i></span>`;

  return `
  <div class="page-h">
    <div>
      <h1>家长面板</h1>
      <p>数据只存在这台设备上，不上传 · 已解锁</p>
    </div>
    <button class="btn sm gray" data-act="lock">锁定</button>
  </div>

  <div class="p-grid">
    <div class="p-box"><b>${weekTotal}<small style="font-size:13px;color:var(--ink3)">/28</small></b><span>本周完成任务</span></div>
    <div class="p-box"><b style="color:${rate >= 70 ? 'var(--green)' : rate >= 40 ? 'var(--orange)' : 'var(--pink)'}">${rate}%</b><span>本周完成率</span></div>
    <div class="p-box"><b>${state.vocab.filter(v => v.box >= 3).length}</b><span>已掌握词汇</span></div>
    <div class="p-box"><b style="color:var(--blue)">${last ? last.total : '—'}</b><span>最近模考分</span></div>
  </div>

  <div class="advice" style="margin-bottom:14px">
    <div class="ai">💡</div>
    <div>
      <b>本周只做这一件事</b>
      <p>${advice()}</p>
    </div>
  </div>

  <div class="card" style="margin-bottom:14px">
    <div class="sec-t"><h2>7 天各模块完成量</h2><span>实际 / 目标</span></div>
    ${modStat.map(x => `
      <div class="m-row">
        <div class="nm">${x.icon} ${x.noun}</div>
        <div class="m-bar"><i style="width:${x.pct}%;background:${x.pct < 50 ? '#FF6E9C' : x.pct < 80 ? '#FF9E2E' : '#1CBB89'}"></i></div>
        <div class="m-sc" style="color:var(--ink2);width:auto;font-size:12.5px">${Math.round(x.val)}<span style="color:var(--ink3);font-weight:500">/${x.tgt}</span></div>
      </div>`).join('')}
    <div style="margin-top:12px;font-size:12px;color:var(--ink3);line-height:1.6">
      这是 7 天累计的实际完成量，不是达标天数。做到八成就已经是好节奏了。
    </div>
  </div>

  <div class="card" style="margin-bottom:14px">
    <div class="sec-t"><h2>每日任务量</h2><span>改完立即生效 · 约 ${totalMins()} 分钟/天</span></div>
    ${Object.keys(GOAL_RANGE).map(k => {
      const r = GOAL_RANGE[k];
      const def = TASK_DEF.find(x => x.key === k);
      const v = state.goal[k];
      return `
      <div class="set-row">
        <div>
          <label>${r.label}</label>
          <div class="sub">${r.min} - ${r.max} ${def.unit}，当前 ${v} ${def.unit}</div>
        </div>
        <div class="num-ctl">
          <button data-act="goal" data-v="${k}" data-s="-1" ${v <= r.min ? 'disabled' : ''}>−</button>
          <b>${v}</b>
          <button data-act="goal" data-v="${k}" data-s="1" ${v >= r.max ? 'disabled' : ''}>+</button>
        </div>
      </div>`;
    }).join('')}
    <div class="set-hint">调整的是每天的目标量。已经记录的实际进度不会清零，只是完成标准变了。</div>
  </div>

  <div class="card" style="margin-bottom:14px">
    <div class="sec-t"><h2>词库</h2><span>共 ${state.vocab.length} 词 · 未学 ${freshCount()}</span></div>
    <div class="set-row">
      <div>
        <label>添加自己的词</label>
        <div class="sub">老师布置的词、错题里的生词，都能加进来</div>
      </div>
      <button class="btn sm" data-act="addword">＋ 添加单词</button>
    </div>
    <div class="set-row">
      <div>
        <label>已掌握</label>
        <div class="sub">见满 5 次、真正记住的词</div>
      </div>
      <b style="font-size:16px;color:var(--green)">${state.vocab.filter(v => v.box >= 5).length}</b>
    </div>
    <div class="set-row">
      <div>
        <label>自建词条</label>
        <div class="sub">你自己加的，和内置词库一起排复习</div>
      </div>
      <b style="font-size:16px;color:var(--blue)">${state.vocab.filter(v => v.custom).length}</b>
    </div>
    <div class="set-hint">内置词库按 KET 官方话题分组，每天只按家长设定的数量往后排，不会一次全推给孩子。</div>
  </div>

  <div class="card" style="margin-bottom:14px">
    <div class="sec-t"><h2>最近 14 天明细</h2><span>实际 / 目标</span></div>
    <div class="ptable">
      <div class="prow ph">
        <span>日期</span>
        ${tasks.map(x => `<span>${x.noun === '听力/阅读' ? '听力' : x.noun}</span>`).join('')}
        <span>完成</span>
      </div>
      ${rows.map(r => `
        <div class="prow ${r.isToday ? 'today' : ''}">
          <span class="dt">${r.d.slice(5)}</span>
          ${tasks.map(x => cell(r.p[x.key] || 0, x.target)).join('')}
          <span class="sum ${r.done >= 4 ? 'ok' : ''}">${r.done}<i>/4</i></span>
        </div>`).join('')}
    </div>
    <div class="set-hint">绿色 = 当天达标；橙色 = 做了一部分；灰色 <b>0/6</b> = 那天没动。</div>
  </div>

  <div class="card">
    <div class="sec-t"><h2>设置</h2></div>
    <div class="set-row">
      <div><label>考试日期</label><div class="sub">决定倒计时和阶段判断</div></div>
      <input type="date" id="setDate" value="${state.examDate}">
    </div>
    <div class="set-row">
      <div><label>目标分</label><div class="sub">120 通过 · 133 良好 · 140 优秀</div></div>
      <input type="number" id="setTarget" value="${state.target}" min="100" max="150">
    </div>
    <div class="set-row">
      <div><label>当前阶段</label><div class="sub">影响首页的路线提示</div></div>
      <select id="setStage">
        <option value="zero" ${state.stage === 'zero' ? 'selected' : ''}>零起步</option>
        <option value="flyers" ${state.stage === 'flyers' ? 'selected' : ''}>考过剑桥少儿 Flyers</option>
        <option value="a1" ${state.stage === 'a1' ? 'selected' : ''}>已有 A1 基础</option>
      </select>
    </div>
    <div class="set-row">
      <div><label>家长密码</label><div class="sub">重新设置需要先验证，可随时更换</div></div>
      <button class="btn sm gray" data-act="repin">修改密码</button>
    </div>
    <div class="set-row">
      <div><label>数据</label><div class="sub">导出备份，或从头开始</div></div>
      <div style="display:flex;gap:8px">
        <button class="btn sm gray" data-act="export">导出</button>
        <button class="btn sm gray" data-act="reset" style="color:var(--pink)">清空</button>
      </div>
    </div>
  </div>`;
}

/* ---------- 事件 ---------- */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  const v = el.dataset.v;

  if (act === 'go') { go(v); return; }

  /* ----- 家长密码 ----- */
  if (act === 'pin') {
    if (pinBuf.length >= 4) return;
    pinBuf += el.dataset.n;
    if (pinBuf.length === 4) { setTimeout(handlePin, 150); }
    else { render(); }
    return;
  }

  if (act === 'pindel') {
    pinBuf = pinBuf.slice(0, -1);
    pinErr = '';
    render();
    return;
  }

  if (act === 'pinforgot') {
    modal('忘记密码了？', `
      <p style="font-size:13.5px;color:var(--ink2);line-height:1.75">
        密码是用单向加密存的，看不到原文，也没法找回。<br>
        唯一的办法是清空这台设备上的学习数据，重新设置密码。<br><br>
        如果只是换了手机或浏览器，建议先在能进去的设备上「导出」备份。
      </p>`, () => {
      state = seed();
      parentUnlocked = false;
      pinBuf = ''; pinFirst = ''; pinStage = 'set'; pinErr = '';
      save(); render();
      toast('已清空，请重新设置密码');
    }, '清空并重设');
    return;
  }

  if (act === 'lock') {
    parentUnlocked = false;
    pinBuf = ''; pinStage = 'enter'; pinErr = ''; pinFail = 0;
    go('home');
    toast('家长面板已锁定');
    return;
  }

  if (act === 'repin') {
    parentUnlocked = false;
    pinBuf = ''; pinFirst = ''; pinStage = 'set'; pinErr = ''; pinFail = 0;
    render();
    return;
  }

  if (act === 'goal') {
    const r = GOAL_RANGE[v];
    const cur = state.goal[v] || r.min;
    state.goal[v] = clamp(cur + Number(el.dataset.s), r.min, r.max);
    save();
    render();
    return;
  }

  if (act === 'addword') { openAddWord(); return; }

  if (act === 'task') {
    const t = today();
    const tk = getTasks().find(x => x.key === v);
    if (!tk) return;
    const val = progOf(t)[v] || 0;
    if (val >= tk.target) {
      setProgress(v, 0);
    } else {
      setProgress(v, tk.target);
      const r = el.getBoundingClientRect();
      sparkle(r.left + r.width / 2, r.top);
      if (doneCount(t) >= 4) toast('4 个全做完了，今天的任务清空 🎉');
    }
    save();
    render();
    return;
  }

  if (act === 'tadj') {
    openTaskModal(v);
    return;
  }

  if (act === 'tstep') {
    bumpProgress(v, Number(el.dataset.s));
    const num = document.getElementById('tmNum');
    if (num) num.textContent = progOf(today())[v] || 0;
    return;
  }

  if (act === 'tfull') {
    const tk = getTasks().find(x => x.key === v);
    if (tk) setProgress(v, tk.target);
    const num = document.getElementById('tmNum');
    if (num) num.textContent = tk ? tk.target : 0;
    toast('记为完成');
    return;
  }

  if (act === 'taskgo') {
    const k = el.dataset.k;
    if (v === 'vocab') vocabTab = (k === 'spell') ? 'spell' : 'words';
    if (v === 'write') writeTab = 'write';
    go(v);
    return;
  }

  if (act === 'say') { say(el.dataset.w, el, Number(el.dataset.rate)); return; }
  if (act === 'vopen') { openWord(v); return; }
  if (act === 'mclose') { closeModal(); return; }

  if (act === 'vtab') { vocabTab = v; render(); return; }
  if (act === 'vfilter') { vocabFilter = v; vocabPage = 1; render(); return; }
  if (act === 'vview') { vocabView = v; vocabPage = 1; render(); return; }
  if (act === 'vmore') {
    vocabPage++;
    const g = $('#vocabGrid');
    if (g) g.innerHTML = vocabGridHTML();
    return;
  }

  if (act === 'vlv') {
    setVocabLevel(v, Number(el.dataset.lv));
    if (markOnce('word', v)) bumpProgress('word', 1);
    const r = el.getBoundingClientRect();
    if (Number(el.dataset.lv) === 3) sparkle(r.left + r.width / 2, r.top);
    const openId = wordModalId;
    render();
    if (openId) openWord(openId);   // 弹窗开着就地刷新，不打断
    return;
  }

  if (act === 'spstart') { startSpell(); return; }
  if (act === 'spretry') { retrySpell(v); return; }
  if (act === 'spweak') { startWeakSpell(); return; }
  if (act === 'spsubmit') { submitSpell(false); return; }
  if (act === 'spskip') { submitSpell(true); return; }
  if (act === 'spclose') { spellSession = null; render(); return; }

  if (act === 'wtab') { writeTab = v; render(); return; }
  if (act === 'wsel') { writeSel = v; render(); return; }
  if (act === 'wback') { writeSel = null; render(); return; }

  if (act === 'wsave') {
    const area = $('#wtArea');
    const text = (area.value || '').trim();
    const task = WRITE_TASKS.find(x => x.id === v);
    const n = countWords(text);
    if (!text) { toast('还没写内容'); return; }
    if (n < task.minWords) { toast(`还差 ${task.minWords - n} 个词，再补两句`); return; }
    state.writings.push({ id: uid(), date: today(), task: v, text });
    bumpProgress('write', 1);
    save();
    toast('保存好了，这篇留着以后对比');
    writeSel = null;
    render();
    return;
  }

  if (act === 'stoggle') {
    const card = document.querySelector(`[data-scard="${v}"]`);
    if (card) card.classList.toggle('open');
    return;
  }

  if (act === 'srec') {
    const card = el.closest('.s-card');
    if (card) card.classList.add('open');
    const tEl = document.querySelector(`[data-timer="${v}"]`);
    let left = 30;
    clearInterval(timers[v]);
    if (tEl) tEl.textContent = '00:30';
    el.disabled = true;
    el.textContent = '正在说…';
    timers[v] = setInterval(() => {
      left--;
      if (tEl) tEl.textContent = '00:' + pad(Math.max(0, left));
      if (left <= 0) {
        clearInterval(timers[v]);
        if (tEl) tEl.textContent = '时间到';
        el.disabled = false;
        el.textContent = '再来 30 秒';
      }
    }, 1000);
    return;
  }

  if (act === 'sdone') {
    clearInterval(timers[v]);
    const t = today();
    if (!state.speaks[t]) state.speaks[t] = [];
    if (!state.speaks[t].includes(v)) {
      state.speaks[t].push(v);
      bumpProgress('write', 1);
    }
    save();
    const r = el.getBoundingClientRect();
    sparkle(r.left + r.width / 2, r.top);
    render();
    toast('记下了，说一次就有一次的用处');
    return;
  }

  if (act === 'wadd') {
    modal('记一道错题', `
      <div class="fld"><label>题型</label>
        <select id="fType"><option>阅读</option><option>语法</option><option>听力</option><option>拼写</option><option>写作</option></select>
      </div>
      <div class="fld"><label>题目（原文或关键句）</label><input id="fQ" placeholder="She ___ to school by bike every day."></div>
      <div class="fld-row">
        <div class="fld"><label>我选的</label><input id="fMine" placeholder="go"></div>
        <div class="fld"><label>正确答案</label><input id="fRight" placeholder="goes"></div>
      </div>
      <div class="fld"><label>为什么错（一句话）</label><input id="fWhy" placeholder="第三人称单数动词要加 s"></div>
      <button class="btn gray sm" data-act="wdemo">填个示例看看</button>
    `, () => {
      const q = $('#fQ').value.trim();
      if (!q) { toast('题目没填'); return false; }
      state.wrongs.push({
        id: uid(), date: today(), type: $('#fType').value,
        q, mine: $('#fMine').value.trim() || '—',
        right: $('#fRight').value.trim() || '—',
        why: $('#fWhy').value.trim() || '还没想明白，回头再看'
      });
      save(); render(); toast('记下了');
    });
    return;
  }

  if (act === 'wdemo') {
    $('#fType').value = '语法';
    $('#fQ').value = 'She ______ to school by bike every day.';
    $('#fMine').value = 'go';
    $('#fRight').value = 'goes';
    $('#fWhy').value = '第三人称单数要加 s';
    return;
  }

  if (act === 'wdel') {
    state.wrongs = state.wrongs.filter(w => w.id !== v);
    save(); render();
    return;
  }

  if (act === 'madd') {
    modal('录入一次模考', `
      <div class="fld"><label>日期</label><input type="date" id="mDate" value="${today()}"></div>
      <div class="fld"><label>阅读与写作 · 答对题数（满分 32）</label><input type="number" id="mRW" min="0" max="32" placeholder="20"></div>
      <div class="fld"><label>听力 · 答对题数（满分 25）</label><input type="number" id="mL" min="0" max="25" placeholder="17"></div>
      <div class="fld"><label>口语 · 自评（满分 20）</label><input type="number" id="mS" min="0" max="20" placeholder="10"></div>
      <div style="font-size:12px;color:var(--ink3);line-height:1.6;background:var(--line2);padding:10px 12px;border-radius:11px">
        填原始分就好，系统会自动换算成剑桥量表分。120 通过，140 优秀。
      </div>
    `, () => {
      const rw = clamp(Number($('#mRW').value) || 0, 0, 32);
      const l = clamp(Number($('#mL').value) || 0, 0, 25);
      const s = clamp(Number($('#mS').value) || 0, 0, 20);
      state.mocks.push({ id: uid(), date: $('#mDate').value || today(), rw, l, s });
      save(); render(); toast('录好了');
    });
    return;
  }

  if (act === 'mdel') {
    state.mocks = state.mocks.filter(m => m.id !== v);
    save(); render();
    return;
  }

  if (act === 'export') {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `ket-workbench-${today()}.json`;
    a.click();
    toast('已导出');
    return;
  }

  if (act === 'reset') {
    modal('清空全部数据？', '<p style="font-size:14px;color:var(--ink2);line-height:1.7">打卡、词汇进度、错题、模考、作文都会被删掉，而且找不回来。建议先「导出」备份。</p>', () => {
      state = seed();
      save(); render(); toast('已重置');
    }, '确认清空');
    return;
  }
});

/* 输入类 */
document.addEventListener('input', e => {
  if (e.target.id === 'vocabSearch') {
    vocabQuery = e.target.value;
    vocabPage = 1;
    const g = $('#vocabGrid');
    if (g) g.innerHTML = vocabGridHTML();
    return;
  }
  if (e.target.id === 'wtArea') {
    const task = WRITE_TASKS.find(x => x.id === writeSel);
    const n = countWords(e.target.value);
    const el = $('#wtCount');
    if (el && task) {
      el.textContent = `${n} 词 / 需 ${task.minWords} 词`;
      el.className = 'wt-count ' + (n >= task.minWords ? 'ok' : n > 0 ? 'over' : '');
    }
  }
});

document.addEventListener('keydown', e => {
  if (e.target.id === 'spInput' && e.key === 'Enter') {
    e.preventDefault();
    submitSpell(false);
  }
});

document.addEventListener('change', e => {
  if (e.target.id === 'setDate') {
    state.examDate = e.target.value || state.examDate;
    save(); render(); toast('考试日期已更新');
  }
  if (e.target.id === 'setTarget') {
    state.target = clamp(Number(e.target.value) || 140, 100, 150);
    save(); render();
  }
  if (e.target.id === 'setStage') {
    state.stage = e.target.value;
    save();
  }
});

/* ---------- 启动 ---------- */
const hashParts = (location.hash || '').replace('#', '').split('/');
if (ROUTES.some(r => r.id === hashParts[0])) route = hashParts[0];
if (route === 'vocab' && ['words', 'spell'].includes(hashParts[1])) vocabTab = hashParts[1];
if (route === 'vocab' && hashParts[2] === 'all') vocabView = 'all';
if (route === 'write' && ['write', 'speak'].includes(hashParts[1])) writeTab = hashParts[1];
if (route === 'write' && hashParts[1] === 'write' && hashParts[2]) writeSel = hashParts[2];
render();

/* 诊断：访问 ?diag 时把溢出元素写进 title */
if (location.search.includes('diag')) {
  setTimeout(() => {
    const vw = document.documentElement.clientWidth;
    const out = [];
    document.querySelectorAll('body *').forEach(el => {
      const r = el.getBoundingClientRect();
      if (r.right > vw + 1) {
        out.push((el.className || el.tagName) + '|w' + Math.round(r.width) + '|r' + Math.round(r.right));
      }
    });
    document.title = `DIAG vw=${vw} sw=${document.body.scrollWidth} n=${out.length} :: ` + out.slice(0, 8).join(' ; ');
  }, 300);
}
