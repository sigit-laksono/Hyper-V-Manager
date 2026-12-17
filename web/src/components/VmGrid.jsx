import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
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

export function VmToolbar({ state }) {
  const vms = state.state.vms || [];
  const counts = { all: vms.length, running: 0, paused: 0, saved: 0, off: 0 };
  for (const vm of vms) {
    const b = bucketOf(vm.state);
    if (b in counts) counts[b]++;
  }
  const isAdmin = state.me?.role === 'admin';

  return (
    <HStack className="toolbar" gap={3} hAlign="between" vAlign="center" wrap="wrap">
      <HStack gap={3} vAlign="center" wrap="wrap" className="toolbar-left">
        <HStack className="toolbar-search">
          <TextInput
            type="search"
            label="Cari VM"
            isLabelHidden
            placeholder="Cari nama VM…"
            value={state.query}
            onChange={(v) => store.setQuery(v)}
            startIcon={<Search size={16} />}
            enterKeyHint="search"
            autoComplete="off"
            hasSpellCheck={false}
            hasClear
            width="100%"
          />
        </HStack>
        <SegmentedControl
          value={state.filter}
          onChange={(v) => store.setFilter(v)}
          label="Filter status VM"
          size="sm"
        >
          {FILTERS.map((f) => (
            <SegmentedControlItem
              key={f.key}
              value={f.key}
              label={`${f.label} ${counts[f.key] ?? 0}`}
            />
          ))}
        </SegmentedControl>
      </HStack>

      <HStack gap={2} vAlign="center" wrap="wrap" className="toolbar-right">
        {state.state.updatedAt ? (
          <Text type="supporting">Diperbarui {fmtTime(state.state.updatedAt)}</Text>
        ) : null}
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
}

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

export default function VmGrid({ state }) {
  const all = [...(state.state.vms || [])].sort((a, b) =>
    String(a.name).localeCompare(String(b.name)),
  );

  if (!all.length) {
    if (!state.state.agentOk && state.state.agentError) {
      return (
        <Card padding={6}>
          <EmptyState
            icon={<TriangleAlert size={28} />}
            title="Tidak dapat memuat daftar VM"
            description={state.state.agentError}
          />
        </Card>
      );
    }
    if (!state.state.updatedAt) {
      return (
        <Grid columns={{ minWidth: 290, max: 3 }} gap={3}>
          {[0, 1, 2, 3].map((i) => (
            <CardSkeleton key={i} index={i} />
          ))}
        </Grid>
      );
    }
    const isAdmin = state.me?.role === 'admin';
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

  const q = state.query.trim().toLowerCase();
  const filtered = all.filter((vm) => {
    if (state.filter !== 'all' && bucketOf(vm.state) !== state.filter) return false;
    if (q && !String(vm.name).toLowerCase().includes(q)) return false;
    return true;
  });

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
      {filtered.map((vm) => (
        <VmCard key={vm.name} vm={vm} state={state} />
      ))}
    </Grid>
  );
}
