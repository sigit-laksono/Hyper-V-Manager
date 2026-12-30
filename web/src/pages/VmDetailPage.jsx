import { useState } from 'react';
import { BreadcrumbItem, Breadcrumbs } from '@astryxdesign/core/Breadcrumbs';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { Heading } from '@astryxdesign/core/Heading';
import { IconButton } from '@astryxdesign/core/IconButton';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Spinner } from '@astryxdesign/core/Spinner';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { pixel, proportional, Table } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import {
  Camera,
  Ellipsis,
  Maximize2,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings,
  Trash2,
  TriangleAlert,
  Unlink,
} from 'lucide-react';import {
  ACTION_UI,
  bootDeviceLabel,
  DRAWER_ACTIONS,
  secureBootTemplateLabel,
  stateMeta,
} from '../constants.js';
import { clampPct, fmtBytes, fmtDateTime, fmtUptime } from '../format.js';
import { chartSummary } from '../metricChart.js';
import { store } from '../store.js';
import MetricChart from '../components/MetricChart.jsx';
import { vmMemoryInfo } from '../memory.js';
import { shallowEqual, useStoreSelector, useStoreState } from '../components/useStoreState.js';

const selectDetailVm = (state) => state.drawerVm;

const selectDetailMetrics = (state) => {
  const base = String(state.drawerVm || '').toLowerCase();
  const hostId = state.selectedHostId || state.state?.hostId || '';
  const key = base ? `${hostId}:${base}` : '';
  const entry = key
    ? state.metrics?.vms?.[key] || state.metrics?.vms?.[base] || null
    : null;
  return {
    points: entry?.points || [],
    isLoading: Boolean(entry?.loading) && !entry?.points?.length,
    error: entry?.error || null,
  };
};

function SectionTitle({ children }) {
  return (
    <Text as="h2" weight="medium" className="detail-title">
      {children}
    </Text>
  );
}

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

function InfoSection({ live }) {
  const mem = vmMemoryInfo(live);
  const isGen2 = Number(live.generation) === 2;
  const autoStart = live.automaticStartAction || '-';
  const autoStop = live.automaticStopAction || '-';

  return (
    <Card padding={5} className="detail-card">
      <VStack gap={4}>
        <SectionTitle>Details</SectionTitle>
        <MetadataList columns={3} className="vm-detail-meta">
          <MetadataListItem label="Uptime">{fmtUptime(live.uptimeMs)}</MetadataListItem>
          <MetadataListItem label="Assigned memory">
            {mem.assigned > 0 ? fmtBytes(mem.assigned) : '-'}
          </MetadataListItem>
          <MetadataListItem label="Startup memory">{fmtBytes(mem.startup)}</MetadataListItem>
          <MetadataListItem label="Dynamic Memory">
            {mem.dynamic ? `${fmtBytes(mem.minimum)} – ${fmtBytes(mem.maximum)}` : 'Off'}
          </MetadataListItem>
          {isGen2 ? (
            <MetadataListItem label="Secure Boot">
              {live.secureBoot ? secureBootTemplateLabel(live.secureBootTemplate) : 'Off'}
            </MetadataListItem>
          ) : null}
          {isGen2 ? (
            <MetadataListItem label="First boot device">
              {Array.isArray(live.bootOrder) && live.bootOrder.length
                ? bootDeviceLabel(live.bootOrder[0])
                : '-'}
            </MetadataListItem>
          ) : null}
          <MetadataListItem label="Automatic start / stop">
            {`${autoStart} / ${autoStop}`}
          </MetadataListItem>
          <MetadataListItem label="Version">{live.version || '-'}</MetadataListItem>
          <MetadataListItem label="VM ID">
            <Text as="span" type="code" className="vm-detail-id">
              {live.id || '-'}
            </Text>
          </MetadataListItem>
          {live.notes ? <MetadataListItem label="Notes">{live.notes}</MetadataListItem> : null}
        </MetadataList>
      </VStack>
    </Card>
  );
}

function sortedCheckpoints(data) {
  return (Array.isArray(data.checkpoints) ? [...data.checkpoints] : []).sort(
    (a, b) => new Date(b.creationTime).getTime() - new Date(a.creationTime).getTime(),
  );
}

