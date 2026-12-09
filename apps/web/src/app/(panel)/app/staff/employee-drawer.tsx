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

export function EmployeeDrawer({
  employee,
  onClose,
  onSaved,
}: {
  employee: EmployeeView | null;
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
      branchId: employee?.branchId ?? (selected !== 'all' ? selected : (branches[0]?.id ?? '')),
      firstName: str(employee?.firstName),
      lastName: str(employee?.lastName),
      phone: str(employee?.phone),
      position: str(employee?.position),
      hiredAt: str(employee?.hiredAt),
      userId: str(employee?.userId),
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
  const linkable = (users.data ?? []).filter((u) => u.status !== 'disabled');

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
            <Input placeholder="Garson, Aşçı, Kasiyer…" {...register('position')} />
          </FormField>
          <FormField label="İşe giriş tarihi" optional error={errors.hiredAt?.message}>
            <Input type="date" {...register('hiredAt')} />
          </FormField>
        </div>
        <FormField label="Telefon" optional error={errors.phone?.message}>
          <Input
            type="tel"
            inputMode="tel"
            placeholder="+90 5xx xxx xx xx"
            {...register('phone')}
          />
        </FormField>
        <FormField
          label="Panel hesabı"
          optional
          hint="Çalışan panele giriş yapıyorsa hesabını karta bağlayın. Hesaplar Panel hesapları sekmesinden davet edilir."
          error={errors.userId?.message}
        >
          <Select {...register('userId')}>
            <option value="">Bağlı hesap yok</option>
            {linkable.map((u) => (
              <option key={u.id} value={u.id}>
                {u.fullName} · {u.email}
              </option>
            ))}
          </Select>
        </FormField>
      </form>
    </Drawer>
  );
}
