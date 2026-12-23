import { memo } from 'react';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { IconButton } from '@astryxdesign/core/IconButton';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { Spinner } from '@astryxdesign/core/Spinner';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { Camera, ChevronRight, Clock, Network } from 'lucide-react';
import { ACTION_UI, CARD_ACTIONS, stateMeta } from '../constants.js';
import { clampPct, fmtBytes, fmtUptime } from '../format.js';
import { vmMemoryInfo } from '../memory.js';
import { store } from '../store.js';

function BusyNote({ lock, username }) {
  let content;
  if (lock) {
    if (lock.username === username) {
      content = (
        <Text as="span" type="supporting">
          Memproses {lock.actionLabel}…
        </Text>
      );
    } else {
      content = (
        <Text as="span" type="supporting">
          {lock.actionLabel} oleh{' '}
          <Text as="span" weight="medium">
            {lock.username}
          </Text>{' '}
          sedang berjalan…
        </Text>
      );
    }
  } else {
    content = (
      <Text as="span" type="supporting">
        Mengirim permintaan…
      </Text>
    );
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

  if (!hasMeta) return null;

  return (
    <HStack className="vm-meta" gap={3} wrap="wrap" vAlign="center">
      {switchNames.length ? (
        <HStack gap={1.5} vAlign="center" className="meta-inline">
          <Network size={16} />
          <Text as="span" type="supporting">
            {switchNames.join(', ')}
          </Text>
        </HStack>
      ) : null}
      {ips.length ? (
        <Text as="span" type="supporting" className="mono vm-ip">
          {ips.slice(0, 3).join(' · ')}
        </Text>
      ) : vm.state === 'Running' ? (
        <Text as="span" type="supporting">
          Tidak ada IP
        </Text>
      ) : null}
      {Number(vm.uptimeMs) > 0 ? (
        <HStack gap={1.5} vAlign="center" className="meta-inline">
          <Clock size={16} />
          <Text as="span" type="supporting">
            {fmtUptime(vm.uptimeMs)}
          </Text>
        </HStack>
      ) : null}
    </HStack>
  );
}

export const VmCard = memo(function VmCard({
  vm,
  lock,
  busy,
  isAdmin,
  username,
  selectMode = false,
  selected = false,
}) {
  const meta = stateMeta(vm.state);
  const actions = CARD_ACTIONS[vm.state] || [];

  const cpuPct = vm.state === 'Running' ? clampPct(vm.cpuUsage) : 0;
  const cpuText =
    vm.state === 'Running'
      ? `${cpuPct}%`
      : vm.state === 'Paused' || vm.state === 'PausedCritical'
        ? 'Dijeda'
        : '—';
  const mem = vmMemoryInfo(vm);
  const memText = mem.assigned > 0 ? fmtBytes(mem.assigned) : '—';

  function openDrawer() {
    store.openDrawer(vm.name);
  }

  return (
    <Card
      className={`vm-card${busy ? ' is-busy' : ''}${selected ? ' is-selected' : ''}`}
      padding={5}
    >
      <VStack gap={4} className="vm-card-body">
        <HStack className="vm-head" hAlign="between" vAlign="start" gap={3}>
          <HStack gap={3} vAlign="center" className="vm-ident">
            {selectMode ? (
              <CheckboxInput
                label={`Pilih VM ${vm.name}`}
                isLabelHidden
                size="sm"
                value={selected}
                onChange={(checked) => store.setVmSelected(vm.name, checked)}
                isDisabled={busy}
                disabledMessage={busy ? 'VM sedang diproses dan tidak dapat dipilih.' : undefined}
              />
            ) : null}
            <VStack gap={1} className="vm-title-wrap">
              <Text as="h2" weight="medium" className="vm-name">
                {vm.name}
              </Text>
              <Text type="supporting" className="vm-sub">
                Gen {vm.generation} · {vm.processorCount} vCPU · {fmtBytes(vm.memoryStartup)}
              </Text>
            </VStack>
          </HStack>
          <HStack gap={2} vAlign="center" className="vm-state">
            <StatusDot variant={meta.dot} label={meta.label} />
            <Text as="span" type="supporting" weight="medium" className="vm-state-label">
              {meta.label}
            </Text>
          </HStack>
        </HStack>

        <VStack gap={3} className="vm-metrics">
          <VStack gap={1.5}>
            <HStack hAlign="between" gap={2} vAlign="center">
              <Text as="span" type="supporting">
                CPU
              </Text>
              <Text as="span" weight="medium" className="mono">
                {cpuText}
              </Text>
            </HStack>
            <ProgressBar
              label="Pemakaian CPU"
              isLabelHidden
              hasValueLabel={false}
              value={cpuPct}
            />
          </VStack>
          <HStack hAlign="between" gap={2} vAlign="center">
            <Text as="span" type="supporting">
              Memori terpasang
            </Text>
            <Text as="span" weight="medium" className="mono">
              {memText}
            </Text>
          </HStack>
        </VStack>

        <MetaRow vm={vm} />

        {busy ? <BusyNote lock={lock} username={username} /> : null}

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
                      icon={<ActIcon size={16} />}
                      variant="ghost"
                      size="sm"
                      isDisabled={busy}
                      onClick={() => store.askAction(act, vm.name)}
                    />
                  );
                })}
                <IconButton
                  label={`Buat checkpoint ${vm.name}`}
                  tooltip="Buat checkpoint"
                  icon={<Camera size={16} />}
                  variant="ghost"
                  size="sm"
                  isDisabled={busy}
                  onClick={() => store.openCheckpointModal(vm.name)}
                />
              </>
            ) : (
              <Text as="span" type="supporting">
                Hanya lihat
              </Text>
            )}
          </HStack>
          <IconButton
            label={`Detail ${vm.name}`}
            tooltip="Detail VM"
            icon={<ChevronRight size={16} />}
            variant="ghost"
            size="sm"
            onClick={openDrawer}
          />
        </HStack>
      </VStack>
    </Card>
  );
});
