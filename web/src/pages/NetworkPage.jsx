import { useCallback, useEffect, useState } from 'react';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Heading } from '@astryxdesign/core/Heading';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Layout, LayoutContent, LayoutFooter, HStack, VStack } from '@astryxdesign/core/Layout';
import { Selector } from '@astryxdesign/core/Selector';
import { Spinner } from '@astryxdesign/core/Spinner';
import { pixel, proportional, Table } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Ellipsis, Network, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { api } from '../api.js';
import { store } from '../store.js';
import { useStoreSelector } from '../components/useStoreState.js';

const selectHostId = (state) => state.selectedHostId || state.state?.hostId || 'local';
const selectRole = (state) => state.me?.role || '';

const SWITCH_TYPE_OPTIONS = [
  { value: 'External', label: 'External', description: 'Bound to a physical adapter' },
  { value: 'Internal', label: 'Internal', description: 'Host and VMs' },
  { value: 'Private', label: 'Private', description: 'VMs only' },
];

const SWITCH_TYPE_LABELS = {
  External: 'External',
  Internal: 'Internal',
  Private: 'Private',
};

const NAME_HINT = 'No \\ / : * ? " < > | characters';

function apiError(err, fallback) {
  if (err?.status === 401) return '';
  return err?.message || fallback;
}

function adapterOptionsFor(adapters, extraName = '') {
  return [
    ...(extraName && !adapters.some((a) => a.name === extraName)
      ? [{ value: extraName, label: extraName }]
      : []),
    ...adapters.map((a) => ({
      value: a.name,
      label: a.name,
      description: [a.status, a.interfaceDescription].filter(Boolean).join(' · ') || undefined,
    })),
  ];
}

