import { memo, useMemo } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import { ChevronRight, Plus } from 'lucide-react';
import { bucketOf, stateMeta } from '../constants.js';
import { fmtBytes } from '../format.js';
import { storageFreeBytes, storageUsedPct, storageVolumeTitle } from '../hostMetrics.js';
import { store } from '../store.js';
import { useStoreSelector } from './useStoreState.js';

// VM yang tidak Running diurutkan lebih dulu agar yang perlu perhatian tidak terpotong batas daftar.
const STATE_ORDER = { paused: 0, saved: 1, off: 2, other: 3, running: 4 };
const VM_LIST_LIMIT = 5;

const usageVariant = (pct) => (pct >= 90 ? 'error' : 'accent');

const selectVms = (state) => state.state.vms || [];
const selectRole = (state) => state.me?.role || '';
const selectHostStorage = (state) => state.state.host?.storage || null;

export const VirtualMachinesCard = memo(function VirtualMachinesCard({ vms, isAdmin = false }) {
  const sorted = useMemo(() => {
    const list = Array.isArray(vms) ? vms : [];
    return [...list].sort((a, b) => {
      const diff = (STATE_ORDER[bucketOf(a.state)] ?? 3) - (STATE_ORDER[bucketOf(b.state)] ?? 3);
      if (diff) return diff;
      return String(a.name || '').localeCompare(String(b.name || ''));
    });
  }, [vms]);
  const shown = sorted.slice(0, VM_LIST_LIMIT);
  const hidden = sorted.length - shown.length;
  const total = sorted.length;

  return (
    <Card padding={5} className="panel-card vms-panel">
      <VStack gap={4} className="vms-panel-body">
        <HStack hAlign="between" vAlign="start" gap={3} wrap="wrap">
          <VStack gap={0}>
            <Text as="h2" className="panel-title">
              Virtual machines
            </Text>
            <Text as="span" type="supporting">
              {total ? `${total} on this host` : 'Host inventory'}
            </Text>
          </VStack>
          <HStack gap={1} vAlign="center">
            {isAdmin ? (
              <Button
                label="Create VM"
                variant="primary"
                size="sm"
                icon={<Plus size={16} />}
                onClick={() => store.openCreateModal()}
              />
            ) : null}
            <Button
              label="View all"
              variant="ghost"
              size="sm"
              endContent={<ChevronRight size={16} />}
              onClick={() => store.navigate('vms')}
            />
          </HStack>
        </HStack>

        {!total ? (
          <VStack gap={1} className="panel-empty">
            <Text type="supporting">No virtual machines on this host yet.</Text>
          </VStack>
        ) : (
          <VStack gap={0} className="vm-list">
            {shown.map((vm) => {
              const meta = stateMeta(vm.state);
              return (
                <HStack key={vm.id || vm.name} className="vm-list-row" gap={3} vAlign="center">
                  <HStack gap={2.5} vAlign="center" className="vm-list-ident">
                    <StatusDot variant={meta.dot} label={meta.label} />
                    <Text as="span" weight="medium" className="vm-list-name" maxLines={1}>
                      {vm.name}
                    </Text>
                  </HStack>
                  <Text as="span" type="supporting" className="vm-list-state">
                    {meta.label}
                  </Text>
                </HStack>
              );
            })}
            {hidden > 0 ? (
              <Text as="span" type="supporting" className="vm-list-more">
                {`+${hidden} more in Virtual machines`}
              </Text>
            ) : null}
          </VStack>
        )}
      </VStack>
    </Card>
  );
});

export const StorageVolumesCard = memo(function StorageVolumesCard({ volumes }) {
  const list = useMemo(() => {
    const items = Array.isArray(volumes) ? volumes.filter((v) => Number(v.total) > 0) : [];
    return [...items].sort((a, b) => {
      const diff = storageUsedPct(b) - storageUsedPct(a);
      if (diff) return diff;
      return storageVolumeTitle(a).localeCompare(storageVolumeTitle(b));
    });
  }, [volumes]);

  return (
    <Card padding={5} className="panel-card storage-panel">
      <VStack gap={4}>
        <Text as="h2" className="panel-title">
          Storage volumes
        </Text>
        {!list.length ? (
          <Text type="supporting">Waiting for storage data.</Text>
        ) : (
          <VStack className="volume-grid">
            {list.map((volume, index) => {
              const total = Number(volume.total) || 0;
              const free = storageFreeBytes(volume);
              const usedPct = storageUsedPct(volume);
              const title = storageVolumeTitle(volume);
              return (
                <VStack key={volume.name || `${title}-${index}`} gap={1.5} className="volume-item">
                  <HStack hAlign="between" gap={2} vAlign="baseline">
                    <Text as="span" weight="medium" className="volume-name" maxLines={1}>
                      {title}
                    </Text>
                    <Text
                      as="span"
                      weight="medium"
                      className={`mono volume-pct${usedPct >= 90 ? ' text-error' : ''}`}
                    >
                      {`${usedPct}%`}
                    </Text>
                  </HStack>
                  <ProgressBar
                    label={`Volume usage ${title}`}
                    isLabelHidden
                    hasValueLabel={false}
                    value={usedPct}
                    variant={usageVariant(usedPct)}
                  />
                  <Text as="span" type="supporting" className="volume-detail">
                    {`${fmtBytes(free)} free of ${fmtBytes(total)}`}
                  </Text>
                </VStack>
              );
            })}
          </VStack>
        )}
      </VStack>
    </Card>
  );
});

export function VirtualMachinesPanel() {
  const vms = useStoreSelector(selectVms);
  const role = useStoreSelector(selectRole);
  return <VirtualMachinesCard vms={vms} isAdmin={role === 'admin'} />;
}

export function StorageVolumesPanel() {
  const storage = useStoreSelector(selectHostStorage);
  return <StorageVolumesCard volumes={storage} />;
}
