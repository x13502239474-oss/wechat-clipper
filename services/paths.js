const path = require('path');

// 打包成 exe 后，数据目录放在 exe 同级的 data/；源码运行时放在项目根目录的 data/
const BASE = process.pkg ? path.dirname(process.execPath) : path.join(__dirname, '..');
module.exports = { DATA_DIR: process.env.DATA_DIR || path.join(BASE, 'data') };
