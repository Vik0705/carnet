// Языки, для которых есть открытый словарь (Wiktionary) и модель словарных форм (simplemma) — Ф-19.
export const LANGUAGES: { code: string; name: string }[] = [
  { code: 'fr', name: 'Французский' },
  { code: 'en', name: 'Английский' },
  { code: 'de', name: 'Немецкий' },
  { code: 'es', name: 'Испанский' },
  { code: 'it', name: 'Итальянский' },
  { code: 'pt', name: 'Португальский' },
  { code: 'nl', name: 'Нидерландский' },
  { code: 'pl', name: 'Польский' },
  { code: 'cs', name: 'Чешский' },
  { code: 'sv', name: 'Шведский' },
  { code: 'fi', name: 'Финский' },
  { code: 'tr', name: 'Турецкий' },
  { code: 'uk', name: 'Украинский' },
  { code: 'ru', name: 'Русский' },
];

/** Языки перевода: для них есть открытый словарь с переводами (Wiktionary) — Ф-19. */
export const NATIVE_LANGUAGES = LANGUAGES.filter((l) => l.code === 'ru' || l.code === 'en');

export function languageName(code: string | null | undefined): string {
  return LANGUAGES.find((l) => l.code === code)?.name ?? code ?? '';
}