function CheckpointSection({ data, name, isAdmin, busy }) {
  const cps = sortedCheckpoints(data);

  return (
    <Card padding={5} className="detail-card">
      <VStack gap={4}>
        <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
          <Text type="supporting">
            {`Automatic checkpoints ${data.automaticCheckpointsEnabled ? 'on' : 'off'} · ${
              data.checkpointType || '-'
            }`}
          </Text>
          {isAdmin ? (
            <Button
              label="Create checkpoint"
              variant="secondary"
              size="sm"
              icon={<Plus size={16} />}
              isDisabled={busy}
              onClick={() => store.openCheckpointModal(name)}
            />
          ) : null}
        </HStack>
        {!cps.length ? (
          <Text type="supporting" className="empty-hint">
            No checkpoints yet.
          </Text>
        ) : (
          <VStack gap={0} className="list-rows">
            {cps.map((cp) => {
              const cpLabel = cp.name || 'Checkpoint';
              return (
                <HStack key={cp.id} className="cp-item" gap={3} vAlign="center">
                  <VStack gap={0.5} className="cp-main">
                    <Text weight="medium" maxLines={1}>
                      {cpLabel}
                    </Text>
                    <Text as="span" type="supporting" className="mono">
                      {fmtDateTime(cp.creationTime)}
                    </Text>
                  </VStack>
                  {isAdmin ? (
                    <HStack gap={1} vAlign="center" className="cp-actions">
                      <IconButton
                        label={`Apply checkpoint ${cpLabel}`}
                        tooltip="Apply"
                        variant="ghost"
                        size="sm"
                        icon={<RotateCcw size={16} />}
                        isDisabled={busy}
                        onClick={() => store.askApplyCheckpoint(name, cp.id, cpLabel)}
                      />
                      <IconButton
                        label={`Delete checkpoint ${cpLabel}`}
                        tooltip="Delete"
                        variant="ghost"
                        size="sm"
                        icon={<Trash2 size={16} />}
                        isDisabled={busy}
                        onClick={() => store.askDeleteCheckpoint(name, cp.id, cpLabel)}
                      />
                    </HStack>
                  ) : null}
                </HStack>
              );
            })}
          </VStack>
        )}
      </VStack>
    </Card>
  );
}

function TrendSection({ points, isLoading, error }) {
  const hasPoints = points.length >= 2;
  const cpuLast = chartSummary(points, 'cpuUsage').last;
  const cpuText = cpuLast == null ? '—' : `${Math.round(cpuLast)}%`;
  return (
    <Card padding={5} className="detail-card">
      <VStack gap={3}>
        <HStack hAlign="between" vAlign="center" gap={3} wrap="wrap">
          <SectionTitle>CPU · last 15 min</SectionTitle>
          <TrendLegendItem tone="accent" label="Now" value={cpuText} />
        </HStack>
        {error && !hasPoints ? (
          <Text type="supporting" className="text-error">
            {error}
          </Text>
        ) : null}
        <MetricChart
          points={points}
          valueKey="cpuUsage"
          maxValue={100}
          label="VM CPU usage, last 15 min"
          isLoading={isLoading}
        />
        {!hasPoints && !isLoading && !error ? (
          <Text type="supporting" className="empty-hint">
            The chart fills in after a few samples are collected.
          </Text>
        ) : null}
      </VStack>
    </Card>
  );
}
function splitPath(path) {
  const value = String(path || '');
  const idx = Math.max(value.lastIndexOf('\\'), value.lastIndexOf('/'));
  if (idx < 0) return { file: value, dir: '' };
  return { file: value.slice(idx + 1), dir: value.slice(0, idx) };
}

