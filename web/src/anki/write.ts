// Выгрузка карточек в файл Anki .apkg со звуком mp3 (Ф-13).
// Формат — collection.anki2 (схема 11): его открывают все версии Anki на компьютере и телефоне.
import { zipSync, strToU8, type Zippable } from 'fflate';
import type { SqlJsStatic } from 'sql.js';
import { withArticle } from '../lib/text';

export interface ExportCard {
  id: string;
  term: string;
  article: string | null;
  meaning: string | null;
  transcription: string | null;
  example: string | null;
  example_translation?: string | null;
  lesson: string | null; // название урока — вложенная колода
  wordAudio?: Uint8Array | null;
  exampleAudio?: Uint8Array | null;
}

const MODEL_ID = 1796000000001; // постоянный: повторная выгрузка обновляет те же заметки
const FIELDS = ['Слово', 'Перевод', 'Транскрипция', 'Пример', 'Перевод примера', 'Звук слова', 'Звук примера'];
const FRONT = '<div class="front">{{Перевод}}</div>';
const BACK = `{{FrontSide}}<hr id="answer"><div class="term">{{Слово}}</div>
{{#Транскрипция}}<div class="ipa">{{Транскрипция}}</div>{{/Транскрипция}}
{{Звук слова}}
{{#Пример}}<div class="example">{{Пример}}</div>{{/Пример}}
{{#Перевод примера}}<div class="ipa">{{Перевод примера}}</div>{{/Перевод примера}}
{{Звук примера}}`;
const CSS = `.card { font-family: arial, sans-serif; font-size: 20px; text-align: center; }
.front { font-size: 24px; } .term { font-size: 28px; font-weight: bold; }
.ipa { opacity: .7; } .example { font-style: italic; margin-top: 12px; }`;

const escapeHtml = (s: string | null | undefined) =>
  (s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/[\r\n\x1f]+/g, ' ');

/** Постоянный номер колоды из её названия и курса, чтобы повторная выгрузка попадала в ту же колоду. */
function stableId(s: string): number {
  let h = 2166136261;
  for (const c of new TextEncoder().encode(s)) h = Math.imul(h ^ c, 16777619) >>> 0;
  return 1600000000000 + h;
}

async function checksum(s: string): Promise<number> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(s)));
  return ((d[0] << 24) | (d[1] << 16) | (d[2] << 8) | d[3]) >>> 0;
}

const deckPart = (s: string) => s.replace(/::+/g, ':').trim() || 'Без названия';

