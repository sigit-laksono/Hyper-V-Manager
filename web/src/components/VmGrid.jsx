import { memo, useEffect, useMemo, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Grid } from '@astryxdesign/core/Grid';
import { IconButton } from '@astryxdesign/core/IconButton';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Selector } from '@astryxdesign/core/Selector';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import {
  ArrowDown,
  ArrowUp,
  Plus,
  RefreshCw,
  Search,
  SquareCheck,
  TriangleAlert,
  Server,
} from 'lucide-react';
import { ACTION_UI, bucketOf, FILTERS, stateMeta } from '../constants.js';
import { store } from '../store.js';
import { VmCard } from './VmCard.jsx';
import { shallowEqual, useStoreSelector } from './useStoreState.js';

const FILTER_OPTIONS = FILTERS.map((f) => ({ value: f.key, label: f.label }));

const SORT_OPTIONS = [
  { value: 'name', label: 'Name' },
  { value: 'state', label: 'Status' },
  { value: 'cpu', label: 'CPU' },
  { value: 'memory', label: 'Memory' },
  { value: 'uptime', label: 'Uptime' },
];

const BULK_ACTIONS = ['start', 'shutdown', 'pause', 'resume'];

function compareVm(a, b, sort) {
  switch (sort) {
    case 'state':
      return stateMeta(a.state).label.localeCompare(stateMeta(b.state).label, 'en', {
        numeric: true,
        sensitivity: 'base',
      });
    case 'cpu':
      return (Number(a.cpuUsage) || 0) - (Number(b.cpuUsage) || 0);
    case 'memory':
      return (
        (Number(a.memoryAssigned) || Number(a.memoryStartup) || 0) -
        (Number(b.memoryAssigned) || Number(b.memoryStartup) || 0)
      );
    case 'uptime':
      return (Number(a.uptimeMs) || 0) - (Number(b.uptimeMs) || 0);
    default:
      return String(a.name).localeCompare(String(b.name), 'en', {
        numeric: true,
        sensitivity: 'base',
      });
  }
}

function matchesQuery(vm, q) {
  if (!q) return true;
  const parts = [vm.name, vm.notes, vm.status, vm.state, stateMeta(vm.state).label];
  const adapters = Array.isArray(vm.adapters) ? vm.adapters : [];
  for (const adapter of adapters) {
    if (!adapter) continue;
    parts.push(adapter.name, adapter.switchName, adapter.macAddress);
    if (Array.isArray(adapter.ipAddresses)) parts.push(...adapter.ipAddresses);
  }
  return parts.some((part) => part && String(part).toLowerCase().includes(q));
}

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
  sort: state.sort,
  dir: state.dir,
  role: state.me?.role || '',
  selectMode: state.selectMode,
  selectedCount: state.selection.size,
  bulkBusy: state.bulkBusy,
});

const selectPageActions = (state) => ({
  updatedAt: state.state.updatedAt || null,
  role: state.me?.role || '',
});

