'use client';

import { ChefHat, ConciergeBell, KeyRound, ShieldCheck, Wand2 } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import type { EmployeeView, RoleView, TenantUserView } from '@cosmospos/types';
import { api } from '../../lib/auth-client';
import { errorMessage } from '../../lib/use-api';
import { useSession } from '../session/session-provider';
import { useBranches } from '../shell/branch-context';
import { Alert } from '../ui/alert';
import { Button } from '../ui/button';
import { CopyField } from '../ui/copy-field';
import { Checkbox, FormField, Input, Select } from '../ui/form';
import { Modal } from '../ui/overlay';

type Duty = 'waiter' | 'kitchen' | 'other';

const DUTIES: { key: Duty; title: string; hint: string; icon: ReactNode }[] = [
  {
    key: 'waiter',
    title: 'Garson',
    hint: 'Yalnızca garson ekranını açar: masalar, sipariş alma, servis ve çağrılar.',
    icon: <ConciergeBell className="size-5" aria-hidden />,
  },
  {
    key: 'kitchen',
    title: 'Mutfak',
    hint: 'Yalnızca mutfak ekranını açar: gelen fişler ve hazırlık.',
    icon: <ChefHat className="size-5" aria-hidden />,
  },
  {
    key: 'other',
    title: 'Başka görev',
    hint: 'Kasiyer, şube müdürü gibi bir rol; rolün yetkilerine göre paneli açar.',
    icon: <ShieldCheck className="size-5" aria-hidden />,
  },
];

const ROLE_FOR: Record<Exclude<Duty, 'other'>, string> = {
  waiter: 'waiter',
  kitchen: 'kitchen_staff',
};

/** "Ayşe Yılmaz" -> "ayse.yilmaz": a starting point the manager can change. */
export function suggestUsername(fullName: string): string {
  const map: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u' };
  return fullName
    .toLocaleLowerCase('tr-TR')
    .replace(/[çğıöşü]/g, (c) => map[c] ?? c)
    .normalize('NFKD')
    .replace(/[^a-z0-9\s.-]/g, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .join('.')
    .slice(0, 32)
    .replace(/[.-]+$/, '');
}

/** 4 groups of 4 from an unambiguous alphabet, e.g. "k7Pm-x4Qa-9wzR-tn3E" (about 90 bits). */
export function generatePassword(): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  // 10 random characters (~57 bits): easy to read out, far past the 8-character floor.
  const bytes = new Uint32Array(10);
  crypto.getRandomValues(bytes);
  const chars = [...bytes].map((b) => alphabet[b % alphabet.length]);
  return [0, 5].map((i) => chars.slice(i, i + 5).join('')).join('-');
}

/** Best guess of the duty from a staff card's free-text position. */
export function dutyFromPosition(position: string | null | undefined): Duty {
  const p = (position ?? '').toLocaleLowerCase('tr-TR');
  if (/garson|servis|komi/.test(p)) return 'waiter';
  if (/aşçı|asci|mutfak|şef|sef|pizza|bulaşık|hazırlık/.test(p)) return 'kitchen';
  return p ? 'other' : 'waiter';
}

const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{1,30}[a-z0-9]$/;

/**
 * Creates a staff profile with a duty: the manager picks the duty and branch,
 * a username and a password, and hands them over. The profile signs in on the
 * normal login and opens only its own screen.
 */
