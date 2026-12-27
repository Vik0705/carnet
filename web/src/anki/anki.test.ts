import { readFileSync } from 'node:fs';
import { zipSync } from 'fflate';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { collectWords, guessField, MSG_NOT_ANKI, plainText, readApkg, wordKeys } from './read';
import { apkgFileName, buildApkg, type ExportCard } from './write';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

const card = (id: string, term: string, extra: Partial<ExportCard> = {}): ExportCard => ({
  id, term, article: null, meaning: 'перевод', transcription: null, example: null, lesson: null, ...extra,
});

describe('колода Anki (Ф-5)', () => {
  it('выгруженная колода читается обратно, слова распознаются', async () => {
    const file = await buildApkg(SQL, { id: 'c1', title: 'Français' }, [
      card('1', 'gare', { article: 'la', meaning: 'вокзал', lesson: 'Leçon 1', wordAudio: new Uint8Array([1, 2]) }),
      card('2', 'chercher', { meaning: 'искать <что-то> & кого-то' }),
    ]);
    const types = readApkg(SQL, file);
    expect(types).toHaveLength(1);
    expect(types[0].notes[1][1]).toBe('искать <что-то> & кого-то');
    const field = guessField(types[0], 'fr');
    expect(types[0].fields[field]).toBe('Слово');
    expect(collectWords(types, { [types[0].id]: field }, 'fr')).toEqual(['gare', 'chercher']);
  });

  it.each(['anki-new.apkg', 'anki-legacy.apkg'])('колода, сделанная программой Anki: %s', (name) => {
    const types = readApkg(SQL, new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url))));
    const byName = Object.fromEntries(types.map((t) => [t.name, t]));
    const words = (n: string) => collectWords([byName[n]], { [byName[n].id]: guessField(byName[n], 'fr') }, 'fr');
    expect(words('Basic')).toEqual(['maison', 'se lever', 'lever', 'chien']);
    expect(words('Мой тип')).toEqual(['table', 'fenêtre']); // слово в третьем поле, после номера и перевода
  });

  it('чужой файл — сообщение из SyRS', () => {
    expect(() => readApkg(SQL, new Uint8Array([1, 2, 3]))).toThrow(MSG_NOT_ANKI);
    expect(() => readApkg(SQL, zipSync({ 'a.txt': new Uint8Array([1]) }))).toThrow(MSG_NOT_ANKI);
    expect(() => readApkg(SQL, zipSync({ 'collection.anki2': new Uint8Array([1, 2, 3]) }))).toThrow(MSG_NOT_ANKI);
  });

  it('слово из поля: без разметки, артикля, пояснений', () => {
    expect(plainText('<b>la&nbsp;gare</b>[sound:x.mp3]')).toBe('la gare');
    expect(wordKeys('la gare', 'fr')).toEqual(['gare']);
    expect(wordKeys('le / la élève', 'fr')).toEqual(['élève']);
    expect(wordKeys('chercher (qqch)', 'fr')).toEqual(['chercher']);
    expect(wordKeys('se lever', 'fr')).toEqual(['se lever', 'lever']);
    expect(wordKeys('der Hund, -e', 'de')).toEqual(['hund']);
    expect(wordKeys('Je vais à la gare demain.', 'fr')).toEqual([]);
    expect(wordKeys('вокзал', 'fr')).toEqual([]);
    expect(wordKeys('/ɡaʁ/', 'fr')).toEqual([]);
  });

  it('имя файла без запрещённых символов', () => {
    expect(apkgFileName('Français: A2', 'Leçon 1/2')).toBe('Français A2 - Leçon 1 2.apkg');
  });
});
