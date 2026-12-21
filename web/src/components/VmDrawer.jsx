import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Drawer, DrawerHeader } from '@astryxdesign/core/Drawer';
import { Layout, LayoutContent, HStack, VStack } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Text } from '@astryxdesign/core/Text';
import {
  Camera,
  Eye,
  HardDrive,
  Info,
  Network,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import {
  ACTION_UI,
  DRAWER_ACTIONS,
  stateMeta,
} from '../constants.js';
import {
  clampPct,
  fmtBytes,
  fmtDateTime,
  fmtUptime,
} from '../format.js';
import { store } from '../store.js';
import { useStoreSelector, useStoreState } from './useStoreState.js';

const selectDrawerVm = (state) => state.drawerVm;

function SectionTitle({ icon, children }) {
  return (
    <HStack gap={2} vAlign="center">
      {icon}
      <Text weight="semibold">{children}</Text>
    </HStack>
  );
}

function InfoSection({ live }) {
  const isRunning = live.state === 'Running';
  const memVal = live.dynamicMemoryEnabled
    ? `Dinamis ${fmtBytes(live.memoryMinimum)} – ${fmtBytes(live.memoryMaximum)}${
        live.memoryAssigned > 0 ? ` · terpasang ${fmtBytes(live.memoryAssigned)}` : ''
      }`
    : `Statis ${fmtBytes(live.memoryStartup)}${
        live.memoryAssigned > 0 ? ` · terpasang ${fmtBytes(live.memoryAssigned)}` : ''
      }`;

  return (
    <VStack className="detail-section" gap={2}>
      <SectionTitle icon={<Info size={14} />}>Informasi</SectionTitle>
      <MetadataList columns={2}>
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
        <MetadataListItem label="Memori">{memVal}</MetadataListItem>
        <MetadataListItem label="Generasi">{`Generasi ${live.generation}`}</MetadataListItem>
        <MetadataListItem label="Aksi start otomatis">
          {live.automaticStartAction || '-'}
        </MetadataListItem>
        <MetadataListItem label="Aksi stop otomatis">
          {live.automaticStopAction || '-'}
        </MetadataListItem>
        <MetadataListItem label="ID VM">
          <Text as="span" type="code">{live.id || '-'}</Text>
        </MetadataListItem>
        {live.notes ? (
          <MetadataListItem label="Catatan">{live.notes}</MetadataListItem>
        ) : null}
      </MetadataList>
    </VStack>
  );
}

function CheckpointSection({ data, name, isAdmin, busy }) {
  const cps = (Array.isArray(data.checkpoints) ? [...data.checkpoints] : []).sort(
    (a, b) => new Date(b.creationTime).getTime() - new Date(a.creationTime).getTime(),
  );

  return (
    <VStack className="detail-section" gap={2}>
      <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
        <SectionTitle icon={<Camera size={14} />}>{`Checkpoint (${cps.length})`}</SectionTitle>
        {isAdmin ? (
          <Button
            label="Buat Checkpoint"
            variant="ghost"
            size="sm"
            icon={<Plus size={14} />}
            isDisabled={busy}
            onClick={() => store.openCheckpointModal(name)}
          />
        ) : null}
      </HStack>
      <Text type="supporting">
        Checkpoint otomatis:{' '}
        <Text as="span" weight="semibold">
          {data.automaticCheckpointsEnabled ? 'Aktif' : 'Nonaktif'}
        </Text>{' '}
        · Jenis: {data.checkpointType || '-'}
      </Text>
      {!cps.length ? (
        <Text type="supporting" className="empty-hint">
          Belum ada checkpoint untuk VM ini.
        </Text>
      ) : (
        <VStack gap={2} className="list-rows">
          {cps.map((cp) => {
            const cpLabel = cp.name || 'Checkpoint';
            return (
              <HStack key={cp.id} className="cp-item" gap={2} vAlign="center">
                <HStack className="cp-ico" hAlign="center" vAlign="center">
                  <Camera size={15} />
                </HStack>
                <VStack gap={1} className="cp-main">
                  <Text weight="semibold">{cpLabel}</Text>
                  <HStack gap={2} vAlign="center" wrap="wrap">
                    <Badge variant="neutral" label={cp.snapshotType || 'Standard'} />
                    <Text as="span" type="supporting">
                      {fmtDateTime(cp.creationTime)}
                    </Text>
                  </HStack>
                </VStack>
                {isAdmin ? (
                  <HStack gap={1} vAlign="center">
                    <Button
                      label="Terapkan"
                      variant="ghost"
                      size="sm"
                      icon={<RotateCcw size={14} />}
                      isDisabled={busy}
                      onClick={() => store.askApplyCheckpoint(name, cp.id, cpLabel)}
                    />
                    <Button
                      label="Hapus"
                      variant="ghost"
                      size="sm"
                      icon={<Trash2 size={14} />}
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

function DiskSection({ data }) {
  const disks = Array.isArray(data.disks) ? data.disks : [];
  const dvds = (Array.isArray(data.dvdDrives) ? data.dvdDrives : []).filter(
    (d) => d && d.path,
  );

  return (
    <VStack className="detail-section" gap={2}>
      <SectionTitle icon={<HardDrive size={14} />}>Disk &amp; DVD</SectionTitle>
      <VStack gap={2} className="list-rows">
        {disks.length ? (
          disks.map((d, i) => {
            const ctrl = `${d.controllerType || 'Controller'} ${d.controllerNumber ?? '?'}:${
              d.controllerLocation ?? '?'
            }`;
            return (
              <VStack key={`${d.path}-${i}`} gap={1} className="disk-item">
                <Text as="span" className="disk-path">{d.path || '(tanpa path)'}</Text>
                <HStack gap={2} wrap="wrap" vAlign="center" className="disk-meta">
                  <Badge variant="neutral" label={ctrl} />
                  {d.vhdType ? (
                    <Text as="span" type="supporting">{d.vhdType}</Text>
                  ) : null}
                  {d.size != null ? (
                    <Text as="span" type="supporting">{fmtBytes(d.size)}</Text>
                  ) : null}
                  {d.exists ? (
                    d.fileSize != null ? (
                      <Text as="span" type="supporting">
                        Ukuran file: {fmtBytes(d.fileSize)}
                      </Text>
                    ) : null
                  ) : (
                    <Badge variant="error" label="File tidak ditemukan" />
                  )}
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
              <Text as="span" className="disk-path">{d.path}</Text>
              <HStack gap={2} wrap="wrap" vAlign="center" className="disk-meta">
                <Badge variant="neutral" label={`DVD ${ctrl}`} />
                <Text as="span" type="supporting">ISO terpasang</Text>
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
    <VStack className="detail-section" gap={2}>
      <SectionTitle icon={<Network size={14} />}>{`Jaringan (${adapters.length})`}</SectionTitle>
      {adapters.length ? (
        <VStack gap={2} className="list-rows">
          {adapters.map((a, i) => {
            const ips = Array.isArray(a.ipAddresses) ? a.ipAddresses : [];
            return (
              <HStack key={`${a.name}-${i}`} className="net-item" gap={2} vAlign="start">
                <HStack className="cp-ico" hAlign="center" vAlign="center">
                  <Network size={15} />
                </HStack>
                <VStack gap={1} className="net-main">
                  <HStack gap={2} vAlign="center" wrap="wrap">
                    <Text weight="semibold">{a.name || 'Adapter'}</Text>
                    <Badge
                      variant={a.isConnected ? 'success' : 'neutral'}
                      label={a.isConnected ? 'Terhubung' : 'Tidak terhubung'}
                    />
                  </HStack>
                  <HStack gap={3} wrap="wrap" className="net-meta">
                    <Text as="span" type="supporting">
                      Switch:{' '}
                      <Text as="span" weight="semibold">{a.switchName || '-'}</Text>
                    </Text>
                    <Text as="span" type="supporting">
                      MAC: <Text as="span" type="code">{a.macAddress || '-'}</Text>
                    </Text>
                    {a.status ? (
                      <Text as="span" type="supporting">{a.status}</Text>
                    ) : null}
                  </HStack>
                  <HStack gap={1.5} wrap="wrap" vAlign="center">
                    {ips.length ? (
                      ips.map((ip) => <Badge key={ip} variant="info" label={ip} />)
                    ) : (
                      <Text as="span" type="supporting">Tidak ada IP</Text>
                    )}
                  </HStack>
                </VStack>
              </HStack>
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
          <Skeleton width="100%" height={46} radius={2} />
          <Skeleton width="100%" height={46} radius={2} />
          <Skeleton width="100%" height={46} radius={2} />
          <Skeleton width="100%" height={46} radius={2} />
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
  if (!name) return null;

  const vm = store.findVm(name);
  const matched = state.details.vmName === name;
  const data = matched ? state.details.data : null;
  const loading = matched ? state.details.loading : false;
  const error = matched ? state.details.error : null;
  const live = data ? { ...data, ...(vm || {}) } : vm || null;
  const displayName = live?.name || name;
  const vstate = live?.state || '';
  const meta = live
    ? stateMeta(vstate)
    : { label: 'Memuat…', tone: 'gray', badge: 'neutral', icon: RotateCw, spin: true };
  const StateIcon = meta.icon;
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
                icon={
                  <ActIcon
                    size={15}
                    className={a.buttonVariant === 'ghost' && a.tone ? `icon-${a.tone}` : undefined}
                  />
                }
                isDisabled={busy}
                onClick={() => store.askAction(act, displayName)}
              />
            );
          })}
          <Button
            label="Checkpoint"
            variant="ghost"
            size="sm"
            icon={<Camera size={15} />}
            isDisabled={busy}
            onClick={() => store.openCheckpointModal(displayName)}
          />
          {vstate === 'Off' ? (
            <Button
              label="Hapus VM"
              variant="ghost"
              size="sm"
              icon={<Trash2 size={15} className="icon-red" />}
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
        <Badge variant="neutral" label="Hanya lihat" icon={<Eye size={14} />} />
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
                <Text as="span" weight="semibold">{lock.username}</Text> sedang berjalan…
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
      <Badge variant={meta.badge} label={meta.label} />
      {live ? (
        <>
          <Text as="span" type="supporting">Generasi {live.generation}</Text>
          <Text as="span" type="supporting">·</Text>
          <Text as="span" type="supporting">{live.processorCount} vCPU</Text>
          <Text as="span" type="supporting">·</Text>
          <Text as="span" type="supporting">{fmtBytes(live.memoryStartup)}</Text>
        </>
      ) : null}
    </HStack>
  );

  let body;
  if (data) {
    body = (
      <>
        <InfoSection live={live} />
        <CheckpointSection data={data} name={displayName} isAdmin={isAdmin} busy={busy} />
        <DiskSection data={data} />
        <NetworkSection data={data} />
      </>
    );
  } else if (loading || !matched || !error) {
    body = <DrawerSkeleton />;
  } else {
    body = (
      <VStack className="detail-section drawer-error" gap={3} hAlign="center" vAlign="center">
        <TriangleAlert size={28} />
        <Text className="text-error">{error}</Text>
        <Button
          label="Coba Lagi"
          variant="ghost"
          size="sm"
          icon={<RefreshCw size={15} />}
          onClick={() => store.retryDetails()}
        />
      </VStack>
    );
  }

  return (
    <Drawer
      isOpen
      onOpenChange={(open) => {
        if (!open) close();
      }}
      side="end"
      width={560}
      label={`Detail VM ${displayName}`}
      purpose="info"
    >
      <Layout
        header={
          <DrawerHeader
            title={displayName}
            subtitle={subtitle}
            startContent={
              <HStack
                className={`tone-tile tone-${meta.tone}`}
                hAlign="center"
                vAlign="center"
              >
                <StateIcon size={20} className={meta.spin ? 'spin' : ''} />
              </HStack>
            }
            onOpenChange={(open) => {
              if (!open) close();
            }}
          />
        }
        content={
          <LayoutContent>
            <VStack gap={4} className="drawer-body">
              {actions}
              {busyNote}
              {body}
            </VStack>
          </LayoutContent>
        }
      />
    </Drawer>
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
