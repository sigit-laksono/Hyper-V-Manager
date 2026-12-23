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

function Stat({ label, value, sub }) {
  return (
    <Card padding={4} className="stat-card">
      <VStack gap={2} className="stat">
        <Text type="supporting" className="stat-label">
          {label}
        </Text>
        <Text as="span" className="stat-value">
          {value}
        </Text>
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
const selectUpdatedAt = (state) => state.state.updatedAt || null;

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
  const formatPct = (value) => (value == null ? '—' : `${Math.round(value)}%`);

  return (
    <Card padding={5} className="trend-panel">
      <VStack gap={4}>
        <HStack hAlign="between" vAlign="start" gap={3} wrap="wrap">
          <VStack gap={1}>
            <Text as="h2" weight="medium" className="section-title">
              Tren host
            </Text>
            <Text type="supporting">Beban CPU dan memori, 15 menit terakhir</Text>
          </VStack>
          <HStack gap={4} vAlign="center" wrap="wrap" className="trend-legend">
            <TrendLegendItem tone="accent" label="CPU" value={formatPct(cpuLast)} />
            <TrendLegendItem tone="neutral" label="Memori" value={formatPct(memLast)} />
          </HStack>
        </HStack>
        <MetricChart
          points={points}
          series={[
            { key: 'cpu', valueKey: 'cpuLoad', tone: 'accent', points },
            { key: 'memory', valueKey: 'value', tone: 'neutral', points: memPoints },
          ]}
          maxValue={100}
          label="Tren beban CPU dan memori host 15 menit terakhir"
          isLoading={isLoading}
        />
      </VStack>
    </Card>
  );
}

function StorageSummary({ volumes, updatedAt }) {
  const list = Array.isArray(volumes) ? volumes.filter((v) => Number(v.total) > 0) : [];
  if (!list.length) return null;
  return (
    <Card padding={5} className="storage-section">
      <VStack gap={4}>
        <VStack gap={1}>
          <Text as="h2" weight="medium" className="section-title">
            Penyimpanan host
          </Text>
          <Text type="supporting">
            {updatedAt
              ? `Pemakaian volume disk · diperbarui ${new Date(updatedAt).toLocaleTimeString('id-ID', { hour12: false })}`
              : 'Pemakaian volume disk'}
          </Text>
        </VStack>
        <VStack gap={0} className="storage-list">
          {list.map((volume) => {
            const total = Number(volume.total) || 0;
            const free = Math.min(total, Math.max(0, Number(volume.free) || 0));
            const usedRaw = Number(volume.used);
            const used = Number.isFinite(usedRaw)
              ? Math.min(total, Math.max(0, usedRaw))
              : total - free;
            const usedPct = storageUsedPct(volume);
            const title = storageVolumeTitle(volume);
            return (
              <VStack key={volume.name || title} gap={2} className="storage-row">
                <HStack hAlign="between" vAlign="baseline" gap={3} wrap="wrap">
                  <Text as="span" weight="medium" className="storage-name">
                    {title}
                  </Text>
                  <HStack gap={3} vAlign="baseline">
                    <Text as="span" type="supporting" className="storage-detail">
                      {`${fmtBytes(used)} dari ${fmtBytes(total)} · tersisa ${fmtBytes(free)}`}
                    </Text>
                    <Text as="span" weight="medium" className="mono storage-pct">
                      {`${usedPct}%`}
                    </Text>
                  </HStack>
                </HStack>
                <ProgressBar
                  label={`Pemakaian volume ${title}`}
                  isLabelHidden
                  hasValueLabel={false}
                  value={usedPct}
                  variant={usedPct >= 90 ? 'error' : 'accent'}
                />
              </VStack>
            );
          })}
        </VStack>
      </VStack>
    </Card>
  );
}

export const StatsCards = memo(function StatsCards({ summary, storage, updatedAt }) {
  const { cpuPct, logicalProcessors, memTotal, memFree, total, running, paused, saved, off } =
    summary;
  const memUsed = memTotal > 0 ? Math.max(0, memTotal - memFree) : 0;

  const memSub =
    memTotal > 0
      ? `dari ${fmtBytes(memTotal)} · tersisa ${fmtBytes(memFree)}`
      : 'Menunggu data host';
  const cpuSub = logicalProcessors
    ? `${logicalProcessors} prosesor logis · ${clampPct(100 - (cpuPct ?? 0))}% idle`
    : 'Menunggu data host';

  return (
    <VStack gap={6} className="stats">
      <HStack className="stat-grid" gap={4} role="group" aria-label="Ringkasan host">
        <Stat label="Total VM" value={total} sub={`${running} berjalan · ${off} mati`} />
        <Stat
          label="VM berjalan"
          value={running}
          sub={`${paused} dijeda · ${saved} tersimpan`}
        />
        <Stat label="Beban CPU host" value={cpuPct == null ? '—' : `${cpuPct}%`} sub={cpuSub} />
        <Stat
          label="Memori host terpakai"
          value={memTotal > 0 ? fmtBytes(memUsed) : '—'}
          sub={memSub}
        />
      </HStack>
      <VStack gap={6}>
        <HostTrend />
        <StorageSummary volumes={storage} updatedAt={updatedAt} />
      </VStack>
    </VStack>
  );
});

export default function StatsCardsConnected() {
  const summary = useStoreSelector(selectStatsSummary, shallowEqual);
  const storage = useStoreSelector(selectHostStorage);
  const updatedAt = useStoreSelector(selectUpdatedAt);
  return <StatsCards summary={summary} storage={storage} updatedAt={updatedAt} />;
}
