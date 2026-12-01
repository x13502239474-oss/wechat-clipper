@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul || (echo 未检测到 Node.js，请先安装 https://nodejs.org 或直接使用 Release 里的 exe & pause & exit /b 1)
if not exist node_modules call npm install
set OPEN_BROWSER=1
call npm start
pause
