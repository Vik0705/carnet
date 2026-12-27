// Чтение колоды Anki .apkg (Ф-5): какие слова учащийся уже изучает.
// .apkg — это zip с базой SQLite: collection.anki21b (новый формат, сжат zstd), .anki21 или .anki2 (старые).
import { decompress } from 'fzstd';
import { unzipSync } from 'fflate';
import type { Database, SqlJsStatic } from 'sql.js';
import { lemmaKey, nfc, splitArticle } from '../lib/text';

export const MSG_NOT_ANKI = 'Файл не является колодой Anki';

export interface NoteType {
  id: string;
  name: string;
  fields: string[];
  notes: string[][]; // значения полей каждой заметки, без разметки
}

/** Поле заметки Anki → обычный текст: без HTML, звука и картинок. */
export function plainText(html: string): string {
  return nfc(
    html
      .replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, '')
      .replace(/\[sound:[^\]]*\]/g, ' ')
      .replace(/\{\{c\d+::(.*?)(?:::[^}]*)?\}\}/g, '$1')
      .replace(/<br\s*\/?>|<\/(?:div|p|li)>/gi, '\n')
      .replace(/<[^>]*>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
      .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
      .replace(/&amp;/g, '&'),
  ).trim();
}

export function readApkg(SQL: SqlJsStatic, bytes: Uint8Array): NoteType[] {
  let db: Database | undefined;
  try {
    const files = unzipSync(bytes, { filter: (f) => /^collection\.anki2(1b?)?$/.test(f.name) });
    const raw = files['collection.anki21b']
      ? decompress(files['collection.anki21b'])
      : files['collection.anki21'] ?? files['collection.anki2'];
    if (!raw) throw new Error('нет базы');
    db = new SQL.Database(raw);
    const rows = (sql: string): unknown[][] => db!.exec(sql)[0]?.values ?? [];
    const tables = new Set(rows("select name from sqlite_master where type = 'table'").map((r) => r[0]));

    const types = new Map<string, NoteType>();
    if (tables.has('notetypes')) {
      // Новый формат сортирует названия правилом «unicase», которое есть только в самом Anki.
      // Убираем его из описания таблиц в копии базы, иначе SQLite отказывается читать поля.
      db.exec("pragma writable_schema = on; update sqlite_master set sql = replace(sql, 'COLLATE unicase', '')");
      const copy = new SQL.Database(db.export());
      db.close();
      db = copy;
      for (const [id, name] of rows('select cast(id as text), name from notetypes')) {
        types.set(String(id), { id: String(id), name: String(name), fields: [], notes: [] });
      }
      for (const [ntid, ord, name] of rows('select cast(ntid as text), ord, name from fields')) {
        const t = types.get(String(ntid));
        if (t) t.fields[Number(ord)] = String(name);
      }
    } else {
      const models = JSON.parse(String(rows('select models from col')[0][0])) as Record<string, { name: string; flds: { name: string; ord: number }[] }>;
      for (const [id, m] of Object.entries(models)) {
        const fields = [...m.flds].sort((a, b) => a.ord - b.ord).map((f) => f.name);
        types.set(id, { id, name: m.name, fields, notes: [] });
      }
    }
    for (const [mid, flds] of rows('select cast(mid as text), flds from notes')) {
      types.get(String(mid))?.notes.push(String(flds).split('\x1f').map(plainText));
    }
    return [...types.values()].filter((t) => t.notes.length > 0);
  } catch {
    throw new Error(MSG_NOT_ANKI);
  } finally {
    db?.close();
  }
}

const REFLEXIVE: Record<string, RegExp> = { fr: /^(?:se\s+|s['’]\s*)/i, de: /^sich\s+/i };

/** Поле колоды → ключи слов для сравнения с уроком. Фразы длиннее трёх слов и транскрипция — не слова. */
export function wordKeys(value: string, lang: string): string[] {
  let v = value.split('\n')[0].replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').trim();
  if (!v || /^[/[]/.test(v)) return [];
  v = v.replace(/^(?:le\s*\/\s*la|un\s*\/\s*une|der\s*\/\s*die|el\s*\/\s*la|il\s*\/\s*la|o\s*\/\s*a)\s+/i, '');
  v = v.split(/[,;/=]|\s[–—-]\s/)[0].trim().replace(/[.!?…]+$/, '');
  const key = lemmaKey(splitArticle(v, lang).term);
  if (!/\p{L}/u.test(key) || key.split(' ').length > 3) return [];
  const own = lang === 'ru' || lang === 'uk' ? /\p{Script=Cyrillic}/u : /\p{Script=Latin}/u;
  if (!own.test(key)) return [];
  const bare = REFLEXIVE[lang] ? key.replace(REFLEXIVE[lang], '') : key;
  return bare && bare !== key ? [key, bare] : [key];
}

/** Какое поле похоже на слово изучаемого языка; −1 — ни одно. */
export function guessField(t: NoteType, lang: string): number {
  const sample = t.notes.slice(0, 200);
  let best = -1;
  let bestShare = 0.3;
  t.fields.forEach((_, i) => {
    const share = sample.filter((n) => wordKeys(n[i] ?? '', lang).length > 0).length / sample.length;
    if (share > bestShare + 0.05) {
      best = i;
      bestShare = share;
    }
  });
  return best;
}

export function collectWords(types: NoteType[], fieldOf: Record<string, number>, lang: string): string[] {
  const out = new Set<string>();
  for (const t of types) {
    const i = fieldOf[t.id] ?? -1;
    if (i >= 0) for (const n of t.notes) for (const k of wordKeys(n[i] ?? '', lang)) out.add(k);
  }
  return [...out];
}
