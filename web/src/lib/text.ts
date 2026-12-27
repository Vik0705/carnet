// Работа с текстом карточек.

/** Юникод NFC: диакритика хранится одинаково, «é» не распадается на «e» + знак (Ф-3). */
export function nfc(s: string): string {
  return s.normalize('NFC');
}

// Артикли в начале слова, которые не входят в словарную форму.
const LEADING_ARTICLES = /^(?:l['’]\s*|(?:le|la|les|un|une|des|der|die|das|ein|eine|the|a|an|el|los|las|il|lo|gli|i|o|os|as|um|uma)\s+)/i;

/**
 * Ключ для поиска повторов в курсе: нижний регистр, NFC, без артикля и лишних пробелов.
 * Для уроков словарную форму определяет сервер; для ручных карточек и списков хватает этого ключа.
 */
export function lemmaKey(term: string): string {
  return nfc(term).trim().replace(/\s+/g, ' ').replace(LEADING_ARTICLES, '').toLowerCase();
}

/**
 * Сравнение ответа на Э-6: без учёта регистра, диакритики и пробелов по краям (раздел 5 SyRS).
 */
export function answerMatches(answer: string, expected: string): boolean {
  const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();
  return norm(answer) === norm(expected);
}

const DEFINITE_ARTICLES: Record<string, RegExp> = {
  fr: /^(l['’]|(?:le|la|les)\s)\s*/i,
  de: /^((?:der|die|das)\s)\s*/i,
  es: /^((?:el|la|los|las)\s)\s*/i,
  it: /^(l['’]|(?:il|lo|la|i|gli|le)\s)\s*/i,
  pt: /^((?:o|a|os|as)\s)\s*/i,
  nl: /^((?:de|het)\s)\s*/i,
};

/** «la gare» → артикль «la» и слово «gare»: так ответ на Э-6 засчитывается и с артиклем, и без него. */
export function splitArticle(term: string, lang: string | null | undefined): { article: string | null; term: string } {
  const t = nfc(term).trim().replace(/\s+/g, ' ');
  const m = lang ? DEFINITE_ARTICLES[lang]?.exec(t) : null;
  if (!m || m[0].length >= t.length) return { article: null, term: t };
  return { article: m[1].trim().toLowerCase().replace('’', "'"), term: t.slice(m[0].length) };
}

/** Слово с артиклем для показа: «la gare», «l'été» (после апострофа без пробела). */
export function withArticle(article: string | null | undefined, term: string): string {
  if (!article) return term;
  return /['’]$/.test(article) ? `${article}${term}` : `${article} ${term}`;
}

/** Ответ верен, если совпадает со словом с артиклем или без него. */
export function answerMatchesCard(answer: string, term: string, article: string | null | undefined): boolean {
  return answerMatches(answer, term) || (Boolean(article) && answerMatches(answer.replace(/\s+/g, ' '), withArticle(article, term)));
}
