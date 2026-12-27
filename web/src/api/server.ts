// Сервер обработки уроков. Работает в GitHub Codespaces (или на своём компьютере), пока он запущен.
// Повторению, курсам, статистике и обмену с Anki сервер не нужен — только загрузке уроков,
// подбору перевода к словам из списка и озвучке.
import { supabase } from '../lib/supabase';

const SERVER = (import.meta.env.VITE_SERVER_URL as string | undefined)?.replace(/\/$/, '');

export const serverConfigured = Boolean(SERVER);

export const SERVER_DOWN =
  'Сервер обработки уроков не запущен. Откройте Codespace репозитория (Code → Codespaces) и подождите минуту — сервер стартует сам.';

export type ProcessResult =
  | { no_new_words: true; skipped_known: number }
  | { lesson_id: string; cards: number; needs_translation: number; skipped_known: number; cut?: number };

/** Отвечает ли сервер: true / false. */
export async function serverAlive(timeoutMs = 6000): Promise<boolean> {
  if (!SERVER) return false;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(`${SERVER}/health`, { cache: 'no-store', signal: ctrl.signal });
    return r.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export interface WordInfo {
  id: string;
  term: string;
  lemma: string | null;
  article: string | null;
  transcription: string | null;
  meaning: string | null;
  word_audio_path: string | null;
}

/** Перевод, транскрипция, артикль и звук для слов (Ф-14). Сервер принимает до 50 слов за раз. */
export async function describeWords(
  courseId: string,
  words: { id: string; term: string; article: string | null; translate: boolean }[],
  onProgress: (done: number) => void,
): Promise<Map<string, WordInfo>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Нужно войти заново');
  const out = new Map<string, WordInfo>();
  for (let i = 0; i < words.length; i += 50) {
    onProgress(i);
    const r = await fetch(`${SERVER}/words`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ course_id: courseId, words: words.slice(i, i + 50) }),
    });
    if (!r.ok) throw new Error(`Ошибка сервера (${r.status})`);
    for (const w of ((await r.json()) as { words: WordInfo[] }).words) out.set(w.id, w);
  }
  return out;
}

export async function processLesson(form: FormData, onStatus: (s: string) => void): Promise<ProcessResult> {
  if (!SERVER) throw new Error('Сервер обработки не настроен (переменная VITE_SERVER_URL)');
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Нужно войти заново');

  onStatus('Подключение к серверу…');
  if (!(await serverAlive(10000))) throw new Error(SERVER_DOWN);
  onStatus('Выделяю новые слова, подбираю перевод и звук…');
  let r: Response;
  try {
    r = await fetch(`${SERVER}/lessons`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
  } catch {
    throw new Error(SERVER_DOWN);
  }
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(typeof body.detail === 'string' ? body.detail : `Ошибка сервера (${r.status})`);
  return body as ProcessResult;
}
