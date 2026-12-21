import { memo } from 'react';
import { Card } from '@astryxdesign/core/Card';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { Text } from '@astryxdesign/core/Text';
import { bucketOf } from '../constants.js';
import { clampPct, fmtBytes } from '../format.js';
import { shallowEqual, useStoreSelector } from './useStoreState.js';

function Stat({ label, value, sub, children }) {
  return (
    <VStack gap={1} className="stat">
      <Text type="supporting">{label}</Text>
      <Text className="stat-value">{value}</Text>
      {children}
      <Text type="supporting" className="stat-sub">
        {sub}
      </Text>
    </VStack>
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

export const StatsCards = memo(function StatsCards({ summary }) {
  const {
    cpuPct,
    logicalProcessors,
    memTotal,
    memFree,
    total,
    running,
    paused,
    saved,
    off,
  } = summary;
  const memUsed = memTotal > 0 ? Math.max(0, memTotal - memFree) : 0;
  const memPct = memTotal > 0 ? clampPct((memUsed / memTotal) * 100) : 0;

  const memSub =
    memTotal > 0
      ? `dari ${fmtBytes(memTotal)} · tersedia ${fmtBytes(memFree)}`
      : 'Menunggu data host…';
  const cpuSub = logicalProcessors
    ? `${logicalProcessors} prosesor logis · ${clampPct(100 - (cpuPct ?? 0))}% idle`
    : 'Menunggu data host…';

  return (
    <Card padding={4} className="stats">
      <HStack gap={4} wrap="wrap" vAlign="start" role="group" aria-label="Ringkasan host">
        <Stat label="Total VM" value={total} sub={`${running} berjalan · ${off} mati`} />
        <Stat
          label="VM Berjalan"
          value={running}
          sub={`${paused} dijeda · ${saved} tersimpan`}
        />
        <Stat label="Beban CPU Host" value={cpuPct == null ? '-' : `${cpuPct}%`} sub={cpuSub}>
          <ProgressBar
            label="Beban CPU host"
            isLabelHidden
            hasValueLabel={false}
            value={cpuPct ?? 0}
            variant="accent"
          />
        </Stat>
        <Stat label="Memori Host Terpakai" value={memTotal > 0 ? fmtBytes(memUsed) : '-'} sub={memSub}>
          <ProgressBar
            label="Memori host terpakai"
            isLabelHidden
            hasValueLabel={false}
            value={memPct}
            variant="accent"
          />
        </Stat>
      </HStack>
    </Card>
  );
});

export default function StatsCardsConnected() {
  const summary = useStoreSelector(selectStatsSummary, shallowEqual);
  return <StatsCards summary={summary} />;
}
