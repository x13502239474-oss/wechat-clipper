const fs = require('fs');
const path = require('path');
const TurndownService = require('turndown');

const DATA = require('./paths').DATA_DIR;
const DOCS = path.join(DATA, 'docs');
const INDEX = path.join(DATA, 'articles.json');

function ensure() {
  fs.mkdirSync(DOCS, { recursive: true });
  fs.mkdirSync(path.join(DATA, 'images'), { recursive: true });
  if (!fs.existsSync(INDEX)) fs.writeFileSync(INDEX, '[]');
}

function readIndex() {
  ensure();
  try {
    return JSON.parse(fs.readFileSync(INDEX, 'utf8'));
  } catch {
    return [];
  }
}
function writeIndex(list) {
  ensure();
  fs.writeFileSync(INDEX, JSON.stringify(list, null, 2));
}

const td = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-' });
// 微信嵌套 section/span 直接展开为内容；section 视作块级
td.addRule('wxSection', {
  filter: ['section', 'figure', 'figcaption'],
  replacement: (content) => (content.trim() ? '\n\n' + content.trim() + '\n\n' : ''),
});
td.addRule('wxSpan', { filter: ['span'], replacement: (c) => c });
td.addRule('wxImg', {
  filter: 'img',
  replacement: (_c, node) => {
    const src = node.getAttribute('src');
    return src ? `\n\n![${(node.getAttribute('alt') || '').replace(/[\[\]]/g, '')}](${src})\n\n` : '';
  },
});

function safeName(s) {
  return (s || 'untitled').replace(/[\\/:*?"<>|\r\n\t]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 80) || 'untitled';
}

function buildMarkdown(data) {
  let body = td.turndown(data.html).replace(/\u00a0/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  const meta =
    `# ${data.title}\n\n` +
    `> 来源公众号：${data.account}  \n> 发布日期：${data.date}  \n> 原文链接：${data.url}\n\n---\n\n`;
  const file = `${safeName(data.title)}_${data.articleId}.md`;
  const markdown = meta + body + '\n';
  const record = {
    articleId: data.articleId,
    title: data.title,
    account: data.account,
    date: data.date,
    url: data.url,
    imageCount: data.imageCount,
    file,
    createdAt: new Date().toISOString(),
  };
  return { file, markdown, record };
}

function save(data) {
  ensure();
  const { file, markdown, record } = buildMarkdown(data);

  const list = readIndex();
  const old = list.find((a) => a.articleId === data.articleId);
  if (old && old.file !== file) fs.rmSync(path.join(DOCS, old.file), { force: true });
  fs.writeFileSync(path.join(DOCS, file), markdown);

  const next = [record, ...list.filter((a) => a.articleId !== data.articleId)];
  writeIndex(next);
  return record;
}

function remove(id) {
  const list = readIndex();
  const item = list.find((a) => a.articleId === id);
  if (!item) return false;
  fs.rmSync(path.join(DOCS, item.file), { force: true });
  fs.rmSync(path.join(DATA, 'images', item.articleId), { recursive: true, force: true });
  writeIndex(list.filter((a) => a.articleId !== id));
  return true;
}

function update(id, patch) {
  const list = readIndex();
  const i = list.findIndex((a) => a.articleId === id);
  if (i < 0) return null;
  list[i] = { ...list[i], ...patch };
  writeIndex(list);
  return list[i];
}

module.exports = { buildMarkdown, save, remove, update, readIndex, DOCS };

