import { describe, expect, it } from 'vitest';
import { checkListInput, listReport, parseList } from './list';
import { splitArticle } from './text';

const fr = { type: 'language' as const, target_lang: 'fr', native_lang: 'ru' };
const terms = { type: 'terms' as const, target_lang: null, native_lang: null };

describe('добавление списком (Ф-14)', () => {
  it('поля через «;»: слово, перевод, транскрипция, урок', () => {
    const { rows, skipped } = parseList("la gare ; вокзал ; /ɡaʁ/ ; Leçon 5\nl'hôtel;гостиница", fr);
    expect(skipped).toEqual([]);
    expect(rows[0]).toEqual({ line: 1, term: 'gare', article: 'la', meaning: 'вокзал', transcription: '/ɡaʁ/', lesson: 'Leçon 5' });
    expect(rows[1]).toMatchObject({ term: 'hôtel', article: "l'", meaning: 'гостиница', transcription: null, lesson: null });
  });

  it('в языковом курсе допускается одно слово — перевод подбирается', () => {
    const { rows, skipped } = parseList('chercher\nla gare\navoir faim\n12', fr);
    expect(rows.map((r) => [r.term, r.meaning])).toEqual([['chercher', null], ['gare', null]]);
    expect(skipped.map((s) => s.line)).toEqual([3, 4]);
  });

  it('перевод на лицевой стороне распознаётся по алфавиту', () => {
    expect(parseList('вокзал ; la gare', fr).rows[0]).toMatchObject({ term: 'gare', article: 'la', meaning: 'вокзал' });
    const en = { ...fr, native_lang: 'en' };
    expect(parseList('gare ; station', en).rows[0]).toMatchObject({ term: 'gare', meaning: 'station' });
  });

  it('термины: нужны два поля, артикли не трогаются', () => {
    const { rows, skipped } = parseList('La Marseillaise ; гимн Франции\nБез определения\n; нет термина', terms);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ term: 'La Marseillaise', article: null });
    expect(skipped.map((s) => s.line)).toEqual([2, 3]);
  });

  it('.md: заголовки и маркеры, номера строк сохраняются; диакритика в NFC', () => {
    const { rows } = parseList('\uFEFF# Слова\r\n\r\n- **le billet** ; билет\r\n2. e\u0301te\u0301 ; лето', fr);
    expect(rows.map((r) => [r.line, r.term])).toEqual([[3, 'billet'], [4, 'été']]);
  });

  it('отчёт и проверка файла по разделу 5 SyRS', () => {
    expect(listReport(5, [{ line: 7, reason: '' }, { line: 3, reason: '' }])).toBe('Добавлено 5, пропущено 2: строки 3, 7');
    expect(listReport(2, [])).toBe('Добавлено 2, пропущено 0');
    expect(checkListInput('', { name: 'a.md', size: 5 })).toBeNull();
    expect(checkListInput('', { name: 'a.docx', size: 5 })).toBe('Формат не поддерживается');
    expect(checkListInput('', { name: 'a.txt', size: 6 * 1024 * 1024 })).toBe('Формат не поддерживается');
    expect(checkListInput('  ', null)).toBe('Список пуст');
  });

  it('артикль отделяется только для языка курса', () => {
    expect(splitArticle('L’été', 'fr')).toEqual({ article: "l'", term: 'été' });
    expect(splitArticle('la', 'fr')).toEqual({ article: null, term: 'la' });
    expect(splitArticle('la gare', 'de')).toEqual({ article: null, term: 'la gare' });
    expect(splitArticle('das Gleis', 'de')).toEqual({ article: 'das', term: 'Gleis' });
  });
});
