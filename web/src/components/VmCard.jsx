import { memo } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { IconButton } from '@astryxdesign/core/IconButton';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { Spinner } from '@astryxdesign/core/Spinner';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { Camera, ChevronRight, Clock, Ellipsis, Monitor, Network } from 'lucide-react';
import { ACTION_UI, CARD_ACTIONS, stateMeta } from '../constants.js';
import { clampPct, fmtBytes, fmtUptime } from '../format.js';
import { vmMemoryInfo } from '../memory.js';
import { store } from '../store.js';
import { VmVisual } from './VmVisual.jsx';

function BusyNote({ lock, username }) {
  let content;
  if (lock) {
    if (lock.username === username) {
      content = (
        <Text as="span" type="supporting">
          Running {lock.actionLabel}…
        </Text>
      );
    } else {
      content = (
        <Text as="span" type="supporting">
          {lock.actionLabel} by{' '}
          <Text as="span" weight="medium">
            {lock.username}
          </Text>{' '}
          in progress…
        </Text>
      );
    }
  } else {
    content = (
      <Text as="span" type="supporting">
        Sending request…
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
  const ips = adapters.flatMap((a) => (Array.isArray(a.ipAddresses) ? a.ipAddresses : []));
  const hasUptime = Number(vm.uptimeMs) > 0;
  const guestOs = String(vm.guestOs || '').trim();

  if (!ips.length && !hasUptime && !guestOs) return null;

  return (
    <HStack className="vm-meta" gap={3} vAlign="center" wrap="wrap">
      {guestOs ? (
        <HStack gap={1.5} vAlign="center" className="meta-inline vm-meta-os">
          <Monitor size={14} />
          <Text as="span" type="supporting" className="vm-meta-os-text" maxLines={1}>
            {guestOs}
          </Text>
        </HStack>
      ) : null}
      {ips.length ? (
        <HStack gap={1.5} vAlign="center" className="meta-inline vm-meta-ip">
          <Network size={14} />
          <Text as="span" type="supporting" className="mono" maxLines={1}>
            {ips[0]}
            {ips.length > 1 ? ` +${ips.length - 1}` : ''}
          </Text>
        </HStack>
      ) : null}
      {hasUptime ? (
        <HStack gap={1.5} vAlign="center" className="meta-inline">
          <Clock size={14} />
          <Text as="span" type="supporting">
            {fmtUptime(vm.uptimeMs)}
          </Text>
        </HStack>
      ) : null}
    </HStack>
  );
}

// Aksi utama yang tampil sebagai ikon di kartu; sisanya masuk menu "Aksi lainnya".
const PRIMARY_ACTIONS = {
  Off: ['start'],
  Running: ['shutdown', 'restart'],
  Paused: ['resume'],
  Saved: ['start'],
};

const DESTRUCTIVE_ACTIONS = new Set(['turnoff', 'reset']);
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
  const primary = (PRIMARY_ACTIONS[vm.state] || []).filter((act) => actions.includes(act));
  const secondary = actions.filter((act) => !primary.includes(act));

  const showMetrics = vm.state === 'Running';
  const cpuPct = showMetrics ? clampPct(vm.cpuUsage) : 0;
  const cpuText = `${cpuPct}%`;
  const mem = vmMemoryInfo(vm);
  let memText = '—';
  if (mem.assigned > 0) {
    memText =
      mem.startup > 0 && mem.assigned !== mem.startup
        ? `${fmtBytes(mem.assigned)} / ${fmtBytes(mem.startup)}`
        : fmtBytes(mem.assigned);
  }

  function openDrawer() {
    store.openDrawer(vm.name);
  }

  const menuItems = [
    ...secondary
      .map((act) => {
        const a = ACTION_UI[act];
        if (!a) return null;
        const ActIcon = a.icon;
        return {
          id: act,
          label: a.label,
          icon: <ActIcon size={16} />,
          variant: DESTRUCTIVE_ACTIONS.has(act) ? 'destructive' : undefined,
          onClick: () => store.askAction(act, vm.name),
        };
      })
      .filter(Boolean),
    ...(secondary.length ? [{ type: 'divider' }] : []),
    {
      id: 'checkpoint',
      label: 'Create checkpoint',
      icon: <Camera size={16} />,
      onClick: () => store.openCheckpointModal(vm.name),
    },
  ];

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
                label={`Select VM ${vm.name}`}
                isLabelHidden
                size="sm"
                value={selected}
                onChange={(checked) => store.setVmSelected(vm.name, checked)}
                isDisabled={busy}
                disabledMessage={busy ? "This VM is busy and can't be selected." : undefined}
              />
            ) : null}
            <VmVisual state={vm.state} guestOsType={vm.guestOsType} />
            <VStack gap={1} className="vm-title-wrap">
              <Text as="h2" weight="medium" className="vm-name">
                {vm.name}
              </Text>
              <Text type="supporting" className="vm-sub">
                {vm.processorCount} vCPU · {fmtBytes(vm.memoryStartup)} · Gen {vm.generation}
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

        {showMetrics ? (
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
                label="CPU usage"
                isLabelHidden
                hasValueLabel={false}
                value={cpuPct}
              />
            </VStack>
            <HStack hAlign="between" gap={2} vAlign="center">
              <Text as="span" type="supporting">
                Memory
              </Text>
              <Text as="span" weight="medium" className="mono">
                {memText}
              </Text>
            </HStack>
          </VStack>
        ) : null}

        <MetaRow vm={vm} />

        {busy ? <BusyNote lock={lock} username={username} /> : null}

        <HStack className="vm-actions" hAlign="between" vAlign="center" gap={2}>
          <HStack gap={1} vAlign="center">
            {isAdmin ? (
              <>
                {primary.map((act) => {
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
                <DropdownMenu
                  button={{
                    label: `More actions ${vm.name}`,
                    isIconOnly: true,
                    icon: <Ellipsis size={16} />,
                    variant: 'ghost',
                    size: 'sm',
                    tooltip: 'More actions',
                    isDisabled: busy,
                  }}
                  placement="below"
                  alignment="start"
                  items={menuItems}
                />
              </>
            ) : (
              <Text as="span" type="supporting">
                View only
              </Text>
            )}
          </HStack>
          <Button
            label="Details"
            variant="ghost"
            size="sm"
            endContent={<ChevronRight size={16} />}
            onClick={openDrawer}
          />
        </HStack>
      </VStack>
    </Card>
  );
});