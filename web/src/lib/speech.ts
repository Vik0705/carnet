// Звук (Ф-9). Пока сервер обработки не готов — синтез речи средствами браузера.
// Когда у карточки появится mp3 из Storage, проигрывается он.
import { supabase } from './supabase';

const LOCALES: Record<string, string> = {
  fr: 'fr-FR', en: 'en-GB', de: 'de-DE', es: 'es-ES', it: 'it-IT', pt: 'pt-PT', nl: 'nl-NL',
  pl: 'pl-PL', cs: 'cs-CZ', sv: 'sv-SE', fi: 'fi-FI', tr: 'tr-TR', uk: 'uk-UA', ru: 'ru-RU',
};

export function canSpeak(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function speak(text: string, lang: string | null | undefined) {
  if (!canSpeak() || !text) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  if (lang) {
    u.lang = LOCALES[lang] ?? lang;
    const voice = window.speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith(lang.toLowerCase()));
    if (voice) u.voice = voice;
  }
  u.rate = 0.9;
  window.speechSynthesis.speak(u);
}

/** Проиграть mp3 из хранилища, если он есть; иначе — синтез. */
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
