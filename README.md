# 公众号文章转文档 + 书单提取 (PWA)

粘贴 `mp.weixin.qq.com` 文章链接 → 本地保存 Markdown 与图片；自动提取文中书名和作者，每行一本 `书名 作者`，可直接复制到 Z-Library 搜索。支持图文消息（小绿书）。可导出 PDF、下载 `.md`。

## 方式一：免命令行（Windows，推荐）
到 [Releases](../../releases/latest) 下载 `WeChatClipper.exe`，双击运行，浏览器会自动打开 http://localhost:3000 。
数据保存在 exe 同目录的 `data/` 文件夹。Windows 若弹出 SmartScreen，点“更多信息 → 仍要运行”。
> exe 版不含“识别图片中的书”（OCR）功能。

## 方式二：手动部署（需 Node.js 18+）
```bash
git clone https://github.com/x13502239474-oss/wechat-clipper.git
cd wechat-clipper
npm install
npm start          # http://localhost:3000
```
Windows 也可双击 `start.bat`。

## 方式三：让 AI Agent 部署
把下面这句话发给你的 agent（Antigravity / Claude Code / Codex 等）：

> 请把 https://github.com/x13502239474-oss/wechat-clipper 克隆到当前目录，阅读其中的 AGENTS.md 并按步骤部署启动，完成后告诉我访问地址。

## 配置（环境变量，均可选）
| 变量 | 说明 |
|---|---|
| `PORT` | 端口，默认 3000 |
| `API_KEY` | 设置后，`POST /api/clip` 与 `DELETE` 需带请求头 `x-api-key`（公网部署务必设置） |
| `DATA_DIR` | 数据目录，默认项目下 `data/` |
| `LLM_API_KEY` / `LLM_BASE_URL` / `LLM_MODEL` | 配置后书单提取改用大模型（OpenAI 兼容接口），更灵活准确 |

## 接口
- `POST /api/clip` `{ "url": "..." }`
- `GET /api/articles?q=`
- `GET /api/articles/:id`（`?download=1` 下载 .md）
- `POST /api/articles/:id/books?ocr=1` 重新识别书单
- `DELETE /api/articles/:id`

## 数据
`data/articles.json` 索引、`data/docs/*.md` 文档、`data/images/<articleId>/` 图片。无外部数据库。

## 打包 exe（开发者）
```bash
npm install
npx pkg . -o dist/WeChatClipper.exe
```