function DiskSection({ data, name, isAdmin, busy, vstate }) {
  const disks = Array.isArray(data.disks) ? data.disks : [];
  const dvds = (Array.isArray(data.dvdDrives) ? data.dvdDrives : []).filter(
    (d) => d && d.path,
  );
  const canResize = vstate === 'Off' && !busy;

  const rows = [
    ...disks.map((d, i) => ({
      id: `disk-${d.path}-${i}`,
      controller: `${d.controllerType || 'Controller'} ${d.controllerNumber ?? '?'}:${
        d.controllerLocation ?? '?'
      }`,
      ...splitPath(d.path || '(no path)'),
      size: d.size != null ? fmtBytes(d.size) : '-',
      fileSize: d.exists && d.fileSize != null ? fmtBytes(d.fileSize) : null,
      type: d.vhdType || '-',
      parent: d.parentPath ? splitPath(d.parentPath).file : '',
      missing: !d.exists,
      disk: d,
    })),
    ...dvds.map((d, i) => ({
      id: `dvd-${d.path}-${i}`,
      controller: `DVD ${d.controllerNumber ?? '?'}:${d.controllerLocation ?? '?'}`,
      ...splitPath(d.path),
      size: '-',
      fileSize: null,
      type: 'ISO',
      parent: '',
      missing: false,
      disk: null,
    })),
  ];

  const columns = [
    {
      key: 'file',
      header: 'Disk',
      width: proportional(3, { minWidth: 200 }),
      renderCell: (row) => (
        <VStack gap={0.5} className="disk-cell">
          <Text as="span" weight="medium" maxLines={1} className="disk-file">
            {row.file}
          </Text>
          {row.missing ? (
            <Text as="span" type="supporting" className="text-error">
              File not found
            </Text>
          ) : row.dir ? (
            <Text as="span" type="supporting" maxLines={1} className="disk-dir">
              {row.dir}
            </Text>
          ) : null}
          {row.parent ? (
            <Text as="span" type="supporting" maxLines={1} className="disk-dir">
              {`Linked to image: ${row.parent}`}
            </Text>
          ) : null}
        </VStack>
      ),
    },
    {
      key: 'controller',
      header: 'Controller',
      width: pixel(110),
      renderCell: (row) => (
        <Text as="span" type="supporting" className="mono">
          {row.controller}
        </Text>
      ),
    },
    {
      key: 'type',
      header: 'Type',
      width: pixel(120),
      renderCell: (row) => (
        <Text as="span" type="supporting">
          {row.type}
        </Text>
      ),
    },
    {
      key: 'size',
      header: 'Size',
      width: pixel(140),
      renderCell: (row) => (
        <VStack gap={0.5}>
          <Text as="span" className="mono">
            {row.size}
          </Text>
          {row.fileSize ? (
            <Text as="span" type="supporting" className="mono">
              {`${row.fileSize} used`}
            </Text>
          ) : null}
        </VStack>
      ),
    },
  ];

  if (isAdmin) {
    columns.push({
      key: 'actions',
      header: '',
      width: pixel(96),
      renderCell: (row) =>
        row.disk && row.disk.size != null ? (
          <HStack gap={1}>
            {row.disk.vhdType === 'Differencing' ? (
              <IconButton
                label={`Make ${row.file} standalone`}
                variant="ghost"
                size="sm"
                icon={<Unlink size={16} />}
                isDisabled={!canResize}
                tooltip={
                  vstate !== 'Off'
                    ? 'Turn off the VM to make the disk standalone'
                    : busy
                      ? 'A VM operation is in progress'
                      : 'Make standalone (remove dependency on the parent image)'
                }
                onClick={() => store.openMakeStandaloneModal(name, row.disk)}
              />
            ) : null}
            <IconButton
              label={`Resize ${row.file}`}
              variant="ghost"
              size="sm"
              icon={<Maximize2 size={16} />}
              isDisabled={!canResize}
              tooltip={
                vstate !== 'Off'
                  ? 'Turn off the VM to resize the disk'
                  : busy
                    ? 'A VM operation is in progress'
                    : 'Resize disk'
              }
              onClick={() => store.openResizeDiskModal(name, row.disk)}
            />
          </HStack>
        ) : null,
    });
  }

  return (
    <Card padding={0} className="detail-card detail-table-card">
      <Table
        data={rows}
        columns={columns}
        idKey="id"
        density="compact"
        emptyState={
          <Text type="supporting" className="empty-hint">
            No disks attached.
          </Text>
        }
      />
    </Card>
  );
}

