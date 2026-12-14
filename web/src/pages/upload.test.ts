import { describe, expect, it } from 'vitest';
import { checkLessonInput } from '../lib/lessonInput';

const file = (name: string, size = 10) => ({ name, size });

describe('проверка ввода на Э-4 (раздел 5 SyRS)', () => {
  it('текст урока', () => {
    expect(checkLessonInput('   ', null, null)).toBe('Текст урока пуст');
    expect(checkLessonInput('Bonjour', null, null)).toBeNull();
  });
  it('файл .txt или .srt до 20 МБ', () => {
    expect(checkLessonInput('', file('lecon.txt'), null)).toBeNull();
    expect(checkLessonInput('', file('lecon.SRT'), null)).toBeNull();
    expect(checkLessonInput('', file('lecon.pdf'), null)).toBe('Формат не поддерживается');
    expect(checkLessonInput('', file('lecon.txt', 21 * 1024 * 1024), null)).toBe('Формат не поддерживается');
  });
  it('аудио mp3 до 50 МБ', () => {
    expect(checkLessonInput('Bonjour', null, file('a.mp3'))).toBeNull();
    expect(checkLessonInput('Bonjour', null, file('a.wav'))).toBe('Аудиофайл не поддерживается');
    expect(checkLessonInput('Bonjour', null, file('a.mp3', 51 * 1024 * 1024))).toBe('Аудиофайл не поддерживается');
  });
});
