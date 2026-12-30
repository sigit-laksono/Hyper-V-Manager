import { useEffect, useState } from 'react';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { Heading } from '@astryxdesign/core/Heading';
import { IconButton } from '@astryxdesign/core/IconButton';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { List, ListItem } from '@astryxdesign/core/List';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { HardDrive, Plus, Trash2 } from 'lucide-react';
import { fmtBytes } from '../format.js';
import { store } from '../store.js';
import { useStoreSelector } from './useStoreState.js';

const LABEL_MAX_LENGTH = 32;
const selectLocations = (state) => state.storageLocations;
const selectHostId = (state) => state.selectedHostId || state.state?.hostId || 'local';

function errorMessage(err, fallback) {
  if (err?.status === 401) return '';
  return err?.message || fallback;
}

function locationDescription(location) {
  const parts = [location.rootPath];
  if (!location.isAvailable) parts.push('Not reachable');
  else if (location.volume) {
    parts.push(`${fmtBytes(location.volume.free)} free of ${fmtBytes(location.volume.total)}`);
  }
  return parts.join(' · ');
}

export default function StorageLocationsCard() {
  const locations = useStoreSelector(selectLocations);
  const hostId = useStoreSelector(selectHostId);
  const [label, setLabel] = useState('');
  const [rootPath, setRootPath] = useState('');
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState('');
  const [pendingRemove, setPendingRemove] = useState(null);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState('');

  useEffect(() => {
    store.loadStorageLocations();
    setLabel('');
    setRootPath('');
    setAddError('');
  }, [hostId]);

  const custom = (locations.list || []).filter((item) => !item.isDefault);

  async function handleAdd(event) {
    event?.preventDefault();
    if (adding) return;
    const nextLabel = label.trim();
    const nextRoot = rootPath.trim();
    if (!nextLabel) {
      setAddError('Enter a label for this location.');
      return;
    }
    if (!nextRoot) {
      setAddError('Enter a storage root folder.');
      return;
    }
    setAdding(true);
    setAddError('');
    try {
      const res = await store.addStorageLocation({ label: nextLabel, rootPath: nextRoot });
      setLabel('');
      setRootPath('');
      store.toast('success', 'Storage location added', res?.message || `'${nextLabel}' is ready to use.`);
    } catch (err) {
      const message = errorMessage(err, "Couldn't add the storage location.");
      if (message) setAddError(message);
    } finally {
      setAdding(false);
    }
  }

  async function handleRemove() {
    if (!pendingRemove || removing) return;
    setRemoving(true);
    setRemoveError('');
    try {
      const res = await store.removeStorageLocation(pendingRemove.id);
      store.toast('success', 'Storage location removed', res?.message || '');
      setPendingRemove(null);
    } catch (err) {
      const message = errorMessage(err, "Couldn't remove the storage location.");
      if (message) setRemoveError(message);
    } finally {
      setRemoving(false);
    }
  }

  return (
    <Card width="100%" maxWidth={760} padding={5}>
      <VStack gap={4}>
        <VStack gap={1}>
          <Heading level={2}>Custom storage locations</Heading>
          <Text type="supporting">
            Extra folders for new VMs, for example on another drive. Each location gets its own VMs,
            Virtual Hard Disks, and Images folders. Images are not shared between locations; copy
            them with Replicate on the Images page.
          </Text>
        </VStack>

        {locations.error ? (
          <Banner
            status="error"
            title={locations.error}
            endContent={
              <Button
                label="Retry"
                variant="ghost"
                size="sm"
                isLoading={locations.loading}
                onClick={() => store.loadStorageLocations()}
              />
            }
          />
        ) : null}

        {custom.length === 0 ? (
          <Text type="supporting">
            {locations.loaded ? 'No custom locations yet.' : 'Loading locations...'}
          </Text>
        ) : (
          <List hasDividers>
            {custom.map((location) => (
              <ListItem
                key={location.id}
                label={location.label}
                description={locationDescription(location)}
                startContent={<HardDrive size={16} aria-hidden="true" />}
                endContent={
                  <IconButton
                    label={`Remove ${location.label}`}
                    tooltip="Remove from list"
                    icon={<Trash2 size={16} />}
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setRemoveError('');
                      setPendingRemove(location);
                    }}
                  />
                }
              />
            ))}
          </List>
        )}

        <Divider />

        <form id="storage-location-form" onSubmit={handleAdd} noValidate>
          <VStack gap={4}>
            {addError ? <Banner status="error" title={addError} /> : null}
            <TextInput
              label="Label"
              value={label}
              onChange={setLabel}
              placeholder="SSD-F"
              description="Shown as the tab name and in the location picker."
              maxLength={LABEL_MAX_LENGTH}
              autoComplete="off"
              hasSpellCheck={false}
              isDisabled={adding}
              isRequired
              width="100%"
            />
            <TextInput
              label="Storage root"
              value={rootPath}
              onChange={setRootPath}
              placeholder="F:\Hyper-V"
              description="Local fixed drive only, for example F:\Hyper-V"
              maxLength={400}
              autoComplete="off"
              hasSpellCheck={false}
              isDisabled={adding}
              isRequired
              width="100%"
            />
            <HStack hAlign="end">
              <Button
                type="submit"
                form="storage-location-form"
                label="Add location"
                variant="primary"
                icon={<Plus size={16} />}
                isLoading={adding}
                isDisabled={adding || !label.trim() || !rootPath.trim()}
              />
            </HStack>
          </VStack>
        </form>
      </VStack>

      <AlertDialog
        isOpen={Boolean(pendingRemove)}
        onOpenChange={(open) => {
          if (!open && !removing) setPendingRemove(null);
        }}
        title="Remove storage location?"
        description={`'${pendingRemove?.label || ''}' is removed from this list only. Files on the drive are not deleted. Removal is blocked while VMs still use it.${
          removeError ? ` Error: ${removeError}` : ''
        }`}
        actionLabel="Remove"
        actionVariant="destructive"
        isActionLoading={removing}
        cancelLabel="Cancel"
        onAction={handleRemove}
      />
    </Card>
  );
}
