import { useCallback, useEffect, useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { Heading } from '@astryxdesign/core/Heading';
import { IconButton } from '@astryxdesign/core/IconButton';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { RefreshCw, Save } from 'lucide-react';
import { api } from '../api.js';
import { fmtBytes } from '../format.js';
import { storagePathsForRoot } from '../storagePaths.js';
import { store } from '../store.js';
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
      <Text as="span" className="mono" maxLines={2}>
        {value || '-'}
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
  const volume = settings?.volume;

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
              Set one folder for new VMs. Hyper-V will use its VM configuration, virtual hard
              disk, and image subfolders automatically.
            </Text>
          </VStack>

          <Banner
            status="info"
            title="Applies to new VMs"
            description="Existing VMs stay where they are. Their files are not moved."
          />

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
            <HStack gap={2} vAlign="center">
              <Spinner size="sm" aria-label="Loading storage settings" />
              <Text type="supporting">Loading storage settings…</Text>
            </HStack>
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
                      {`${volume.name} · ${fmtBytes(volume.free)} free of ${fmtBytes(volume.total)}`}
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
                    description="For example, D:\Hyper-V creates VMs, Virtual Hard Disks, and Images subfolders."
                    maxLength={400}
                    autoComplete="off"
                    hasSpellCheck={false}
                    isDisabled={saving}
                    isRequired
                    width="100%"
                  />

                  {preview.rootPath ? (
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
    </VStack>
  );
}