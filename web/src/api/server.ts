// Сервер обработки уроков (Hugging Face Space). Бесплатный Space засыпает и просыпается за 1–2 минуты.
import { supabase } from '../lib/supabase';

const SERVER = (import.meta.env.VITE_SERVER_URL as string | undefined)?.replace(/\/$/, '');

export const serverConfigured = Boolean(SERVER);

export type ProcessResult =
  | { no_new_words: true; skipped_known: number }
  | { lesson_id: string; cards: number; needs_translation: number; skipped_known: number };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Дождаться, пока сервер проснётся (до ~3 минут). */
async function wakeUp(onStatus: (s: string) => void): Promise<void> {
  const started = Date.now();
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await fetch(`${SERVER}/health`, { cache: 'no-store' });
      if (r.ok) return;
    } catch {
      /* сервер ещё не отвечает */
    }
    const waited = Math.round((Date.now() - started) / 1000);
    if (waited > 180) throw new Error('Сервер обработки не отвечает. Попробуйте через несколько минут.');
    onStatus(`Сервер просыпается… ${waited} с (бесплатный сервер засыпает, когда им не пользуются)`);
    await sleep(attempt < 3 ? 3000 : 6000);
  }
}

export async function processLesson(form: FormData, onStatus: (s: string) => void): Promise<ProcessResult> {
  if (!SERVER) throw new Error('Сервер обработки не настроен (переменная VITE_SERVER_URL)');
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Нужно войти заново');

  onStatus('Подключение к серверу…');
  await wakeUp(onStatus);
  onStatus('Выделяю новые слова, подбираю перевод и звук…');
  const r = await fetch(`${SERVER}/lessons`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(typeof body.detail === 'string' ? body.detail : `Ошибка сервера (${r.status})`);
  return body as ProcessResult;
}
