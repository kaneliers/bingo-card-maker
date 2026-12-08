@echo off
chcp 65001 >nul
cd /d "%~dp0"
set GOPROXY=https://goproxy.cn,direct
echo 正在编译...
go build -trimpath -ldflags "-s -w -H windowsgui" -o "关键词Bingo-SwissY2K.exe" .
if errorlevel 1 (
  echo 编译失败。
  pause
  exit /b 1
)
echo 编译完成：关键词Bingo-SwissY2K.exe
pause
