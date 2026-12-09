/**
 * Rejects passwords an attacker tries first. Local rules only: passwords (or their
 * hashes) are never sent to an outside breach service.
 */
const COMMON_WORDS = [
  'password',
  'passw0rd',
  'parola',
  'sifre',
  'qwerty',
  'asdfgh',
  'zxcvbn',
  'letmein',
  'welcome',
  'administrator',
  'admin',
  'iloveyou',
  'monkey',
  'dragon',
  'football',
  'baseball',
  'superman',
  'galatasaray',
  'fenerbahce',
  'besiktas',
  'trabzonspor',
  'istanbul',
  'ankara',
  'turkiye',
  'cosmospos',
  'restoran',
  'restaurant',
  'merhaba',
  'seniseviyorum',
];
const SEQUENCES = [
  '01234567890123456789',
  'abcdefghijklmnopqrstuvwxyz',
  'qwertyuiopasdfghjklzxcvbnm',
];

const fold = (v: string) =>
  v.toLocaleLowerCase('tr-TR').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i');

/** True when, once well-known words, runs and repeats are removed, almost nothing is left. */
export function isGuessablePassword(password: string): boolean {
  let rest = fold(password);
  if (/^(.{1,6})\1+$/.test(rest)) return true;
  for (const word of COMMON_WORDS) rest = rest.split(word).join('');
  for (const seq of SEQUENCES) {
    for (const s of [seq, [...seq].reverse().join('')]) {
      for (let len = Math.min(s.length, 20); len >= 4; len--) {
        for (let i = 0; i + len <= s.length; i++) rest = rest.split(s.slice(i, i + len)).join('');
      }
    }
  }
  rest = rest
    .replace(/(.)\1{2,}/g, '$1')
    .replace(/(19|20)\d\d/g, '')
    .replace(/[^a-z0-9]/g, '');
  return rest.length < 5;
}
