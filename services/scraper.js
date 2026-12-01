const axios = require('axios');
const cheerio = require('cheerio');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const { DATA_DIR } = require('./paths');
const IMAGES_DIR = path.join(DATA_DIR, 'images');

function pad(n) {
  return String(n).padStart(2, '0');
}
function fmtDate(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function extFrom(url, contentType) {
  const fmt = (url.match(/[?&]wx_fmt=(\w+)/) || [])[1];
  const map = { jpeg: 'jpg', jpg: 'jpg', png: 'png', gif: 'gif', webp: 'webp' };
  if (fmt && map[fmt.toLowerCase()]) return map[fmt.toLowerCase()];
  const ct = (contentType || '').toLowerCase();
  if (ct.includes('png')) return 'png';
  if (ct.includes('gif')) return 'gif';
  if (ct.includes('webp')) return 'webp';
  if (ct.includes('jpeg') || ct.includes('jpg')) return 'jpg';
  const m = url.split('?')[0].match(/\.(jpg|jpeg|png|gif|webp)$/i);
  if (m) return m[1].toLowerCase().replace('jpeg', 'jpg');
  return 'jpg';
}

async function scrape(url, opts = {}) {
  const serverless = opts.serverless ?? Boolean(process.env.VERCEL);
  if (typeof url !== 'string' || !url.includes('mp.weixin.qq.com')) {
    throw new Error('链接无效：仅支持 mp.weixin.qq.com 的公众号文章链接');
  }
  let html;
  try {
    const res = await axios.get(url, {
      headers: { 'User-Agent': UA, 'Accept-Language': 'zh-CN,zh;q=0.9' },
      timeout: 20000,
      responseType: 'text',
    });
    html = res.data;
  } catch (e) {
    throw new Error('页面请求失败：' + (e.message || '网络错误'));
  }

  const $ = cheerio.load(html);
  let content = $('#js_content');
  let picTitle = '', picAccount = '';
  if (!content.length) {
    // 图片消息（小绿书）：正文文字与图片都在页面脚本 window.cgiDataNew 中
    const pic = parsePicturePage(html);
    if (!pic) {
      throw new Error('未找到文章正文：链接可能已失效、被删除，或触发了微信的环境验证，请稍后重试或更换链接');
    }
    picTitle = pic.title;
    picAccount = pic.account;
    const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const paras = pic.desc.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => `<p>${esc(l)}</p>`).join('');
    const imgs = pic.images.map((u) => `<p><img data-src="${u.replace(/"/g, '&quot;')}"></p>`).join('');
    content = paras + imgs;
    // 后续统一用 content 所属的文档处理
    return finish(`<div id="js_content">${content}</div>`, { title: picTitle || $('meta[property="og:title"]').attr('content'), account: picAccount, html, url, serverless });
  }

  return finish($.html(content), {
    title: $('#activity-name').text().trim() || $('meta[property="og:title"]').attr('content') || '未命名文章',
    account: $('#js_name').text().trim() || '未知公众号',
    html,
    url,
    serverless,
  });
}

function unescapeJs(s) {
  return s
    .replace(/\\x([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\n/g, '\n')
    .replace(/\\(['"\\\/])/g, '$1');
}

function parsePicturePage(html) {
  const start = html.indexOf('window.cgiDataNew');
  if (start < 0) return null;
  const seg = html.slice(start);
  const str = (key) => {
    const m = seg.match(new RegExp(`\\b${key}:\\s*'((?:[^'\\\\]|\\\\.)*)'`));
    return m ? unescapeJs(m[1]) : '';
  };
  const desc = str('desc');
  // picture_page_info_list 数组（按方括号配平截取）
  const images = [];
  const k = seg.indexOf('picture_page_info_list');
  if (k >= 0) {
    const b = seg.indexOf('[', k);
    let depth = 0, e = b;
    for (; e < seg.length; e++) {
      if (seg[e] === '[') depth++;
      else if (seg[e] === ']' && --depth === 0) break;
    }
    const arr = seg.slice(b, e);
    for (const m of arr.matchAll(/cdn_url:\s*'((?:[^'\\]|\\.)*)'/g)) {
      const u = unescapeJs(m[1]).replace(/&amp;/g, '&');
      if (!images.includes(u)) images.push(u);
    }
  }
  if (!desc && !images.length) return null;
  return { title: str('title'), account: str('nick_name'), desc, images };
}

async function finish(content, { title, account, html, url, serverless }) {
  const $ = cheerio.load(content);
  content = $('#js_content');
  title = title || '未命名文章';
  account = account || '未知公众号';
  let date = fmtDate(new Date());
  const ct = html.match(/(?:var\s+ct|window\.ct)\s*=\s*['"]?(\d{9,13})/);
  if (ct) {
    let ts = Number(ct[1]);
    if (ts < 1e12) ts *= 1000;
    date = fmtDate(new Date(ts));
  }

  content.find('script, style, mp-common-mpaudio, qqmusic, mpvoice, iframe').remove();
  content.removeAttr('style');

  const articleId = crypto.createHash('md5').update(url).digest('hex').slice(0, 10);
  const dir = path.join(IMAGES_DIR, articleId);
  if (!serverless) {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
  }

  const imgs = content.find('img').toArray();
  let count = 0;
  for (const el of imgs) {
    const $img = $(el);
    let src = $img.attr('data-src') || $img.attr('src');
    if (!src || src.startsWith('data:')) {
      $img.remove();
      continue;
    }
    if (src.startsWith('//')) src = 'https:' + src;
    if (!/^https?:/i.test(src)) {
      $img.remove();
      continue;
    }
    if (serverless) {
      count++;
      $img.attr('src', `/api/img?u=${encodeURIComponent(src)}`);
      $img.removeAttr('data-src');
      continue;
    }
    try {
      const r = await axios.get(src, {
        responseType: 'arraybuffer',
        headers: { 'User-Agent': UA }, // 刻意不带 Referer
        timeout: 20000,
      });
      const ext = extFrom(src, r.headers['content-type']);
      const name = `img_${String(count + 1).padStart(3, '0')}.${ext}`;
      fs.writeFileSync(path.join(dir, name), r.data);
      count++;
      $img.attr('src', `/media/${articleId}/${name}`);
      $img.removeAttr('data-src');
    } catch (e) {
      console.warn('图片下载失败:', src.slice(0, 80), e.message);
      $img.remove();
    }
  }

  const htmlOut = $.html(content);
  const text = cheerio.load(htmlOut.replace(/<\/(p|section|div|li|h\d)>|<br\s*\/?>/gi, '$&\n')).text();
  return { articleId, title, account, date, url, imageCount: count, html: htmlOut, text };
}

module.exports = { scrape };



