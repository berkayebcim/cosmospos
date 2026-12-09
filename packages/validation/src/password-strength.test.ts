import { describe, expect, it } from 'vitest';
import { isGuessablePassword } from './password-strength';

describe('isGuessablePassword', () => {
  it.each([
    '123456789012',
    'qwertyuiop12',
    'Password1234',
    'Şifre1234567!',
    'Galatasaray1905',
    'aaaaaaaaaaaa',
    'abcabcabcabc',
    'cosmospos2026!',
    'restoran1234',
    'Password2026!!',
  ])('rejects %s', (p) => expect(isGuessablePassword(p)).toBe(true));
  it.each(['mavi kapı üç çay', 'Test-Password-2026!x9kd', 'kedi-masa-yagmur', 'T7$kq9!vRm2#xZ'])(
    'accepts %s',
    (p) => expect(isGuessablePassword(p)).toBe(false),
  );
});
