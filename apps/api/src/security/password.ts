import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Password and PIN hashing with Argon2id (OWASP minimum profile:
 * m=19 MiB, t=2, p=1) using Node's built-in implementation.
 * Hashes are stored in PHC string format so parameters can be raised later
 * without invalidating existing hashes.
 */
const PARAMS = { memory: 19_456, passes: 2, parallelism: 1, tagLength: 32 } as const;
const PREFIX = '$argon2id$v=19$';

function derive(
  message: string,
  nonce: Buffer,
  params: { memory: number; passes: number; parallelism: number; tagLength: number },
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    argon2('argon2id', { message, nonce, ...params }, (err, key) =>
      err ? reject(err) : resolve(key),
    );
  });
}

const b64 = (buf: Buffer) => buf.toString('base64').replace(/=+$/, '');

export async function hashSecret(plain: string): Promise<string> {
  const nonce = randomBytes(16);
  const hash = await derive(plain, nonce, PARAMS);
  return `${PREFIX}m=${PARAMS.memory},t=${PARAMS.passes},p=${PARAMS.parallelism}$${b64(nonce)}$${b64(hash)}`;
}

export async function verifySecret(stored: string, plain: string): Promise<boolean> {
  const match =
    /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/.exec(stored);
  if (!match) return false;
  const [, m, t, p, salt, hash] = match;
  const expected = Buffer.from(hash!, 'base64');
  const actual = await derive(plain, Buffer.from(salt!, 'base64'), {
    memory: Number(m),
    passes: Number(t),
    parallelism: Number(p),
    tagLength: expected.length,
  });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** True when a stored hash uses weaker parameters than the current profile. */
export function needsRehash(stored: string): boolean {
  return !stored.startsWith(
    `${PREFIX}m=${PARAMS.memory},t=${PARAMS.passes},p=${PARAMS.parallelism}$`,
  );
}

/**
 * Hash of a random value, verified on unknown accounts so that a login for a
 * non-existent email costs the same time as a real one (no user enumeration
 * through timing).
 */
let dummyHash: Promise<string> | undefined;
export function dummyVerify(plain: string): Promise<boolean> {
  dummyHash ??= hashSecret(randomBytes(16).toString('hex'));
  return dummyHash.then((h) => verifySecret(h, plain));
}
