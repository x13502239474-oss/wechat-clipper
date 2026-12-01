const express = require('express');
const path = require('path');
const fs = require('fs');
const axios = require('axios');
const { scrape } = require('./services/scraper');
const converter = require('./services/converter');
const { extractBooks, ocrImages } = require('./services/books');

const IS_VERCEL = Boolean(process.env.VERCEL);
const IMG_HOSTS = new Set(['mmbiz.qpic.cn', 'mmbiz.qlogo.cn', 'res.wx.qq.com', 'wx.qlogo.cn', 'mmsns.qpic.cn']);
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const app = express();
process.on('uncaughtException', (e) => console.error('uncaughtException:', e.message));
process.on('unhandledRejection', (e) => console.error('unhandledRejection:', e && e.message));
app.use(express.json());

function auth(req, res, next) {
  const key = process.env.API_KEY;
  if (key && req.get('x-api-key') !== key) return res.status(401).json({ error: 'API Key 无效或缺失' });
  next();
}

app.use(express.static(path.join(__dirname, 'public')));
if (!IS_VERCEL) {
  app.use('/media', express.static(path.join(require('./services/paths').DATA_DIR, 'images')));
}

app.get('/api/mode', (_req, res) => {
  res.json({ serverless: IS_VERCEL });
});

// 云端图片去防盗链代理（仅允许微信官方图床域名）
app.get('/api/img', async (req, res) => {
  const raw = (req.query.u || '').toString();
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return res.status(400).send('bad url');
  }
  if (!/^https?:$/.test(parsed.protocol) || !IMG_HOSTS.has(parsed.hostname)) {
    return res.status(403).send('forbidden host');
  }
  try {
    const r = await axios.get(parsed.href, {
      responseType: 'arraybuffer',
      headers: { 'User-Agent': UA }, // 不携带 Referer 绕过防盗链
      timeout: 15000,
    });
    res.set('Content-Type', r.headers['content-type'] || 'image/jpeg');
    res.set('Cache-Control', 'public, max-age=86400, s-maxage=604800');
    res.send(Buffer.from(r.data));
  } catch {
    res.status(502).send('image fetch failed');
  }
});

app.post('/api/clip', auth, async (req, res) => {
  try {
    const data = await scrape(((req.body && req.body.url) || '').trim(), { serverless: IS_VERCEL });
    const books = await extractBooks(data.text);
    if (IS_VERCEL) {
      const { record, markdown } = converter.buildMarkdown(data);
      return res.json({ ...record, books, markdown });
    }
    const rec = converter.save(data);
    res.json(converter.update(rec.articleId, { books }));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// 识别书单：文字 + （可选）图片 OCR（仅本地模式支持）
app.post('/api/articles/:id/books', auth, async (req, res) => {
  if (IS_VERCEL) return res.status(400).json({ error: '在线版暂不支持图片 OCR，请使用本地版' });
  const item = converter.readIndex().find((a) => a.articleId === req.params.id);
  if (!item) return res.status(404).json({ error: '文章不存在' });
  try {
    const md = fs.readFileSync(path.join(converter.DOCS, item.file), 'utf8').replace(/!\[[^\]]*\]\([^)]*\)/g, '');
    const ocr = req.query.ocr === '1' ? await ocrImages(item.articleId) : '';
    const books = await extractBooks(md, ocr);
    res.json(converter.update(item.articleId, { books }));
  } catch (e) {
    res.status(500).json({ error: '识别失败：' + e.message });
  }
});

app.get('/api/articles', (req, res) => {
  if (IS_VERCEL) return res.json([]);
  const q = (req.query.q || '').toString().trim().toLowerCase();
  let list = converter.readIndex();
  if (q) list = list.filter((a) => a.title.toLowerCase().includes(q) || a.account.toLowerCase().includes(q));
  res.json(list);
});

app.get('/api/articles/:id', (req, res) => {
  if (IS_VERCEL) return res.status(404).json({ error: '在线版数据保存在浏览器本地' });
  const item = converter.readIndex().find((a) => a.articleId === req.params.id);
  if (!item) return res.status(404).json({ error: '文章不存在' });
  const file = path.join(converter.DOCS, item.file);
  if (!fs.existsSync(file)) return res.status(404).json({ error: '文档文件已丢失' });
  if (req.query.download === '1') return res.download(file, item.file);
  res.json({ ...item, markdown: fs.readFileSync(file, 'utf8') });
});

app.delete('/api/articles/:id', auth, (req, res) => {
  if (IS_VERCEL) return res.json({ ok: true });
  if (!converter.remove(req.params.id)) return res.status(404).json({ error: '文章不存在' });
  res.json({ ok: true });
});

if (require.main === module) {
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => {
    const url = `http://localhost:${PORT}`;
    console.log(`Server running at ${url}`);
    if (process.pkg || process.env.OPEN_BROWSER === '1') require('child_process').exec(`start "" ${url}`);
  });
}

module.exports = app;
