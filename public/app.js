'use strict';
/* 反思墙 · 前端单页应用（零依赖） */

const MOODS = {
  happy: { label: '开心', emoji: '😊' },
  calm: { label: '平静', emoji: '🌿' },
  grateful: { label: '感恩', emoji: '🙏' },
  hopeful: { label: '期待', emoji: '✨' },
  proud: { label: '骄傲', emoji: '🌟' },
  tired: { label: '疲惫', emoji: '🫠' },
  lost: { label: '迷茫', emoji: '🌫️' },
  anxious: { label: '焦虑', emoji: '🌀' },
  sad: { label: '难过', emoji: '🌧️' },
  angry: { label: '生气', emoji: '🔥' },
};
const PERIOD_LABEL = { day: '日反思', month: '月反思', year: '年反思' };
const TABS = [
  { key: 'wall', label: '反思墙', hash: '#/wall', ico: '🧱' },
  { key: 'write', label: '写反思', hash: '#/write', ico: '✍️' },
  { key: 'growth', label: '成长轨迹', hash: '#/growth', ico: '🌱' },
  { key: 'capsules', label: '时间胶囊', hash: '#/capsules', ico: '⏳' },
  { key: 'summaries', label: '反思总结', hash: '#/summaries', ico: '📜' },
  { key: 'me', label: '我的', hash: '#/me', ico: '🪞' },
];
const BOTTOM_KEYS = ['wall', 'write', 'growth', 'capsules', 'me'];

/* 每日主题色：周一粉 周二黄 周三蓝 周四绿 周五红 周六橙 周日淡彩混搭 */
const WEEKDAYS = [
  { key: 'sun', name: '周日', emoji: '🌈', tip: '把这一周的点滴轻轻收好，给日子收个尾。', quote: '吾日三省吾身。', quoteFrom: '论语' },
  { key: 'mon', name: '周一', emoji: '🌸', tip: '新的一周，从温柔地对待自己开始。', quote: '慢慢来，比较快。', quoteFrom: '日常自省' },
  { key: 'tue', name: '周二', emoji: '🌻', tip: '给今天一点明亮的小鼓励。', quote: '日拱一卒，功不唐捐。', quoteFrom: '胡适' },
  { key: 'wed', name: '周三', emoji: '💙', tip: '走到一半啦，深呼吸，让心静下来。', quote: '心静即声淡，其间无古今。', quoteFrom: '白居易' },
  { key: 'thu', name: '周四', emoji: '🌿', tip: '像植物一样，悄悄生长一点点。', quote: '不积跬步，无以至千里。', quoteFrom: '荀子' },
  { key: 'fri', name: '周五', emoji: '🍓', tip: '把这一周的热烈与勇敢记下来。', quote: '知不足，然后能自反也。', quoteFrom: '礼记' },
  { key: 'sat', name: '周六', emoji: '🍊', tip: '慢下来，收藏生活里的暖意。', quote: '静而后能安，安而后能虑。', quoteFrom: '大学' },
];
function dayInfo(input) {
  const d = input ? new Date(input) : new Date();
  const wd = Number.isNaN(d.getTime()) ? new Date().getDay() : d.getDay();
  return Object.assign({ wd }, WEEKDAYS[wd]);
}

const state = {
  me: null,
  ai: false,
  feedPeriod: '',
  feedSort: 'latest',
  compose: null,
  summaryPeriod: 'month',
  summaryKey: '',
  authMode: 'login',
  lastView: '',
};

/* ---------------- 基础工具 ---------------- */
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
async function api(path, options = {}) {
  const init = { method: options.method || 'GET', headers: {}, credentials: 'same-origin' };
  if (options.body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(options.body);
  }
  const resp = await fetch(path, init);
  let data = {};
  try { data = await resp.json(); } catch { data = {}; }
  if (!resp.ok) {
    if (resp.status === 401) state.me = null;
    throw new Error(data.error || `请求失败（${resp.status}）`);
  }
  return data;
}
let toastTimer = null;
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
}
function fmtDate(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
}
function fmtTime(ts) {
  const diff = Date.now() - ts;
  if (diff < 60000) return '刚刚';
  if (diff < 3600000) return Math.floor(diff / 60000) + ' 分钟前';
  if (diff < 86400000) return Math.floor(diff / 3600000) + ' 小时前';
  if (diff < 7 * 86400000) return Math.floor(diff / 86400000) + ' 天前';
  return fmtDate(ts);
}
function isoDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function showModal(html) {
  const m = document.getElementById('modal');
  m.innerHTML = html;
  m.classList.remove('hidden');
}
function hideModal() {
  const m = document.getElementById('modal');
  m.classList.add('hidden');
  m.innerHTML = '';
}
function compressImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const max = 1280;
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        const scale = Math.min(1, max / Math.max(w, h));
        w = Math.max(1, Math.round(w * scale));
        h = Math.max(1, Math.round(h * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => reject(new Error('图片读取失败'));
      img.src = reader.result;
    };
    reader.onerror = () => reject(new Error('图片读取失败'));
    reader.readAsDataURL(file);
  });
}

function avatarHtml(u, cls = '', size = 0) {
  const initial = esc(((u && u.nickname) || '匿').slice(0, 1));
  const style = size ? ` style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.42)}px"` : '';
  if (u && u.avatar) return `<img class="avatar img ${cls}" src="${esc(u.avatar)}" alt="" data-initial="${initial}"${style} />`;
  return `<div class="avatar ${cls}"${style}>${initial}</div>`;
}
/* 头像图片万一加载失败，自动退回首字头像，不出现空白圆圈 */
document.addEventListener('error', (e) => {
  const img = e.target;
  if (!img || img.tagName !== 'IMG' || !img.classList.contains('avatar')) return;
  const div = document.createElement('div');
  div.className = img.className.replace(/\bimg\b/g, '').replace(/\s+/g, ' ').trim();
  div.textContent = img.dataset.initial || '匿';
  if (img.getAttribute('style')) div.setAttribute('style', img.getAttribute('style'));
  img.replaceWith(div);
}, true);
function compressAvatar(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const iw = img.naturalWidth || img.width;
        const ih = img.naturalHeight || img.height;
        const side = Math.min(iw, ih);
        const out = Math.min(320, side);
        const canvas = document.createElement('canvas');
        canvas.width = out; canvas.height = out;
        canvas.getContext('2d').drawImage(img, (iw - side) / 2, (ih - side) / 2, side, side, 0, 0, out, out);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => reject(new Error('图片读取失败'));
      img.src = reader.result;
    };
    reader.onerror = () => reject(new Error('图片读取失败'));
    reader.readAsDataURL(file);
  });
}

/* ---------------- 反思卡片 ---------------- */
function commentsHtml(r, comments) {
  const list = comments.length
    ? comments.map((c) => {
        const ava = c.author.id
          ? `<a class="ava-link" href="#/user/${c.author.id}" title="看看 TA 的主页">${avatarHtml(c.author, c.author.anonymous ? 'gold' : 'green', 24)}</a>`
          : avatarHtml(c.author, c.author.anonymous ? 'gold' : 'green', 24);
        const name = c.author.id
          ? `<a class="author-link" href="#/user/${c.author.id}">${esc(c.author.nickname)}</a>`
          : esc(c.author.nickname);
        return `<div class="comment">
        ${ava}
        <div class="comment-body">
          <div class="comment-head"><b>${name}</b>${c.author.anonymous ? '<span class="badge anon">匿名</span>' : ''}<span>${fmtTime(c.createdAt)}</span></div>
          <div class="comment-text">${esc(c.content)}</div>
        </div>
      </div>`;
      }).join('')
    : '<div class="small muted">还没有回应，来做第一个给 TA 温暖的人。</div>';
  return `${list}
    <form class="comment-form" data-comment-form="${r.id}">
      <input class="input" name="content" placeholder="写一句温暖的回应…" maxlength="500" autocomplete="off" />
      <label class="comment-anon"><input type="checkbox" name="anonymous" /> 匿名</label>
      <button class="btn btn-sm btn-accent" type="submit">发送</button>
    </form>`;
}

