import { memo } from 'react';
import { Card } from '@astryxdesign/core/Card';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { Text } from '@astryxdesign/core/Text';
import { bucketOf } from '../constants.js';
import { clampPct, fmtBytes } from '../format.js';
import { hostMemoryUsedPct, storageUsedPct, storageVolumeTitle } from '../hostMetrics.js';
import { chartSummary } from '../metricChart.js';
import MetricChart from './MetricChart.jsx';
import { shallowEqual, useStoreSelector } from './useStoreState.js';

// Merah hanya untuk pemakaian kritis (lihat DESIGN.md, volume >= 90%).
const usageVariant = (pct) => (pct >= 90 ? 'error' : 'accent');

function Stat({ label, value, unit, sub, pct }) {
  return (
    <Card padding={5} className="stat-card">
      <VStack gap={3} className="stat">
        <Text type="supporting" className="stat-label">
          {label}
        </Text>
        <HStack gap={1} vAlign="baseline">
          <Text as="span" className="stat-value">
            {value}
          </Text>
          {unit ? (
            <Text as="span" type="supporting" className="mono stat-unit">
              {unit}
            </Text>
          ) : null}
        </HStack>
        {pct != null ? (
          <ProgressBar
            label={label}
            isLabelHidden
            hasValueLabel={false}
            value={pct}
            variant={usageVariant(pct)}
          />
        ) : null}
        <Text type="supporting" className="stat-sub">
          {sub}
        </Text>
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
    logicalProcessors: Number(host?.logicalProcessors) || 0,
    memTotal: Number(host?.memoryTotal) || 0,
    memFree: Number(host?.memoryFree) || 0,
    total: vms.length,
    running: counts.running,
    paused: counts.paused,
    saved: counts.saved,
    off: counts.off,
  };
}

const EMPTY_POINTS = [];

const selectHostMetrics = (state) => {
  const host = state.metrics?.host;
  return {
    points: host?.points || EMPTY_POINTS,
    isLoading: Boolean(host?.loading) && !host?.points?.length,
  };
};

const selectHostStorage = (state) => state.state.host?.storage || null;

function TrendLegendItem({ tone, label, value }) {
  return (
    <HStack gap={2} vAlign="center">
      <HStack className={`legend-swatch legend-swatch--${tone}`} aria-hidden="true" />
      <Text as="span" type="supporting">
        {label}
      </Text>
      <Text as="span" weight="medium" className="mono legend-value">
        {value}
      </Text>
    </HStack>
  );
}

function HostTrend() {
  const { points, isLoading } = useStoreSelector(selectHostMetrics, shallowEqual);
  const memPoints = points.map((point) => ({
    ts: point.ts,
    value: hostMemoryUsedPct(point),
  }));
  const cpuLast = chartSummary(points, 'cpuLoad').last;
  const memLast = chartSummary(memPoints, 'value').last;
  const formatPct = (value) => (value == null ? '-' : `${Math.round(value)}%`);

  return (
    <Card padding={5} className="trend-panel">
      <VStack gap={4}>
        <HStack hAlign="between" vAlign="center" gap={3} wrap="wrap">
          <HStack gap={2} vAlign="baseline">
            <Text as="h2" weight="medium" className="section-title">
              Host trend
            </Text>
            <Text as="span" type="supporting">
              last 15 min
            </Text>
          </HStack>
          <HStack gap={4} vAlign="center" wrap="wrap">
            <TrendLegendItem tone="accent" label="CPU" value={formatPct(cpuLast)} />
            <TrendLegendItem tone="neutral" label="Memory" value={formatPct(memLast)} />
          </HStack>
        </HStack>
        <MetricChart
          points={points}
          series={[
            { key: 'cpu', valueKey: 'cpuLoad', tone: 'accent', points },
            { key: 'memory', valueKey: 'value', tone: 'neutral', points: memPoints },
          ]}
          maxValue={100}
          label="Host CPU and memory load, last 15 min"
          isLoading={isLoading}
        />
      </VStack>
    </Card>
  );
}

function StorageSummary({ volumes }) {
  const list = Array.isArray(volumes) ? volumes.filter((v) => Number(v.total) > 0) : [];
  if (!list.length) return null;
  return (
    <Card padding={5} className="storage-section">
      <VStack gap={3}>
        <Text as="h2" weight="medium" className="section-title">
          Storage
        </Text>
        <VStack gap={0} className="storage-list" role="list">
          {list.map((volume) => {
            const total = Number(volume.total) || 0;
            const free = Math.min(total, Math.max(0, Number(volume.free) || 0));
            const usedPct = storageUsedPct(volume);
            const title = storageVolumeTitle(volume);
            return (
              <HStack
                key={volume.name || title}
                gap={4}
                vAlign="center"
                className="storage-row"
                role="listitem"
              >
                <Text as="span" weight="medium" className="storage-name" maxLines={1}>
                  {title}
                </Text>
                <ProgressBar
                  label={`Volume usage ${title}`}
                  isLabelHidden
                  hasValueLabel={false}
                  value={usedPct}
                  variant={usageVariant(usedPct)}
                />
                <Text as="span" type="supporting" className="storage-detail">
                  {`${fmtBytes(free)} free`}
                </Text>
                <Text
                  as="span"
                  weight="medium"
                  className={`mono storage-pct${usedPct >= 90 ? ' text-error' : ''}`}
                >
                  {`${usedPct}%`}
                </Text>
              </HStack>
            );
          })}
        </VStack>
      </VStack>
    </Card>
  );
}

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
  const { cpuPct, logicalProcessors, memTotal, memFree, total, running } = summary;
  const memUsed = memTotal > 0 ? Math.max(0, memTotal - memFree) : 0;
  const memPct = memTotal > 0 ? clampPct((memUsed / memTotal) * 100) : null;

  return (
    <VStack gap={5} className="stats">
      <HStack className="stat-grid" gap={4} role="group" aria-label="Host summary">
        <Stat
          label="Running VMs"
          value={running}
          unit={`/ ${total}`}
          sub={vmSub(summary)}
        />
        <Stat
          label="Host CPU"
          value={cpuPct == null ? '-' : `${cpuPct}%`}
          pct={cpuPct}
          sub={logicalProcessors ? `${logicalProcessors} logical processors` : 'Waiting for host data'}
        />
        <Stat
          label="Host memory"
          value={memTotal > 0 ? fmtBytes(memUsed) : '-'}
          pct={memPct}
          sub={memTotal > 0 ? `of ${fmtBytes(memTotal)}` : 'Waiting for host data'}
        />
      </HStack>
      <HostTrend />
      <StorageSummary volumes={storage} />
    </VStack>
  );
});

export default function StatsCardsConnected() {
  const summary = useStoreSelector(selectStatsSummary, shallowEqual);
  const storage = useStoreSelector(selectHostStorage);
  return <StatsCards summary={summary} storage={storage} />;
}
