import { memo } from 'react';
import { Card } from '@astryxdesign/core/Card';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { Text } from '@astryxdesign/core/Text';
import { bucketOf } from '../constants.js';
import { clampPct, fmtBytes } from '../format.js';
import { storageFreeBytes, storageUsedPct } from '../hostMetrics.js';
import { shallowEqual, useStoreSelector } from './useStoreState.js';

function splitBytes(bytes) {
  const text = fmtBytes(bytes);
  const index = text.lastIndexOf(' ');
  if (index < 0) return { value: text, unit: '' };
  return { value: text.slice(0, index), unit: text.slice(index + 1) };
}

function systemDriveStats(volumes) {
  const list = Array.isArray(volumes) ? volumes : [];
  const volume = list.find(
    (v) => Number(v?.total) > 0 && String(v?.name || '').trim().toUpperCase() === 'C:',
  );
  if (!volume) return { total: 0, free: 0, pct: null };
  return {
    total: Number(volume.total) || 0,
    free: storageFreeBytes(volume),
    pct: storageUsedPct(volume),
  };
}

function StatTile({ tone, label, value, unit, sub, pct, isCritical = false }) {
  return (
    <Card padding={6} className={`stat-tile stat-tile--${tone}`}>
      <VStack gap={4} className="stat-tile-inner">
        <Text as="span" className="stat-tile-label">
          {label}
        </Text>
        <HStack gap={1.5} vAlign="baseline" className="stat-tile-value-row">
          <Text as="span" className="stat-tile-value">
            {value}
          </Text>
          {unit ? (
            <Text as="span" className="stat-tile-unit">
              {unit}
            </Text>
          ) : null}
        </HStack>
        <VStack gap={2} className="stat-tile-foot">
          {pct != null ? (
            <ProgressBar
              label={label}
              isLabelHidden
              hasValueLabel={false}
              value={pct}
              variant={isCritical ? 'error' : 'accent'}
            />
          ) : null}
          {sub ? (
            <Text as="span" className="stat-tile-sub">
              {sub}
            </Text>
          ) : null}
        </VStack>
      </VStack>
    </Card>
  );
}

function selectStatsSummary(state) {
  const host = state.state.host || null;
  const vms = state.state.vms || [];
  const counts = { running: 0, paused: 0, saved: 0, off: 0, other: 0 };
  for (const vm of vms) counts[bucketOf(vm.state)]++;
  return {
    cpuPct: host && host.cpuLoad != null ? clampPct(host.cpuLoad) : null,
    memTotal: Number(host?.memoryTotal) || 0,
    memFree: Number(host?.memoryFree) || 0,
    total: vms.length,
    running: counts.running,
    paused: counts.paused,
    saved: counts.saved,
    off: counts.off,
  };
}

const selectHostStorage = (state) => state.state.host?.storage || null;

function vmSub({ total, running, paused, saved, off }) {
  if (!total) return 'No VMs yet';
  const parts = [];
  if (paused) parts.push(`${paused} paused`);
  if (saved) parts.push(`${saved} saved`);
  if (off) parts.push(`${off} off`);
  const other = total - running - paused - saved - off;
  if (other > 0) parts.push(`${other} other`);
  return parts.length ? parts.join(' · ') : 'All running';
}

export const StatsCards = memo(function StatsCards({ summary, storage }) {
  const { cpuPct, memTotal, memFree, total, running } = summary;
  const memUsed = memTotal > 0 ? Math.max(0, memTotal - memFree) : 0;
  const memPct = memTotal > 0 ? clampPct((memUsed / memTotal) * 100) : null;
  const memParts = splitBytes(memUsed);
  const storageStats = systemDriveStats(storage);

  return (
    <HStack className="stat-grid" gap={4} role="group" aria-label="Host summary">
      <StatTile
        tone="orange"
        label="Running VMs"
        value={running}
        unit={`/ ${total}`}
        sub={vmSub(summary)}
      />
      <StatTile
        tone="surface"
        label="Host CPU"
        value={cpuPct == null ? '-' : `${cpuPct}%`}
        pct={cpuPct}
        isCritical={cpuPct != null && cpuPct >= 90}
      />
      <StatTile
        tone="lilac"
        label="Host memory"
        value={memTotal > 0 ? memParts.value : '-'}
        unit={memTotal > 0 ? memParts.unit : ''}
        pct={memPct}
        isCritical={memPct != null && memPct >= 90}
        sub={memTotal > 0 ? `${memPct}% of ${fmtBytes(memTotal)}` : 'Waiting for host data'}
      />
      <StatTile
        tone="sky"
        label="Storage C:"
        value={storageStats.pct == null ? '-' : `${storageStats.pct}%`}
        pct={storageStats.pct}
        isCritical={storageStats.pct != null && storageStats.pct >= 90}
        sub={
          storageStats.pct == null
            ? 'Waiting for host data'
            : `${fmtBytes(storageStats.free)} free of ${fmtBytes(storageStats.total)}`
        }
      />
    </HStack>
  );
});

export default function StatsCardsConnected() {
  const summary = useStoreSelector(selectStatsSummary, shallowEqual);
  const storage = useStoreSelector(selectHostStorage);
  return <StatsCards summary={summary} storage={storage} />;
}