function reflectionCard(r, opts = {}) {
  const mood = r.mood && MOODS[r.mood] ? MOODS[r.mood] : null;
  const wdInfo = dayInfo(r.createdAt);
  const showActions = r.isPublic && !opts.plain;
  const actions = [];
  if (showActions) {
    actions.push(`<button class="act-btn light ${r.iLit ? 'on' : ''}" data-action="react" data-id="${r.id}" data-type="light">✦ 点亮${r.lights ? ' ' + r.lights : ''}</button>`);
    actions.push(`<button class="act-btn hug ${r.iHugged ? 'on' : ''}" data-action="react" data-id="${r.id}" data-type="hug">🤗 抱抱${r.hugs ? ' ' + r.hugs : ''}</button>`);
    actions.push(`<button class="act-btn" data-action="comments" data-id="${r.id}">💬 回应${r.commentCount ? ' ' + r.commentCount : ''}</button>`);
  }
  if (r.mine && !opts.plain) actions.push(`<span class="spacer"></span><button class="act-btn danger" data-action="del-reflection" data-id="${r.id}">删除</button>`);
  const canLink = !r.isAnonymous && !!r.author.id;
  const avaHtml = canLink
    ? `<a class="ava-link" href="#/user/${r.author.id}" title="看看 TA 的主页">${avatarHtml(r.author)}</a>`
    : avatarHtml(r.author, r.isAnonymous ? 'gold' : '');
  const nameHtml = canLink
    ? `<a class="author-link" href="#/user/${r.author.id}">${esc(r.author.nickname)}</a>`
    : esc(r.author.nickname);
  return `<article class="card reflection" data-ref="${r.id}" data-wd="${wdInfo.wd}">
    <div class="ref-head">
      ${avaHtml}
      <div class="ref-author">
        <div class="ref-name">${nameHtml}${r.isAnonymous ? ' <span class="badge anon">匿名</span>' : ''}${!r.isPublic ? ' <span class="badge private">仅自己</span>' : ''}</div>
        <div class="ref-meta">${fmtTime(r.createdAt)}${mood ? ' · ' + mood.emoji + ' ' + mood.label : ''}</div>
      </div>
      <span class="spacer"></span>
      <span class="wd-chip">${wdInfo.emoji} ${wdInfo.name}</span>
      <span class="badge period-${r.period}">${PERIOD_LABEL[r.period]}</span>
    </div>
    <div class="ref-content">${esc(r.content)}</div>
    ${r.images.length ? `<div class="ref-images">${r.images.map((src) => `<img src="${esc(src)}" alt="反思配图" data-zoom="${esc(src)}" loading="lazy" />`).join('')}</div>` : ''}
    ${r.tags.length ? `<div class="ref-tags">${r.tags.map((t) => `<span class="tag">#${esc(t)}</span>`).join('')}</div>` : ''}
    ${actions.length ? `<div class="ref-actions">${actions.join('')}</div>` : ''}
    <div class="ref-comments hidden" data-comments="${r.id}"></div>
  </article>`;
}

/* ---------------- 反思墙 ---------------- */
async function renderWall(el) {
  const today = dayInfo();
  const qs = new URLSearchParams();
  if (state.feedPeriod) qs.set('period', state.feedPeriod);
  qs.set('sort', state.feedSort);
  const [feed, reso] = await Promise.all([
    api('/api/feed?' + qs.toString()),
    state.me ? api('/api/resonance').catch(() => ({ items: [], insight: '' })) : Promise.resolve({ items: [], insight: '' }),
  ]);
  const filters = [['', '全部'], ['day', '日反思'], ['month', '月反思'], ['year', '年反思']];
  el.innerHTML = `
    <div class="wall-grid">
      <div class="wall-main">
        <div class="card prompt-card">
          <div class="eyebrow">今日一题 · ${esc(feed.prompt.date)} · ${today.emoji} ${today.name}</div>
          <div class="prompt-q">${esc(feed.prompt.question)}</div>
          <a class="btn btn-sm" href="#/write">写下我的回答 →</a>
          <img class="prompt-mascot mascot-click" src="/assets/mascots/cut/m3.png" alt="" />
        </div>
        <div class="filter-bar" style="margin-top:18px">
          <div class="filter-group">${filters.map(([k, l]) => `<span class="chip ${state.feedPeriod === k ? 'active' : ''}" data-action="filter-period" data-value="${k}">${l}</span>`).join('')}</div>
          <div class="filter-group">
            <span class="chip ${state.feedSort === 'latest' ? 'active' : ''}" data-action="sort" data-value="latest">最新</span>
            <span class="chip ${state.feedSort === 'hot' ? 'active' : ''}" data-action="sort" data-value="hot">最热</span>
          </div>
        </div>
        <div id="feedList">
          ${feed.items.length
            ? feed.items.map((r) => reflectionCard(r)).join('')
            : '<div class="card empty"><img class="empty-mascot mascot-click" src="/assets/mascots/cut/m9.png" alt="" />墙上还很安静，来写下第一篇公开反思吧。<br/><br/><a class="btn btn-accent btn-sm" href="#/write">写一笔</a></div>'}
        </div>
      </div>
      <aside class="wall-side">
        ${reso.insight ? `<div class="card resonance-card">
          <div class="eyebrow">同频共鸣</div>
          <p class="resonance-insight">${esc(reso.insight)}</p>
          ${reso.items.map((r) => `<div class="mini-ref"><span class="badge period-${r.period}">${PERIOD_LABEL[r.period]}</span> <span class="small muted">${esc(r.author.nickname)} · ${fmtTime(r.createdAt)}</span><p>${esc(r.content.slice(0, 70))}${r.content.length > 70 ? '…' : ''}</p></div>`).join('')}
        </div>` : ''}
        <div class="card reflect-note">
          <div class="eyebrow">反思小语 · ${today.name}</div>
          <p class="reflect-quote">「${today.quote}」</p>
          <p class="small muted" style="margin:6px 0 0">—— ${today.quoteFrom}</p>
          <img class="note-mascot mascot-click" src="/assets/mascots/cut/m12.png" alt="" />
        </div>
        <div class="card">
          <div class="eyebrow">怎么玩</div>
          <p class="small muted" style="margin:8px 0 0">每天一小笔，每月一梳理，每年一总结。可以实名，也可以匿名；可以只给自己看，也可以贴到墙上，被陌生人的一句「抱抱」接住。</p>
          <a class="btn btn-ghost btn-sm btn-block" style="margin-top:12px" href="#/write">✍️ 写一篇反思</a>
        </div>
      </aside>
    </div>`;

  el.onclick = async (e) => {
    const zoom = e.target.closest('[data-zoom]');
    if (zoom) { showModal(`<img src="${esc(zoom.dataset.zoom)}" alt="配图" />`); return; }
    const t = e.target.closest('[data-action]');
    if (!t) return;
    const action = t.dataset.action;
    if (action === 'filter-period') { state.feedPeriod = t.dataset.value; render(); return; }
    if (action === 'sort') { state.feedSort = t.dataset.value; render(); return; }
    if (action === 'react') {
      if (!state.me) { toast('登录后才能点亮和抱抱哦'); location.hash = '#/auth'; return; }
      try {
        const type = t.dataset.type;
        const res = await api(`/api/reflections/${t.dataset.id}/react`, { method: 'POST', body: { type } });
        const count = type === 'light' ? res.lights : res.hugs;
        const label = type === 'light' ? '✦ 点亮' : '🤗 抱抱';
        t.classList.toggle('on', res.active);
        t.textContent = `${label}${count ? ' ' + count : ''}`;
      } catch (err) { toast(err.message); }
      return;
    }
    if (action === 'comments') {
      const id = t.dataset.id;
      const box = el.querySelector(`[data-comments="${id}"]`);
      if (!box) return;
      if (!box.classList.contains('hidden')) { box.classList.add('hidden'); return; }
      if (!box.innerHTML.trim()) {
        if (!state.me) { toast('登录后才能查看和发表回应'); location.hash = '#/auth'; return; }
        try {
          const data = await api(`/api/reflections/${id}`);
          box.innerHTML = commentsHtml(data.reflection, data.comments);
        } catch (err) { toast(err.message); return; }
      }
      box.classList.remove('hidden');
      const input = box.querySelector('input[name="content"]');
      if (input) input.focus();
      return;
    }
    if (action === 'del-reflection') {
      if (!confirm('确定删除这条反思吗？删除后无法恢复。')) return;
      try {
        await api(`/api/reflections/${t.dataset.id}`, { method: 'DELETE' });
        const card = t.closest('.reflection');
        if (card) card.remove();
        toast('已删除');
      } catch (err) { toast(err.message); }
    }
  };

  el.onsubmit = async (e) => {
    const form = e.target.closest('[data-comment-form]');
    if (!form) return;
    e.preventDefault();
    if (!state.me) { toast('登录后才能回应'); location.hash = '#/auth'; return; }
    const id = form.dataset.commentForm;
    const content = form.content.value.trim();
    if (!content) { toast('写点什么再发送吧'); return; }
    const anonymous = form.anonymous.checked;
    try {
      const res = await api(`/api/reflections/${id}/comments`, { method: 'POST', body: { content, isAnonymous: anonymous } });
      const box = el.querySelector(`[data-comments="${id}"]`);
      const hint = box.querySelector(':scope > .small.muted');
      if (hint) hint.remove();
      const formEl = box.querySelector('form');
      const newAva = (!anonymous && res.comment.author.id)
        ? `<a class="ava-link" href="#/user/${res.comment.author.id}" title="看看 TA 的主页">${avatarHtml(res.comment.author, 'green', 24)}</a>`
        : avatarHtml(res.comment.author, anonymous ? 'gold' : 'green', 24);
      const newName = (!anonymous && res.comment.author.id)
        ? `<a class="author-link" href="#/user/${res.comment.author.id}">${esc(res.comment.author.nickname)}</a>`
        : esc(res.comment.author.nickname);
      formEl.insertAdjacentHTML('beforebegin', `<div class="comment">
        ${newAva}
        <div class="comment-body">
          <div class="comment-head"><b>${newName}</b>${anonymous ? '<span class="badge anon">匿名</span>' : ''}<span>刚刚</span></div>
          <div class="comment-text">${esc(res.comment.content)}</div>
        </div>
      </div>`);
      form.reset();
      const btn = el.querySelector(`.reflection [data-action="comments"][data-id="${id}"]`);
      if (btn) {
        const m = btn.textContent.match(/\d+/);
        btn.textContent = `💬 回应 ${m ? Number(m[0]) + 1 : 1}`;
      }
      toast('回应已送达');
    } catch (err) { toast(err.message); }
  };
}

