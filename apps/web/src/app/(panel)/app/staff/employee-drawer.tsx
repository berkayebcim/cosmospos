'use client';

import { useForm } from 'react-hook-form';
import { useState } from 'react';
import type { EmployeeView, TenantUserView } from '@cosmospos/types';
import { employeeCreateSchema, employeeUpdateSchema } from '@cosmospos/validation';
import { useBranches } from '../../../../components/shell/branch-context';
import { useSession } from '../../../../components/session/session-provider';
import { Alert } from '../../../../components/ui/alert';
import { Button } from '../../../../components/ui/button';
import { FormField, Input, Select } from '../../../../components/ui/form';
import { Drawer } from '../../../../components/ui/overlay';
import { api } from '../../../../lib/auth-client';
import {
  applyServerErrors,
  confirmDiscard,
  formResolver,
  str,
  useUnsavedChangesWarning,
} from '../../../../lib/forms';
import { errorMessage, useApi } from '../../../../lib/use-api';

interface Values {
  branchId: string;
  firstName: string;
  lastName: string;
  phone: string;
  position: string;
  hiredAt: string;
  userId: string;
}

/** Starting values for a new card, e.g. opened for an existing sign-in account. */
export interface EmployeePrefill {
  firstName: string;
  lastName: string;
  userId: string;
  branchId?: string | null;
  position?: string | null;
}

export function EmployeeDrawer({
  employee,
  prefill,
  onClose,
  onSaved,
}: {
  employee: EmployeeView | null;
  prefill?: EmployeePrefill | null;
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
}) {
  const { branches, selected } = useBranches();
  const { can } = useSession();
  const users = useApi<TenantUserView[]>(can('employee.manage') ? '/users' : null);
  const [formError, setFormError] = useState<string | null>(null);
  const isNew = !employee;
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<Values>({
    resolver: formResolver(isNew ? employeeCreateSchema : employeeUpdateSchema),
    defaultValues: {
      branchId:
        employee?.branchId ??
        prefill?.branchId ??
        (selected !== 'all' ? selected : (branches[0]?.id ?? '')),
      firstName: str(employee?.firstName ?? prefill?.firstName),
      lastName: str(employee?.lastName ?? prefill?.lastName),
      phone: str(employee?.phone),
      position: str(employee?.position ?? prefill?.position),
      hiredAt: str(employee?.hiredAt),
      userId: str(employee?.userId ?? prefill?.userId),
    },
  });
  useUnsavedChangesWarning(isDirty);

  const submit = handleSubmit(async (v) => {
    setFormError(null);
    const body = {
      branchId: v.branchId,
      firstName: v.firstName,
      lastName: v.lastName,
      phone: v.phone || null,
      position: v.position || null,
      hiredAt: v.hiredAt || null,
      userId: v.userId || null,
    };
    try {
      if (isNew) await api('/employees', { method: 'POST', body });
      else await api(`/employees/${employee.id}`, { method: 'PATCH', body });
      await onSaved(isNew ? 'Personel kartı oluşturuldu.' : 'Değişiklikler kaydedildi.');
    } catch (err) {
      if (!applyServerErrors(err, setError)) setFormError(errorMessage(err));
    }
  });

  const close = () => confirmDiscard(isDirty) && onClose();
  // Accounts not linked to another card.
  const linkable = (users.data ?? []).filter(
    (u) => u.status !== 'disabled' && (!u.employee || u.employee.id === employee?.id),
  );

  return (
    <Drawer
      open
      onClose={close}
      title={isNew ? 'Yeni personel' : `${employee.firstName} ${employee.lastName}`}
      description={
        isNew ? 'Çalışanın temel bilgileri ve bağlı olduğu şube.' : 'Personel kartını düzenleyin.'
      }
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Vazgeç
          </Button>
          <Button type="submit" form="employee-form" loading={isSubmitting}>
            {isNew ? 'Personeli ekle' : 'Kaydet'}
          </Button>
        </>
      }
    >
      <form id="employee-form" onSubmit={submit} className="space-y-5" noValidate>
        {formError ? <Alert tone="danger">{formError}</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Ad" required error={errors.firstName?.message}>
            <Input autoComplete="off" {...register('firstName')} />
          </FormField>
          <FormField label="Soyad" required error={errors.lastName?.message}>
            <Input autoComplete="off" {...register('lastName')} />
          </FormField>
        </div>
        <FormField label="Şube" required error={errors.branchId?.message}>
          <Select {...register('branchId')}>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Görev" optional error={errors.position?.message}>
            <Input {...register('position')} />
          </FormField>
          <FormField label="İşe giriş tarihi" optional error={errors.hiredAt?.message}>
            <Input type="date" {...register('hiredAt')} />
          </FormField>
        </div>
        <FormField label="Telefon" optional error={errors.phone?.message}>
          <Input type="tel" inputMode="tel" {...register('phone')} />
        </FormField>
        <FormField
          label="Giriş hesabı"
          optional
          hint="Çalışanın giriş hesabını karta bağlayın. Hesabı yoksa listede kartın menüsünden “Giriş hesabı oluştur”u kullanın."
          error={errors.userId?.message}
        >
          <Select {...register('userId')}>
            <option value="">Bağlı hesap yok</option>
            {linkable.map((u) => (
              <option key={u.id} value={u.id}>
                {u.fullName} · {u.username ?? u.email}
              </option>
            ))}
          </Select>
        </FormField>
      </form>
    </Drawer>
  );
}
