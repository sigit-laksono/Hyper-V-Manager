import { useCallback, useEffect, useState } from 'react';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Heading } from '@astryxdesign/core/Heading';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Layout, LayoutContent, LayoutFooter, HStack, VStack } from '@astryxdesign/core/Layout';
import { Selector } from '@astryxdesign/core/Selector';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Table } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Network, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { api } from '../api.js';
import { store } from '../store.js';
import { useStoreSelector } from '../components/useStoreState.js';

const selectHostId = (state) => state.selectedHostId || state.state?.hostId || 'local';
const selectRole = (state) => state.me?.role || '';

const SWITCH_TYPE_OPTIONS = [
  { value: 'External', label: 'External (tersambung ke adapter fisik)' },
  { value: 'Internal', label: 'Internal (host + VM)' },
  { value: 'Private', label: 'Private (hanya antar-VM)' },
];

const SWITCH_TYPE_LABELS = {
  External: 'External',
  Internal: 'Internal',
  Private: 'Private',
};

function apiError(err, fallback) {
  if (err?.status === 401) return '';
  return err?.message || fallback;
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
      onSubmit(null, 'Tidak ada perubahan yang diminta.');
      return;
    }
    onSubmit(patch);
  }

  const adapterOptions = [
    ...(adapterName && !adapters.some((a) => a.name === adapterName)
      ? [{ value: adapterName, label: adapterName }]
      : []),
    ...adapters.map((a) => ({
      value: a.name,
      label: `${a.name}${a.status ? ` (${a.status})` : ''}`,
    })),
  ];

  return (
    <Dialog
      isOpen
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      width={560}
      purpose="form"
    >
      <Layout
        header={<DialogHeader title={`Edit switch: ${item.name}`} onOpenChange={(open) => { if (!open) onClose(); }} />}
        content={
          <LayoutContent>
            <form id="edit-switch-form" onSubmit={handleSubmit} noValidate>
              <VStack gap={4}>
                {error ? (
                  <Banner status="error" title="Gagal memperbarui switch" description={error} />
                ) : null}
                <TextInput
                  label="Nama switch"
                  value={name}
                  onChange={setName}
                  isRequired
                  maxLength={100}
                  autoComplete="off"
                  hasSpellCheck={false}
                  isDisabled={busy}
                  width="100%"
                />
                {isExternal ? (
                  <>
                    <Selector
                      label="Network adapter fisik"
                      value={adapterName}
                      onChange={(value) => setAdapterName(value || '')}
                      options={adapterOptions}
                      isDisabled={busy}
                    />
                    <CheckboxInput
                      label="Izinkan management OS (host) memakai switch ini"
                      value={allowManagementOS}
                      onChange={setAllowManagementOS}
                      isDisabled={busy}
                    />
                  </>
                ) : (
                  <Text type="supporting">
                    Tipe switch ({SWITCH_TYPE_LABELS[item.switchType] || item.switchType}) tidak dapat diubah.
                  </Text>
                )}
                <TextInput
                  label="Catatan (opsional)"
                  value={notes}
                  onChange={setNotes}
                  maxLength={1000}
                  autoComplete="off"
                  hasSpellCheck={false}
                  isDisabled={busy}
                  width="100%"
                />
              </VStack>
            </form>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack gap={2} hAlign="end">
              <Button label="Batal" variant="secondary" isDisabled={busy} onClick={onClose} />
              <Button
                type="submit"
                form="edit-switch-form"
                label="Simpan perubahan"
                variant="primary"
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
  const [form, setForm] = useState({
    name: '',
    switchType: 'External',
    netAdapterName: '',
    allowManagementOS: true,
    notes: '',
  });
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
      const message = apiError(err, 'Gagal memuat virtual switch.');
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

  async function handleCreate(e) {
    e?.preventDefault();
    if (busy) return;
    setActionError('');
    const name = form.name.trim();
    if (!name) {
      setActionError('Nama switch wajib diisi.');
      return;
    }
    if (form.switchType === 'External' && !form.netAdapterName) {
      setActionError('Pilih network adapter fisik untuk switch External.');
      return;
    }
    const payload = {
      name,
      switchType: form.switchType,
      notes: form.notes.trim(),
    };
    if (form.switchType === 'External') {
      payload.netAdapterName = form.netAdapterName;
      payload.allowManagementOS = Boolean(form.allowManagementOS);
    }
    setBusy('create');
    try {
      const res = await api('POST', store.hostApi('/switches', hostId), payload, {
        timeoutMs: 130000,
      });
      store.toast('success', 'Switch dibuat', res?.message || `Virtual switch '${name}' dibuat.`);
      setForm({
        name: '',
        switchType: form.switchType,
        netAdapterName: '',
        allowManagementOS: true,
        notes: '',
      });
      await afterMutation();
    } catch (err) {
      const message = apiError(err, 'Gagal membuat virtual switch.');
      if (message) setActionError(message);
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
      store.toast('success', 'Switch diperbarui', res?.message || `Virtual switch '${name}' diperbarui.`);
      setEditItem(null);
      await afterMutation();
    } catch (err) {
      const message = apiError(err, 'Gagal memperbarui virtual switch.');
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
      store.toast('success', 'Switch dihapus', res?.message || `Virtual switch '${name}' dihapus.`);
      setConfirmDelete(null);
      await afterMutation();
    } catch (err) {
      const message = apiError(err, 'Gagal menghapus virtual switch.');
      if (message) setActionError(message);
      setConfirmDelete(null);
    } finally {
      setBusy(null);
    }
  }

  const adapterOptions = [
    { value: '', label: 'Pilih network adapter fisik' },
    ...adapters.map((a) => ({
      value: a.name,
      label: `${a.name}${a.status ? ` (${a.status})` : ''}${a.interfaceDescription ? ` · ${a.interfaceDescription}` : ''}`,
    })),
  ];

  const columns = [
    {
      key: 'name',
      header: 'Nama',
      width: 180,
      renderCell: (sw) => (
        <VStack gap={0}>
          <Text as="span" weight="medium">{sw.name}</Text>
          {sw.notes ? <Text as="span" type="supporting">{sw.notes}</Text> : null}
        </VStack>
      ),
    },
    {
      key: 'switchType',
      header: 'Tipe',
      width: 110,
      renderCell: (sw) => <Text as="span">{SWITCH_TYPE_LABELS[sw.switchType] || sw.switchType || '-'}</Text>,
    },
    {
      key: 'netAdapter',
      header: 'Adapter fisik',
      renderCell: (sw) => (
        <Text as="span" type="supporting">{sw.netAdapter || '-'}</Text>
      ),
    },
    {
      key: 'allowManagementOS',
      header: 'Management OS',
      width: 130,
      renderCell: (sw) => (
        <Text as="span" type="supporting">
          {sw.switchType === 'External' ? (sw.allowManagementOS ? 'Ya' : 'Tidak') : '-'}
        </Text>
      ),
    },
    ...(isAdmin
      ? [
          {
            key: 'actions',
            header: 'Aksi',
            width: 120,
            renderCell: (sw) => (
              <HStack gap={1} vAlign="center" wrap="nowrap">
                <IconButton
                  label={`Edit switch ${sw.name}`}
                  tooltip="Edit"
                  icon={<Pencil size={16} />}
                  variant="ghost"
                  size="sm"
                  isDisabled={Boolean(busy)}
                  onClick={() => {
                    setEditError('');
                    setEditItem(sw);
                  }}
                />
                <IconButton
                  label={`Hapus switch ${sw.name}`}
                  tooltip="Hapus"
                  icon={<Trash2 size={16} />}
                  variant="ghost"
                  size="sm"
                  isDisabled={Boolean(busy)}
                  onClick={() => setConfirmDelete(sw)}
                />
              </HStack>
            ),
          },
        ]
      : []),
  ];

  return (
    <VStack gap={5} className="users-page">
      <VStack gap={1}>
        <Heading level={1}>Jaringan</Heading>
        <Text type="supporting">
          Kelola virtual switch host Hyper-V. VM dapat dipasang ke switch ini lewat menu Buat VM atau Edit konfigurasi.
        </Text>
      </VStack>

      {actionError ? (
        <Banner
          status="error"
          title="Operasi gagal"
          description={actionError}
          isDismissable
          dismissLabel="Tutup pesan"
          onDismiss={() => setActionError('')}
        />
      ) : null}

      <HStack className="users-layout" gap={6} vAlign="start" wrap="wrap">
        <VStack className="users-main" gap={4}>
          <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
            <HStack gap={2} vAlign="center">
              <Text as="h2" weight="medium" className="section-title">
                Virtual switch
              </Text>
              {!loadError ? (
                <Text as="span" type="supporting" className="mono">
                  {loading ? 'Memuat…' : `${switches.length} switch`}
                </Text>
              ) : null}
            </HStack>
            <Button
              label="Muat ulang"
              variant="ghost"
              size="sm"
              icon={<RefreshCw size={16} />}
              isLoading={loading && switches.length > 0}
              isDisabled={Boolean(busy) || loading}
              onClick={loadData}
            />
          </HStack>

          {loadError ? (
            <Banner
              status="error"
              title="Gagal memuat virtual switch"
              description={loadError}
              endContent={
                <Button
                  label="Coba lagi"
                  variant="ghost"
                  size="sm"
                  isLoading={loading}
                  onClick={loadData}
                />
              }
            />
          ) : null}

          {loading && switches.length === 0 ? (
            <HStack gap={2} vAlign="center">
              <Spinner size="sm" aria-label="Memuat virtual switch" />
              <Text type="supporting">Memuat virtual switch…</Text>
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
                    title="Belum ada virtual switch"
                    description={
                      isAdmin
                        ? 'Buat switch pertama melalui formulir di samping.'
                        : 'Admin belum membuat virtual switch di host ini.'
                    }
                    isCompact
                  />
                }
              />
            </Card>
          )}
        </VStack>

        {isAdmin ? (
          <Card padding={5} className="user-add-card">
            <VStack gap={4}>
              <VStack gap={1}>
                <Text as="h2" weight="medium" className="section-title">
                  Buat virtual switch
                </Text>
                <Text type="supporting">Switch baru langsung dapat dipakai VM.</Text>
              </VStack>
              <form id="add-switch-form" onSubmit={handleCreate} noValidate>
                <VStack gap={3}>
                  <TextInput
                    label="Nama switch"
                    value={form.name}
                    onChange={(name) => setForm((prev) => ({ ...prev, name }))}
                    isRequired
                    placeholder="contoh: External-LAN"
                    description={'Tanpa karakter \\ / : * ? " < > |'}
                    maxLength={100}
                    autoComplete="off"
                    hasSpellCheck={false}
                    isDisabled={Boolean(busy)}
                    width="100%"
                  />
                  <Selector
                    label="Tipe switch"
                    isRequired
                    value={form.switchType}
                    onChange={(switchType) =>
                      setForm((prev) => ({ ...prev, switchType: switchType || 'External' }))
                    }
                    options={SWITCH_TYPE_OPTIONS}
                    isDisabled={Boolean(busy)}
                  />
                  {form.switchType === 'External' ? (
                    <>
                      <Selector
                        label="Network adapter fisik"
                        isRequired
                        value={form.netAdapterName}
                        onChange={(netAdapterName) =>
                          setForm((prev) => ({ ...prev, netAdapterName: netAdapterName || '' }))
                        }
                        options={adapterOptions}
                        isLoading={loading && adapters.length === 0}
                        isDisabled={Boolean(busy)}
                      />
                      <CheckboxInput
                        label="Izinkan management OS (host) memakai switch ini"
                        value={form.allowManagementOS}
                        onChange={(allowManagementOS) =>
                          setForm((prev) => ({ ...prev, allowManagementOS }))
                        }
                        isDisabled={Boolean(busy)}
                      />
                    </>
                  ) : null}
                  <TextInput
                    label="Catatan (opsional)"
                    value={form.notes}
                    onChange={(notes) => setForm((prev) => ({ ...prev, notes }))}
                    maxLength={1000}
                    autoComplete="off"
                    hasSpellCheck={false}
                    isDisabled={Boolean(busy)}
                    width="100%"
                  />
                  <Button
                    type="submit"
                    form="add-switch-form"
                    label="Buat switch"
                    variant="primary"
                    icon={<Plus size={16} />}
                    isLoading={busy === 'create'}
                    isDisabled={Boolean(busy)}
                    width="100%"
                  />
                </VStack>
              </form>
            </VStack>
          </Card>
        ) : null}
      </HStack>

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
          title="Hapus virtual switch?"
          description={`Virtual switch '${confirmDelete.name}' akan dihapus dari host. Switch yang masih dipakai adapter VM akan ditolak sampai adapter dipindahkan atau dilepas.`}
          actionLabel="Hapus"
          actionVariant="destructive"
          isActionLoading={busy === 'delete'}
          cancelLabel="Batal"
          onAction={handleDelete}
        />
      ) : null}
    </VStack>
  );
}