/* ---------------- 写反思 ---------------- */
function ensureCompose() {
  if (!state.compose) state.compose = { period: 'day', content: '', mood: null, tags: [], images: [], isPublic: true, isAnonymous: false, alias: '' };
  return state.compose;
}

async function renderWrite(el) {
  if (!state.me) { renderAuth(el, '先登录，再开始写'); return; }
  const today = dayInfo();
  const d = ensureCompose();
  const placeholders = {
    day: '今天发生了什么？哪个瞬间让你想停下来记一笔？',
    month: '这个月，你走过了一段怎样的路？有哪些反复出现的念头？',
    year: '这一年，你变成了一个怎样的人？哪些事改变了你？',
  };
  el.innerHTML = `
    <div class="compose-grid" data-wd="${today.wd}">
      <div>
        <div class="card compose-card">
          <div class="day-ribbon">
            <span class="day-badge">${today.emoji} ${today.name}</span>
            <span class="day-tip">${today.tip}</span>
          </div>
          <div class="reflect-line">「${today.quote}」—— ${today.quoteFrom}</div>
          <div class="row-wrap" style="margin-bottom:14px">
            <span class="eyebrow" style="margin-right:4px">反思类型</span>
            ${['day', 'month', 'year'].map((p) => `<span class="chip ${d.period === p ? 'active' : ''}" data-period="${p}">${PERIOD_LABEL[p]}</span>`).join('')}
          </div>
          <textarea id="composeText" class="textarea" placeholder="${placeholders[d.period]}">${esc(d.content)}</textarea>
          <div class="row-wrap" style="justify-content:space-between;margin-top:8px">
            <span class="small muted" id="composeCount">0 字</span>
            <button class="btn btn-ghost btn-sm" id="coachBtn" type="button">🪞 让反思教练追问</button>
          </div>
          <div id="coachBox"></div>
          <div class="field" style="margin-top:16px">
            <span class="field-label">此刻的情绪</span>
            <div class="mood-grid" id="moodGrid">
              ${Object.entries(MOODS).map(([k, m]) => `<button type="button" class="mood-btn ${d.mood === k ? 'active' : ''}" data-mood="${k}">${m.emoji} ${m.label}</button>`).join('')}
            </div>
          </div>
          <div class="field">
            <span class="field-label">标签</span>
            <div class="tag-input-row">
              <input class="input" id="tagInput" placeholder="例如：工作、成长、关系" maxlength="12" />
              <button class="btn btn-ghost btn-sm" id="tagAdd" type="button">添加</button>
            </div>
            <div class="tag-list" id="tagList"></div>
          </div>
          <div class="field">
            <span class="field-label">配图</span>
            <div class="upload-row" id="uploadRow"></div>
            <input type="file" id="photoInput" accept="image/*" multiple class="hidden" />
          </div>
        </div>
      </div>
      <div>
        <div class="card compose-side">
          <div class="eyebrow">发布设置 · ${today.name}</div>
          <div class="toggle-row">
            <div><div class="toggle-title">公开到反思墙</div><div class="toggle-desc">让陌生人看见，被点亮和抱抱</div></div>
            <label class="switch"><input type="checkbox" id="pubSwitch" ${d.isPublic !== false ? 'checked' : ''} /><span></span></label>
          </div>
          <div class="toggle-row">
            <div><div class="toggle-title">匿名发布</div><div class="toggle-desc">不显示昵称，可留一个化名</div></div>
            <label class="switch"><input type="checkbox" id="anonSwitch" ${d.isAnonymous ? 'checked' : ''} /><span></span></label>
          </div>
          <div class="field ${d.isAnonymous ? '' : 'hidden'}" id="aliasField" style="margin-top:8px">
            <input class="input" id="aliasInput" placeholder="化名（可选，默认「匿名旅人」）" maxlength="12" value="${esc(d.alias || '')}" />
          </div>
          <button class="btn btn-accent btn-block" id="publishBtn" type="button" style="margin-top:12px">发布反思</button>
          <button class="btn btn-ghost btn-block btn-sm" id="clearBtn" type="button" style="margin-top:8px">清空重写</button>
          <p class="small muted" style="margin:12px 0 0">公开 + 匿名：大家只看到化名；公开：显示你的昵称；关闭公开：只有自己可见。</p>
          <img class="side-mascot mascot-click" src="/assets/mascots/cut/m5.png" alt="" />
        </div>
      </div>
    </div>`;

  const ta = el.querySelector('#composeText');
  const count = el.querySelector('#composeCount');
  const updateCount = () => { count.textContent = ta.value.length + ' 字'; d.content = ta.value; };
  updateCount();
  ta.addEventListener('input', updateCount);

  el.querySelectorAll('[data-period]').forEach((chip) => chip.addEventListener('click', () => {
    d.period = chip.dataset.period;
    d.content = ta.value;
    el.querySelectorAll('[data-period]').forEach((c) => c.classList.toggle('active', c === chip));
    ta.placeholder = placeholders[d.period];
  }));
  el.querySelectorAll('[data-mood]').forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.mood;
    d.mood = d.mood === k ? null : k;
    el.querySelectorAll('[data-mood]').forEach((x) => x.classList.toggle('active', x.dataset.mood === d.mood));
  }));

  const tagInput = el.querySelector('#tagInput');
  const tagList = el.querySelector('#tagList');
  const renderTags = () => {
    tagList.innerHTML = d.tags.map((t) => `<span class="chip" data-rmtag="${esc(t)}">${esc(t)}</span>`).join('');
  };
  const addTag = () => {
    const parts = tagInput.value.split(/[,，、\s]+/).map((s) => s.trim()).filter(Boolean);
    let overflow = false;
    for (const p of parts) {
      if (d.tags.length >= 10) { overflow = true; break; }
      const v = p.slice(0, 12);
      if (v && !d.tags.includes(v)) d.tags.push(v);
    }
    if (overflow) toast('标签最多加 10 个哦');
    tagInput.value = '';
    renderTags();
  };
  el.querySelector('#tagAdd').addEventListener('click', addTag);
  tagInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addTag(); } });
  tagList.addEventListener('click', (e) => {
    const t = e.target.closest('[data-rmtag]');
    if (!t) return;
    d.tags = d.tags.filter((x) => x !== t.dataset.rmtag);
    renderTags();
  });
  renderTags();

  const uploadRow = el.querySelector('#uploadRow');
  const photoInput = el.querySelector('#photoInput');
  const renderUploads = () => {
    uploadRow.innerHTML = d.images.map((src, i) => `<div class="upload-thumb"><img src="${src}" alt="预览" /><button type="button" data-rmimg="${i}">×</button></div>`).join('')
      + (d.images.length < 9 ? '<div class="upload-add" id="uploadAdd">＋<br/>添加照片</div>' : '');
    const add = uploadRow.querySelector('#uploadAdd');
    if (add) add.addEventListener('click', () => photoInput.click());
    uploadRow.querySelectorAll('[data-rmimg]').forEach((b) => b.addEventListener('click', () => {
      d.images.splice(Number(b.dataset.rmimg), 1);
      renderUploads();
    }));
  };
  renderUploads();
  photoInput.addEventListener('change', async () => {
    const all = [...photoInput.files];
    const room = 9 - d.images.length;
    if (all.length > room) toast('最多只能选 9 张照片哦');
    const files = all.slice(0, room);
    for (const f of files) {
      try { d.images.push(await compressImage(f)); } catch { toast('有一张图片读取失败，换一张试试'); }
    }
    photoInput.value = '';
    renderUploads();
  });

  const pubSwitch = el.querySelector('#pubSwitch');
  const anonSwitch = el.querySelector('#anonSwitch');
  const aliasField = el.querySelector('#aliasField');
  const aliasInput = el.querySelector('#aliasInput');
  const syncSwitches = () => {
    d.isPublic = pubSwitch.checked;
    d.isAnonymous = anonSwitch.checked;
    d.alias = aliasInput.value;
    anonSwitch.disabled = !d.isPublic;
    aliasField.classList.toggle('hidden', !(d.isAnonymous && d.isPublic));
  };
  pubSwitch.addEventListener('change', syncSwitches);
  anonSwitch.addEventListener('change', syncSwitches);
  aliasInput.addEventListener('input', () => { d.alias = aliasInput.value; });
  syncSwitches();

  el.querySelector('#coachBtn').addEventListener('click', async () => {
    const box = el.querySelector('#coachBox');
    d.content = ta.value;
    if (!d.content.trim() && !d.mood) { toast('先写几句或选一个情绪，教练才知道从哪问起'); return; }
    box.innerHTML = '<div class="coach-box small muted">教练正在读你的文字…</div>';
    try {
      const res = await api('/api/coach', { method: 'POST', body: { period: d.period, content: d.content, mood: d.mood } });
      box.innerHTML = `<div class="coach-box">
        <div class="row" style="justify-content:space-between"><span class="eyebrow">反思教练 · ${res.mode === 'ai' ? 'AI 生成' : '引导模式'}</span><button class="btn-link" id="closeCoach" type="button">收起</button></div>
        ${res.questions.map((q) => `<div class="coach-q"><button type="button" data-q="${esc(q)}">${esc(q)}</button></div>`).join('')}
        <div class="small" style="color:#35735a;margin-top:6px">点一个问题，它会追加到你的反思里。</div>
      </div>`;
      box.querySelector('#closeCoach').addEventListener('click', () => { box.innerHTML = ''; });
      box.querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', () => {
        ta.value = (ta.value.trim() ? ta.value.replace(/\s+$/, '') + '\n\n' : '') + b.dataset.q + '\n';
        updateCount();
        ta.focus();
        ta.scrollTop = ta.scrollHeight;
      }));
    } catch (err) {
      box.innerHTML = '';
      toast(err.message);
    }
  });

  el.querySelector('#publishBtn').addEventListener('click', async () => {
    d.content = ta.value;
    if (d.content.trim().length < 2) { toast('至少写点什么吧（2 个字以上）'); ta.focus(); return; }
    const btn = el.querySelector('#publishBtn');
    btn.disabled = true;
    btn.textContent = '发布中…';
    const wasPublic = d.isPublic;
    try {
      await api('/api/reflections', {
        method: 'POST',
        body: {
          period: d.period, content: d.content, mood: d.mood, tags: d.tags, images: d.images,
          isPublic: d.isPublic, isAnonymous: d.isAnonymous, alias: d.alias,
        },
      });
      state.compose = null;
      toast(wasPublic ? '已发布到反思墙' : '已保存到「我的反思」');
      location.hash = wasPublic ? '#/wall' : '#/me';
    } catch (err) {
      toast(err.message);
      btn.disabled = false;
      btn.textContent = '发布反思';
    }
  });
  el.querySelector('#clearBtn').addEventListener('click', () => {
    if (!confirm('清空当前草稿？')) return;
    state.compose = null;
    render();
  });
}