export async function buildApkg(SQL: SqlJsStatic, course: { id: string; title: string }, cards: ExportCard[], now = Date.now()): Promise<Uint8Array> {
  const sec = Math.floor(now / 1000);
  const root = deckPart(course.title);
  const deckName = (c: ExportCard) => (c.lesson ? `${root}::${deckPart(c.lesson)}` : root);
  const deckId = (name: string) => stableId(`${course.id}/${name}`);
  const deck = (id: number, name: string) => ({
    id, name, mod: sec, usn: -1, desc: '', dyn: 0, conf: 1, collapsed: false, browserCollapsed: false,
    extendNew: 0, extendRev: 0, newToday: [0, 0], revToday: [0, 0], lrnToday: [0, 0], timeToday: [0, 0],
  });
  const decks: Record<string, unknown> = { '1': deck(1, 'Default') };
  for (const name of new Set([root, ...cards.map(deckName)])) decks[deckId(name)] = deck(deckId(name), name);

  const model = {
    id: MODEL_ID, name: 'Carnet', type: 0, mod: sec, usn: -1, sortf: 0, did: deckId(root), latexPre: '', latexPost: '', tags: [], vers: [],
    flds: FIELDS.map((name, ord) => ({ name, ord, sticky: false, rtl: false, font: 'Arial', size: 20, media: [] })),
    tmpls: [{ name: 'Перевод → слово', ord: 0, qfmt: FRONT, afmt: BACK, did: null, bqfmt: '', bafmt: '' }],
    req: [[0, 'any', [1]]],
    css: CSS,
  };
  const conf = { nextPos: 1, estTimes: true, activeDecks: [1], sortType: 'noteFld', timeLim: 0, sortBackwards: false, addToCur: true, curDeck: 1, newBury: true, newSpread: 0, dueCounts: true, curModel: String(MODEL_ID), collapseTime: 1200 };
  const dconf = {
    '1': {
      id: 1, name: 'Default', mod: 0, usn: 0, maxTaken: 60, autoplay: true, timer: 0, replayq: true, dyn: false,
      new: { bury: true, delays: [1, 10], initialFactor: 2500, ints: [1, 4, 7], order: 1, perDay: 20, separate: true },
      rev: { bury: true, ease4: 1.3, fuzz: 0.05, ivlFct: 1, maxIvl: 36500, minSpace: 1, perDay: 200 },
      lapse: { delays: [10], leechAction: 0, leechFails: 8, minInt: 1, mult: 0 },
    },
  };

  const db = new SQL.Database();
  db.run(`
    create table col (id integer primary key, crt integer not null, mod integer not null, scm integer not null, ver integer not null,
      dty integer not null, usn integer not null, ls integer not null, conf text not null, models text not null, decks text not null,
      dconf text not null, tags text not null);
    create table notes (id integer primary key, guid text not null, mid integer not null, mod integer not null, usn integer not null,
      tags text not null, flds text not null, sfld integer not null, csum integer not null, flags integer not null, data text not null);
    create table cards (id integer primary key, nid integer not null, did integer not null, ord integer not null, mod integer not null,
      usn integer not null, type integer not null, queue integer not null, due integer not null, ivl integer not null, factor integer not null,
      reps integer not null, lapses integer not null, left integer not null, odue integer not null, odid integer not null, flags integer not null, data text not null);
    create table revlog (id integer primary key, cid integer not null, usn integer not null, ease integer not null, ivl integer not null,
      lastIvl integer not null, factor integer not null, time integer not null, type integer not null);
    create table graves (usn integer not null, oid integer not null, type integer not null);
    create index ix_notes_usn on notes (usn); create index ix_cards_usn on cards (usn); create index ix_revlog_usn on revlog (usn);
    create index ix_cards_nid on cards (nid); create index ix_cards_sched on cards (did, queue, due);
    create index ix_revlog_cid on revlog (cid); create index ix_notes_csum on notes (csum);`);
  db.run('insert into col values (1, ?, ?, ?, 11, 0, 0, 0, ?, ?, ?, ?, ?)', [
    sec, now, now, JSON.stringify(conf), JSON.stringify({ [MODEL_ID]: model }), JSON.stringify(decks), JSON.stringify(dconf), '{}',
  ]);

  const files: Zippable = {};
  const media: Record<string, string> = {};
  const addMedia = (name: string, data?: Uint8Array | null): string => {
    if (!data?.length) return '';
    const n = String(Object.keys(media).length);
    media[n] = name;
    files[n] = [data, { level: 0 }]; // mp3 уже сжат
    return `[sound:${name}]`;
  };

  for (const [i, c] of cards.entries()) {
    const word = escapeHtml(withArticle(c.article, c.term));
    const fields = [
      word, escapeHtml(c.meaning), escapeHtml(c.transcription), escapeHtml(c.example), escapeHtml(c.example_translation),
      addMedia(`carnet-${c.id}-word.mp3`, c.wordAudio), addMedia(`carnet-${c.id}-example.mp3`, c.exampleAudio),
    ];
    db.run('insert into notes values (?, ?, ?, ?, -1, ?, ?, ?, ?, 0, ?)', [now + i, c.id, MODEL_ID, sec, '', fields.join('\x1f'), word, await checksum(word), '']);
    db.run('insert into cards values (?, ?, ?, 0, ?, -1, 0, 0, ?, 0, 0, 0, 0, 0, 0, 0, 0, ?)', [now + i, now + i, deckId(deckName(c)), sec, i + 1, '']);
  }
  files['collection.anki2'] = db.export();
  files.media = strToU8(JSON.stringify(media));
  db.close();
  return zipSync(files);
}

export function apkgFileName(...parts: string[]): string {
  const name = parts.join(' - ').replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
  return `${name || 'Carnet'}.apkg`;
}
