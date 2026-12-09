'use client';

import { CalendarClock, ChevronLeft, ChevronRight, LogIn, LogOut, Plus, Users } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { BranchView, EmployeeView, Paginated, ShiftView } from '@cosmospos/types';
import { useBranches } from '../../../../components/shell/branch-context';
import { useSession } from '../../../../components/session/session-provider';
import { Alert } from '../../../../components/ui/alert';
import { StatusPill } from '../../../../components/ui/badge';
import { Button } from '../../../../components/ui/button';
import { FormField, Input, Select, Textarea } from '../../../../components/ui/form';
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  PageHeader,
  Skeleton,
} from '../../../../components/ui/layout';
import { IconButton, Modal, useToast } from '../../../../components/ui/overlay';
import { api } from '../../../../lib/auth-client';
import { cn } from '../../../../lib/cn';
import { errorMessage, useApi } from '../../../../lib/use-api';
import { addDays, dayLabel, weekStart, zonedDate, zonedTime, zonedToUtc } from '../../../../lib/tz';

type Editor =
  { mode: 'new'; employeeId: string; date: string } | { mode: 'edit'; shift: ShiftView };

export default function ShiftsPage() {
  const { can } = useSession();
  const { branches, selected, select } = useBranches();
  const branch: BranchView | undefined =
    branches.find((b) => b.id === selected) ?? branches.find((b) => b.isActive) ?? branches[0];
  const tz = branch?.timezone ?? 'Europe/Istanbul';
  const today = zonedDate(new Date(), tz);
  const [week, setWeek] = useState(() => weekStart(today));
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(week, i)), [week]);
  const [shifts, setShifts] = useState<ShiftView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const manage = branch ? can('shift.manage', branch.id) : false;

  const employees = useApi<Paginated<EmployeeView>>(
    branch && can('employee.view')
      ? `/employees?branchId=${branch.id}&active=true&pageSize=100`
      : null,
  );

  const load = useCallback(async () => {
    if (!branch) return;
    setError(null);
    try {
      const from = zonedToUtc(week, '00:00', tz).toISOString();
      const to = zonedToUtc(addDays(week, 7), '00:00', tz).toISOString();
      setShifts(await api<ShiftView[]>(`/shifts?branchId=${branch.id}&from=${from}&to=${to}`));
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [branch, week, tz]);

  useEffect(() => {
    setShifts(null);
    void load();
  }, [load]);

  if (!can('shift.view')) return <ForbiddenState />;

  // Rows: active employees, plus anyone with a shift this week (e.g. since deactivated).
  const people = new Map<string, { id: string; name: string; position: string | null }>();
  for (const e of employees.data?.items ?? [])
    people.set(e.id, { id: e.id, name: `${e.firstName} ${e.lastName}`, position: e.position });
  for (const s of shifts ?? []) {
    if (!people.has(s.employeeId))
      people.set(s.employeeId, {
        id: s.employeeId,
        name: `${s.employee.firstName} ${s.employee.lastName}`,
        position: s.employee.position,
      });
  }
  const rows = [...people.values()].sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  const byCell = new Map<string, ShiftView[]>();
  for (const s of shifts ?? []) {
    const key = `${s.employeeId}|${zonedDate(new Date(s.startsAt), tz)}`;
    byCell.set(key, [...(byCell.get(key) ?? []), s]);
  }
  const plannedHours = (shifts ?? [])
    .filter((s) => s.status !== 'cancelled')
    .reduce(
      (sum, s) => sum + (new Date(s.endsAt).getTime() - new Date(s.startsAt).getTime()) / 3_600_000,
      0,
    );
  const rangeLabel = `${dayLabel(days[0]!).day} – ${dayLabel(days[6]!).day} ${days[6]!.slice(0, 4)}`;

  return (
    <>
      <PageHeader
        title="Vardiyalar"
        description={
          branch
            ? `Haftalık plan ve giriş-çıkış takibi. Saatler ${branch.name} şubesinin saat diliminde (${tz}) gösterilir.`
            : 'Haftalık plan ve giriş-çıkış takibi.'
        }
        actions={
          branches.length > 1 && selected === 'all' && branch ? (
            <label className="flex items-center gap-2 text-sm">
              <span className="text-muted">Şube</span>
              <Select
                value={branch.id}
                onChange={(e) => select(e.target.value)}
                className="h-9 w-48 text-sm"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </label>
          ) : null
        }
      />

      <div className="rounded-card-lg border border-border bg-surface shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-6">
          <div className="flex items-center gap-1">
            <IconButton label="Önceki hafta" onClick={() => setWeek(addDays(week, -7))}>
              <ChevronLeft className="size-5" aria-hidden />
            </IconButton>
            <IconButton label="Sonraki hafta" onClick={() => setWeek(addDays(week, 7))}>
              <ChevronRight className="size-5" aria-hidden />
            </IconButton>
            <h2 className="ml-2 text-sm font-semibold tabular-nums" aria-live="polite">
              {rangeLabel}
            </h2>
            {week !== weekStart(today) ? (
              <Button
                variant="ghost"
                size="sm"
                className="ml-2"
                onClick={() => setWeek(weekStart(today))}
              >
                Bu hafta
              </Button>
            ) : null}
          </div>
          <p className="text-xs text-muted">
            <span className="font-semibold tabular-nums text-foreground">
              {(shifts ?? []).filter((s) => s.status !== 'cancelled').length}
            </span>{' '}
            vardiya ·{' '}
            <span className="font-semibold tabular-nums text-foreground">
              {plannedHours.toLocaleString('tr-TR', { maximumFractionDigits: 1 })}
            </span>{' '}
            saat
          </p>
        </div>

        {error ? (
          <ErrorState message={error} onRetry={load} />
        ) : !branch ? (
          <EmptyState
            icon={CalendarClock}
            title="Şube bulunamadı"
            description="Vardiya planlamak için önce bir şube oluşturun."
          />
        ) : shifts === null || !employees.data ? (
          <div className="space-y-2 p-6">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-14 w-full" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <EmptyState
            icon={Users}
            title="Bu şubede aktif personel yok"
            description="Vardiya planlamak için önce personel kartı oluşturun."
            action={
              can('employee.manage') ? (
                <Link
                  href="/app/staff"
                  className="text-sm font-medium text-primary hover:underline"
                >
                  Personel ekle
                </Link>
              ) : undefined
            }
          />
        ) : (
          <>
            <MobileWeek
              days={days}
              today={today}
              tz={tz}
              shifts={shifts}
              onOpen={(s) => setEditor({ mode: 'edit', shift: s })}
              onAdd={
                manage && employees.data.items[0]
                  ? (d) =>
                      setEditor({ mode: 'new', employeeId: employees.data!.items[0]!.id, date: d })
                  : undefined
              }
            />
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[880px] table-fixed border-collapse text-sm">
                <caption className="sr-only">Haftalık vardiya planı, {rangeLabel}</caption>
                <thead>
                  <tr className="border-b border-border">
                    <th
                      scope="col"
                      className="w-48 px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-muted sm:pl-6"
                    >
                      Personel
                    </th>
                    {days.map((d) => {
                      const l = dayLabel(d);
                      return (
                        <th
                          key={d}
                          scope="col"
                          className={cn(
                            'px-2 py-3 text-left text-xs font-semibold',
                            d === today ? 'text-primary' : 'text-muted',
                          )}
                        >
                          <span className="block uppercase tracking-wide">{l.weekday}</span>
                          <span
                            className={cn(
                              'mt-0.5 block text-sm font-semibold',
                              d === today ? 'text-primary' : 'text-foreground',
                            )}
                          >
                            {l.day}
                          </span>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((p) => (
                    <tr key={p.id} className="border-b border-border/70 last:border-b-0">
                      <th scope="row" className="px-4 py-2 text-left align-top font-normal sm:pl-6">
                        <span className="block truncate font-medium text-foreground">{p.name}</span>
                        <span className="block truncate text-xs text-muted">
                          {p.position ?? '—'}
                        </span>
                      </th>
                      {days.map((d) => {
                        const cell = byCell.get(`${p.id}|${d}`) ?? [];
                        return (
                          <td
                            key={d}
                            className={cn(
                              'h-16 px-1.5 py-1.5 align-top',
                              d === today && 'bg-primary/[0.03]',
                            )}
                          >
                            <div className="flex h-full flex-col gap-1">
                              {cell.map((s) => (
                                <button
                                  key={s.id}
                                  type="button"
                                  onClick={() => setEditor({ mode: 'edit', shift: s })}
                                  className={cn(
                                    'w-full cursor-pointer rounded-md border-l-[3px] px-2 py-1 text-left text-xs transition hover:brightness-95 focus-visible:outline-2 focus-visible:outline-primary',
                                    s.status === 'active' &&
                                      'border-success bg-success/12 text-foreground',
                                    s.status === 'scheduled' &&
                                      'border-info bg-info/10 text-foreground',
                                    s.status === 'completed' &&
                                      'border-muted bg-surface-muted text-muted',
                                    (s.status === 'cancelled' || s.status === 'missed') &&
                                      'border-danger/50 bg-surface-muted text-muted line-through',
                                  )}
                                >
                                  <span className="font-semibold tabular-nums">
                                    {zonedTime(new Date(s.startsAt), tz)}–
                                    {zonedTime(new Date(s.endsAt), tz)}
                                  </span>
                                  {s.status === 'active' ? (
                                    <span className="block text-[10px] font-medium text-success">
                                      Vardiyada
                                    </span>
                                  ) : null}
                                </button>
                              ))}
                              {manage && p && employees.data?.items.some((e) => e.id === p.id) ? (
                                <button
                                  type="button"
                                  aria-label={`${p.name} için ${dayLabel(d).weekday} ${dayLabel(d).day} vardiya ekle`}
                                  onClick={() =>
                                    setEditor({ mode: 'new', employeeId: p.id, date: d })
                                  }
                                  className="group grid min-h-7 flex-1 cursor-pointer place-items-center rounded-md border border-dashed border-transparent text-muted transition hover:border-border hover:bg-surface-muted focus-visible:border-primary focus-visible:outline-none"
                                >
                                  <Plus
                                    className="size-3.5 opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100"
                                    aria-hidden
                                  />
                                </button>
                              ) : null}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {editor && branch ? (
        <ShiftModal
          editor={editor}
          tz={tz}
          employees={employees.data?.items ?? []}
          canManage={manage}
          onClose={() => setEditor(null)}
          onDone={async () => {
            setEditor(null);
            await load();
          }}
        />
      ) : null}
    </>
  );
}

/** Below 768 px the week is a day-by-day list instead of a wide grid. */
function MobileWeek({
  days,
  today,
  tz,
  shifts,
  onOpen,
  onAdd,
}: {
  days: string[];
  today: string;
  tz: string;
  shifts: ShiftView[];
  onOpen: (s: ShiftView) => void;
  onAdd?: (date: string) => void;
}) {
  return (
    <ol className="divide-y divide-border md:hidden">
      {days.map((d) => {
        const l = dayLabel(d);
        const list = shifts
          .filter((s) => zonedDate(new Date(s.startsAt), tz) === d)
          .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
        return (
          <li key={d} className="px-4 py-3">
            <div className="flex items-center justify-between">
              <p className={cn('text-sm font-semibold', d === today && 'text-primary')}>
                {l.weekday} {l.day}
                {d === today ? <span className="ml-2 text-xs font-medium">Bugün</span> : null}
              </p>
              {onAdd ? (
                <IconButton
                  label={`${l.weekday} ${l.day} için vardiya ekle`}
                  onClick={() => onAdd(d)}
                >
                  <Plus className="size-4" aria-hidden />
                </IconButton>
              ) : null}
            </div>
            {list.length === 0 ? (
              <p className="text-xs text-muted">Vardiya yok</p>
            ) : (
              <ul className="mt-1 space-y-1.5">
                {list.map((s) => (
                  <li key={s.id}>
                    <button
                      type="button"
                      onClick={() => onOpen(s)}
                      className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-lg bg-surface-muted px-3 text-left text-sm"
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-medium">
                          {s.employee.firstName} {s.employee.lastName}
                        </span>
                        <span className="block text-xs tabular-nums text-muted">
                          {zonedTime(new Date(s.startsAt), tz)}–{zonedTime(new Date(s.endsAt), tz)}
                        </span>
                      </span>
                      <StatusPill
                        status={s.status}
                        label={s.status === 'active' ? 'Vardiyada' : undefined}
                      />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function ShiftModal({
  editor,
  tz,
  employees,
  canManage,
  onClose,
  onDone,
}: {
  editor: Editor;
  tz: string;
  employees: EmployeeView[];
  canManage: boolean;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const toast = useToast();
  const shift = editor.mode === 'edit' ? editor.shift : null;
  const startDate = shift
    ? zonedDate(new Date(shift.startsAt), tz)
    : (editor as { date: string }).date;
  const [employeeId, setEmployeeId] = useState(
    shift?.employeeId ?? (editor as { employeeId: string }).employeeId,
  );
  const [date, setDate] = useState(startDate);
  const [start, setStart] = useState(shift ? zonedTime(new Date(shift.startsAt), tz) : '09:00');
  const [end, setEnd] = useState(shift ? zonedTime(new Date(shift.endsAt), tz) : '17:00');
  const [note, setNote] = useState(shift?.note ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const editable = !shift || shift.status === 'scheduled';

  const range = () => {
    const s = zonedToUtc(date, start, tz);
    // An end time at or before the start time means the shift runs past midnight.
    let e = zonedToUtc(date, end, tz);
    if (e <= s) e = zonedToUtc(addDays(date, 1), end, tz);
    return { startsAt: s.toISOString(), endsAt: e.toISOString() };
  };

  const run = async (key: string, fn: () => Promise<unknown>, message: string) => {
    setBusy(key);
    setError(null);
    try {
      await fn();
      toast.success(message);
      await onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const r = range();
    if (shift) {
      void run(
        'save',
        () => api(`/shifts/${shift.id}`, { method: 'PATCH', body: { ...r, note: note || null } }),
        'Vardiya güncellendi.',
      );
    } else {
      void run(
        'save',
        () => api('/shifts', { method: 'POST', body: { employeeId, ...r, note: note || null } }),
        'Vardiya eklendi.',
      );
    }
  };

  const hours = (() => {
    const r = range();
    return (new Date(r.endsAt).getTime() - new Date(r.startsAt).getTime()) / 3_600_000;
  })();
  const name = shift ? `${shift.employee.firstName} ${shift.employee.lastName}` : undefined;

  return (
    <Modal
      open
      onClose={onClose}
      title={shift ? 'Vardiya' : 'Yeni vardiya'}
      description={name}
      footer={
        canManage ? (
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <div className="flex gap-2">
              {shift?.status === 'scheduled' ? (
                <>
                  <Button
                    variant="secondary"
                    icon={<LogIn className="size-4" aria-hidden />}
                    loading={busy === 'in'}
                    onClick={() =>
                      void run(
                        'in',
                        () => api(`/shifts/${shift.id}/clock-in`, { method: 'POST' }),
                        'Giriş kaydedildi.',
                      )
                    }
                  >
                    Giriş yap
                  </Button>
                  <Button
                    variant="danger"
                    loading={busy === 'cancel'}
                    onClick={() =>
                      void run(
                        'cancel',
                        () =>
                          api(`/shifts/${shift.id}/cancel`, {
                            method: 'POST',
                            body: { reason: note || null },
                          }),
                        'Vardiya iptal edildi.',
                      )
                    }
                  >
                    İptal et
                  </Button>
                </>
              ) : null}
              {shift?.status === 'active' ? (
                <Button
                  icon={<LogOut className="size-4" aria-hidden />}
                  loading={busy === 'out'}
                  onClick={() =>
                    void run(
                      'out',
                      () => api(`/shifts/${shift.id}/clock-out`, { method: 'POST' }),
                      'Çıkış kaydedildi.',
                    )
                  }
                >
                  Çıkış yap
                </Button>
              ) : null}
            </div>
            {editable ? (
              <Button type="submit" form="shift-form" loading={busy === 'save'}>
                {shift ? 'Kaydet' : 'Vardiya ekle'}
              </Button>
            ) : null}
          </div>
        ) : undefined
      }
    >
      <form id="shift-form" onSubmit={save} className="space-y-4">
        {error ? <Alert tone="danger">{error}</Alert> : null}
        {shift ? (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <StatusPill
              status={shift.status}
              label={shift.status === 'active' ? 'Vardiyada' : undefined}
            />
            {shift.clockInAt ? (
              <span className="text-muted">Giriş {zonedTime(new Date(shift.clockInAt), tz)}</span>
            ) : null}
            {shift.clockOutAt ? (
              <span className="text-muted">
                · Çıkış {zonedTime(new Date(shift.clockOutAt), tz)}
              </span>
            ) : null}
          </div>
        ) : (
          <FormField label="Personel" required>
            <Select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
              {employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.firstName} {e.lastName}
                </option>
              ))}
            </Select>
          </FormField>
        )}
        <fieldset disabled={!editable || !canManage} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <FormField label="Tarih" required>
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
            </FormField>
            <FormField label="Başlangıç" required>
              <Input
                type="time"
                value={start}
                onChange={(e) => setStart(e.target.value)}
                required
                step={900}
              />
            </FormField>
            <FormField label="Bitiş" required hint={end <= start ? 'Ertesi gün biter' : undefined}>
              <Input
                type="time"
                value={end}
                onChange={(e) => setEnd(e.target.value)}
                required
                step={900}
              />
            </FormField>
          </div>
          <p className="text-xs text-muted">
            Süre:{' '}
            <span className="font-medium tabular-nums text-foreground">
              {hours.toLocaleString('tr-TR', { maximumFractionDigits: 2 })} saat
            </span>
            {hours > 24 ? <span className="text-danger"> · En fazla 24 saat olabilir</span> : null}
          </p>
          <FormField label="Not" optional>
            <Textarea
              rows={2}
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Örn. Akşam yoğunluğu için destek"
            />
          </FormField>
        </fieldset>
      </form>
    </Modal>
  );
}