function SwitchDialog({ title, subtitle, formId, submitLabel, submitIcon, busy, error, onClose, children, onSubmit }) {
  const handleOpenChange = (open) => {
    if (!open) onClose();
  };
  return (
    <Dialog isOpen onOpenChange={handleOpenChange} width={480} purpose="form">
      <Layout
        header={<DialogHeader title={title} subtitle={subtitle} onOpenChange={handleOpenChange} />}
        content={
          <LayoutContent>
            <form id={formId} onSubmit={onSubmit} noValidate>
              <VStack gap={4}>
                {error ? <Banner status="error" title={error} /> : null}
                {children}
              </VStack>
            </form>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack gap={2} hAlign="end">
              <Button label="Cancel" variant="secondary" isDisabled={busy} onClick={onClose} />
              <Button
                type="submit"
                form={formId}
                label={submitLabel}
                variant="primary"
                icon={submitIcon}
                isLoading={busy}
                isDisabled={busy}
              />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}

function CreateSwitchDialog({ adapters, adaptersLoading, busy, error, onClose, onSubmit }) {
  const [name, setName] = useState('');
  const [switchType, setSwitchType] = useState('External');
  const [adapterName, setAdapterName] = useState('');
  const [allowManagementOS, setAllowManagementOS] = useState(true);
  const [notes, setNotes] = useState('');
  const isExternal = switchType === 'External';

  function handleSubmit(e) {
    e?.preventDefault();
    if (busy) return;
    const trimmed = name.trim();
    if (!trimmed) {
      onSubmit(null, 'Enter a switch name.');
      return;
    }
    if (isExternal && !adapterName) {
      onSubmit(null, 'Select a physical adapter.');
      return;
    }
    const payload = { name: trimmed, switchType, notes: notes.trim() };
    if (isExternal) {
      payload.netAdapterName = adapterName;
      payload.allowManagementOS = Boolean(allowManagementOS);
    }
    onSubmit(payload);
  }

  return (
    <SwitchDialog
      title="Create switch"
      formId="create-switch-form"
      submitLabel="Create switch"
      submitIcon={<Plus size={16} />}
      busy={busy}
      error={error}
      onClose={onClose}
      onSubmit={handleSubmit}
    >
      <TextInput
        label="Name"
        value={name}
        onChange={setName}
        isRequired
        placeholder="External-LAN"
        description={NAME_HINT}
        maxLength={100}
        autoComplete="off"
        hasSpellCheck={false}
        isDisabled={busy}
        width="100%"
      />
      <Selector
        label="Type"
        isRequired
        value={switchType}
        onChange={(value) => setSwitchType(value || 'External')}
        options={SWITCH_TYPE_OPTIONS}
        isDisabled={busy}
      />
      {isExternal ? (
        <>
          <Selector
            label="Physical adapter"
            isRequired
            value={adapterName || undefined}
            placeholder="Select an adapter"
            onChange={(value) => setAdapterName(value || '')}
            options={adapterOptionsFor(adapters)}
            emptyText="No physical adapters found"
            isLoading={adaptersLoading}
            isDisabled={busy}
          />
          <CheckboxInput
            label="Share with the host (management OS)"
            value={allowManagementOS}
            onChange={setAllowManagementOS}
            isDisabled={busy}
          />
        </>
      ) : null}
      <TextInput
        label="Notes"
        isOptional
        value={notes}
        onChange={setNotes}
        maxLength={1000}
        autoComplete="off"
        hasSpellCheck={false}
        isDisabled={busy}
        width="100%"
      />
    </SwitchDialog>
  );
}

function EditSwitchDialog({ item, adapters, busy, error, onClose, onSubmit }) {
  const currentAdapter =
    adapters.find((a) => a.interfaceDescription === item.netAdapter)?.name || '';
  const [name, setName] = useState(item.name);
  const [adapterName, setAdapterName] = useState(currentAdapter);
  const [allowManagementOS, setAllowManagementOS] = useState(Boolean(item.allowManagementOS));
  const [notes, setNotes] = useState(item.notes || '');
  const isExternal = item.switchType === 'External';

  function handleSubmit(e) {
    e?.preventDefault();
    if (busy) return;
    const patch = {};
    const nextName = name.trim();
    if (nextName && nextName !== item.name) patch.renameTo = nextName;
    if (isExternal) {
      if (adapterName && adapterName !== currentAdapter) patch.netAdapterName = adapterName;
      if (Boolean(allowManagementOS) !== Boolean(item.allowManagementOS)) {
        patch.allowManagementOS = Boolean(allowManagementOS);
      }
    }
    const nextNotes = notes.trim();
    if (nextNotes !== (item.notes || '').trim()) patch.notes = nextNotes;
    if (Object.keys(patch).length === 0) {
      onSubmit(null, 'No changes to save.');
      return;
    }
    onSubmit(patch);
  }

  return (
    <SwitchDialog
      title="Edit switch"
      subtitle={item.name}
      formId="edit-switch-form"
      submitLabel="Save changes"
      busy={busy}
      error={error}
      onClose={onClose}
      onSubmit={handleSubmit}
    >
      <TextInput
        label="Name"
        value={name}
        onChange={setName}
        isRequired
        description={NAME_HINT}
        maxLength={100}
        autoComplete="off"
        hasSpellCheck={false}
        isDisabled={busy}
        width="100%"
      />
      <Selector
        label="Type"
        value={item.switchType}
        options={
          SWITCH_TYPE_LABELS[item.switchType]
            ? SWITCH_TYPE_OPTIONS
            : [{ value: item.switchType, label: item.switchType || '-' }]
        }
        isDisabled
        disabledMessage="The switch type can't be changed."
      />
      {isExternal ? (
        <>
          <Selector
            label="Physical adapter"
            value={adapterName || undefined}
            placeholder="Select an adapter"
            onChange={(value) => setAdapterName(value || '')}
            options={adapterOptionsFor(adapters, adapterName)}
            emptyText="No physical adapters found"
            isDisabled={busy}
          />
          <CheckboxInput
            label="Share with the host (management OS)"
            value={allowManagementOS}
            onChange={setAllowManagementOS}
            isDisabled={busy}
          />
        </>
      ) : null}
      <TextInput
        label="Notes"
        isOptional
        value={notes}
        onChange={setNotes}
        maxLength={1000}
        autoComplete="off"
        hasSpellCheck={false}
        isDisabled={busy}
        width="100%"
      />
    </SwitchDialog>
  );
}

export default function NetworkPage() {
  const hostId = useStoreSelector(selectHostId);
  const role = useStoreSelector(selectRole);
  const isAdmin = role === 'admin';

  const [switches, setSwitches] = useState([]);
  const [adapters, setAdapters] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(null);
  const [isCreateOpen, setCreateOpen] = useState(false);
  const [createError, setCreateError] = useState('');
  const [editItem, setEditItem] = useState(null);
  const [editError, setEditError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [swRes, adRes] = await Promise.all([
        api('GET', store.hostApi('/switches', hostId)),
        api('GET', store.hostApi('/netadapters', hostId)),
      ]);
      setSwitches(Array.isArray(swRes?.switches) ? swRes.switches : []);
      setAdapters(Array.isArray(adRes?.adapters) ? adRes.adapters : []);
    } catch (err) {
      const message = apiError(err, "Couldn't load virtual switches.");
      if (message) setLoadError(message);
    } finally {
      setLoading(false);
    }
  }, [hostId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function afterMutation() {
    await loadData();
    if (store.state.switches?.loaded) store.loadSwitches();
  }

  function openCreate() {
    setCreateError('');
    setCreateOpen(true);
  }

  async function handleCreateSubmit(payload, validationMessage = '') {
    if (busy) return;
    if (validationMessage) {
      setCreateError(validationMessage);
      return;
    }
    setBusy('create');
    setCreateError('');
    try {
      const res = await api('POST', store.hostApi('/switches', hostId), payload, {
        timeoutMs: 130000,
      });
      store.toast('success', 'Switch created', res?.message || `Virtual switch '${payload.name}' created.`);
      setCreateOpen(false);
      await afterMutation();
    } catch (err) {
      const message = apiError(err, "Couldn't create virtual switch.");
      if (message) setCreateError(message);
    } finally {
      setBusy(null);
    }
  }

  async function handleEditSubmit(patch, validationMessage = '') {
    if (busy) return;
    if (validationMessage) {
      setEditError(validationMessage);
      return;
    }
    const name = editItem.name;
    setBusy('edit');
    setEditError('');
    try {
      const res = await api(
        'PATCH',
        store.hostApi(`/switches/${encodeURIComponent(name)}`, hostId),
        patch,
        { timeoutMs: 130000 },
      );
      store.toast('success', 'Switch updated', res?.message || `Virtual switch '${name}' updated.`);
      setEditItem(null);
      await afterMutation();
    } catch (err) {
      const message = apiError(err, "Couldn't update virtual switch.");
      if (message) setEditError(message);
    } finally {
      setBusy(null);
    }
  }

  async function handleDelete() {
    if (!confirmDelete || busy) return;
    const name = confirmDelete.name;
    setBusy('delete');
    setActionError('');
    try {
      const res = await api(
        'DELETE',
        store.hostApi(`/switches/${encodeURIComponent(name)}`, hostId),
        {},
        { timeoutMs: 130000 },
      );
      store.toast('success', 'Switch deleted', res?.message || `Virtual switch '${name}' deleted.`);
      setConfirmDelete(null);
      await afterMutation();
    } catch (err) {
      const message = apiError(err, "Couldn't delete virtual switch.");
      if (message) setActionError(message);
      setConfirmDelete(null);
    } finally {
      setBusy(null);
    }
  }

  const columns = [
    {
      key: 'name',
      header: 'Name',
      width: proportional(3, { minWidth: 180 }),
      renderCell: (sw) => (
        <VStack gap={0}>
          <Text as="span" weight="medium" maxLines={1}>
            {sw.name}
          </Text>
          {sw.notes ? (
            <Text as="span" type="supporting" maxLines={1}>
              {sw.notes}
            </Text>
          ) : null}
        </VStack>
      ),
    },
    {
      key: 'switchType',
      header: 'Type',
      width: pixel(110),
      renderCell: (sw) => (
        <Text as="span">{SWITCH_TYPE_LABELS[sw.switchType] || sw.switchType || '-'}</Text>
      ),
    },
    {
      key: 'netAdapter',
      header: 'Physical adapter',
      width: proportional(4, { minWidth: 200 }),
      renderCell: (sw) => (
        <Text as="span" type="supporting" maxLines={1}>
          {sw.netAdapter || '-'}
        </Text>
      ),
    },
    {
      key: 'allowManagementOS',
      header: 'Host access',
      width: pixel(120),
      renderCell: (sw) => (
        <Text as="span" type="supporting">
          {sw.switchType === 'External' ? (sw.allowManagementOS ? 'Shared' : 'Not shared') : '-'}
        </Text>
      ),
    },
  ];

  if (isAdmin) {
    columns.push({
      key: 'actions',
      header: '',
      width: pixel(56),
      renderCell: (sw) => (
        <DropdownMenu
          button={{
            label: `More actions ${sw.name}`,
            isIconOnly: true,
            icon: <Ellipsis size={16} />,
            variant: 'ghost',
            size: 'sm',
            tooltip: 'More actions',
            isDisabled: Boolean(busy),
          }}
          placement="below"
          alignment="end"
          items={[
            {
              id: 'edit',
              label: 'Edit',
              icon: <Pencil size={16} />,
              onClick: () => {
                setEditError('');
                setEditItem(sw);
              },
            },
            { type: 'divider' },
            {
              id: 'delete',
              label: 'Delete',
              icon: <Trash2 size={16} />,
              variant: 'destructive',
              onClick: () => setConfirmDelete(sw),
            },
          ]}
        />
      ),
    });
  }

  return (
    <VStack gap={5}>
      <HStack hAlign="between" vAlign="center" gap={3} wrap="wrap">
        <Heading level={1}>Network</Heading>
        <HStack gap={2} vAlign="center">
          <IconButton
            label="Reload"
            tooltip="Reload"
            icon={<RefreshCw size={16} />}
            variant="ghost"
            size="sm"
            isLoading={loading && switches.length > 0}
            isDisabled={Boolean(busy) || loading}
            onClick={loadData}
          />
          {isAdmin ? (
            <Button
              label="Create switch"
              variant="primary"
              size="sm"
              icon={<Plus size={16} />}
              isDisabled={Boolean(busy)}
              onClick={openCreate}
            />
          ) : null}
        </HStack>
      </HStack>

      {actionError ? (
        <Banner
          status="error"
          title={actionError}
          isDismissable
          dismissLabel="Dismiss"
          onDismiss={() => setActionError('')}
        />
      ) : null}

      {loadError ? (
        <Banner
          status="error"
          title={loadError}
          endContent={
            <Button label="Retry" variant="ghost" size="sm" isLoading={loading} onClick={loadData} />
          }
        />
      ) : null}

      {loading && switches.length === 0 ? (
        <HStack gap={2} vAlign="center">
          <Spinner size="sm" aria-label="Loading virtual switches" />
          <Text type="supporting">Loading virtual switches…</Text>
        </HStack>
      ) : (
        <Card padding={0} className="users-table-card">
          <Table
            data={switches}
            columns={columns}
            idKey="name"
            density="compact"
            hasHover
            emptyState={
              <EmptyState
                icon={<Network size={20} />}
                title="No virtual switches"
                description={
                  isAdmin
                    ? 'Create a switch to connect VMs to a network.'
                    : "An admin hasn't created a switch on this host yet."
                }
                actions={
                  isAdmin ? (
                    <Button
                      label="Create switch"
                      variant="secondary"
                      size="sm"
                      icon={<Plus size={16} />}
                      onClick={openCreate}
                    />
                  ) : null
                }
                isCompact
              />
            }
          />
        </Card>
      )}

      {isCreateOpen ? (
        <CreateSwitchDialog
          adapters={adapters}
          adaptersLoading={loading && adapters.length === 0}
          busy={busy === 'create'}
          error={createError}
          onClose={() => {
            if (busy === 'create') return;
            setCreateOpen(false);
            setCreateError('');
          }}
          onSubmit={handleCreateSubmit}
        />
      ) : null}

      {editItem ? (
        <EditSwitchDialog
          key={editItem.name}
          item={editItem}
          adapters={adapters}
          busy={busy === 'edit'}
          error={editError}
          onClose={() => {
            if (busy === 'edit') return;
            setEditItem(null);
            setEditError('');
          }}
          onSubmit={handleEditSubmit}
        />
      ) : null}

      {confirmDelete ? (
        <AlertDialog
          isOpen
          onOpenChange={(open) => {
            if (!open && busy !== 'delete') setConfirmDelete(null);
          }}
          title="Delete switch?"
          description={`'${confirmDelete.name}' will be removed from the host. Disconnect any VM adapters that use it first.`}
          actionLabel="Delete"
          actionVariant="destructive"
          isActionLoading={busy === 'delete'}
          cancelLabel="Cancel"
          onAction={handleDelete}
        />
      ) : null}
    </VStack>
  );
}
