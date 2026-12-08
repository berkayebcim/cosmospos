'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { BranchView } from '@orbitora/types';
import { useApi } from '../../lib/use-api';
import { useSession } from '../session/session-provider';

interface BranchValue {
  branches: BranchView[];
  loading: boolean;
  /** 'all' (every branch the user may see) or one branch id. */
  selected: string;
  select: (id: string) => void;
  current: BranchView | null;
  reload: () => Promise<void>;
}

const BranchContext = createContext<BranchValue | null>(null);

export function useBranches(): BranchValue {
  const ctx = useContext(BranchContext);
  if (!ctx) throw new Error('useBranches must be used inside BranchProvider');
  return ctx;
}

/** Branch selection shared by every screen; remembered per business on this device. */
export function BranchProvider({ children }: { children: ReactNode }) {
  const { me, can } = useSession();
  const { data, loading, reload } = useApi<BranchView[]>(can('branch.view') ? '/branches' : null);
  const key = `orb.branch.${me.tenant?.id ?? 'none'}`;
  const [selected, setSelected] = useState('all');

  useEffect(() => {
    const saved = localStorage.getItem(key);
    if (saved) setSelected(saved);
  }, [key]);

  const branches = useMemo(() => data ?? [], [data]);
  // Fall back to "all" when the remembered branch is gone or out of scope.
  const effective =
    selected !== 'all' && data && !branches.some((b) => b.id === selected) ? 'all' : selected;

  const select = useCallback(
    (id: string) => {
      setSelected(id);
      localStorage.setItem(key, id);
    },
    [key],
  );

  const value = useMemo<BranchValue>(
    () => ({
      branches,
      loading,
      selected: effective,
      select,
      current: branches.find((b) => b.id === effective) ?? null,
      reload,
    }),
    [branches, loading, effective, select, reload],
  );
  return <BranchContext.Provider value={value}>{children}</BranchContext.Provider>;
}
