// Работа с текстом карточек.

/** Юникод NFC: диакритика хранится одинаково, «é» не распадается на «e» + знак (Ф-3). */
export function nfc(s: string): string {
  return s.normalize('NFC');
}

// Артикли в начале слова, которые не входят в словарную форму.
const LEADING_ARTICLES = /^(?:l['’]\s*|(?:le|la|les|un|une|des|der|die|das|ein|eine|the|a|an|el|los|las|il|lo|gli|i|o|os|as|um|uma)\s+)/i;

/**
 * Ключ для поиска повторов в курсе: нижний регистр, NFC, без артикля и лишних пробелов.
 * Сервер на этапе 3 будет ставить настоящую словарную форму; для ручных карточек хватает этого.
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

/** Слово с артиклем для показа: «la gare», «l'été» (после апострофа без пробела). */
export function withArticle(article: string | null | undefined, term: string): string {
  if (!article) return term;
  return /['’]$/.test(article) ? `${article}${term}` : `${article} ${term}`;
}

/** Ответ верен, если совпадает со словом с артиклем или без него. */
export function answerMatchesCard(answer: string, term: string, article: string | null | undefined): boolean {
  return answerMatches(answer, term) || (Boolean(article) && answerMatches(answer.replace(/\s+/g, ' '), withArticle(article, term)));
}
