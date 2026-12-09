/**
 * Regenerates docs/security/PERMISSIONS.md from the permission catalog
 * (packages/shared/src/permissions.ts). Run after changing the catalog:
 *   npm run build:packages && npm run docs:permissions
 */
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url);
const { PERMISSIONS, SYSTEM_ROLES } = require(path.join(root, 'packages/shared/dist/index.js'));

const tenantRoles = SYSTEM_ROLES.filter((r) => r.scope === 'tenant');
const lines = [
  '# CosmosPos — Yetkiler (RBAC)',
  '',
  '> Bu dosya `packages/shared/src/permissions.ts` kataloğundan üretilir: `npm run docs:permissions`. Elle düzenlemeyin.',
  '',
  '## İlkeler (uygulanan kurallar)',
  '',
  '- Yetki kontrolü backend seviyesinde zorunludur: global `AuthGuard` her istekte oturumu, kullanıcıyı, kiracı durumunu ve rol izinlerini **veritabanından** yükler; uç noktalar `@RequirePermissions()` ile korunur. Arayüzde gizlenen buton yetki sayılmaz.',
  '- Roller izin kümeleridir. Sistem rolleri (`tenant_id = NULL`) şablondur; kiracılar aynı katalogdan özel rol oluşturabilir (`role.manage`).',
  '- `user_roles.branch_id` doluysa rol yalnızca o şubede geçerlidir; boşsa kiracının tüm şubelerinde. Şube kapsamlı kullanıcılar kapsam dışı şubeleri göremez (404).',
  '- `platform` kapsamlı izinler yalnızca platform kullanıcılarına (`tenant_id = NULL`) uygulanır; kiracı kullanıcısına atanmış olsa bile yok sayılır. Platform rolleri kiracılara görünmez ve atanamaz.',
  '- **Yetki yükseltme yasak:** bir rolü yalnızca o rolün tüm izinlerine aynı kapsamda (tüm şubeler veya ilgili şube) sahipseniz atayabilirsiniz; özel role yalnızca sahip olduğunuz izinleri ekleyebilirsiniz; yalnızca mevcut rollerini atayabileceğiniz kullanıcıları yönetebilirsiniz.',
  '- Kendi rolünüzü veya durumunuzu değiştiremezsiniz; kiracıda her zaman en az bir aktif Restoran Sahibi kalır.',
  '- İade (`payment.refund`) yalnızca Restoran Sahibi, Müdür ve Şube Müdürü rollerindedir.',
  '',
  '## Sistem rolleri',
  '',
  '| Anahtar | Ad | Kapsam | İzin sayısı |',
  '| --- | --- | --- | --- |',
  ...SYSTEM_ROLES.map((r) => `| \`${r.key}\` | ${r.name} | ${r.scope} | ${r.permissions.length} |`),
  '',
  '## İzin matrisi (kiracı rolleri)',
  '',
  `| İzin | Açıklama | ${tenantRoles.map((r) => r.name).join(' | ')} |`,
  `| --- | --- | ${tenantRoles.map(() => ':---:').join(' | ')} |`,
  ...PERMISSIONS.filter((p) => p.scope === 'tenant').map(
    (p) =>
      `| \`${p.key}\` | ${p.description} | ${tenantRoles
        .map((r) => (r.permissions.includes(p.key) ? '✅' : ''))
        .join(' | ')} |`,
  ),
  '',
  '## Platform izinleri (Platform Admin)',
  '',
  '| İzin | Açıklama |',
  '| --- | --- |',
  ...PERMISSIONS.filter((p) => p.scope === 'platform').map(
    (p) => `| \`${p.key}\` | ${p.description} |`,
  ),
  '',
];
writeFileSync(path.join(root, 'docs/security/PERMISSIONS.md'), lines.join('\n'));
console.log('[docs] docs/security/PERMISSIONS.md regenerated');