// Kepala halaman Virtual Machine: waktu pembaruan + tombol Buat VM (admin).
export function VmPageActions() {
  const { updatedAt, role } = useStoreSelector(selectPageActions, shallowEqual);
  const time = updatedAt
    ? new Date(updatedAt).toLocaleTimeString('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
    : null;
  return (
    <HStack gap={4} vAlign="center">
      {time ? (
        <Text as="span" type="supporting" className="toolbar-updated">
          Updated{' '}
          <Text as="span" type="supporting" className="mono">
            {time}
          </Text>
        </Text>
      ) : null}
      {role === 'admin' ? (
        <Button
          label="Create VM"
          variant="primary"
          size="sm"
          icon={<Plus size={16} />}
          onClick={() => store.openCreateModal()}
        />
      ) : null}
    </HStack>
  );
}

export const VmToolbar = memo(function VmToolbar() {
  const { query, filter, sort, dir, role, selectMode, selectedCount, bulkBusy } = useStoreSelector(
    selectVmToolbar,
    shallowEqual,
  );
  const isAdmin = role === 'admin';
  const isNarrow = useIsNarrow();
  const bulkDisabled = !selectedCount || bulkBusy;

  return (
    <VStack className="toolbar" gap={3}>
      <HStack vAlign="center" gap={3} wrap="wrap" className="toolbar-top">
        <HStack className="toolbar-search">
          <TextInput
            type="search"
            label="Search VMs by name, IP, switch, notes, or status"
            isLabelHidden
            placeholder="Search VMs"
            value={query}
            onChange={(v) => store.setQuery(v)}
            startIcon={<Search size={16} />}
            enterKeyHint="search"
            autoComplete="off"
            hasSpellCheck={false}
            hasClear
            size="md"
            width="100%"
          />
        </HStack>
        {isNarrow ? (
          <HStack className="toolbar-filters">
            <Selector
              label="Filter by VM status"
              isLabelHidden
              value={filter}
              onChange={(v) => store.setFilter(v)}
              options={FILTER_OPTIONS}
              size="md"
              width="100%"
            />
          </HStack>
        ) : (
          <SegmentedControl
            className="toolbar-filters"
            value={filter}
            onChange={(v) => store.setFilter(v)}
            label="Filter by VM status"
            size="md"
          >
            {FILTERS.map((f) => (
              <SegmentedControlItem key={f.key} value={f.key} label={f.label} />
            ))}
          </SegmentedControl>
        )}
        <HStack gap={1} vAlign="center" className="toolbar-sort">
          <HStack className="toolbar-sort-select">
            <Selector
              label="Sort VMs"
              isLabelHidden
              value={sort}
              onChange={(v) => store.setSort(v)}
              options={SORT_OPTIONS}
              size="md"
              width="100%"
            />
          </HStack>
          <IconButton
            label={`Sort ${dir === 'asc' ? 'ascending' : 'descending'} (click to reverse)`}
            tooltip={dir === 'asc' ? 'Ascending' : 'Descending'}
            icon={dir === 'asc' ? <ArrowUp size={16} /> : <ArrowDown size={16} />}
            variant="ghost"
            size="md"
            onClick={() => store.toggleSortDir()}
          />
          {isAdmin ? (
            <Button
              label={selectMode ? 'Done' : 'Select'}
              variant="ghost"
              size="md"
              icon={<SquareCheck size={16} />}
              onClick={() => store.toggleSelectMode()}
            />
          ) : null}
        </HStack>
      </HStack>
      {isAdmin && selectMode ? (
        <HStack className="bulk-bar" gap={2} vAlign="center" wrap="wrap">
          <Text as="span" weight="medium" className="bulk-count">
            {selectedCount ? `${selectedCount} selected` : 'Select VMs for bulk actions'}
          </Text>
          <HStack gap={1} vAlign="center" wrap="wrap" className="bulk-actions">
            {BULK_ACTIONS.map((act) => {
              const a = ACTION_UI[act];
              if (!a) return null;
              const ActIcon = a.icon;
              return (
                <Button
                  key={act}
                  label={a.label}
                  variant="ghost"
                  size="sm"
                  icon={<ActIcon size={16} />}
                  isDisabled={bulkDisabled}
                  onClick={() => store.askBulkAction(act)}
                />
              );
            })}
          </HStack>
          {selectedCount ? (
            <Button
              label="Clear"
              variant="ghost"
              size="sm"
              isDisabled={bulkBusy}
              onClick={() => store.clearSelection()}
            />
          ) : null}
        </HStack>
      ) : null}
    </VStack>
  );
});

function CardSkeleton({ index = 0 }) {
  return (
    <Card padding={5}>
      <VStack gap={4}>
        <HStack hAlign="between" vAlign="center" gap={2}>
          <VStack gap={1.5}>
            <Skeleton width={140} height={14} index={index + 1} />
            <Skeleton width={160} height={10} index={index + 2} />
          </VStack>
          <Skeleton width={68} height={12} index={index + 3} />
        </HStack>
        <VStack gap={2}>
          <Skeleton width="100%" height={6} index={index} />
          <Skeleton width="70%" height={12} index={index + 1} />
        </VStack>
        <Skeleton width="55%" height={12} index={index + 2} />
        <HStack gap={1}>
          <Skeleton width={32} height={32} radius={2} index={0} />
          <Skeleton width={32} height={32} radius={2} index={1} />
          <Skeleton width={32} height={32} radius={2} index={2} />
        </HStack>
      </VStack>
    </Card>
  );
}

const selectVmGrid = (state) => ({
  hostId: state.selectedHostId || state.state.hostId || '',
  vms: state.state.vms,
  locks: state.state.locks,
  pending: state.pending,
  query: state.query,
  filter: state.filter,
  sort: state.sort,
  dir: state.dir,
  selection: state.selection,
  selectMode: state.selectMode,
  role: state.me?.role || '',
  username: state.me?.username || '',
  agentOk: state.state.agentOk,
  agentError: state.state.agentError,
  updatedAt: state.state.updatedAt,
});

export default function VmGrid() {
  const {
    hostId,
    vms,
    locks,
    pending,
    query,
    filter,
    sort,
    dir,
    selection,
    selectMode,
    role,
    username,
    agentOk,
    agentError,
    updatedAt,
  } = useStoreSelector(selectVmGrid, shallowEqual);
  const isAdmin = role === 'admin';

  const ordered = useMemo(() => {
    const list = [...(vms || [])];
    const factor = dir === 'desc' ? -1 : 1;
    list.sort((a, b) => compareVm(a, b, sort) * factor);
    return list;
  }, [vms, sort, dir]);

  const q = query.trim().toLowerCase();
  const filtered = useMemo(() => {
    if (!ordered.length) return ordered;
    return ordered.filter((vm) => {
      if (filter !== 'all' && bucketOf(vm.state) !== filter) return false;
      return matchesQuery(vm, q);
    });
  }, [ordered, filter, q]);

  if (!ordered.length) {
    if (!agentOk && agentError) {
      return (
        <Card padding={6}>
          <EmptyState
            icon={<TriangleAlert size={28} />}
            title="Couldn't load VMs"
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
          title="No VMs on this host yet"
          description={
            isAdmin
              ? 'Create a new VM here or in Hyper-V Manager on the server.'
              : 'Ask an administrator to create a new VM.'
          }
          actions={
            isAdmin ? (
              <Button
                label="Create VM"
                variant="primary"
                icon={<Plus size={16} />}
                onClick={() => store.openCreateModal()}
              />
            ) : null
          }
        />
      </Card>
    );
  }

  if (!filtered.length) {
    let description = 'No VMs match the search or selected status filter.';
    if (q && filter === 'all') {
      description =
        'No VMs match the search. Try another name, IP, switch, note, or status.';
    } else if (!q && filter !== 'all') {
      description = 'No VMs with the selected status.';
    }
    return (
      <Card padding={6}>
        <EmptyState
          icon={<Search size={28} />}
          title="No matching VMs"
          description={description}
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
        const lock = (hostId && locks?.[`${hostId}:${key}`]) || locks?.[key] || null;
        const busy = Boolean(lock) || pending.has(key);
        return (
          <VmCard
            key={vm.id || vm.name}
            vm={vm}
            lock={lock}
            busy={busy}
            isAdmin={isAdmin}
            username={username}
            selectMode={isAdmin && selectMode}
            selected={selection.has(key)}
          />
        );
      })}
    </Grid>
  );
}