function NetworkSection({ data }) {
  const adapters = Array.isArray(data.adapters) ? data.adapters : [];

  const rows = adapters.map((a, i) => ({
    id: `${a.name || 'adapter'}-${i}`,
    name: a.name || 'Adapter',
    isConnected: Boolean(a.isConnected),
    switchName: a.switchName || '-',
    macAddress: a.macAddress || '-',
    ips: Array.isArray(a.ipAddresses) ? a.ipAddresses : [],
  }));

  const columns = [
    {
      key: 'name',
      header: 'Adapter',
      width: proportional(2, { minWidth: 160 }),
      renderCell: (row) => (
        <HStack gap={2} vAlign="center">
          <StatusDot
            variant={row.isConnected ? 'success' : 'neutral'}
            label={row.isConnected ? 'Connected' : 'Not connected'}
          />
          <Text as="span" weight="medium" maxLines={1}>
            {row.name}
          </Text>
        </HStack>
      ),
    },
    {
      key: 'switchName',
      header: 'Virtual switch',
      width: proportional(2, { minWidth: 140 }),
      renderCell: (row) => <Text as="span">{row.switchName}</Text>,
    },
    {
      key: 'ips',
      header: 'IP address',
      width: proportional(2, { minWidth: 140 }),
      renderCell: (row) => (
        <Text as="span" type="supporting" className="mono">
          {row.ips.length ? row.ips.join(', ') : '-'}
        </Text>
      ),
    },
    {
      key: 'macAddress',
      header: 'MAC',
      width: pixel(150),
      renderCell: (row) => (
        <Text as="span" type="supporting" className="mono">
          {row.macAddress}
        </Text>
      ),
    },
  ];

  return (
    <Card padding={0} className="detail-card detail-table-card">
      <Table
        data={rows}
        columns={columns}
        idKey="id"
        density="compact"
        emptyState={
          <Text type="supporting" className="empty-hint">
            No network adapters.
          </Text>
        }
      />
    </Card>
  );
}
function DrawerSkeleton() {
  return (
    <VStack gap={4} className="vm-detail-stack">
      <Card padding={5} className="detail-card">
        <VStack gap={3}>
          <Skeleton width="35%" height={14} />
          <Skeleton width="100%" height={160} radius={2} />
        </VStack>
      </Card>
      <Card padding={5} className="detail-card">
        <VStack gap={3}>
          <Skeleton width="28%" height={14} />
          <VStack gap={2}>
            <Skeleton width="100%" height={44} radius={2} />
            <Skeleton width="100%" height={44} radius={2} />
            <Skeleton width="100%" height={44} radius={2} />
          </VStack>
        </VStack>
      </Card>
    </VStack>
  );
}

// Aksi utama tampil sebagai tombol di header; sisanya masuk menu "Lainnya".
const PRIMARY_ACTIONS = {
  Off: ['start'],
  Running: ['shutdown', 'restart'],
  Paused: ['resume'],
  Saved: ['start'],
};

const DESTRUCTIVE_ACTIONS = new Set(['turnoff', 'reset']);

function DetailActions({ vstate, displayName, busy }) {
  const acts = DRAWER_ACTIONS[vstate] || [];
  const primary = (PRIMARY_ACTIONS[vstate] || []).filter((act) => acts.includes(act));
  const secondary = acts.filter((act) => !primary.includes(act));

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
          onClick: () => store.askAction(act, displayName),
        };
      })
      .filter(Boolean),
    ...(secondary.length ? [{ type: 'divider' }] : []),
    {
      id: 'checkpoint',
      label: 'Create checkpoint',
      icon: <Camera size={16} />,
      onClick: () => store.openCheckpointModal(displayName),
    },
    ...(vstate === 'Off'
      ? [
          { type: 'divider' },
          {
            id: 'delete',
            label: 'Delete VM',
            icon: <Trash2 size={16} />,
            variant: 'destructive',
            onClick: () => store.askDeleteVm(displayName),
          },
        ]
      : []),
  ];

  return (
    <HStack gap={2} wrap="wrap" vAlign="center" className="vm-detail-actions">
      {primary.map((act) => {
        const a = ACTION_UI[act];
        if (!a) return null;
        const ActIcon = a.icon;
        return (
          <Button
            key={act}
            label={a.label}
            variant={act === 'start' || act === 'resume' ? 'primary' : 'secondary'}
            size="sm"
            icon={<ActIcon size={16} />}
            isDisabled={busy}
            onClick={() => store.askAction(act, displayName)}
          />
        );
      })}
      <Button
        label="Configuration"
        variant="secondary"
        size="sm"
        icon={<Settings size={16} />}
        isDisabled={busy}
        onClick={() => store.openConfigModal(displayName)}
      />
      <DropdownMenu
        button={{
          label: 'More actions',
          isIconOnly: true,
          icon: <Ellipsis size={16} />,
          variant: 'ghost',
          size: 'sm',
          tooltip: 'More actions',
          isDisabled: busy,
        }}
        placement="below"
        alignment="end"
        items={menuItems}
      />
    </HStack>
  );
}

