const axios = require('axios');
const fs = require('fs');
const path = require('path');

const IMAGES_DIR = path.join(require('./paths').DATA_DIR, 'images');
const CJK = '[\\u4e00-\\u9fa5]';

function clean(s) {
  return (s || '').replace(/\s+/g, ' ').trim();
}

// 规则提取：以《书名》为锚点，在前后文找作者
const NAME = '(' + CJK + '{2,5}(?:[·•]' + CJK + '{1,6})*|[A-Z][A-Za-z.\\-]+(?: [A-Z][A-Za-z.\\-]+){0,3})';
const TAG = '(?:[\\[（(【][^\\]）)】]{1,6}[\\]）)】]\\s*)?';
const NOT_CJK = '(?!' + CJK + '|[·•])';
const BAD_AUTHOR = /^(一书|这本|这部|那本|一文|一篇|一作|系列|之作|小说|作品|文集|全集|等|的|和|与|及|中|里|也|都|还|就|是|在|以|为|对|被|把|让|并|而|但|其|该|此)/;
const VERBS = '推荐|阅读|读完|读过|读|看|写|选|想到|到|喜欢|是|如|像|比如|例如|包括|还有|以及|和|与|及|由|作家|作者|诗人|导演';
const re = (src) => new RegExp(src);

function findAuthor(before, after) {
  let a;
  const D = '(?:[—–―－\\-]{1,3}|[｜|]|[:：])';
  // 1. 《书》——作者 / 《书》：作者
  if ((a = after.match(re('^[ \\t]*' + D + '[ \\t]*' + TAG + NAME)))) return a[1];
  // 2. 《书》，作者：xxx
  if ((a = after.match(re('^[ \\t]*[，,、（(]?[ \\t]*(?:作者|著者|文|by|By)[:：\\s]*' + TAG + NAME)))) return a[1];
  // 3. 《书》xxx 著
  if ((a = after.match(re('^[ \\t]*' + TAG + NAME + '[ \\t]*[著撰编]')))) return a[1];
  // 4. 《书》（xxx） / 《书》(xxx，2020)
  if ((a = after.match(re('^[ \\t]*[（(\\[【][ \\t]*' + TAG + NAME + '[ \\t]*[）)\\]】，,、]')))) return a[1];
  // 5. 作者：xxx 《书》
  if ((a = before.match(re('(?:作者|著者)[:：\\s]*' + TAG + NAME + '[ \\t]*$')))) return a[1];
  // 6. xxx的《书》 / xxx在《书》中 / xxx所著《书》
  const b2 = before.replace(re('^[\\s\\S]*(?:' + VERBS + '|[，。；：、！？\\n“”"\\s])'), '');
  const m6 = b2.match(/^([\s\S]*?)(?:所著的?|写的|撰写的|创作的|笔下的|写下|写出|的|在|于|用)[ \t]*$/);
  if (m6 && (a = m6[1].match(re(NAME + '$')))) return a[1];
  // 7. 《书》xxx（紧跟作者名，其后为标点/括号/换行/结尾）
  if ((a = after.match(re('^[ \\t]*' + TAG + NAME + NOT_CJK)))) {
    const t = a[0].trim();
    if (!BAD_AUTHOR.test(a[1]) && /^[\u4e00-\u9fa5A-Z]/.test(t)) return a[1];
  }
  return '';
}

function extractByRules(text) {
  text = text.replace(/[*_`]+/g, '').replace(/\r/g, '');
  const out = new Map();
  const rx = /《([^《》\n]{1,40})》/g;
  let m;
  while ((m = rx.exec(text))) {
    const title = clean(m[1]);
    if (!title) continue;
    const before = text.slice(Math.max(0, m.index - 30), m.index);
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 40);
    const author = findAuthor(before, after).replace(/^(?:作者|著)/, '').trim();
    if (!out.has(title) || (!out.get(title) && author)) out.set(title, author);
  }
  return [...out].map(([t, au]) => (au ? t + ' ' + au : t));
}

// 可选：配置 LLM_API_KEY 后用大模型提取（更准），兼容 OpenAI 接口
async function extractByLLM(text) {
  const key = process.env.LLM_API_KEY;
  if (!key) return null;
  const base = (process.env.LLM_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
  const r = await axios.post(
    base + '/chat/completions',
    {
      model: process.env.LLM_MODEL || 'gpt-4o-mini',
      temperature: 0,
      messages: [
        {
          role: 'system',
          content:
            '从用户给出的文章文本中提取所有提到的书籍及其作者。每本书一行，格式严格为“书名 作者”（外文书用原文书名和作者原名，便于在 Z-Library 搜索；作者未知则只写书名）。不要序号、书名号或任何解释，没有则输出空。',
        },
        { role: 'user', content: text.slice(0, 24000) },
      ],
    },
    { headers: { Authorization: 'Bearer ' + key }, timeout: 60000 }
  );
  return r.data.choices[0].message.content
    .split('\n')
    .map((l) => clean(l.replace(/^[-*\d.\s]+/, '').replace(/[《》]/g, '')))
    .filter(Boolean);
}

let workerP;
async function ocrImages(articleId, onProgress) {
  const { createWorker } = require('tesseract.js');
  workerP = workerP || createWorker('chi_sim+eng');
  const worker = await workerP;
  const dir = path.join(IMAGES_DIR, articleId);
  if (!fs.existsSync(dir)) return '';
  const files = fs.readdirSync(dir).filter((f) => /\.(jpg|png|webp)$/i.test(f)).sort();
  let all = '';
  for (let i = 0; i < files.length; i++) {
    try {
      const { data } = await worker.recognize(path.join(dir, files[i]));
      all += '\n' + data.text.replace(/(?<=[\u4e00-\u9fa5])\s+(?=[\u4e00-\u9fa5])/g, '');
    } catch (e) {
      console.warn('OCR 失败', files[i], e.message);
    }
    if (onProgress) onProgress(i + 1, files.length);
  }
  return all;
}

function merge(...lists) {
  const seen = new Set();
  const res = [];
  for (const l of lists.flat()) {
    const k = l.replace(/\s+/g, '').toLowerCase();
    if (k && !seen.has(k)) {
      seen.add(k);
      res.push(l);
    }
  }
  return res;
}

async function extractBooks(text, extraText = '') {
  const full = text + '\n' + extraText;
  const rules = extractByRules(full);
  let llm = null;
  try {
    llm = await extractByLLM(full);
  } catch (e) {
    console.warn('LLM 提取失败，回退规则:', e.message);
  }
  return llm ? merge(llm) : rules;
}

module.exports = { extractBooks, extractByRules, ocrImages };