/* ---------------- 成长轨迹 ---------------- */
async function renderGrowth(el) {
  if (!state.me) { renderAuth(el, '登录后查看你的成长轨迹'); return; }
  const s = await api('/api/stats/me');
  const cellClass = (c) => (c === 0 ? '' : c === 1 ? 'l1' : c === 2 ? 'l2' : c <= 4 ? 'l3' : 'l4');
  const heat = s.heatmap.map((d) => `<div class="heat-cell ${cellClass(d.count)}" title="${d.date} · ${d.count} 篇"></div>`).join('');
  const W = 640, H = 180, padL = 44, padR = 14, padT = 14, padB = 26;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const yOf = (score) => padT + (1 - (score - 1) / 3) * plotH;
  const n = s.moodCurve.length;
  const xOf = (i) => padL + (n <= 1 ? 0 : (i / (n - 1)) * plotW);
  const valid = s.moodCurve.map((d, i) => ({ ...d, x: xOf(i), y: d.score == null ? null : yOf(d.score) })).filter((d) => d.y != null);
  const grid = [[4, '很好'], [3, '平静'], [2, '低落'], [1, '难受']].map(([v, l]) =>
    `<line x1="${padL}" y1="${yOf(v)}" x2="${W - padR}" y2="${yOf(v)}" stroke="#f3e4da" stroke-width="1" /><text x="${padL - 8}" y="${yOf(v) + 4}" text-anchor="end" font-size="11" fill="#a3948c">${l}</text>`).join('');
  const first = s.moodCurve[0], last = s.moodCurve[n - 1];
  const xLabels = `<text x="${padL}" y="${H - 6}" font-size="11" fill="#a3948c">${first.date.slice(5).replace('-', '.')}</text><text x="${W - padR}" y="${H - 6}" text-anchor="end" font-size="11" fill="#a3948c">${last.date.slice(5).replace('-', '.')}</text>`;
  const chart = valid.length
    ? `<svg class="mood-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="最近30天情绪曲线">${grid}
        <polyline points="${valid.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}" fill="none" stroke="#e27a93" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />
        ${valid.map((p) => `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.4" fill="#e27a93"><title>${p.date} · ${p.score}</title></circle>`).join('')}
        ${xLabels}</svg>`
    : '<div class="empty">最近 30 天还没有带情绪标签的反思。写一篇并选个情绪，曲线就会长出来。</div>';
  const maxTag = Math.max(1, ...s.tags.map((t) => t.count));
  const tagCloud = s.tags.length
    ? s.tags.map((t) => `<span class="cloud-item" style="font-size:${12 + Math.round((t.count / maxTag) * 9)}px">${esc(t.tag)} <small class="muted">${t.count}</small></span>`).join('')
    : '<span class="small muted">还没有标签</span>';
  const maxKw = Math.max(1, ...s.keywords.map((k) => k.count));
  const kwCloud = s.keywords.length
    ? s.keywords.map((k) => `<span class="cloud-item kw" style="font-size:${12 + Math.round((k.count / maxKw) * 9)}px">${esc(k.word)}</span>`).join('')
    : '<span class="small muted">多写几篇，关键词就会浮现</span>';
  el.innerHTML = `
    <div class="section-title">成长轨迹 <small>把零散的反思，看成一条路</small></div>
    <div class="stat-grid">
      <div class="stat-card"><div class="stat-num">${s.totals.day + s.totals.month + s.totals.year}</div><div class="stat-label">累计反思</div></div>
      <div class="stat-card"><div class="stat-num">${s.streak}</div><div class="stat-label">连续记录天数</div></div>
      <div class="stat-card"><div class="stat-num">${s.avgMood == null ? '—' : s.avgMood}</div><div class="stat-label">平均情绪能量（1-4）</div></div>
      <div class="stat-card"><div class="stat-num">${s.totals.year}<small style="font-size:13px;color:var(--muted)"> / ${s.totals.month} / ${s.totals.day}</small></div><div class="stat-label">年 / 月 / 日反思</div></div>
    </div>
    <div class="card">
      <div class="eyebrow">最近 120 天 · 反思热力图</div>
      <div class="heatmap-wrap" style="margin-top:12px"><div class="heatmap">${heat}</div></div>
      <div class="heat-legend">少 <span class="heat-cell"></span><span class="heat-cell l1"></span><span class="heat-cell l2"></span><span class="heat-cell l3"></span><span class="heat-cell l4"></span> 多</div>
    </div>
    <div class="card" style="margin-top:14px">
      <div class="eyebrow">最近 30 天 · 情绪曲线</div>
      <div style="margin-top:10px">${chart}</div>
    </div>
    <div class="two-col" style="margin-top:14px">
      <div class="card"><div class="eyebrow">标签云</div><div class="tag-cloud" style="margin-top:12px">${tagCloud}</div></div>
      <div class="card"><div class="eyebrow">文字里的高频词</div><div class="tag-cloud" style="margin-top:12px">${kwCloud}</div></div>
    </div>
    <div class="card" style="margin-top:14px">
      <div class="eyebrow">情绪分布</div>
      <div class="row-wrap" style="margin-top:12px">${s.moods.length ? s.moods.map((m) => `<span class="chip static">${MOODS[m.mood] ? MOODS[m.mood].emoji : ''} ${esc(m.label)} × ${m.count}</span>`).join('') : '<span class="small muted">还没有情绪记录</span>'}</div>
    </div>`;
}

/* ---------------- 时间胶囊 ---------------- */
function capsuleCard(c) {
  if (c.locked) {
    return `<div class="card capsule-card capsule-locked">
      <div class="row"><span class="badge private">封存中</span><span class="small muted">封存于 ${fmtDate(c.createdAt)}</span><span class="spacer"></span>${c.isPublic ? '<span class="badge">解锁后公开</span>' : '<span class="badge">仅自己</span>'}</div>
      <div style="margin-top:10px">还有 <span class="capsule-days">${c.daysLeft}</span> 天解锁 · ${fmtDate(c.unlockAt)}</div>
      <p class="small muted" style="margin:6px 0 0">有些话，要等时间到了才适合被打开。</p>
    </div>`;
  }
  return `<div class="card capsule-card">
    <div class="row"><span class="badge period-year">已解锁</span><span class="small muted">封存于 ${fmtDate(c.createdAt)} · 解锁于 ${fmtDate(c.unlockAt)}</span></div>
    <div class="capsule-content">${esc(c.content)}</div>
  </div>`;
}

async function renderCapsules(el) {
  const data = await api('/api/capsules');
  const now = new Date();
  const today = isoDate(now);
  const nextYear = isoDate(new Date(now.getFullYear() + 1, now.getMonth(), now.getDate()));
  el.innerHTML = `
    <div class="section-title">时间胶囊 <small>写给未来的自己，到期才能拆开</small></div>
    ${state.me ? `<div class="card">
      <div class="field">
        <span class="field-label">写给未来的自己</span>
        <textarea id="capText" class="textarea" style="min-height:110px" placeholder="此刻的你在想什么？想让未来的自己记得什么？"></textarea>
      </div>
      <div class="capsule-form-grid">
        <div class="field" style="margin:0"><span class="field-label">解锁日期</span><input id="capDate" class="input" type="date" min="${today}" value="${nextYear}" /></div>
        <div>
          <label class="comment-anon" style="display:flex;gap:6px;margin-bottom:10px"><input type="checkbox" id="capPublic" /> 解锁后公开到墙上</label>
          <button class="btn btn-accent btn-block" id="capSave" type="button">封存胶囊 ⏳</button>
        </div>
      </div>
    </div>` : '<div class="card empty"><div class="big">🔐</div>登录后即可封存属于你的时间胶囊。<br/><br/><a class="btn btn-accent btn-sm" href="#/auth">去登录</a></div>'}
    ${state.me ? `<div class="section-title">我的胶囊 <small>${data.items.length} 枚</small></div>
      ${data.items.length ? data.items.map(capsuleCard).join('') : '<div class="card empty">还没有胶囊。给一年后的自己写一封吧。</div>'}` : ''}
    <div class="section-title">已解锁的公开胶囊 <small>来自墙上的旅人</small></div>
    ${data.publicItems.length
      ? data.publicItems.map((c) => `<div class="card"><div class="row"><div class="avatar gold">${esc((c.author || '旅').slice(0, 1))}</div><div class="ref-author"><div class="ref-name">${esc(c.author)}</div><div class="ref-meta">封存于 ${fmtDate(c.createdAt)} · 解锁于 ${fmtDate(c.unlockAt)}</div></div></div><div class="capsule-content">${esc(c.content)}</div></div>`).join('')
      : '<div class="card empty">还没有公开胶囊被解锁。也许第一枚可以来自你。</div>'}`;

  const saveBtn = el.querySelector('#capSave');
  if (saveBtn) {
    saveBtn.onclick = async () => {
      const text = el.querySelector('#capText').value.trim();
      const date = el.querySelector('#capDate').value;
      const isPublic = el.querySelector('#capPublic').checked;
      if (text.length < 2) { toast('给未来的自己写点什么吧'); return; }
      const unlockAt = date ? new Date(date + 'T00:00:00').getTime() : NaN;
      if (!Number.isFinite(unlockAt) || unlockAt <= Date.now()) { toast('解锁日期需要晚于今天'); return; }
      saveBtn.disabled = true;
      saveBtn.textContent = '封存中…';
      try {
        await api('/api/capsules', { method: 'POST', body: { content: text, unlockAt, isPublic } });
        toast('胶囊已封存，交给时间保管');
        render();
      } catch (err) {
        toast(err.message);
        saveBtn.disabled = false;
        saveBtn.textContent = '封存胶囊 ⏳';
      }
    };
  }
}

/* ---------------- 反思总结 ---------------- */
function summaryResultHtml(s) {
  const st = s.stats || {};
  const moods = (st.moods || []).slice(0, 3).map((m) => `<span class="chip static">${MOODS[m.mood] ? MOODS[m.mood].emoji : ''} ${esc(m.label)} × ${m.count}</span>`).join('');
  const kws = (st.keywords || []).slice(0, 6).map((k) => `<span class="chip static">${esc(k.word)}</span>`).join('');
  return `<div class="row-wrap" style="justify-content:space-between;margin-bottom:8px">
      <span class="eyebrow">${s.period === 'year' ? '年度' : '月度'}反思总结 · ${esc(s.periodKey)}</span>
      <span class="mode-badge ${s.mode === 'ai' ? '' : 'local'}">${s.mode === 'ai' ? 'AI 反思教练生成' : '本地摘要模式'}</span>
    </div>
    <textarea id="sumContent" class="textarea summary-editor">${esc(s.content || '')}</textarea>
    ${st.count ? `<div class="summary-stats"><span class="chip static">共 ${st.count} 篇反思</span>${moods}${kws}</div>` : ''}`;
}

async function renderSummaries(el) {
  if (!state.me) { renderAuth(el, '登录后生成你的月度 / 年度反思总结'); return; }
  const now = new Date();
  if (!state.summaryKey) {
    state.summaryKey = state.summaryPeriod === 'month'
      ? `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
      : String(now.getFullYear());
  }
  const saved = await api('/api/summaries');
  const cur = saved.items.find((s) => s.period === state.summaryPeriod && s.periodKey === state.summaryKey);
  el.innerHTML = `
    <div class="section-title">反思总结 <small>把零散的记录，收成一封写给自己的信</small></div>
    <div class="card">
      <div class="summary-toolbar">
        <div class="field" style="margin:0;min-width:130px"><span class="field-label">周期</span>
          <select class="select" id="sumPeriod">
            <option value="month" ${state.summaryPeriod === 'month' ? 'selected' : ''}>月度总结</option>
            <option value="year" ${state.summaryPeriod === 'year' ? 'selected' : ''}>年度总结</option>
          </select>
        </div>
        <div class="field" style="margin:0;min-width:150px"><span class="field-label">${state.summaryPeriod === 'month' ? '月份' : '年份'}</span>
          <input class="input" id="sumKey" type="${state.summaryPeriod === 'month' ? 'month' : 'number'}" value="${esc(state.summaryKey)}" ${state.summaryPeriod === 'year' ? 'min="2000" max="2100"' : ''} />
        </div>
        <button class="btn btn-accent" id="sumGen" type="button">✨ 生成反思总结</button>
        <button class="btn btn-ghost" id="sumSave" type="button">保存</button>
      </div>
      <div id="sumResult" style="margin-top:16px">
        ${cur ? summaryResultHtml(cur) : `<div class="empty">选择周期后点击「生成反思总结」，会结合你在这个周期里写下的所有反思，${state.ai ? '由 AI 反思教练' : '自动'}为你写一封信。</div>`}
      </div>
      ${state.ai ? '' : '<p class="small muted" style="margin:12px 0 0">当前为本地摘要模式：自动统计情绪、标签与高频词并生成总结。配置环境变量 AI_API_KEY 后，将由 AI 反思教练生成更细腻的个性化总结。</p>'}
    </div>
    <div class="section-title">已保存的总结 <small>${saved.items.length} 篇</small></div>
    ${saved.items.length
      ? saved.items.map((s) => `<div class="card">
          <div class="row-wrap"><span class="badge period-${s.period}">${s.period === 'year' ? '年度' : '月度'}</span><b>${esc(s.periodKey)}</b><span class="mode-badge ${s.mode === 'ai' ? '' : 'local'}">${s.mode === 'ai' ? 'AI 生成' : '本地摘要'}</span><span class="spacer"></span><span class="small muted">更新于 ${fmtTime(s.updatedAt)}</span></div>
          <div class="ref-content" style="margin-top:10px">${esc(s.content.slice(0, 180))}${s.content.length > 180 ? '…' : ''}</div>
          <div style="margin-top:10px"><button class="btn-link" data-action="load-summary" data-period="${s.period}" data-key="${esc(s.periodKey)}">载入查看 / 编辑</button></div>
        </div>`).join('')
      : '<div class="card empty">还没有保存的总结。</div>'}`;

  const periodSel = el.querySelector('#sumPeriod');
  const keyInput = el.querySelector('#sumKey');
  periodSel.onchange = () => {
    state.summaryPeriod = periodSel.value;
    const n = new Date();
    state.summaryKey = state.summaryPeriod === 'month'
      ? `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}`
      : String(n.getFullYear());
    render();
  };
  keyInput.onchange = () => {
    const v = keyInput.value.trim();
    if (!v) return;
    state.summaryKey = v;
    render();
  };
  el.querySelector('#sumGen').onclick = async () => {
    const key = keyInput.value.trim() || state.summaryKey;
    state.summaryKey = key;
    const btn = el.querySelector('#sumGen');
    btn.disabled = true;
    btn.textContent = '正在写总结…';
    try {
      const res = await api('/api/summaries/generate', { method: 'POST', body: { period: state.summaryPeriod, periodKey: key } });
      toast(res.mode === 'ai' ? 'AI 教练已为你写好总结' : '已生成总结，可以继续编辑');
      render();
    } catch (err) {
      toast(err.message);
      btn.disabled = false;
      btn.textContent = '✨ 生成反思总结';
    }
  };
  el.querySelector('#sumSave').onclick = async () => {
    const ta = el.querySelector('#sumContent');
    if (!ta) { toast('先生成或载入一篇总结吧'); return; }
    try {
      await api('/api/summaries', { method: 'POST', body: { period: state.summaryPeriod, periodKey: state.summaryKey, content: ta.value } });
      toast('总结已保存');
    } catch (err) { toast(err.message); }
  };
  el.onclick = (e) => {
    const t = e.target.closest('[data-action="load-summary"]');
    if (!t) return;
    state.summaryPeriod = t.dataset.period;
    state.summaryKey = t.dataset.key;
    render();
  };
}

