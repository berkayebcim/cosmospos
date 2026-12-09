import { describe, expect, it } from 'vitest';
import { scrubEvent } from './error-reporting.js';

describe('scrubEvent', () => {
  it('removes request data, the user and personal data in messages', () => {
    const out = scrubEvent({
      type: undefined,
      request: { url: '/x?phone=555', headers: { authorization: 'Bearer secret' } },
      user: { ip_address: '1.2.3.4' },
      exception: {
        values: [{ type: 'Error', value: 'Failed for ayse@ornek.com\nparams: 5551112233' }],
      },
    });
    const json = JSON.stringify(out);
    for (const s of ['secret', '1.2.3.4', 'ayse@', '555']) expect(json).not.toContain(s);
    expect(out.exception!.values![0]!.value).toBe('Failed for [e-posta]');
  });
});
