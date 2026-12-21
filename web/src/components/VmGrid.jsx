import { memo, useEffect, useMemo, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Selector } from '@astryxdesign/core/Selector';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import {
  Plus,
  RefreshCw,
  Search,
  TriangleAlert,
  Server,
} from 'lucide-react';
import { bucketOf, FILTERS } from '../constants.js';
import { fmtTime } from '../format.js';
import { store } from '../store.js';
import { VmCard } from './VmCard.jsx';
import { shallowEqual, useStoreSelector } from './useStoreState.js';

const FILTER_OPTIONS = FILTERS.map((f) => ({ value: f.key, label: f.label }));

function useIsNarrow() {
  const query = '(max-width: 30rem)';
  const [narrow, setNarrow] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const onChange = (e) => setNarrow(e.matches);
    setNarrow(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return narrow;
}

const selectVmToolbar = (state) => ({
  query: state.query,
  filter: state.filter,
  role: state.me?.role || '',
});

const selectUpdatedAt = (state) => state.state.updatedAt;

function LastUpdated() {
  const updatedAt = useStoreSelector(selectUpdatedAt);
  if (!updatedAt) return null;
  return <Text type="supporting">Diperbarui {fmtTime(updatedAt)}</Text>;
}

export const VmToolbar = memo(function VmToolbar() {
  const { query, filter, role } = useStoreSelector(selectVmToolbar, shallowEqual);
  const isAdmin = role === 'admin';
  const isNarrow = useIsNarrow();

  return (
    <HStack className="toolbar" gap={3} hAlign="between" vAlign="center" wrap="wrap">
      <HStack gap={3} vAlign="center" wrap="wrap" className="toolbar-left">
        <HStack className="toolbar-search">
          <TextInput
            type="search"
            label="Cari VM"
            isLabelHidden
            placeholder="Cari nama VM…"
            value={query}
            onChange={(v) => store.setQuery(v)}
            startIcon={<Search size={16} />}
            enterKeyHint="search"
            autoComplete="off"
            hasSpellCheck={false}
            hasClear
            width="100%"
          />
        </HStack>
        {isNarrow ? (
          <HStack className="toolbar-filters">
            <Selector
              label="Filter status VM"
              isLabelHidden
              value={filter}
              onChange={(v) => store.setFilter(v)}
              options={FILTER_OPTIONS}
              size="sm"
              width="100%"
            />
          </HStack>
        ) : (
          <SegmentedControl
            className="toolbar-filters"
            value={filter}
            onChange={(v) => store.setFilter(v)}
            label="Filter status VM"
            size="sm"
            layout="fill"
          >
            {FILTERS.map((f) => (
              <SegmentedControlItem key={f.key} value={f.key} label={f.label} />
            ))}
          </SegmentedControl>
        )}
      </HStack>

      <HStack gap={2} vAlign="center" wrap="wrap" className="toolbar-right">
        <LastUpdated />
        {isAdmin ? (
          <Button
            label="Buat VM"
            variant="primary"
            icon={<Plus size={17} />}
            onClick={() => store.openCreateModal()}
          />
        ) : null}
      </HStack>
    </HStack>
  );
});

function CardSkeleton({ index = 0 }) {
  return (
    <Card padding={4}>
      <VStack gap={3}>
        <HStack hAlign="between" vAlign="center" gap={2}>
          <HStack gap={3} vAlign="center">
            <Skeleton width={40} height={40} radius={2} index={index} />
            <VStack gap={1.5}>
              <Skeleton width={140} height={14} index={index + 1} />
              <Skeleton width={96} height={10} index={index + 2} />
            </VStack>
          </HStack>
          <Skeleton width={72} height={24} radius="rounded" index={index + 3} />
        </HStack>
        <Skeleton width="100%" height={8} index={index} />
        <Skeleton width="70%" height={12} index={index + 1} />
        <HStack gap={1.5}>
          <Skeleton width={32} height={32} radius={2} index={0} />
          <Skeleton width={32} height={32} radius={2} index={1} />
          <Skeleton width={32} height={32} radius={2} index={2} />
        </HStack>
      </VStack>
    </Card>
  );
}

const selectVmGrid = (state) => ({
  vms: state.state.vms,
  locks: state.state.locks,
  pending: state.pending,
  query: state.query,
  filter: state.filter,
  role: state.me?.role || '',
  username: state.me?.username || '',
  agentOk: state.state.agentOk,
  agentError: state.state.agentError,
  updatedAt: state.state.updatedAt,
});

export default function VmGrid() {
  const {
    vms,
    locks,
    pending,
    query,
    filter,
    role,
    username,
    agentOk,
    agentError,
    updatedAt,
  } = useStoreSelector(selectVmGrid, shallowEqual);
  const isAdmin = role === 'admin';

  const all = useMemo(
    () => [...(vms || [])].sort((a, b) => String(a.name).localeCompare(String(b.name))),
    [vms],
  );

  const q = query.trim().toLowerCase();
  const filtered = useMemo(() => {
    if (!all.length) return all;
    return all.filter((vm) => {
      if (filter !== 'all' && bucketOf(vm.state) !== filter) return false;
      if (q && !String(vm.name).toLowerCase().includes(q)) return false;
      return true;
    });
  }, [all, filter, q]);

  if (!all.length) {
    if (!agentOk && agentError) {
      return (
        <Card padding={6}>
          <EmptyState
            icon={<TriangleAlert size={28} />}
            title="Tidak dapat memuat daftar VM"
            description={agentError}
          />
        </Card>
      );
    }
    if (!updatedAt) {
      return (
        <Grid columns={{ minWidth: 290, max: 3 }} gap={3}>
          {[0, 1, 2, 3].map((i) => (
            <CardSkeleton key={i} index={i} />
          ))}
        </Grid>
      );
    }
    return (
      <Card padding={6}>
        <EmptyState
          icon={<Server size={28} />}
          title="Belum ada VM di host ini"
          description={
            isAdmin
              ? 'Mulai dengan membuat VM baru, atau buat VM melalui Hyper-V Manager di server.'
              : 'Hubungi Administrator untuk membuat VM baru.'
          }
          actions={
            isAdmin ? (
              <Button
                label="Buat VM"
                variant="primary"
                icon={<Plus size={17} />}
                onClick={() => store.openCreateModal()}
              />
            ) : null
          }
        />
      </Card>
    );
  }

  if (!filtered.length) {
    return (
      <Card padding={6}>
        <EmptyState
          icon={<Search size={28} />}
          title="Tidak ada VM yang cocok"
          description="Tidak ada VM yang sesuai dengan pencarian atau filter status yang dipilih."
          actions={
            <Button
              label="Reset filter"
              variant="ghost"
              icon={<RefreshCw size={16} />}
              onClick={() => store.resetFilter()}
            />
          }
        />
      </Card>
    );
  }

  return (
    <Grid columns={{ minWidth: 290, max: 3 }} gap={3} className="vm-grid">
      {filtered.map((vm) => {
        const key = String(vm.name).toLowerCase();
        const lock = locks?.[key] || null;
        const busy = Boolean(lock) || pending.has(key);
        return (
          <VmCard
            key={vm.id || vm.name}
            vm={vm}
            lock={lock}
            busy={busy}
            isAdmin={isAdmin}
            username={username}
          />
        );
      })}
    </Grid>
  );
}
