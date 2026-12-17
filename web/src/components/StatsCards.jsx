import { Card } from '@astryxdesign/core/Card';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { Text } from '@astryxdesign/core/Text';
import { Cpu, MemoryStick, Play, Server } from 'lucide-react';
import { bucketOf } from '../constants.js';
import { clampPct, fmtBytes } from '../format.js';

function StatTile({ tone, icon, children }) {
  return (
    <HStack className="stat-card" gap={3} vAlign="center">
      <HStack className={`tone-tile tone-${tone}`} hAlign="center" vAlign="center">
        {icon}
      </HStack>
      <VStack gap={0.5} className="stat-body">
        {children}
      </VStack>
    </HStack>
  );
}

export default function StatsCards({ state }) {
  const host = state.state.host || null;
  const vms = state.state.vms || [];
  const counts = { running: 0, paused: 0, saved: 0, off: 0, other: 0 };
  for (const vm of vms) counts[bucketOf(vm.state)]++;
  const total = vms.length;

  const memTotal = Number(host?.memoryTotal) || 0;
  const memFree = Number(host?.memoryFree) || 0;
  const memUsed = memTotal > 0 ? Math.max(0, memTotal - memFree) : 0;
  const memPct = memTotal > 0 ? clampPct((memUsed / memTotal) * 100) : 0;
  const cpuPct = host && host.cpuLoad != null ? clampPct(host.cpuLoad) : null;

  const memSub =
    memTotal > 0
      ? `dari ${fmtBytes(memTotal)} · tersedia ${fmtBytes(memFree)}`
      : 'Menunggu data host…';
  const cpuSub = host?.logicalProcessors
    ? `${host.logicalProcessors} prosesor logis · ${clampPct(100 - (cpuPct ?? 0))}% idle`
    : 'Menunggu data host…';

  return (
    <Grid className="stats" columns={{ minWidth: 220, max: 4 }} gap={3} aria-label="Ringkasan host">
      <Card padding={4}>
        <StatTile tone="blue" icon={<Server size={20} />}>
          <Text type="supporting">Total VM</Text>
          <Text className="stat-value">{total}</Text>
          <Text type="supporting" className="stat-sub">
            {counts.running} berjalan · {counts.off} mati
          </Text>
        </StatTile>
      </Card>

      <Card padding={4}>
        <StatTile tone="green" icon={<Play size={20} />}>
          <Text type="supporting">VM Berjalan</Text>
          <Text className="stat-value">{counts.running}</Text>
          <Text type="supporting" className="stat-sub">
            {counts.paused} dijeda · {counts.saved} tersimpan
          </Text>
        </StatTile>
      </Card>

      <Card padding={4}>
        <StatTile tone="amber" icon={<Cpu size={20} />}>
          <Text type="supporting">Beban CPU Host</Text>
          <Text className="stat-value">{cpuPct == null ? '—' : `${cpuPct}%`}</Text>
          <ProgressBar
            label="Beban CPU host"
            isLabelHidden
            hasValueLabel={false}
            value={cpuPct ?? 0}
            variant="warning"
          />
          <Text type="supporting" className="stat-sub">
            {cpuSub}
          </Text>
        </StatTile>
      </Card>

      <Card padding={4}>
        <StatTile tone="cyan" icon={<MemoryStick size={20} />}>
          <Text type="supporting">Memori Host Terpakai</Text>
          <Text className="stat-value">{memTotal > 0 ? fmtBytes(memUsed) : '—'}</Text>
          <ProgressBar
            label="Memori host terpakai"
            isLabelHidden
            hasValueLabel={false}
            value={memPct}
            variant="accent"
          />
          <Text type="supporting" className="stat-sub">
            {memSub}
          </Text>
        </StatTile>
      </Card>
    </Grid>
  );
}
