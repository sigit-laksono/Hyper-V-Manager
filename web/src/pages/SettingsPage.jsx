import { useCallback, useEffect, useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { Heading } from '@astryxdesign/core/Heading';
import { IconButton } from '@astryxdesign/core/IconButton';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { RefreshCw, Save } from 'lucide-react';
import { api } from '../api.js';
import { fmtBytes } from '../format.js';
import { storagePathsForRoot } from '../storagePaths.js';
import { store } from '../store.js';
import StorageLocationsCard from '../components/StorageLocationsCard.jsx';
import { useStoreSelector } from '../components/useStoreState.js';

const selectHostId = (state) => state.selectedHostId || state.state?.hostId || 'local';

function errorMessage(err, fallback) {
  if (err?.status === 401) return '';
  return err?.message || fallback;
}

function PathValue({ label, value }) {
  return (
    <VStack gap={0.5}>
      <Text type="supporting">{label}</Text>
      <Text as="span" className="mono settings-path-value">
        {value || '—'}
      </Text>
    </VStack>
  );
}

export default function SettingsPage() {
  const hostId = useStoreSelector(selectHostId);
  const [settings, setSettings] = useState(null);
  const [rootPath, setRootPath] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [saveError, setSaveError] = useState('');

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await api('GET', store.hostApi('/settings/storage', hostId));
      const next = res?.settings || null;
      setSettings(next);
      setRootPath(next?.rootPath || '');
    } catch (err) {
      const message = errorMessage(err, "Couldn't load storage settings.");
      if (message) setLoadError(message);
    } finally {
      setLoading(false);
    }
  }, [hostId]);

  useEffect(() => {
    setSettings(null);
    setRootPath('');
    setSaveError('');
    loadSettings();
  }, [loadSettings]);

  async function handleSubmit(event) {
    event?.preventDefault();
    if (saving) return;
    const nextRoot = rootPath.trim();
    if (!nextRoot) {
      setSaveError('Enter a storage root folder.');
      return;
    }
    setSaving(true);
    setSaveError('');
    try {
      const res = await api(
        'PUT',
        store.hostApi('/settings/storage', hostId),
        { rootPath: nextRoot },
        { timeoutMs: 130000 },
      );
      const next = res?.settings || null;
      setSettings(next);
      setRootPath(next?.rootPath || nextRoot);
      store.loadStorageLocations();
      store.toast(
        'success',
        'Storage settings saved',
        res?.message || 'New VMs will use the configured storage folders.',
      );
    } catch (err) {
      const message = errorMessage(err, "Couldn't save storage settings.");
      if (message) setSaveError(message);
    } finally {
      setSaving(false);
    }
  }

  const preview = storagePathsForRoot(rootPath);
  const savedRoot = storagePathsForRoot(settings?.rootPath || '').rootPath;
  const hasChangedRoot =
    Boolean(preview.rootPath) && preview.rootPath.toLowerCase() !== savedRoot.toLowerCase();
  const volume = settings?.volume;
  const volumeLabel = volume?.name ? `Volume ${volume.name}` : 'Volume';

  return (
    <VStack gap={5}>
      <HStack hAlign="between" vAlign="center" gap={3} wrap="wrap">
        <Heading level={1}>Settings</Heading>
        <IconButton
          label="Reload"
          tooltip="Reload"
          icon={<RefreshCw size={16} />}
          variant="ghost"
          size="sm"
          isLoading={loading && Boolean(settings)}
          isDisabled={saving || loading}
          onClick={loadSettings}
        />
      </HStack>

      <Card width="100%" maxWidth={760} padding={5}>
        <VStack gap={4}>
          <VStack gap={1}>
            <Heading level={2}>Storage</Heading>
            <Text type="supporting">
              New VMs are stored under one root folder; subfolders are created automatically.
              Applies to new VMs only; existing VMs are not moved.
            </Text>
          </VStack>

          {loadError ? (
            <Banner
              status="error"
              title={loadError}
              endContent={
                <Button
                  label="Retry"
                  variant="ghost"
                  size="sm"
                  isLoading={loading}
                  onClick={loadSettings}
                />
              }
            />
          ) : null}

          {loading && !settings ? (
            <VStack gap={4} className="settings-skeleton" aria-label="Loading storage settings">
              {[0, 1, 2].map((i) => (
                <VStack key={i} gap={1}>
                  <Skeleton width={120} height={10} index={i} />
                  <Skeleton width="70%" height={14} index={i + 1} />
                </VStack>
              ))}
            </VStack>
          ) : (
            <>
              {settings ? (
                <VStack gap={3}>
                  <Text weight="medium">Active host defaults</Text>
                  <PathValue
                    label="VM configuration"
                    value={settings.virtualMachinePath}
                  />
                  <PathValue
                    label="Virtual hard disks"
                    value={settings.virtualHardDiskPath}
                  />
                  <PathValue
                    label="Images"
                    value={settings.imagePath}
                  />
                  {volume ? (
                    <Text type="supporting">
                      {`${volumeLabel} · ${fmtBytes(volume.free)} free of ${fmtBytes(volume.total)}`}
                    </Text>
                  ) : null}
                  {settings.isManagedRoot ? null : (
                    <Banner
                      status="warning"
                      title="Current paths use separate folders"
                      description="Saving a root below replaces both Hyper-V default paths."
                    />
                  )}
                  <Divider />
                </VStack>
              ) : null}

              <form id="storage-settings-form" onSubmit={handleSubmit} noValidate>
                <VStack gap={4}>
                  {saveError ? <Banner status="error" title={saveError} /> : null}
                  <TextInput
                    label="Storage root"
                    value={rootPath}
                    onChange={setRootPath}
                    placeholder="D:\Hyper-V"
                    description="For example, D:\Hyper-V"
                    maxLength={400}
                    autoComplete="off"
                    hasSpellCheck={false}
                    isDisabled={saving}
                    isRequired
                    width="100%"
                  />

                  {hasChangedRoot ? (
                    <VStack gap={3}>
                      <Text weight="medium">New default paths</Text>
                      <PathValue
                        label="VM configuration"
                        value={preview.virtualMachinePath}
                      />
                      <PathValue
                        label="Virtual hard disks"
                        value={preview.virtualHardDiskPath}
                      />
                      <PathValue
                        label="Images"
                        value={preview.imagePath}
                      />
                    </VStack>
                  ) : null}

                  <HStack hAlign="end">
                    <Button
                      type="submit"
                      form="storage-settings-form"
                      label="Save storage settings"
                      variant="primary"
                      icon={<Save size={16} />}
                      isLoading={saving}
                      isDisabled={saving || !rootPath.trim()}
                    />
                  </HStack>
                </VStack>
              </form>
            </>
          )}
        </VStack>
      </Card>

      <StorageLocationsCard />
    </VStack>
  );
}