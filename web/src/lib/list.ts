// Разбор готового списка карточек (Ф-14): одна карточка на строку, поля через «;» —
// «лицевая сторона ; оборотная сторона ; транскрипция ; урок». Транскрипция и урок необязательны.
import { nfc, splitArticle } from './text';
import type { CourseType } from './types';

const MB = 1024 * 1024;
export const MSG_LIST_EMPTY = 'Список пуст';
export const MSG_LIST_FORMAT = 'Формат не поддерживается';

export interface ListRow {
  line: number; // номер строки в исходном тексте, с 1
  term: string;
  article: string | null;
  meaning: string | null; // null — одно слово, перевод подбирается автоматически
  transcription: string | null;
  lesson: string | null;
}

export interface Skipped {
  line: number;
  reason: string;
}

export function checkListInput(text: string, file: Pick<File, 'name' | 'size'> | null): string | null {
  if (file) {
    if (!/\.(txt|md)$/i.test(file.name) || file.size > 5 * MB) return MSG_LIST_FORMAT;
    return file.size === 0 ? MSG_LIST_EMPTY : null;
  }
  return text.trim() ? null : MSG_LIST_EMPTY;
}

const CYRILLIC = /\p{Script=Cyrillic}/u;
const LATIN = /\p{Script=Latin}/u;
const isCyrillicLang = (lang: string | null) => lang === 'ru' || lang === 'uk';

/** Слово и перевод перепутаны местами? Видно, только если у языков разный алфавит. */
function swapped(first: string, second: string, target: string | null, native: string | null): boolean {
  if (isCyrillicLang(target) === isCyrillicLang(native)) return false;
  const own = isCyrillicLang(target) ? CYRILLIC : LATIN;
  const other = isCyrillicLang(target) ? LATIN : CYRILLIC;
  return !own.test(first) && other.test(first) && own.test(second) && !other.test(second);
}

export function parseList(
  raw: string,
  course: { type: CourseType; target_lang: string | null; native_lang: string | null },
): { rows: ListRow[]; skipped: Skipped[] } {
  const rows: ListRow[] = [];
  const skipped: Skipped[] = [];
  const isLanguage = course.type === 'language';

  nfc(raw.replace(/^\uFEFF/, '')).split(/\r\n|\r|\n/).forEach((source, i) => {
    const line = i + 1;
    let s = source.trim();
    if (!s || /^#{1,6}\s/.test(s) || /^(-{3,}|\*{3,}|_{3,})$/.test(s)) return; // пустые строки, заголовки и линии .md
    s = s.replace(/^(?:[-*+•]|\d+[.)])\s+/, '').replace(/\*\*|__|`/g, ''); // маркеры списка и выделение .md

    const f = s.split(';').map((x) => x.trim());
    const filled = f.filter(Boolean).length;
    if (filled === 0) return void skipped.push({ line, reason: 'пустая строка' });
    let [front, back = ''] = f;

    if (!front) return void skipped.push({ line, reason: isLanguage ? 'нет слова' : 'нет термина' });
    if (!back) {
      const bare = splitArticle(front, course.target_lang).term;
      if (!isLanguage) return void skipped.push({ line, reason: 'нет определения' });
      if (/\s/.test(bare)) return void skipped.push({ line, reason: 'нет перевода (без перевода можно указать только одно слово)' });
      if (!/\p{L}/u.test(bare)) return void skipped.push({ line, reason: 'это не слово' });
    } else if (isLanguage && swapped(front, back, course.target_lang, course.native_lang)) {
      [front, back] = [back, front];
    }
    if (front.length > 500) return void skipped.push({ line, reason: 'слишком длинная лицевая сторона' });
    if ((f[3] ?? '').length > 200) return void skipped.push({ line, reason: 'название урока длиннее 200 символов' });

    const { article, term } = isLanguage ? splitArticle(front, course.target_lang) : { article: null, term: front };
    rows.push({ line, term, article, meaning: back || null, transcription: f[2] || null, lesson: f[3] || null });
  });
  return { rows, skipped };
}

/** Отчёт из раздела 5 SyRS: «Добавлено N, пропущено M: строки …». */
export function listReport(added: number, skipped: Skipped[]): string {
  const lines = [...skipped].sort((a, b) => a.line - b.line).map((s) => s.line);
  return `Добавлено ${added}, пропущено ${skipped.length}${lines.length ? `: строки ${lines.join(', ')}` : ''}`;
}
