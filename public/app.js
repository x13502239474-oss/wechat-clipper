const $ = (s) => document.querySelector(s);
const home = $('#home'), reader = $('#reader');
const STORE_KEY = 'wechat_clipper_articles_v1';
let timer;
let isServerless = false;
let currentId;
let currentArticle = null;

function apiKeyHeaders() {
  const k = localStorage.getItem('apiKey');
  return k ? { 'x-api-key': k } : {};
}
async function api(url, opts = {}) {
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    const k = prompt('请输入 API Key');
    if (k) { localStorage.setItem('apiKey', k); return api(url, { ...opts, headers: { ...(opts.headers || {}), 'x-api-key': k } }); }
  }
  if (!res.ok) throw new Error(data.error || '请求失败 (' + res.status + ')');
  return data;
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function localReadAll() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY) || '[]'); } catch { return []; }
}
function localWriteAll(list) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(list));
  } catch {
    // 容量满时清理最早的条目
    if (list.length > 1) localWriteAll(list.slice(0, -1));
  }
}
function localUpsert(article) {
  const list = localReadAll().filter((a) => a.articleId !== article.articleId);
  localWriteAll([article, ...list]);
}
function localDelete(id) {
  localWriteAll(localReadAll().filter((a) => a.articleId !== id));
}

function showMsg(text, err) {
  const m = $('#msg');
  m.hidden = !text;
  m.textContent = text || '';
  m.className = 'msg' + (err ? ' err' : '');
}

async function loadList() {
  const q = $('#q').value.trim().toLowerCase();
  let list;
  if (isServerless) {
    list = localReadAll();
    if (q) list = list.filter((a) => (a.title || '').toLowerCase().includes(q) || (a.account || '').toLowerCase().includes(q));
  } else {
    list = await api('/api/articles?q=' + encodeURIComponent(q));
  }
  $('#list').innerHTML = list.length
    ? list.map((a) => `<div class="card" data-id="${a.articleId}">
        <h3>${esc(a.title)}</h3>
        <div class="meta"><span>${esc(a.account)}</span><span>${esc(a.date)}</span><span>${a.imageCount} 张配图</span>
        <button class="del" data-del="${a.articleId}">删除</button></div></div>`).join('')
    : `<div class="empty">${q ? '没有匹配的文章' : '还没有归档文章，粘贴一个链接试试'}</div>`;
}

$('#clipForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('#clipBtn');
  btn.disabled = true; btn.textContent = '抓取中…';
  showMsg(isServerless ? '正在抓取文章并提取书单，请稍候…' : '正在抓取并本地化图片，请稍候…');
  try {
    const a = await api('/api/clip', { method: 'POST', headers: { 'Content-Type': 'application/json', ...apiKeyHeaders() }, body: JSON.stringify({ url: $('#url').value.trim() }) });
    if (isServerless) localUpsert(a);
    showMsg('已生成：' + a.title);
    $('#url').value = '';
    loadList();
  } catch (err) { showMsg(err.message, true); }
  btn.disabled = false; btn.textContent = '生成文档';
});

$('#q').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(loadList, 200); });

$('#list').addEventListener('click', async (e) => {
  const del = e.target.closest('[data-del]');
  if (del) {
    e.stopPropagation();
    if (!confirm('确定删除这篇文章？')) return;
    try {
      if (isServerless) localDelete(del.dataset.del);
      else await api('/api/articles/' + del.dataset.del, { method: 'DELETE', headers: apiKeyHeaders() });
      loadList();
    } catch (err) { showMsg(err.message, true); }
    return;
  }
  const card = e.target.closest('.card');
  if (card) location.hash = '#/read/' + card.dataset.id;
});

$('#dl').addEventListener('click', (e) => {
  if (!isServerless || !currentArticle) return;
  e.preventDefault();
  const blob = new Blob([currentArticle.markdown || ''], { type: 'text/markdown;charset=utf-8' });
  const u = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = u;
  a.download = currentArticle.file || `${currentArticle.title || 'article'}.md`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
});

async function route() {
  const m = location.hash.match(/^#\/read\/(\w+)/);
  if (!m) { reader.hidden = true; home.hidden = false; document.title = '公众号转文档'; loadList(); return; }
  try {
    let a;
    if (isServerless) {
      a = localReadAll().find((x) => x.articleId === m[1]);
      if (!a) throw new Error('未在本地缓存中找到该文章');
    } else {
      a = await api('/api/articles/' + m[1]);
    }
    currentArticle = a;
    $('#doc').innerHTML = marked.parse(a.markdown || '');
    $('#dl').href = isServerless ? '#' : '/api/articles/' + a.articleId + '?download=1';
    currentId = a.articleId;
    $('#bookText').value = (a.books || []).join('\n');
    document.title = a.title;
    home.hidden = true; reader.hidden = false; window.scrollTo(0, 0);
  } catch (err) { alert(err.message); location.hash = ''; }
}
window.addEventListener('hashchange', route);
$('#back').onclick = () => { location.hash = ''; };
$('#pdf').onclick = () => window.print();
$('#copyBooks').onclick = async () => {
  const t = $('#bookText').value;
  try { await navigator.clipboard.writeText(t); } catch { $('#bookText').select(); document.execCommand('copy'); }
  $('#copyBooks').textContent = '已复制 ✓';
  setTimeout(() => ($('#copyBooks').textContent = '复制全部'), 1500);
};
$('#ocr').onclick = async () => {
  const b = $('#ocr');
  b.disabled = true; b.textContent = '识别中（首次需下载语言包，较慢）…';
  try {
    const a = await api('/api/articles/' + currentId + '/books?ocr=1', { method: 'POST', headers: apiKeyHeaders() });
    $('#bookText').value = (a.books || []).join('\n');
  } catch (err) { alert(err.message); }
  b.disabled = false; b.textContent = '识别图片中的书';
};

(async () => {
  try {
    const cfg = await api('/api/mode');
    isServerless = Boolean(cfg.serverless);
    if (isServerless) $('#ocr').hidden = true;
  } catch {}
  route();
})();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
