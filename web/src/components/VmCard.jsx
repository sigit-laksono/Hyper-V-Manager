import { Card } from '@astryxdesign/core/Card';
import { Badge } from '@astryxdesign/core/Badge';
import { IconButton } from '@astryxdesign/core/IconButton';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { Spinner } from '@astryxdesign/core/Spinner';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import {
  Camera,
  ChevronRight,
  Clock,
  Network,
} from 'lucide-react';
import { ACTION_UI, CARD_ACTIONS, stateMeta } from '../constants.js';
import { clampPct, fmtBytes, fmtUptime } from '../format.js';
import { store } from '../store.js';

function BusyNote({ vmName, lock, me }) {
  let content;
  if (lock) {
    if (lock.username === me?.username) {
      content = <Text as="span" type="supporting">Memproses {lock.actionLabel}…</Text>;
    } else {
      content = (
        <Text as="span" type="supporting">
          {lock.actionLabel} oleh <Text as="span" weight="semibold">{lock.username}</Text> sedang
          berjalan…
        </Text>
      );
    }
  } else {
    content = <Text as="span" type="supporting">Mengirim permintaan…</Text>;
  }
  return (
    <HStack className="vm-busy" gap={2} vAlign="center">
      <Spinner size="sm" />
      {content}
    </HStack>
  );
}

function MetaRow({ vm }) {
  const adapters = Array.isArray(vm.adapters) ? vm.adapters : [];
  const switchNames = [...new Set(adapters.map((a) => a.switchName).filter(Boolean))];
  const ips = adapters.flatMap((a) => (Array.isArray(a.ipAddresses) ? a.ipAddresses : []));
  const hasMeta = switchNames.length || ips.length || Number(vm.uptimeMs) > 0;

  if (!hasMeta) {
    return (
      <HStack className="vm-meta" gap={2} wrap="wrap">
        <Text as="span" type="supporting">Generasi {vm.generation}</Text>
      </HStack>
    );
  }

  return (
    <HStack className="vm-meta" gap={2} wrap="wrap" vAlign="center">
      {switchNames.length ? (
        <HStack gap={1} vAlign="center" className="meta-inline">
          <Network size={13} />
          <Text as="span" type="supporting">{switchNames.join(', ')}</Text>
        </HStack>
      ) : null}
      {ips.length
        ? ips.slice(0, 3).map((ip) => <Badge key={ip} variant="info" label={ip} />)
        : vm.state === 'Running'
          ? <Text as="span" type="supporting">Tidak ada IP</Text>
          : null}
      {Number(vm.uptimeMs) > 0 ? (
        <HStack gap={1} vAlign="center" className="meta-inline">
          <Clock size={13} />
          <Text as="span" type="supporting">{fmtUptime(vm.uptimeMs)}</Text>
        </HStack>
      ) : null}
    </HStack>
  );
}

export function VmCard({ vm, state }) {
  const meta = stateMeta(vm.state);
  const StateIcon = meta.icon;
  const lock = state.state.locks?.[String(vm.name).toLowerCase()] || null;
  const pendingLocal = state.pending.has(String(vm.name).toLowerCase());
  const busy = Boolean(lock) || pendingLocal;
  const isAdmin = state.me?.role === 'admin';
  const actions = CARD_ACTIONS[vm.state] || [];

  const cpuPct = vm.state === 'Running' ? clampPct(vm.cpuUsage) : 0;
  const cpuText =
    vm.state === 'Running'
      ? `${cpuPct}%`
      : vm.state === 'Paused' || vm.state === 'PausedCritical'
        ? 'Dijeda'
        : '—';
  const memBase = Number(vm.dynamicMemoryEnabled ? vm.memoryMaximum : vm.memoryStartup) || 0;
  const memAssigned = Number(vm.memoryAssigned) || 0;
  const memPct = memBase > 0 ? clampPct((memAssigned / memBase) * 100) : 0;
  const memText =
    memAssigned > 0
      ? `${fmtBytes(memAssigned)}${memBase > 0 ? ` / ${fmtBytes(memBase)}` : ''}`
      : '—';

  function openDrawer() {
    store.openDrawer(vm.name);
  }

  return (
    <Card className={`vm-card${busy ? ' is-busy' : ''}`} padding={4}>
      <VStack gap={3}>
        <HStack hAlign="between" vAlign="start" gap={2}>
          <HStack
            gap={3}
            vAlign="center"
            className="vm-ident"
            role="button"
            tabIndex={0}
            title={`Lihat detail ${vm.name}`}
            onClick={openDrawer}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                openDrawer();
              }
            }}
          >
            <HStack
              className={`tone-tile tone-${meta.tone}`}
              hAlign="center"
              vAlign="center"
            >
              <StateIcon size={20} className={meta.spin ? 'spin' : ''} />
            </HStack>
            <VStack gap={0} className="vm-title-wrap">
              <Text as="h3" weight="semibold" className="vm-name">{vm.name}</Text>
              <Text type="supporting" className="vm-sub">
                Gen {vm.generation} · {vm.processorCount} vCPU · {fmtBytes(vm.memoryStartup)}
              </Text>
            </VStack>
          </HStack>
          <Badge variant={meta.badge} label={meta.label} />
        </HStack>

        <VStack gap={2} className="vm-metrics">
          <VStack gap={1}>
            <HStack hAlign="between" gap={2}>
              <Text as="span" type="supporting">CPU</Text>
              <Text as="span" weight="semibold">{cpuText}</Text>
            </HStack>
            <ProgressBar label="Pemakaian CPU" isLabelHidden hasValueLabel={false} value={cpuPct} />
          </VStack>
          <VStack gap={1}>
            <HStack hAlign="between" gap={2}>
              <Text as="span" type="supporting">Memori</Text>
              <Text as="span" weight="semibold">{memText}</Text>
            </HStack>
            <ProgressBar label="Pemakaian memori" isLabelHidden hasValueLabel={false} value={memPct} />
          </VStack>
        </VStack>

        <MetaRow vm={vm} />

        {busy ? <BusyNote vmName={vm.name} lock={lock} me={state.me} /> : null}

        <HStack className="vm-actions" hAlign="between" vAlign="center" gap={2}>
          <HStack gap={1} vAlign="center" wrap="wrap">
            {isAdmin ? (
              <>
                {actions.map((act) => {
                  const a = ACTION_UI[act];
                  if (!a) return null;
                  const ActIcon = a.icon;
                  return (
                    <IconButton
                      key={act}
                      label={`${a.label} ${vm.name}`}
                      tooltip={a.label}
                      icon={<ActIcon size={16} className={`icon-${a.tone}`} />}
                      variant="ghost"
                      size="sm"
                      isDisabled={busy}
                      onClick={() => store.askAction(act, vm.name)}
                    />
                  );
                })}
                <IconButton
                  label={`Buat checkpoint ${vm.name}`}
                  tooltip="Buat Checkpoint"
                  icon={<Camera size={16} className="icon-purple" />}
                  variant="ghost"
                  size="sm"
                  isDisabled={busy}
                  onClick={() => store.openCheckpointModal(vm.name)}
                />
              </>
            ) : (
              <Text as="span" type="supporting">Hanya lihat</Text>
            )}
          </HStack>
          <IconButton
            label={`Detail ${vm.name}`}
            tooltip="Detail VM"
            icon={<ChevronRight size={18} />}
            variant="ghost"
            size="sm"
            onClick={openDrawer}
          />
        </HStack>
      </VStack>
    </Card>
  );
}
