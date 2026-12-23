import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Grid } from '@astryxdesign/core/Grid';
import { Layout, LayoutContent, HStack, VStack } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Spinner } from '@astryxdesign/core/Spinner';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import {
  Camera,
  Maximize2,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import {
  ACTION_UI,
  bootDeviceLabel,
  DRAWER_ACTIONS,
  secureBootTemplateLabel,
  stateMeta,
} from '../constants.js';
import { clampPct, fmtBytes, fmtDateTime, fmtUptime } from '../format.js';
import { store } from '../store.js';
import MetricChart from './MetricChart.jsx';
import { vmMemoryInfo } from '../memory.js';
import { shallowEqual, useStoreSelector, useStoreState } from './useStoreState.js';

const selectDrawerVm = (state) => state.drawerVm;

const selectDrawerMetrics = (state) => {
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
    <Text as="h3" weight="medium" className="detail-title">
      {children}
    </Text>
  );
}

function InfoSection({ live }) {
  const isRunning = live.state === 'Running';
  const mem = vmMemoryInfo(live);

  return (
    <VStack className="detail-section" gap={3}>
      <SectionTitle>Informasi</SectionTitle>
      <MetadataList columns={2} className="vm-detail-meta">
        <MetadataListItem label="Status">
          {live.state ? stateMeta(live.state).label : live.status || '-'}
        </MetadataListItem>
        <MetadataListItem label="Uptime">{fmtUptime(live.uptimeMs)}</MetadataListItem>
        <MetadataListItem label="CPU">
          {`${live.processorCount} vCPU${
            isRunning ? ` · pemakaian ${clampPct(live.cpuUsage)}%` : ''
          }`}
        </MetadataListItem>
        <MetadataListItem label="Versi">{live.version || '-'}</MetadataListItem>
        <MetadataListItem label="Memori startup">{fmtBytes(mem.startup)}</MetadataListItem>
        {mem.dynamic ? (
          <MetadataListItem label="Dynamic Memory">
            {`Aktif (${fmtBytes(mem.minimum)} – ${fmtBytes(mem.maximum)})`}
          </MetadataListItem>
        ) : null}
        <MetadataListItem label="Memori terpasang">
          {mem.assigned > 0 ? fmtBytes(mem.assigned) : '-'}
        </MetadataListItem>
        <MetadataListItem label="Generasi">{`Generasi ${live.generation}`}</MetadataListItem>
        <MetadataListItem label="Aksi start otomatis">
          {live.automaticStartAction || '-'}
        </MetadataListItem>
        <MetadataListItem label="Aksi stop otomatis">
          {live.automaticStopAction || '-'}
        </MetadataListItem>
        <MetadataListItem label="ID VM">
          <Text as="span" type="code" className="drawer-id">
            {live.id || '-'}
          </Text>
        </MetadataListItem>
        {Number(live.generation) === 2 ? (
          <>
            <MetadataListItem label="Secure Boot">
              {live.secureBoot
                ? `Aktif (${secureBootTemplateLabel(live.secureBootTemplate)})`
                : 'Nonaktif'}
            </MetadataListItem>
            <MetadataListItem label="Boot pertama">
              {Array.isArray(live.bootOrder) && live.bootOrder.length
                ? bootDeviceLabel(live.bootOrder[0])
                : '-'}
            </MetadataListItem>
          </>
        ) : null}
        {live.notes ? <MetadataListItem label="Catatan">{live.notes}</MetadataListItem> : null}
      </MetadataList>
    </VStack>
  );
}

