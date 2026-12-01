# Agent 部署指南

目标：在本机部署并启动「公众号文章转文档」服务。

1. 检查 `node -v`，需 ≥ 18；没有则提示用户安装 Node.js LTS（或改用 Releases 里的 exe，无需 Node）。
2. 在仓库根目录执行 `npm install`。
3. 启动：`npm start`（长期运行的后台进程；Windows 下建议用后台/daemon 方式启动，否则命令结束进程会被关闭）。默认端口 3000，可用 `PORT` 修改。
4. 自检：访问 `http://localhost:3000/` 应返回 200；`GET /api/articles` 应返回 `[]` 或文章列表。
5. 告诉用户访问地址。想在手机访问时，用电脑局域网 IP（同一 WiFi），并提醒放行防火墙端口。
6. 若要公网暴露，必须先设置环境变量 `API_KEY`。

注意：
- 不要引入数据库或前端构建工具；数据在 `data/`（已 gitignore）。
- 图片 OCR（`?ocr=1`）依赖 tesseract.js 在线下载语言包，网络不通时会失败，属已知限制。
- 抓取依赖 `mp.weixin.qq.com`，遇微信环境验证时请稍后重试或换链接。
