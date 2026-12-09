#!/usr/bin/env bash
set -e
echo "در حال آماده‌سازی دستیار هوشمند کلاس شاد..."
if [ ! -d ".venv" ]; then
  python3 -m venv .venv
fi
source .venv/bin/activate
pip install -r requirements.txt
if [ ! -f ".env" ]; then
  cp .env.example .env
fi
playwright install chromium
python3 main.py --mode dashboard