function CheckpointSection({ data, name, isAdmin, busy }) {
  const cps = (Array.isArray(data.checkpoints) ? [...data.checkpoints] : []).sort(
    (a, b) => new Date(b.creationTime).getTime() - new Date(a.creationTime).getTime(),
  );

  return (
    <VStack className="detail-section" gap={3}>
      <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
        <SectionTitle>{`Checkpoint (${cps.length})`}</SectionTitle>
        {isAdmin ? (
          <Button
            label="Buat checkpoint"
            variant="ghost"
            size="sm"
            icon={<Plus size={16} />}
            isDisabled={busy}
            onClick={() => store.openCheckpointModal(name)}
          />
        ) : null}
      </HStack>
      <Text type="supporting">
        Checkpoint otomatis:{' '}
        <Text as="span" weight="medium">
          {data.automaticCheckpointsEnabled ? 'Aktif' : 'Nonaktif'}
        </Text>{' '}
        · Jenis: {data.checkpointType || '-'}
      </Text>
      {!cps.length ? (
        <Text type="supporting" className="empty-hint">
          Belum ada checkpoint untuk VM ini.
        </Text>
      ) : (
        <VStack gap={0} className="list-rows">
          {cps.map((cp) => {
            const cpLabel = cp.name || 'Checkpoint';
            return (
              <HStack key={cp.id} className="cp-item" gap={3} vAlign="center" wrap="wrap">
                <VStack gap={1} className="cp-main">
                  <Text weight="medium">{cpLabel}</Text>
                  <HStack gap={2} vAlign="center" wrap="wrap">
                    <Text as="span" type="supporting">
                      {cp.snapshotType || 'Standard'}
                    </Text>
                    <Text as="span" type="supporting" className="mono">
                      {fmtDateTime(cp.creationTime)}
                    </Text>
                  </HStack>
                </VStack>
                {isAdmin ? (
                  <HStack gap={1} vAlign="center" className="cp-actions">
                    <Button
                      label="Terapkan"
                      variant="ghost"
                      size="sm"
                      icon={<RotateCcw size={16} />}
                      isDisabled={busy}
                      onClick={() => store.askApplyCheckpoint(name, cp.id, cpLabel)}
                    />
                    <Button
                      label="Hapus"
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
  );
}

function TrendSection({ points, isLoading, error }) {
  const hasPoints = points.length >= 2;
  return (
    <VStack className="detail-section" gap={3}>
      <SectionTitle>Tren 15 menit</SectionTitle>
      {error && !hasPoints ? (
        <Text type="supporting" className="text-error">
          {error}
        </Text>
      ) : null}
      <VStack gap={2}>
        <Text as="span" type="supporting">
          CPU VM (%)
        </Text>
        <MetricChart
          points={points}
          valueKey="cpuUsage"
          maxValue={100}
          label="Tren pemakaian CPU VM 15 menit terakhir"
          isLoading={isLoading}
        />
      </VStack>
      {!hasPoints && !isLoading && !error ? (
        <Text type="supporting" className="empty-hint">
          Grafik terisi setelah beberapa sampel metrik terkumpul (interval sekitar 15 dtk).
        </Text>
      ) : null}
    </VStack>
  );
}

function DiskSection({ data, name, isAdmin, busy, vstate }) {
  const disks = Array.isArray(data.disks) ? data.disks : [];
  const dvds = (Array.isArray(data.dvdDrives) ? data.dvdDrives : []).filter(
    (d) => d && d.path,
  );
  const canResize = vstate === 'Off' && !busy;

  return (
    <VStack className="detail-section" gap={3}>
      <SectionTitle>Disk &amp; DVD</SectionTitle>
      <VStack gap={0} className="list-rows">
        {disks.length ? (
          disks.map((d, i) => {
            const ctrl = `${d.controllerType || 'Controller'} ${d.controllerNumber ?? '?'}:${
              d.controllerLocation ?? '?'
            }`;
            return (
              <VStack key={`${d.path}-${i}`} gap={1} className="disk-item">
                <Text as="span" className="disk-path">
                  {d.path || '(tanpa path)'}
                </Text>
                <HStack gap={3} wrap="wrap" vAlign="center" className="disk-meta">
                  <Text as="span" type="supporting" className="mono">
                    {ctrl}
                  </Text>
                  {d.vhdType ? (
                    <Text as="span" type="supporting">
                      {d.vhdType}
                    </Text>
                  ) : null}
                  {d.size != null ? (
                    <Text as="span" type="supporting">
                      {fmtBytes(d.size)}
                    </Text>
                  ) : null}
                  {d.exists ? (
                    d.fileSize != null ? (
                      <Text as="span" type="supporting">
                        File {fmtBytes(d.fileSize)}
                      </Text>
                    ) : null
                  ) : (
                    <Text as="span" type="supporting" className="text-error">
                      File tidak ditemukan
                    </Text>
                  )}
                  {isAdmin && d.size != null ? (
                    <Button
                      label="Resize"
                      variant="ghost"
                      size="sm"
                      icon={<Maximize2 size={14} />}
                      isDisabled={!canResize}
                      tooltip={
                        vstate !== 'Off'
                          ? 'Matikan VM (Off) untuk me-resize disk.'
                          : busy
                            ? 'Operasi VM sedang berjalan.'
                            : 'Perbesar ukuran disk virtual'
                      }
                      onClick={() => store.openResizeDiskModal(name, d)}
                    />
                  ) : null}
                </HStack>
              </VStack>
            );
          })
        ) : (
          <Text type="supporting" className="empty-hint">
            Tidak ada hard disk virtual yang terpasang.
          </Text>
        )}
        {dvds.map((d, i) => {
          const ctrl = `${d.controllerNumber ?? '?'}:${d.controllerLocation ?? '?'}`;
          return (
            <VStack key={`${d.path}-dvd-${i}`} gap={1} className="disk-item">
              <Text as="span" className="disk-path">
                {d.path}
              </Text>
              <HStack gap={3} wrap="wrap" vAlign="center" className="disk-meta">
                <Text as="span" type="supporting" className="mono">
                  {`DVD ${ctrl}`}
                </Text>
                <Text as="span" type="supporting">
                  ISO terpasang
                </Text>
              </HStack>
            </VStack>
          );
        })}
      </VStack>
      {!dvds.length && disks.length ? (
        <Text type="supporting" className="section-hint">
          Tidak ada ISO yang terpasang di drive DVD.
        </Text>
      ) : null}
    </VStack>
  );
}

function NetworkSection({ data }) {
  const adapters = Array.isArray(data.adapters) ? data.adapters : [];
  return (
    <VStack className="detail-section" gap={3}>
      <SectionTitle>{`Jaringan (${adapters.length})`}</SectionTitle>
      {adapters.length ? (
        <VStack gap={0} className="list-rows">
          {adapters.map((a, i) => {
            const ips = Array.isArray(a.ipAddresses) ? a.ipAddresses : [];
            return (
              <VStack key={`${a.name}-${i}`} className="net-item" gap={2}>
                <HStack gap={3} vAlign="center" wrap="wrap">
                  <Text weight="medium">{a.name || 'Adapter'}</Text>
                  <HStack gap={1.5} vAlign="center">
                    <StatusDot
                      variant={a.isConnected ? 'success' : 'neutral'}
                      label={a.isConnected ? 'Terhubung' : 'Tidak terhubung'}
                    />
                    <Text as="span" type="supporting">
                      {a.isConnected ? 'Terhubung' : 'Tidak terhubung'}
                    </Text>
                  </HStack>
                </HStack>
                <HStack gap={3} wrap="wrap" className="net-meta">
                  <Text as="span" type="supporting">
                    Switch:{' '}
                    <Text as="span" weight="medium">
                      {a.switchName || '-'}
                    </Text>
                  </Text>
                  <Text as="span" type="supporting">
                    MAC: <Text as="span" type="code">{a.macAddress || '-'}</Text>
                  </Text>
                  {a.status ? (
                    <Text as="span" type="supporting">
                      {a.status}
                    </Text>
                  ) : null}
                </HStack>
                <Text as="span" type="supporting" className="mono net-ip">
                  {ips.length ? ips.join(' · ') : 'Tidak ada IP'}
                </Text>
              </VStack>
            );
          })}
        </VStack>
      ) : (
        <Text type="supporting" className="empty-hint">
          Tidak ada adapter jaringan.
        </Text>
      )}
    </VStack>
  );
}

function DrawerSkeleton() {
  return (
    <>
      <VStack className="detail-section" gap={3}>
        <Skeleton width="35%" height={14} />
        <VStack gap={2}>
          <Skeleton width="100%" height={44} radius={2} />
          <Skeleton width="100%" height={44} radius={2} />
          <Skeleton width="100%" height={44} radius={2} />
          <Skeleton width="100%" height={44} radius={2} />
        </VStack>
      </VStack>
      <VStack className="detail-section" gap={2}>
        <Skeleton width="28%" height={14} />
        <Skeleton width="92%" height={12} />
        <Skeleton width="70%" height={12} />
        <Skeleton width="50%" height={12} />
      </VStack>
    </>
  );
}

function VmDrawerContent({ state }) {
  const name = state.drawerVm;
  // Hook harus dipanggil tanpa kondisi; selector aman saat drawerVm kosong.
  const trend = useStoreSelector(selectDrawerMetrics, shallowEqual);
  if (!name) return null;

  const vm = store.findVm(name);
  const matched = state.details.vmName === name;
  const data = matched ? state.details.data : null;
  const loading = matched ? state.details.loading : false;
  const error = matched ? state.details.error : null;
  const live = data ? { ...data, ...(vm || {}) } : vm || null;
  const displayName = live?.name || name;
  const vstate = live?.state || '';
  const meta = live ? stateMeta(vstate) : { label: 'Memuat…', dot: 'neutral' };
  const lock = store.getLock(name);
  const pendingLocal = state.pending.has(name.toLowerCase());
  const busy = Boolean(lock) || pendingLocal;
  const isAdmin = state.me?.role === 'admin';

  function close() {
    store.closeDrawer();
  }

  let actions = null;
  if (isAdmin) {
    if (live) {
      const acts = DRAWER_ACTIONS[vstate] || [];
      actions = (
        <HStack gap={2} wrap="wrap" vAlign="center" className="drawer-actions">
          {acts.map((act) => {
            const a = ACTION_UI[act];
            if (!a) return null;
            const ActIcon = a.icon;
            return (
              <Button
                key={act}
                label={a.label}
                variant={a.buttonVariant}
                size="sm"
                icon={<ActIcon size={16} />}
                isDisabled={busy}
                onClick={() => store.askAction(act, displayName)}
              />
            );
          })}
          <Button
            label="Edit konfigurasi"
            variant="ghost"
            size="sm"
            icon={<Settings size={16} />}
            isDisabled={busy}
            onClick={() => store.openConfigModal(displayName)}
          />
          <Button
            label="Checkpoint"
            variant="ghost"
            size="sm"
            icon={<Camera size={16} />}
            isDisabled={busy}
            onClick={() => store.openCheckpointModal(displayName)}
          />
          {vstate === 'Off' ? (
            <Button
              label="Hapus VM"
              variant="ghost"
              size="sm"
              icon={<Trash2 size={16} />}
              isDisabled={busy}
              onClick={() => store.askDeleteVm(displayName)}
            />
          ) : null}
        </HStack>
      );
    }
  } else {
    actions = (
      <HStack>
        <Text as="span" type="supporting">
          Hanya lihat
        </Text>
      </HStack>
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
              `Memproses ${lock.actionLabel}…`
            ) : (
              <>
                {lock.actionLabel} oleh{' '}
                <Text as="span" weight="medium">
                  {lock.username}
                </Text>{' '}
                sedang berjalan…
              </>
            )
          ) : (
            'Mengirim permintaan…'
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
        <>
          <Text as="span" type="supporting">
            ·
          </Text>
          <Text as="span" type="supporting">{`Gen ${live.generation}`}</Text>
          <Text as="span" type="supporting">
            ·
          </Text>
          <Text as="span" type="supporting">{`${live.processorCount} vCPU`}</Text>
          <Text as="span" type="supporting">
            ·
          </Text>
          <Text as="span" type="supporting">{fmtBytes(live.memoryStartup)}</Text>
        </>
      ) : null}
    </HStack>
  );

  let body;
  if (data) {
    body = (
      <Grid
        columns={{ minWidth: 300, max: 2 }}
        gap={5}
        align="start"
        width="100%"
        className="vm-detail-grid"
      >
        <VStack gap={5} className="vm-detail-col">
          <InfoSection live={live} />
          <CheckpointSection data={data} name={displayName} isAdmin={isAdmin} busy={busy} />
        </VStack>
        <VStack gap={5} className="vm-detail-col">
          <TrendSection points={trend.points} isLoading={trend.isLoading} error={trend.error} />
          <DiskSection
            data={data}
            name={displayName}
            isAdmin={isAdmin}
            busy={busy}
            vstate={vstate}
          />
          <NetworkSection data={data} />
        </VStack>
      </Grid>
    );
  } else if (loading || !matched || !error) {
    body = <DrawerSkeleton />;
  } else {
    body = (
      <VStack className="detail-section drawer-error" gap={3} hAlign="center" vAlign="center">
        <TriangleAlert size={24} />
        <Text className="text-error">{error}</Text>
        <Button
          label="Coba lagi"
          variant="ghost"
          size="sm"
          icon={<RefreshCw size={16} />}
          onClick={() => store.retryDetails()}
        />
      </VStack>
    );
  }

  return (
    <Dialog
      isOpen
      onOpenChange={(open) => {
        if (!open) close();
      }}
      width={1120}
      maxHeight="calc(100dvh - 2rem)"
      purpose="info"
      aria-label={`Detail VM ${displayName}`}
    >
      <Layout
        header={
          <DialogHeader
            title={displayName}
            subtitle={subtitle}
            onOpenChange={(open) => {
              if (!open) close();
            }}
          />
        }
        content={
          <LayoutContent>
            <VStack gap={5} className="drawer-body">
              {actions}
              {busyNote}
              {body}
            </VStack>
          </LayoutContent>
        }
      />
    </Dialog>
  );
}

export default function VmDrawer() {
  const drawerVm = useStoreSelector(selectDrawerVm);
  if (!drawerVm) return null;
  return <VmDrawerOpen />;
}

function VmDrawerOpen() {
  const state = useStoreState();
  return <VmDrawerContent state={state} />;
}
