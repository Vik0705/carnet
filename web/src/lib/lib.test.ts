import { describe, expect, it } from 'vitest';
import { answerMatches, answerMatchesCard, lemmaKey, nfc, withArticle } from './text';
import { MSG, authErrorMessage, validateEmail, validatePassword, validateRegistration, validateTitle } from './validation';

describe('проверка ввода на Э-1 (раздел 5 SyRS)', () => {
  it('почта', () => {
    expect(validateEmail('student@mail.ru')).toBeNull();
    expect(validateEmail('student@mail')).toBe(MSG.email);
    expect(validateEmail('')).toBe(MSG.email);
  });

  it('пароль не короче 8 символов', () => {
    expect(validatePassword('1234567')).toBe(MSG.passwordShort);
    expect(validatePassword('12345678')).toBeNull();
  });

  it('регистрация: пароли совпадают', () => {
    expect(validateRegistration('a@b.ru', '12345678', '12345679')).toBe(MSG.passwordMismatch);
    expect(validateRegistration('a@b.ru', '12345678', '12345678')).toBeNull();
  });

  it('при входе ошибка не уточняет, что именно неверно', () => {
    expect(authErrorMessage('login', 'Invalid login credentials')).toBe(MSG.badLogin);
    expect(authErrorMessage('login', 'Email not confirmed')).toBe(MSG.badLogin);
    expect(authErrorMessage('register', 'User already registered')).toBe(MSG.emailTaken);
    expect(authErrorMessage('register', 'Email address "x@test" is invalid')).toBe(MSG.email);
    expect(authErrorMessage('register', 'Invalid API key')).toBe('Не удалось зарегистрироваться: Invalid API key');
  });

  it('название курса', () => {
    expect(validateTitle('   ')).toBe('Введите название');
    expect(validateTitle('a'.repeat(101))).toBe('Не длиннее 100 символов');
    expect(validateTitle('Французский')).toBeNull();
  });
});

describe('текст карточек', () => {
  it('NFC: «é» из двух символов становится одним (Ф-3)', () => {
    const decomposed = 'été';
    expect(decomposed.length).toBe(5);
    expect(nfc(decomposed)).toBe('été');
    expect(nfc(decomposed).length).toBe(3);
  });

  it('ключ повтора не зависит от артикля, регистра и формы записи', () => {
    expect(lemmaKey('La Recherche')).toBe('recherche');
    expect(lemmaKey("l'été")).toBe('été');
    expect(lemmaKey('l’été')).toBe('été');
    expect(lemmaKey('der  Hund')).toBe('hund');
    expect(lemmaKey('garçon')).toBe('garçon');
  });

  it('ответ сравнивается без регистра, диакритики и пробелов по краям', () => {
    expect(answerMatches('  Ete ', 'été')).toBe(true);
    expect(answerMatches('garcon', 'garçon')).toBe(true);
    expect(answerMatches('garcons', 'garçon')).toBe(false);
  });

  it('артикль: показ и проверка ответа', () => {
    expect(withArticle('la', 'gare')).toBe('la gare');
    expect(withArticle("l'", 'été')).toBe("l'été");
    expect(withArticle(null, 'chercher')).toBe('chercher');
    expect(answerMatchesCard('la gare', 'gare', 'la')).toBe(true);
    expect(answerMatchesCard('gare', 'gare', 'la')).toBe(true);
    expect(answerMatchesCard("l'ete", 'été', "l'")).toBe(true);
    expect(answerMatchesCard('le gare', 'gare', 'la')).toBe(false);
  });
});
