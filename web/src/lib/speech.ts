// Звук (Ф-9). Если у карточки есть mp3 от сервера (Piper или фрагмент записи урока) — проигрывается он.
// Для карточек без mp3 (добавленных вручную) — синтез речи браузера, если на устройстве есть голос языка.
import { supabase } from './supabase';

const LOCALES: Record<string, string> = {
  fr: 'fr-FR', en: 'en-GB', de: 'de-DE', es: 'es-ES', it: 'it-IT', pt: 'pt-PT', nl: 'nl-NL',
  pl: 'pl-PL', cs: 'cs-CZ', sv: 'sv-SE', fi: 'fi-FI', tr: 'tr-TR', uk: 'uk-UA', ru: 'ru-RU',
};

const warned = new Set<string>();

export function canSpeak(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

function voiceFor(lang: string): SpeechSynthesisVoice | undefined {
  return window.speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().replace('_', '-').startsWith(lang.toLowerCase()));
}

/** Синтез браузера. Чужим голосом слово не читается: лучше тишина и подсказка, чем неверное произношение. */
export function speak(text: string, lang: string | null | undefined): boolean {
  if (!canSpeak() || !text) return false;
  const voices = window.speechSynthesis.getVoices();
  const voice = lang ? voiceFor(lang) : undefined;
  if (lang && voices.length > 0 && !voice) {
    if (!warned.has(lang)) {
      warned.add(lang);
      window.alert(
        'На этом устройстве нет голоса для языка курса, поэтому слово не озвучено.\n' +
          'Карточки из загруженных уроков озвучивает сервер — для них звук есть всегда.',
      );
    }
    return false;
  }
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  if (lang) u.lang = LOCALES[lang] ?? lang;
  if (voice) u.voice = voice;
  u.rate = 0.9;
  window.speechSynthesis.speak(u);
  return true;
}

/** Проиграть mp3 из хранилища, если он есть; иначе — синтез браузера. */
export async function playOrSpeak(path: string | null | undefined, text: string, lang: string | null | undefined) {
  if (path) {
    const { data } = await supabase.storage.from('audio').createSignedUrl(path, 600);
    if (data?.signedUrl) {
      await new Audio(data.signedUrl).play().catch(() => speak(text, lang));
      return;
    }
  }
  speak(text, lang);
}
