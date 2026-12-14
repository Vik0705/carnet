#!/usr/bin/env bash
# Разовая подготовка Codespace (≈7 минут): ffmpeg, пакеты Python, словарь, модели и голоса.
# Данные лежат в /workspaces/carnet-data — эта папка сохраняется, пока существует Codespace.
set -euo pipefail
cd "$(dirname "$0")/.."
export DATA_DIR=/workspaces/carnet-data
mkdir -p "$DATA_DIR"

echo "== 1/4 ffmpeg"
sudo apt-get update -qq && sudo apt-get install -y -qq ffmpeg >/dev/null

echo "== 2/4 пакеты Python"
pip install -q --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu
pip install -q --no-cache-dir -r requirements.txt

echo "== 3/4 словарь Wiktionary (≈3 минуты)"
if [ ! -f "$DATA_DIR/dict.sqlite" ]; then
  python -m app.build_dictionary --out "$DATA_DIR/dict.sqlite"
fi

echo "== 4/4 модели и голоса французского и английского"
python -m app.prefetch fr en

echo "Готово. Сервер запускается автоматически при каждом старте Codespace."