/* ---------------- 我的 ---------------- */
async function renderMe(el) {
  if (!state.me) { renderAuth(el, '登录后查看我的反思档案'); return; }
  const data = await api('/api/my/reflections');
  const items = data.items;
  const total = items.length;
  const pub = items.filter((r) => r.isPublic).length;
  el.innerHTML = `
    <div class="card">
      <div class="profile-head">
        <label class="avatar-edit" title="点击更换头像">
          ${avatarHtml(state.me, 'lg')}
          <input type="file" id="avatarFile" accept="image/*" hidden />
          <span class="avatar-cam">📷</span>
        </label>
        <div>
          <div style="font-family:var(--serif);font-size:20px;font-weight:700">${esc(state.me.nickname)}</div>
          <div class="small muted">@${esc(state.me.username)} · ${fmtDate(state.me.createdAt)} 加入</div>
        </div>
        <span class="spacer"></span>
        <button class="btn btn-ghost btn-sm" id="logoutBtn" type="button">退出登录</button>
      </div>
      <div class="profile-form">
        <span class="field-label">昵称</span>
        <input class="input" id="profNick" maxlength="16" value="${esc(state.me.nickname)}" />
        <span class="field-label" style="margin-top:8px">基本情况 <span class="muted" style="font-weight:400">（可写可不写）</span></span>
        <textarea class="textarea" id="profBio" maxlength="300" rows="3" placeholder="比如：来自哪里、喜欢做什么、最近在想什么、想成为怎样的人…">${esc(state.me.bio || '')}</textarea>
        <div class="row" style="margin-top:8px;align-items:center;gap:10px;flex-wrap:wrap">
          <button class="btn btn-accent btn-sm" id="profSave" type="button">保存资料</button>
          <span class="small muted">别人点你的头像时，能看到这些公开信息和你公开的反思</span>
        </div>
      </div>
      <div class="row-wrap" style="margin-top:14px">
        <span class="chip static">共 ${total} 篇反思</span>
        <span class="chip static">公开 ${pub} 篇</span>
        <span class="chip static">私密 ${total - pub} 篇</span>
      </div>
      ${state.me.phone
        ? `<div class="small muted" style="margin-top:12px">📱 已绑定手机号 ${esc(state.me.phone)}（可用于找回密码和手机登录）</div>`
        : `<div class="bind-box" style="margin-top:14px">
            <div class="small muted" style="margin-bottom:8px">还没有绑定手机号，绑定后忘记密码也能找回来，还能用手机验证码登录。</div>
            <div class="code-row">
              <input class="input" id="bindPhone" inputmode="numeric" maxlength="11" placeholder="11 位手机号" />
              <input class="input" id="bindCode" inputmode="numeric" maxlength="6" placeholder="验证码" style="max-width:110px" />
              <button class="btn btn-ghost btn-sm" id="bindSend" type="button">获取验证码</button>
              <button class="btn btn-sm" id="bindSubmit" type="button">绑定</button>
            </div>
          </div>`}
    </div>
    <div class="section-title">我的反思 <small>${total} 篇</small></div>
    <div>${items.length ? items.map((r) => reflectionCard(r, { plain: true })).join('') : '<div class="card empty"><img class="empty-mascot mascot-click" src="/assets/mascots/cut/m10.png" alt="" />还没有反思记录，去写下第一篇吧。<br/><br/><a class="btn btn-accent btn-sm" href="#/write">写一笔</a></div>'}</div>`;

  el.querySelector('#logoutBtn').onclick = async () => {
    try { await api('/api/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
    state.me = null;
    toast('已退出登录');
    location.hash = '#/wall';
    render();
  };
  const avatarFile = el.querySelector('#avatarFile');
  if (avatarFile) {
    avatarFile.onchange = async () => {
      const f = avatarFile.files && avatarFile.files[0];
      if (!f) return;
      try {
        const dataUrl = await compressAvatar(f);
        const res = await api('/api/me/profile', { method: 'POST', body: { avatar: dataUrl } });
        state.me = res.user;
        toast('头像已更新');
        render();
      } catch (err) { toast(err.message || '头像上传失败'); }
    };
  }
  const profSave = el.querySelector('#profSave');
  if (profSave) {
    profSave.onclick = async () => {
      const nickname = (el.querySelector('#profNick').value || '').trim();
      const bio = (el.querySelector('#profBio').value || '').trim();
      if (!nickname) { toast('昵称不能为空'); return; }
      profSave.disabled = true;
      try {
        const res = await api('/api/me/profile', { method: 'POST', body: { nickname, bio } });
        state.me = res.user;
        toast('资料已保存');
        render();
      } catch (err) { toast(err.message); profSave.disabled = false; }
    };
  }
  const bindSend = el.querySelector('#bindSend');
  if (bindSend) {
    bindSend.onclick = async () => {
      const phoneInput = el.querySelector('#bindPhone');
      const phone = (phoneInput.value || '').trim();
      if (!/^1[3-9]\d{9}$/.test(phone)) { toast('请输入正确的 11 位手机号'); phoneInput.focus(); return; }
      bindSend.disabled = true;
      bindSend.textContent = '发送中…';
      try {
        const res = await api('/api/auth/send-code', { method: 'POST', body: { phone, purpose: 'bind' } });
        if (res.demo && res.devCode) {
          el.querySelector('#bindCode').value = res.devCode;
          toast(`演示模式：验证码 ${res.devCode} 已自动填入`);
        } else toast('验证码已发送');
        let left = 60;
        bindSend.textContent = left + ' 秒后重发';
        const timer = setInterval(() => {
          left--;
          if (left <= 0) { clearInterval(timer); bindSend.disabled = false; bindSend.textContent = '重新获取'; }
          else bindSend.textContent = left + ' 秒后重发';
        }, 1000);
      } catch (err) {
        toast(err.message);
        bindSend.disabled = false;
        bindSend.textContent = '获取验证码';
      }
    };
    el.querySelector('#bindSubmit').onclick = async () => {
      const phone = (el.querySelector('#bindPhone').value || '').trim();
      const code = (el.querySelector('#bindCode').value || '').trim();
      if (!phone || !code) { toast('请填写手机号和验证码'); return; }
      try {
        const res = await api('/api/auth/bind-phone', { method: 'POST', body: { phone, code } });
        state.me = res.user;
        toast('手机号绑定成功');
        render();
      } catch (err) { toast(err.message); }
    };
  }
  el.onclick = async (e) => {
    const zoom = e.target.closest('[data-zoom]');
    if (zoom) { showModal(`<img src="${esc(zoom.dataset.zoom)}" alt="配图" />`); return; }
    const t = e.target.closest('[data-action="del-reflection"]');
    if (!t) return;
    if (!confirm('确定删除这条反思吗？删除后无法恢复。')) return;
    try {
      await api(`/api/reflections/${t.dataset.id}`, { method: 'DELETE' });
      toast('已删除');
      render();
    } catch (err) { toast(err.message); }
  };
}

/* ---------------- 用户主页（点别人头像进来） ---------------- */
async function renderUser(el, uid) {
  const data = await api(`/api/users/${uid}`);
  const u = data.user;
  const items = data.items;
  const isMe = state.me && state.me.id === u.id;
  const bioHtml = u.bio
    ? `<div class="user-bio">${esc(u.bio).replace(/\n/g, '<br/>')}</div>`
    : `<div class="small muted" style="margin-top:8px">${isMe ? '还没有写基本情况，去「我的」里补充一下吧。' : 'TA 还没有填写基本情况。'}</div>`;
  el.innerHTML = `
    <div class="card user-card">
      <div class="profile-head">
        ${avatarHtml(u, 'lg', 64)}
        <div>
          <div style="font-family:var(--serif);font-size:21px;font-weight:700">${esc(u.nickname)}</div>
          <div class="small muted">${fmtDate(u.createdAt)} 加入 · 公开反思 ${items.length} 篇</div>
        </div>
        <span class="spacer"></span>
        ${isMe ? '<a class="btn btn-ghost btn-sm" href="#/me">编辑资料</a>' : ''}
      </div>
      ${bioHtml}
    </div>
    <div class="section-title">${isMe ? '我的公开反思' : 'TA 的公开反思'} <small>${items.length} 篇</small></div>
    <div>${items.length ? items.map((r) => reflectionCard(r, { plain: true })).join('') : '<div class="card empty"><img class="empty-mascot mascot-click" src="/assets/mascots/cut/m12.png" alt="" />还没有公开的反思。</div>'}</div>`;
  el.onclick = (e) => {
    const zoom = e.target.closest('[data-zoom]');
    if (zoom) showModal(`<img src="${esc(zoom.dataset.zoom)}" alt="配图" />`);
  };
}

/* ---------------- 登录 / 注册 / 找回密码 ---------------- */
function renderAuth(el, hint) {
  const mode = state.authMode || 'login';
  const isPwdTab = mode === 'login' || mode === 'register';
  const titles = { login: '欢迎回来', register: '在墙上留一个位置', phone: '手机验证码登录', forgot: '找回密码' };
  const subs = {
    login: hint || '记录、反思、被看见，也看见别人。',
    register: '绑定手机号，忘记密码也能找回来。',
    phone: '输入手机号，用验证码直接登录。',
    forgot: '验证手机号后，重设你的密码。',
  };
  const codeRow = `
    <div class="field">
      <label class="field-label">短信验证码</label>
      <div class="code-row">
        <input class="input" name="code" inputmode="numeric" maxlength="6" placeholder="6 位验证码" autocomplete="one-time-code" required />
        <button class="btn btn-ghost btn-sm" id="sendCode" type="button">获取验证码</button>
      </div>
    </div>`;
  el.innerHTML = `
    <div class="auth-wrap">
      <div class="card">
        <img class="auth-mascot mascot-click" src="/assets/mascots/cut/m4.png" alt="" />
        <div class="eyebrow" style="text-align:center">Reflection Wall</div>
        <h2 style="font-family:var(--serif);text-align:center;margin:8px 0 4px;font-size:24px">${titles[mode]}</h2>
        <p class="small muted" style="text-align:center;margin:0 0 18px">${esc(subs[mode] || '')}</p>
        ${mode === 'forgot' ? '' : `<div class="auth-tabs">
          <button type="button" class="${mode === 'login' ? 'active' : ''}" data-auth="login">密码登录</button>
          <button type="button" class="${mode === 'phone' ? 'active' : ''}" data-auth="phone">手机登录</button>
          <button type="button" class="${mode === 'register' ? 'active' : ''}" data-auth="register">注册</button>
        </div>`}
        <form id="authForm">
          ${mode === 'login' ? `
            <div class="field"><label class="field-label">用户名</label><input class="input" name="username" autocomplete="username" placeholder="2-20 位字母、数字或中文" required /></div>
            <div class="field"><label class="field-label">密码</label><input class="input" name="password" type="password" autocomplete="current-password" placeholder="输入密码" required /></div>
            <div style="text-align:right;margin:-6px 0 12px"><button class="btn-link" type="button" data-auth="forgot">忘记密码？</button></div>
            <button class="btn btn-accent btn-block" type="submit">登录</button>` : ''}
          ${mode === 'register' ? `
            <div class="field"><label class="field-label">用户名</label><input class="input" name="username" autocomplete="username" placeholder="2-20 位字母、数字或中文" required /></div>
            <div class="field"><label class="field-label">昵称（公开展示的名字）</label><input class="input" name="nickname" maxlength="16" placeholder="别人会这样称呼你" /></div>
            <div class="field"><label class="field-label">手机号（选填，用于找回密码和手机登录）</label><input class="input" name="phone" inputmode="numeric" maxlength="11" placeholder="11 位手机号" /></div>
            <div class="field"><label class="field-label">密码</label><input class="input" name="password" type="password" autocomplete="new-password" placeholder="至少 6 位" required /></div>
            <button class="btn btn-accent btn-block" type="submit">注册并开始</button>` : ''}
          ${mode === 'phone' ? `
            <div class="field"><label class="field-label">手机号</label><input class="input" name="phone" inputmode="numeric" maxlength="11" placeholder="注册时绑定的手机号" required /></div>
            ${codeRow}
            <button class="btn btn-accent btn-block" type="submit">验证码登录</button>
            <p class="small muted" style="text-align:center;margin:12px 0 0">还没注册？<button class="btn-link" type="button" data-auth="register">先去注册</button></p>` : ''}
          ${mode === 'forgot' ? `
            <div class="field"><label class="field-label">手机号</label><input class="input" name="phone" inputmode="numeric" maxlength="11" placeholder="绑定过的 11 位手机号" required /></div>
            ${codeRow}
            <div class="field"><label class="field-label">账号（用户名）</label><input class="input" name="username" autocomplete="username" placeholder="你的用户名" required /></div>
            <div class="field"><label class="field-label">新密码</label><input class="input" name="password" type="password" autocomplete="new-password" placeholder="至少 6 位" required /></div>
            <div class="field"><label class="field-label">确认新密码</label><input class="input" name="password2" type="password" autocomplete="new-password" placeholder="再输一次新密码" required /></div>
            <button class="btn btn-accent btn-block" type="submit">重置密码并登录</button>
            <p class="small muted" style="text-align:center;margin:12px 0 0"><button class="btn-link" type="button" data-auth="login">← 返回密码登录</button></p>` : ''}
        </form>
        <p class="small muted" style="text-align:center;margin:14px 0 0">${mode === 'forgot' ? '验证码 10 分钟内有效；当前未接入短信服务，验证码会直接显示并自动填入。' : '发布时可以自由选择实名或匿名。'}</p>
      </div>
    </div>`;
  el.querySelectorAll('[data-auth]').forEach((b) => {
    b.onclick = () => { state.authMode = b.dataset.auth; renderAuth(el, hint); };
  });
  const form = el.querySelector('#authForm');
  const sendBtn = el.querySelector('#sendCode');
  if (sendBtn) {
    sendBtn.onclick = async () => {
      const phoneInput = form.querySelector('[name="phone"]');
      const phone = (phoneInput.value || '').trim();
      if (!/^1[3-9]\d{9}$/.test(phone)) { toast('请输入正确的 11 位手机号'); phoneInput.focus(); return; }
      sendBtn.disabled = true;
      sendBtn.textContent = '发送中…';
      try {
        const res = await api('/api/auth/send-code', { method: 'POST', body: { phone, purpose: mode === 'forgot' ? 'reset' : 'login' } });
        if (res.demo && res.devCode) {
          const codeInput = form.querySelector('[name="code"]');
          if (codeInput) codeInput.value = res.devCode;
          toast(`演示模式：验证码 ${res.devCode} 已自动填入`);
        } else {
          toast('验证码已发送，请查收短信');
        }
        let left = 60;
        sendBtn.textContent = left + ' 秒后重发';
        const timer = setInterval(() => {
          left--;
          if (left <= 0) { clearInterval(timer); sendBtn.disabled = false; sendBtn.textContent = '重新获取'; }
          else sendBtn.textContent = left + ' 秒后重发';
        }, 1000);
      } catch (err) {
        toast(err.message);
        sendBtn.disabled = false;
        sendBtn.textContent = '获取验证码';
      }
    };
  }
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button[type="submit"]');
    let payload;
    let url;
    if (mode === 'login') {
      url = '/api/auth/login';
      payload = { username: form.username.value.trim(), password: form.password.value };
    } else if (mode === 'register') {
      url = '/api/auth/register';
      payload = { username: form.username.value.trim(), nickname: form.nickname.value.trim(), phone: form.phone.value.trim(), password: form.password.value };
    } else if (mode === 'phone') {
      url = '/api/auth/login-phone';
      payload = { phone: form.phone.value.trim(), code: form.code.value.trim() };
    } else {
      if (form.password.value !== form.password2.value) { toast('两次输入的新密码不一致'); return; }
      url = '/api/auth/reset-password';
      payload = { phone: form.phone.value.trim(), code: form.code.value.trim(), username: form.username.value.trim(), password: form.password.value };
    }
    btn.disabled = true;
    btn.textContent = '请稍候…';
    try {
      const res = await api(url, { method: 'POST', body: payload });
      state.me = res.user;
      toast(mode === 'register' ? '欢迎来到反思墙' : mode === 'forgot' ? '密码已重置，已帮你登录' : `欢迎回来，${res.user.nickname}`);
      if (location.hash === '#/wall') render();
      else location.hash = '#/wall';
    } catch (err) {
      toast(err.message);
      btn.disabled = false;
      btn.textContent = mode === 'login' ? '登录' : mode === 'register' ? '注册并开始' : mode === 'phone' ? '验证码登录' : '重置密码并登录';
    }
  };
}

/* ---------------- 顶栏 / 导航 / 路由 ---------------- */
function renderChrome(active) {
  const ub = document.getElementById('userbox');
  if (state.me) {
    ub.innerHTML = `<a class="user-chip" href="#/me" title="我的">${avatarHtml(state.me)}<span>${esc(state.me.nickname)}</span></a>
      <button class="btn btn-ghost btn-sm" id="topLogout" type="button">退出</button>`;
    ub.querySelector('#topLogout').onclick = async () => {
      try { await api('/api/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
      state.me = null;
      toast('已退出登录');
      render();
    };
  } else {
    ub.innerHTML = '<a class="btn btn-ghost btn-sm" href="#/auth">登录</a><a class="btn btn-accent btn-sm" href="#/auth">开始写反思</a>';
  }
  document.getElementById('tabs').innerHTML = TABS.map((t) => `<a class="tab ${active === t.key ? 'active' : ''}" href="${t.hash}">${t.label}</a>`).join('');
  document.getElementById('bottomNav').innerHTML = BOTTOM_KEYS.map((k) => {
    const t = TABS.find((x) => x.key === k);
    const label = k === 'write' ? '写一笔' : t.label;
    return `<a class="${active === t.key ? 'active' : ''}" href="${t.hash}"><span class="ico">${t.ico}</span><span>${label}</span></a>`;
  }).join('');
}

async function render() {
  const raw = location.hash.replace(/^#\/?/, '') || 'wall';
  const [viewPart] = raw.split('?');
  const view = viewPart || 'wall';
  document.body.dataset.wd = String(new Date().getDay());
  renderChrome(view);
  const el = document.getElementById('view');
  el.dataset.page = view;
  el.onclick = null;
  el.onsubmit = null;
  el.innerHTML = '<div class="loading">正在打开</div>';
  try {
    if (view === 'wall') await renderWall(el);
    else if (view === 'write') await renderWrite(el);
    else if (view === 'growth') await renderGrowth(el);
    else if (view === 'capsules') await renderCapsules(el);
    else if (view === 'summaries') await renderSummaries(el);
    else if (view === 'me') await renderMe(el);
    else if (/^user\/\d+$/.test(view)) await renderUser(el, Number(view.split('/')[1]));
    else if (view === 'auth') renderAuth(el);
    else { location.hash = '#/wall'; return; }
  } catch (err) {
    el.innerHTML = `<div class="card empty"><div class="big">🍂</div>${esc(err.message || '加载失败')}</div>`;
  }
  if (state.lastView !== view) window.scrollTo({ top: 0 });
  state.lastView = view;
}

document.addEventListener('click', (e) => {
  const m = document.getElementById('modal');
  if (e.target === m) hideModal();
});
/* 点一下卡通角色：蹦一下 + 说一句反思小语 */
document.addEventListener('click', (e) => {
  const mascot = e.target.closest('.mascot-click');
  if (!mascot) return;
  mascot.classList.remove('hop-now');
  void mascot.offsetWidth;
  mascot.classList.add('hop-now');
  const quips = ['慢慢来，比较快～', '今天也辛苦啦，抱抱你 🤗', '记得喝口水，看看窗外 ☁️', '吾日三省吾身，慢慢来就好', '你已经在慢慢变好啦 🌱', '深呼吸，一切都会好起来的 🍀', '写一句反思，送给今天的自己 ✨'];
  toast(quips[Math.floor(Math.random() * quips.length)]);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') hideModal();
});

async function boot() {
  try {
    const [meRes, health] = await Promise.all([api('/api/me'), api('/api/health')]);
    state.me = meRes.user;
    state.ai = !!health.ai;
  } catch { /* 离线时页面仍可打开 */ }
  window.addEventListener('hashchange', render);
  if (!location.hash) location.hash = '#/wall';
  render();
}
boot();