export function StaffProfileModal({
  roles,
  employee = null,
  onClose,
  onCreated,
}: {
  roles: RoleView[];
  /** Create the sign-in account of this staff card (it is linked to it). */
  employee?: EmployeeView | null;
  onClose: () => void;
  onCreated: () => Promise<void>;
}) {
  const { me } = useSession();
  const { branches, selected } = useBranches();
  const [duty, setDuty] = useState<Duty>(dutyFromPosition(employee?.position));
  const [otherRole, setOtherRole] = useState('');
  const [branchId, setBranchId] = useState<string>(
    employee?.branchId ?? (selected !== 'all' ? selected : (branches[0]?.id ?? '')),
  );
  const [fullName, setFullName] = useState(
    employee ? `${employee.firstName} ${employee.lastName}`.trim() : '',
  );
  const [withCard, setWithCard] = useState(true);
  const [phone, setPhone] = useState('');
  const [username, setUsername] = useState('');
  const [touchedUsername, setTouchedUsername] = useState(false);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState<{ user: TenantUserView; password: string } | null>(null);

  const otherRoles = useMemo(
    () => roles.filter((r) => r.key !== 'owner' && !Object.values(ROLE_FOR).includes(r.key)),
    [roles],
  );
  const roleId =
    duty === 'other' ? otherRole : (roles.find((r) => r.key === ROLE_FOR[duty])?.id ?? '');
  const name = touchedUsername ? username : suggestUsername(fullName);
  const usernameError =
    name && !USERNAME_RE.test(name)
      ? 'En az 3 karakter; küçük harf, rakam, nokta, tire veya alt çizgi. Türkçe karakter kullanmayın.'
      : null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roleId) return setError('Bir görev seçin.');
    if (!name || usernameError) return setError('Geçerli bir kullanıcı adı girin.');
    if (password.length < 8) return setError('Şifre en az 8 karakter olmalı.');
    setSaving(true);
    setError(null);
    try {
      const user = await api<TenantUserView>('/users/staff-accounts', {
        method: 'POST',
        body: {
          fullName,
          username: name,
          password,
          assignments: [{ roleId, branchId: branchId || null }],
          ...(employee
            ? { employeeId: employee.id }
            : { createEmployeeCard: withCard && Boolean(branchId), phone: phone.trim() || null }),
        },
      });
      setCreated({ user, password });
      await onCreated();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  if (created) {
    return (
      <Modal
        open
        onClose={onClose}
        title="Profil oluşturuldu"
        description={`${created.user.fullName} artık giriş ekranından bu bilgilerle girebilir.`}
        footer={<Button onClick={onClose}>Tamam</Button>}
      >
        <div className="space-y-4">
          <CopyField label="Kullanıcı adı" value={created.user.username ?? ''} />
          <CopyField label="Şifre" value={created.password} />
          <Alert tone="warning">
            Şifre bir daha gösterilmez. Personele elden iletin; unutulursa buradan yeni şifre
            belirleyebilirsiniz.
          </Alert>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={employee ? 'Giriş hesabı oluştur' : 'Personel profili oluştur'}
      description={
        employee
          ? `${employee.firstName} ${employee.lastName} için görev, kullanıcı adı ve şifre belirleyin; hesap personel kartına bağlanır.`
          : 'Görevi seçin, kullanıcı adı ve şifre belirleyin. Personel aynı giriş ekranından girer ve yalnızca görevinin ekranını görür.'
      }
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Vazgeç
          </Button>
          <Button type="submit" form="staff-profile-form" loading={saving}>
            Profili oluştur
          </Button>
        </>
      }
    >
      <form id="staff-profile-form" onSubmit={submit} className="space-y-5" noValidate>
        {error ? <Alert tone="danger">{error}</Alert> : null}

        <fieldset>
          <legend className="mb-2 text-sm font-medium text-foreground">Görev</legend>
          <div className="grid gap-2 sm:grid-cols-3" role="radiogroup">
            {DUTIES.map((d) => (
              <label
                key={d.key}
                className={`flex cursor-pointer flex-col gap-1.5 rounded-xl border p-3 transition ${
                  duty === d.key
                    ? 'border-primary bg-primary/8 ring-1 ring-primary'
                    : 'border-border hover:border-primary/50'
                }`}
              >
                <input
                  type="radio"
                  name="duty"
                  value={d.key}
                  checked={duty === d.key}
                  onChange={() => setDuty(d.key)}
                  aria-label={d.title}
                  aria-describedby={`duty-${d.key}-hint`}
                  className="sr-only"
                />
                <span className="flex items-center gap-2 font-semibold">
                  <span className="text-primary-text">{d.icon}</span>
                  {d.title}
                </span>
                <span id={`duty-${d.key}-hint`} className="text-xs leading-relaxed text-muted">
                  {d.hint}
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-2">
          {duty === 'other' ? (
            <FormField label="Rol" required>
              <Select value={otherRole} onChange={(e) => setOtherRole(e.target.value)} required>
                <option value="" disabled>
                  Rol seçin
                </option>
                {otherRoles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </Select>
            </FormField>
          ) : null}
          <FormField label="Şube" required>
            <Select
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              disabled={Boolean(employee)}
            >
              {me.branchScope === 'all' && duty === 'other' ? (
                <option value="">Tüm şubeler</option>
              ) : null}
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </FormField>
        </div>

        <FormField label="Ad soyad" required>
          <Input
            required
            minLength={2}
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            autoComplete="off"
          />
        </FormField>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            label="Kullanıcı adı"
            required
            error={usernameError}
            hint={usernameError ? undefined : 'Giriş ekranında e-posta yerine yazılır.'}
          >
            <Input
              required
              value={name}
              onChange={(e) => {
                setTouchedUsername(true);
                setUsername(e.target.value.toLowerCase());
              }}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={32}
            />
          </FormField>
          <FormField label="Şifre" required hint="En az 8 karakter.">
            <div className="flex gap-2">
              <Input
                required
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                minLength={8}
                maxLength={128}
              />
              <Button
                type="button"
                variant="secondary"
                icon={<Wand2 className="size-4" aria-hidden />}
                onClick={() => {
                  setPassword(generatePassword());
                  setShowPassword(true);
                }}
              >
                Oluştur
              </Button>
            </div>
          </FormField>
        </div>
        {employee ? null : (
          <div className="space-y-3 rounded-xl border border-border bg-surface-muted/50 p-4">
            <Checkbox
              label="Personel kartı da oluştur"
              description="Vardiya planı, PIN ile hızlı geçiş ve personel raporları için seçili şubede kart açılır."
              checked={withCard && Boolean(branchId)}
              disabled={!branchId}
              onChange={(e) => setWithCard(e.target.checked)}
            />
            {withCard && branchId ? (
              <FormField label="Telefon" optional>
                <Input
                  type="tel"
                  inputMode="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  autoComplete="off"
                />
              </FormField>
            ) : null}
          </div>
        )}
        <p className="flex items-start gap-2 text-xs text-muted">
          <KeyRound className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          Şifre yalnızca bu adımda görünür ve şifreli saklanır. Kullanıcı adı tüm CosmosPos
          genelinde benzersiz olmalıdır.
        </p>
      </form>
    </Modal>
  );
}

/** A new password for a username profile; it is signed out everywhere. */
export function SetPasswordModal({ user, onClose }: { user: TenantUserView; onClose: () => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) return setError('Şifre en az 8 karakter olmalı.');
    setSaving(true);
    setError(null);
    try {
      await api(`/users/${user.id}/password`, { method: 'PUT', body: { password } });
      setDone(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  if (done) {
    return (
      <Modal
        open
        onClose={onClose}
        title="Yeni şifre kaydedildi"
        description={`${user.fullName} tüm cihazlarda oturumdan çıkarıldı.`}
        footer={<Button onClick={onClose}>Tamam</Button>}
      >
        <div className="space-y-4">
          <CopyField label="Kullanıcı adı" value={user.username ?? ''} />
          <CopyField label="Yeni şifre" value={password} />
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Yeni şifre belirle"
      description={`${user.fullName} · ${user.username ?? ''}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Vazgeç
          </Button>
          <Button type="submit" form="set-password-form" loading={saving}>
            Şifreyi kaydet
          </Button>
        </>
      }
    >
      <form id="set-password-form" onSubmit={submit} className="space-y-4" noValidate>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <FormField label="Yeni şifre" required hint="En az 8 karakter.">
          <div className="flex gap-2">
            <Input
              type="text"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
              minLength={8}
              maxLength={128}
            />
            <Button
              type="button"
              variant="secondary"
              icon={<Wand2 className="size-4" aria-hidden />}
              onClick={() => setPassword(generatePassword())}
            >
              Oluştur
            </Button>
          </div>
        </FormField>
      </form>
    </Modal>
  );
}
