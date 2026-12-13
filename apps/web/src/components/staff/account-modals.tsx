'use client';

import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { InviteUserResponse, RoleView, TenantUserView } from '@cosmospos/types';
import { api } from '../../lib/auth-client';
import { errorMessage } from '../../lib/use-api';
import { useSession } from '../session/session-provider';
import { useBranches } from '../shell/branch-context';
import { Alert } from '../ui/alert';
import { Button } from '../ui/button';
import { FormField, Input, Select } from '../ui/form';
import { IconButton, Modal } from '../ui/overlay';

interface Assignment {
  roleId: string;
  branchId: string | null;
}

function AssignmentEditor({
  value,
  onChange,
  roles,
}: {
  value: Assignment[];
  onChange: (v: Assignment[]) => void;
  roles: RoleView[];
}) {
  const { branches } = useBranches();
  const { me } = useSession();
  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-medium text-foreground">Rol ve şube</legend>
      {value.map((a, i) => (
        <div key={i} className="flex items-end gap-2">
          <div className="grid flex-1 gap-2 sm:grid-cols-2">
            <Select
              aria-label="Rol"
              value={a.roleId}
              onChange={(e) =>
                onChange(value.map((x, j) => (j === i ? { ...x, roleId: e.target.value } : x)))
              }
            >
              <option value="" disabled>
                Rol seçin
              </option>
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </Select>
            <Select
              aria-label="Şube"
              value={a.branchId ?? ''}
              onChange={(e) =>
                onChange(
                  value.map((x, j) => (j === i ? { ...x, branchId: e.target.value || null } : x)),
                )
              }
            >
              {me.branchScope === 'all' ? <option value="">Tüm şubeler</option> : null}
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </div>
          {value.length > 1 ? (
            <IconButton
              label="Bu atamayı kaldır"
              onClick={() => onChange(value.filter((_, j) => j !== i))}
            >
              <Trash2 className="size-4" aria-hidden />
            </IconButton>
          ) : null}
        </div>
      ))}
      <Button
        variant="ghost"
        size="sm"
        icon={<Plus className="size-4" aria-hidden />}
        onClick={() =>
          onChange([
            ...value,
            { roleId: '', branchId: me.branchScope === 'all' ? null : (branches[0]?.id ?? null) },
          ])
        }
      >
        Başka bir rol ekle
      </Button>
      <p className="text-xs text-muted">
        Yalnızca kendi yetkilerinizin kapsadığı rolleri atayabilirsiniz. Şube rolü yalnızca o şubede
        geçerlidir.
      </p>
    </fieldset>
  );
}

export function InviteModal({
  roles,
  onClose,
  onInvited,
}: {
  roles: RoleView[];
  onClose: () => void;
  onInvited: (res: InviteUserResponse) => Promise<void>;
}) {
  const { me } = useSession();
  const { branches } = useBranches();
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [assignments, setAssignments] = useState<Assignment[]>([
    { roleId: '', branchId: me.branchScope === 'all' ? null : (branches[0]?.id ?? null) },
  ]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (assignments.some((a) => !a.roleId)) return setError('Her atama için bir rol seçin.');
    setSaving(true);
    setError(null);
    try {
      await onInvited(
        await api<InviteUserResponse>('/users/invitations', {
          method: 'POST',
          body: { email, fullName, assignments },
        }),
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Kullanıcı davet et"
      description="Davet edilen kişi tek kullanımlık bağlantıyla kendi şifresini belirler."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Vazgeç
          </Button>
          <Button type="submit" form="invite-form" loading={saving}>
            Davet bağlantısı oluştur
          </Button>
        </>
      }
    >
      <form id="invite-form" onSubmit={submit} className="space-y-4">
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <FormField label="Ad soyad" required>
          <Input
            required
            minLength={2}
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            autoComplete="off"
          />
        </FormField>
        <FormField label="E-posta" required hint="Kullanıcı bu adresle giriş yapar.">
          <Input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="off"
          />
        </FormField>
        <AssignmentEditor value={assignments} onChange={setAssignments} roles={roles} />
      </form>
    </Modal>
  );
}

export function RolesModal({
  user,
  roles,
  onClose,
  onSaved,
}: {
  user: TenantUserView;
  roles: RoleView[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [assignments, setAssignments] = useState<Assignment[]>(
    user.assignments.map((a) => ({ roleId: a.roleId, branchId: a.branchId })),
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (assignments.some((a) => !a.roleId)) return setError('Her atama için bir rol seçin.');
    setSaving(true);
    setError(null);
    try {
      await api(`/users/${user.id}/roles`, { method: 'PUT', body: { assignments } });
      await onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Rolleri düzenle"
      description={`${user.fullName} · ${user.username ?? user.email ?? ''}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Vazgeç
          </Button>
          <Button type="submit" form="roles-form" loading={saving}>
            Kaydet
          </Button>
        </>
      }
    >
      <form id="roles-form" onSubmit={submit} className="space-y-4">
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <AssignmentEditor value={assignments} onChange={setAssignments} roles={roles} />
      </form>
    </Modal>
  );
}
