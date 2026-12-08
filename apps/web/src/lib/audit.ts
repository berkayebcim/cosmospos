/** Turkish labels for audit action codes. Unknown codes fall back to the raw code. */
const ACTION_LABELS: Record<string, string> = {
  'auth.login': 'Oturum açıldı',
  'auth.login_failed': 'Hatalı giriş denemesi',
  'auth.login_blocked': 'Giriş engellendi',
  'auth.account_locked': 'Hesap kilitlendi',
  'auth.logout': 'Oturum kapatıldı',
  'auth.logout_all': 'Tüm oturumlar kapatıldı',
  'auth.session_revoked': 'Oturum sonlandırıldı',
  'auth.refresh_reuse_detected': 'Şüpheli oturum yenileme engellendi',
  'auth.mfa_enabled': 'İki adımlı doğrulama açıldı',
  'auth.mfa_disabled': 'İki adımlı doğrulama kapatıldı',
  'auth.mfa_failed': 'Hatalı doğrulama kodu',
  'auth.password_changed': 'Şifre değiştirildi',
  'auth.password_reset': 'Şifre sıfırlandı',
  'auth.invitation_accepted': 'Davet kabul edildi',
  'branch.created': 'Şube oluşturuldu',
  'branch.updated': 'Şube güncellendi',
  'customer.created': 'Müşteri eklendi',
  'customer.updated': 'Müşteri güncellendi',
  'customer.anonymized': 'Müşteri verisi anonimleştirildi',
  'employee.created': 'Personel eklendi',
  'employee.updated': 'Personel güncellendi',
  'employee.deactivated': 'Personel pasife alındı',
  'employee.pin_set': 'Personel PIN’i belirlendi',
  'employee.pin_cleared': 'Personel PIN’i kaldırıldı',
  'employee.pin_failed': 'Hatalı PIN denemesi',
  'employee.pin_verified': 'PIN doğrulandı',
  'role.created': 'Rol oluşturuldu',
  'role.updated': 'Rol güncellendi',
  'role.deleted': 'Rol silindi',
  'shift.created': 'Vardiya planlandı',
  'shift.updated': 'Vardiya güncellendi',
  'shift.cancelled': 'Vardiya iptal edildi',
  'shift.clock_in': 'Vardiya girişi yapıldı',
  'shift.clock_out': 'Vardiya çıkışı yapıldı',
  'support_access.requested': 'Destek erişimi istendi',
  'support_access.approved': 'Destek erişimi onaylandı',
  'support_access.rejected': 'Destek erişimi reddedildi',
  'support_access.revoked': 'Destek erişimi geri alındı',
  'support_access.cancelled': 'Destek erişim talebi iptal edildi',
  'support_access.ended_by_platform': 'Destek erişimi platform tarafından sonlandırıldı',
  'support_access.data_viewed': 'Destek ekibi veri görüntüledi',
  'tenant.settings_updated': 'İşletme bilgileri güncellendi',
  'user.invited': 'Kullanıcı davet edildi',
  'user.updated': 'Kullanıcı güncellendi',
  'user.disabled': 'Kullanıcı devre dışı bırakıldı',
  'user.roles_changed': 'Kullanıcı rolleri değişti',
  'user.invitation_reissued': 'Davet bağlantısı yenilendi',
  'user.password_reset_link_issued': 'Şifre sıfırlama bağlantısı oluşturuldu',
  'cli.invitation_issued': 'Yönetim komutuyla davet oluşturuldu',
  'cli.password_reset_issued': 'Yönetim komutuyla şifre sıfırlama bağlantısı oluşturuldu',
  'platform.tenant_created': 'Restoran oluşturuldu',
  'platform.tenant_updated': 'Restoran güncellendi',
  'platform.tenant_suspended': 'Restoran askıya alındı',
  'platform.tenant_reactivated': 'Restoran yeniden etkinleştirildi',
  'platform.owner_invitation_reissued': 'Sahip davet bağlantısı yenilendi',
};

export function auditActionLabel(action: string): string {
  return ACTION_LABELS[action] ?? action;
}

export type AuditTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'primary';

export function auditActionTone(action: string): AuditTone {
  if (
    /(failed|blocked|locked|reuse|deleted|anonymized|suspended|revoked|disabled|deactivated)/.test(
      action,
    )
  )
    return 'danger';
  if (action.startsWith('support_access.') || action.startsWith('platform.')) return 'info';
  if (action.startsWith('auth.')) return 'neutral';
  if (/(created|invited|approved|accepted|reactivated)/.test(action)) return 'success';
  return 'primary';
}

export const AUDIT_ENTITY_OPTIONS: { value: string; label: string }[] = [
  { value: 'user', label: 'Kullanıcılar' },
  { value: 'session', label: 'Oturumlar' },
  { value: 'role', label: 'Roller' },
  { value: 'branch', label: 'Şubeler' },
  { value: 'employee', label: 'Personel' },
  { value: 'shift', label: 'Vardiyalar' },
  { value: 'customer', label: 'Müşteriler' },
  { value: 'tenant', label: 'İşletme' },
  { value: 'support_access', label: 'Destek erişimi' },
];

/** Compact, human-readable change summary of an audit row's `after` payload (never PII). */
export function auditSummary(after: unknown): string | null {
  if (!after || typeof after !== 'object') return null;
  const entries = Object.entries(after as Record<string, unknown>)
    .filter(([, v]) => v !== null && v !== undefined && typeof v !== 'object')
    .slice(0, 4)
    .map(([k, v]) => `${k}: ${String(v)}`);
  return entries.length ? entries.join(' · ') : null;
}
