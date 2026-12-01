const express = require('express');
const path = require('path');
const fs = require('fs');
const { scrape } = require('./services/scraper');
const converter = require('./services/converter');
const cheerio = require('cheerio');
const { extractBooks, ocrImages } = require('./services/books');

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
app.use('/media', express.static(path.join(require('./services/paths').DATA_DIR, 'images')));

app.post('/api/clip', auth, async (req, res) => {
  try {
    const data = await scrape((req.body && req.body.url || '').trim());
    const rec = converter.save(data);
    const books = await extractBooks(data.text);
    res.json(converter.update(rec.articleId, { books }));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// 识别书单：文字 + （可选）图片 OCR
app.post('/api/articles/:id/books', auth, async (req, res) => {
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
  const q = (req.query.q || '').toString().trim().toLowerCase();
  let list = converter.readIndex();
  if (q) list = list.filter((a) => a.title.toLowerCase().includes(q) || a.account.toLowerCase().includes(q));
  res.json(list);
});

app.get('/api/articles/:id', (req, res) => {
  const item = converter.readIndex().find((a) => a.articleId === req.params.id);
  if (!item) return res.status(404).json({ error: '文章不存在' });
  const file = path.join(converter.DOCS, item.file);
  if (!fs.existsSync(file)) return res.status(404).json({ error: '文档文件已丢失' });
  if (req.query.download === '1') return res.download(file, item.file);
  res.json({ ...item, markdown: fs.readFileSync(file, 'utf8') });
});

app.delete('/api/articles/:id', auth, (req, res) => {
  if (!converter.remove(req.params.id)) return res.status(404).json({ error: '文章不存在' });
  res.json({ ok: true });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  const url = `http://localhost:${PORT}`;
  console.log(`Server running at ${url}`);
  if (process.pkg || process.env.OPEN_BROWSER === '1') require('child_process').exec(`start "" ${url}`);
});

