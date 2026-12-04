@echo off
chcp 65001 >nul
title showdeck

echo ================================================
echo  showdeck 剧集聚合 v0.1.0  一键启动
echo ================================================
echo.

cd /d "%~dp0"

echo [1/3] 检查 Node.js 环境...
where node >nul 2>nul
if errorlevel 1 (
    echo [错误] 没有找到 Node.js。
    echo 请先到 https://nodejs.org/ 下载并安装 Node.js 18 或更高版本，安装时保持默认选项即可。
    echo 安装完成后，重新双击本文件。
    echo.
    pause
    exit /b 1
)
node -v
where npm >nul 2>nul
if errorlevel 1 (
    echo [错误] 没有找到 npm，请重新安装 Node.js 并保持默认选项。
    echo.
    pause
    exit /b 1
)

echo.
echo [2/3] 检查项目依赖...
if not exist "node_modules\" (
    echo 首次运行，正在安装依赖，请稍候...
    echo 使用国内镜像源：https://registry.npmmirror.com
    call npm install --registry=https://registry.npmmirror.com
    if errorlevel 1 (
        echo [错误] 依赖安装失败，请检查网络后重试。
        echo.
        pause
        exit /b 1
    )
) else (
    echo 依赖已存在，跳过安装。
)

echo.
echo [3/3] 启动本地服务...
echo 启动后请在浏览器打开：http://localhost:5173
echo 如需停止，请按 Ctrl + C；若提示 Terminate batch job，请输入 Y 确认。
echo.
call npm run dev

echo.
echo 服务已停止。你的规则与观看记录都保存在浏览器本地，不会丢失。
echo 下次使用直接双击本文件即可。
pause
exit /b 0