function VmDetailContent({ state }) {
  const name = state.drawerVm;
  // Hook harus dipanggil tanpa kondisi; selector aman saat drawerVm kosong.
  const trend = useStoreSelector(selectDetailMetrics, shallowEqual);
  const [tab, setTab] = useState('overview');
  if (!name) return null;

  const vm = store.findVm(name);
  const matched = state.details.vmName === name;
  const data = matched ? state.details.data : null;
  const loading = matched ? state.details.loading : false;
  const error = matched ? state.details.error : null;
  const live = data ? { ...data, ...(vm || {}) } : vm || null;
  const displayName = live?.name || name;
  const vstate = live?.state || '';
  const meta = live ? stateMeta(vstate) : { label: 'Loading…', dot: 'neutral' };
  const lock = store.getLock(name);
  const pendingLocal = state.pending.has(name.toLowerCase());
  const busy = Boolean(lock) || pendingLocal;
  const isAdmin = state.me?.role === 'admin';

  function close() {
    store.closeDrawer();
  }

  let actions = null;
  if (isAdmin) {
    if (live) actions = <DetailActions vstate={vstate} displayName={displayName} busy={busy} />;
  } else {
    actions = (
      <Text as="span" type="supporting">
        View only
      </Text>
    );
  }

  let busyNote = null;
  if (busy) {
    busyNote = (
      <HStack className="vm-busy" gap={2} vAlign="center">
        <Spinner size="sm" />
        <Text as="span" type="supporting">
          {lock ? (
            lock.username === state.me?.username ? (
              `Running ${lock.actionLabel}…`
            ) : (
              <>
                {lock.actionLabel} by{' '}
                <Text as="span" weight="medium">
                  {lock.username}
                </Text>{' '}
                in progress…
              </>
            )
          ) : (
            'Sending request…'
          )}
        </Text>
      </HStack>
    );
  }

  const subtitle = (
    <HStack gap={2} vAlign="center" wrap="wrap">
      <StatusDot variant={meta.dot} label={meta.label} />
      <Text as="span" type="supporting" weight="medium">
        {meta.label}
      </Text>
      {live ? (
        <Text as="span" type="supporting">
          {`· ${live.processorCount} vCPU · ${fmtBytes(live.memoryStartup)} · Gen ${
            live.generation
          }${vstate === 'Running' ? ` · CPU ${clampPct(live.cpuUsage)}%` : ''}`}
        </Text>
      ) : null}
    </HStack>
  );

  let body;
  if (data) {
    let panel;
    if (tab === 'storage') {
      panel = (
        <DiskSection
          data={data}
          name={displayName}
          isAdmin={isAdmin}
          busy={busy}
          vstate={vstate}
        />
      );
    } else if (tab === 'network') {
      panel = <NetworkSection data={data} />;
    } else if (tab === 'checkpoint') {
      panel = <CheckpointSection data={data} name={displayName} isAdmin={isAdmin} busy={busy} />;
    } else {
      panel = (
        <VStack gap={4} className="vm-detail-stack">
          <TrendSection points={trend.points} isLoading={trend.isLoading} error={trend.error} />
          <InfoSection live={live} />
        </VStack>
      );
    }
    body = (
      <VStack gap={4} className="vm-detail-stack">
        <TabList value={tab} onChange={setTab} size="sm" hasDivider>
          <Tab value="overview" label="Overview" />
          <Tab value="storage" label="Storage" />
          <Tab value="network" label="Network" />
          <Tab value="checkpoint" label="Checkpoints" />
        </TabList>
        {panel}
      </VStack>
    );
  } else if (loading || !matched || !error) {
    body = <DrawerSkeleton />;
  } else {
    body = (
      <Card padding={6} className="detail-card">
        <VStack className="vm-detail-error" gap={3} hAlign="center" vAlign="center">
          <TriangleAlert size={24} />
          <Text className="text-error">{error}</Text>
          <Button
            label="Retry"
            variant="ghost"
            size="sm"
            icon={<RefreshCw size={16} />}
            onClick={() => store.retryDetails()}
          />
        </VStack>
      </Card>
    );
  }

  return (
    <VStack gap={5} className="vm-detail-page" aria-label={`VM details ${displayName}`}>
      <VStack gap={3} className="vm-detail-header">
        <Breadcrumbs variant="supporting">
          <BreadcrumbItem
            href="#vms"
            onClick={(e) => {
              e.preventDefault();
              close();
            }}
          >
            Virtual machines
          </BreadcrumbItem>
          <BreadcrumbItem isCurrent>{displayName}</BreadcrumbItem>
        </Breadcrumbs>
        <HStack hAlign="between" vAlign="center" gap={4} wrap="wrap">
          <VStack gap={1.5}>
            <Heading level={1}>{displayName}</Heading>
            {subtitle}
          </VStack>
          {actions}
        </HStack>
        {busyNote}
      </VStack>
      {body}
    </VStack>
  );
}

export default function VmDetailPage() {
  const drawerVm = useStoreSelector(selectDetailVm);
  if (!drawerVm) return null;
  return <VmDetailOpen key={drawerVm} />;
}

function VmDetailOpen() {
  const state = useStoreState();
  return <VmDetailContent state={state} />;
}