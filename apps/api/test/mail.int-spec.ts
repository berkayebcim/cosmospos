import { createServer, type Server, type Socket } from 'node:net';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AuthService } from '../src/auth/auth.service.js';
import {
  API,
  bearer,
  createPlatformAdmin,
  createTenant,
  freshIp,
  login,
  runId,
  type TenantFixture,
} from './fixtures.js';
import { createTestApp, createTestPrisma } from './helpers.js';

interface Mail {
  from: string;
  to: string[];
  data: string;
}

/** Just enough SMTP to receive what nodemailer sends; never relays anything. */
function smtpServer(inbox: Mail[]): Server {
  return createServer((socket: Socket) => {
    let mail: Mail = { from: '', to: [], data: '' };
    let inData = false;
    let buffer = '';
    const say = (line: string) => socket.write(`${line}\r\n`);
    say('220 test ESMTP');
    socket.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      let i: number;
      while ((i = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, i);
        buffer = buffer.slice(i + 2);
        if (inData) {
          if (line === '.') {
            inData = false;
            inbox.push(mail);
            mail = { from: '', to: [], data: '' };
            say('250 queued');
          } else mail.data += `${line.startsWith('..') ? line.slice(1) : line}\n`;
          continue;
        }
        const cmd = line.toUpperCase();
        if (cmd.startsWith('EHLO') || cmd.startsWith('HELO')) say('250 test');
        else if (cmd.startsWith('MAIL FROM:')) {
          mail.from = line.slice(10).trim();
          say('250 ok');
        } else if (cmd.startsWith('RCPT TO:')) {
          mail.to.push(line.slice(8).trim().replace(/[<>]/g, ''));
          say('250 ok');
        } else if (cmd === 'DATA') {
          inData = true;
          say('354 go');
        } else if (cmd === 'QUIT') {
          say('221 bye');
          socket.end();
        } else say('250 ok');
      }
    });
  });
}

/** Quoted-printable bodies wrap long lines: undo it to read links. */
const plain = (data: string) =>
  data
    .replace(/=\r?\n/g, '')
    .replace(/=([0-9A-F]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
const linkIn = (m: Mail, path: string) =>
  new RegExp(`http://localhost:3000${path}#token=[\\w-]+`).exec(plain(m.data))?.[0];

describe('E-mail over SMTP (integration)', () => {
  let app: INestApplication;
  let noMail: INestApplication;
  let smtp: Server;
  const inbox: Mail[] = [];
  const db = createTestPrisma();
  let t: TenantFixture;
  let owner = '';

  beforeAll(async () => {
    smtp = smtpServer(inbox);
    await new Promise<void>((ok) => smtp.listen(0, '127.0.0.1', ok));
    const port = (smtp.address() as AddressInfo).port;
    app = await createTestApp({
      SMTP_URL: `smtp://127.0.0.1:${port}?ignoreTLS=true`,
      MAIL_FROM: 'CosmosPos <no-reply@test.cosmospos.local>',
    });
    noMail = await createTestApp();
    t = await createTenant(db, {
      plan: 'pro',
      branches: 1,
      users: { owner: { role: 'owner' }, waiter: { role: 'waiter', branch: 0 } },
    });
    owner = (await login(app, t.users.owner!.email)).accessToken;
  });

  beforeEach(() => {
    inbox.length = 0;
  });

  afterAll(async () => {
    await app.close();
    await noMail.close();
    await db.$disconnect();
    smtp.close();
  });

  it('e-mails the invitation; the link in the mail works', async () => {
    const waiterRole = await db.role.findFirstOrThrow({ where: { tenantId: null, key: 'waiter' } });
    const email = `davet-${runId()}@test.cosmospos.local`;
    const res = await request(app.getHttpServer())
      .post(`${API}/users/invitations`)
      .set(bearer(owner))
      .send({
        email,
        fullName: 'Davetli Garson',
        assignments: [{ roleId: waiterRole.id, branchId: t.branches[0]!.id }],
      })
      .expect(201);
    expect(res.body.invitation.emailed).toBe(true);
    expect(inbox).toHaveLength(1);
    expect(inbox[0]!.to).toEqual([email]);
    const url = linkIn(inbox[0]!, '/accept-invite');
    expect(url).toBe(res.body.invitation.url);
    await request(app.getHttpServer())
      .post(`${API}/auth/invitations/accept`)
      .set('X-Forwarded-For', freshIp())
      .send({ token: url!.split('#token=')[1], password: 'Yeni-Sifre-2026!x' })
      .expect(204);
  });

  it('forgot password: a mail for a real account only, same answer for both', async () => {
    const options = await request(app.getHttpServer()).get(`${API}/auth/options`).expect(200);
    expect(options.body).toEqual({ passwordResetByEmail: true });
    const auth = app.get(AuthService);
    for (const email of [t.users.waiter!.email, `yok-${runId()}@test.cosmospos.local`]) {
      await request(app.getHttpServer())
        .post(`${API}/auth/password/forgot`)
        .set('X-Forwarded-For', freshIp())
        .send({ email })
        .expect(204);
      await auth.pending;
    }
    expect(inbox.map((m) => m.to[0])).toEqual([t.users.waiter!.email]);
    const url = linkIn(inbox[0]!, '/reset-password');
    expect(url).toBeTruthy();
    await request(app.getHttpServer())
      .post(`${API}/auth/password/reset`)
      .set('X-Forwarded-For', freshIp())
      .send({ token: url!.split('#token=')[1], password: 'Baska-Sifre-2026!y' })
      .expect(204);
    await login(app, t.users.waiter!.email, 'Baska-Sifre-2026!y');
  });

  it('demo requests reach platform staff without the requester’s contact details', async () => {
    const admin = await createPlatformAdmin(db);
    await request(app.getHttpServer())
      .post(`${API}/public/demo-requests`)
      .set('X-Forwarded-For', freshIp())
      .send({
        fullName: 'Ayşe Test',
        companyName: `Mail Lokanta ${runId()}`,
        email: 'talep-sahibi@example.com',
        phone: '+90 555 000 00 00',
        branchCount: 2,
        kvkkConsent: true,
      })
      .expect(201);
    const mine = inbox.find((m) => m.to.includes(admin.email));
    expect(mine).toBeTruthy();
    expect(plain(mine!.data)).not.toContain('talep-sahibi@example.com');
  });

  it('without SMTP nothing is sent and links are only shown', async () => {
    const options = await request(noMail.getHttpServer()).get(`${API}/auth/options`).expect(200);
    expect(options.body).toEqual({ passwordResetByEmail: false });
    const tok = (await login(noMail, t.users.owner!.email)).accessToken;
    const res = await request(noMail.getHttpServer())
      .post(`${API}/users/${t.users.waiter!.id}/password-reset-link`)
      .set(bearer(tok))
      .expect(200);
    expect(res.body.emailed).toBe(false);
    await request(noMail.getHttpServer())
      .post(`${API}/auth/password/forgot`)
      .set('X-Forwarded-For', freshIp())
      .send({ email: t.users.waiter!.email })
      .expect(204);
    expect(inbox).toEqual([]);
  });
});
