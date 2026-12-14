#!/usr/bin/env bash
# Запуск сервера при каждом старте Codespace. Можно запустить и вручную: bash server/scripts/codespace-start.sh
cd "$(dirname "$0")/.."
export DATA_DIR=/workspaces/carnet-data
LOG=/tmp/carnet-server.log

if [ -z "${SUPABASE_URL:-}" ] || [ -z "${SUPABASE_ANON_KEY:-}" ]; then
  echo "!! Нет секретов SUPABASE_URL и SUPABASE_ANON_KEY."
  echo "   GitHub → Settings → Secrets and variables → Codespaces → New repository secret, затем перезапустите Codespace."
fi

pkill -f "uvicorn app.main" 2>/dev/null || true
nohup python -m uvicorn app.main:app --host 0.0.0.0 --port 7860 >"$LOG" 2>&1 &

# Ждём, пока сервер ответит, и открываем порт для сайта (без входа в GitHub)
for _ in $(seq 1 60); do
  curl -sf http://localhost:7860/health >/dev/null && break
  sleep 1
done
if [ -n "${CODESPACE_NAME:-}" ]; then
  gh codespace ports visibility 7860:public -c "$CODESPACE_NAME" >/dev/null 2>&1 \
    || echo "!! Сделайте порт публичным: вкладка PORTS → правый клик по 7860 → Port Visibility → Public"
  echo
  echo "Сервер Carnet запущен. Адрес для переменной VITE_SERVER_URL:"
  echo "  https://${CODESPACE_NAME}-7860.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}"
else
  echo "Сервер Carnet запущен: http://localhost:7860"
fi
echo "Журнал сервера: tail -f $LOG"
