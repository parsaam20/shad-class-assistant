@echo off
chcp 65001 > nul
echo در حال آماده‌سازی دستیار هوشمند کلاس شاد...
if not exist .venv (
    python -m venv .venv
)
call .venv\Scripts\activate
pip install -r requirements.txt
if not exist .env (
    copy .env.example .env > nul
)
playwright install chromium
python main.py --mode dashboard
pause
