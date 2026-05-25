@echo off
chcp 65001 >nul
REM ===== Arcana Oraculum · AI 塔羅啟動 =====
REM 注意：GROQ_API_KEY 請貼你自己生成的 key，不要 commit 到 git

set GROQ_API_KEY=請輸入你的APIKEY
set SDXL_URL=http://127.0.0.1:7860

echo.
echo ============================================================
echo  Arcana Oraculum · AI 塔羅
echo ------------------------------------------------------------
echo  Tarot UI    : http://127.0.0.1:8080/
echo  Admin Panel : http://127.0.0.1:8080/admin
echo  Healthz     : http://127.0.0.1:8080/healthz
echo ============================================================
echo.

python app.py
pause