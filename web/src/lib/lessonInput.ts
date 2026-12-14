// Проверка ввода на экране загрузки (Э-4) — раздел 5 SyRS. Отдельно от экрана, чтобы тесты не тянули Supabase.

const MB = 1024 * 1024;
export const MSG_EMPTY = 'Текст урока пуст';
export const MSG_FORMAT = 'Формат не поддерживается';
export const MSG_AUDIO = 'Аудиофайл не поддерживается';

type FileLike = Pick<File, 'name' | 'size'>;

export function checkLessonInput(text: string, file: FileLike | null, audio: FileLike | null): string | null {
  if (file) {
    if (!/\.(txt|srt)$/i.test(file.name) || file.size > 20 * MB) return MSG_FORMAT;
    if (file.size === 0) return MSG_EMPTY;
  } else if (!text.trim()) {
    return MSG_EMPTY;
  }
  if (audio && (!/\.mp3$/i.test(audio.name) || audio.size > 50 * MB)) return MSG_AUDIO;
  return null;
}
