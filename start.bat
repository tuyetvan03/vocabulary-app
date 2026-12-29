@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Starting VocabFlow Frontend + Backend Server...
start "" /B cmd /c "timeout /t 1 /nobreak >nul && start http://localhost:8000"
python server.py
pause
