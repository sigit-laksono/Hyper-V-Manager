import { useRef, useState } from 'react';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Grid } from '@astryxdesign/core/Grid';
import { Layout, LayoutContent, LayoutFooter, HStack, VStack } from '@astryxdesign/core/Layout';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Camera, Plus, Trash2 } from 'lucide-react';
import { store } from '../store.js';
import { MEMORY_MAX_MB, MEMORY_MIN_MB } from '../constants.js';
import { useStoreSelector, useStoreState } from './useStoreState.js';

const selectModal = (state) => state.modal;

function validateDynamicMemory(memoryMB, memoryMinMB, memoryMaxMB) {
  const mem = Number(memoryMB);
  const min = Number(memoryMinMB);
  const max = Number(memoryMaxMB);
  if (!Number.isInteger(min) || !Number.isInteger(max)) {
    return 'Memori minimum dan maksimum harus berupa angka bulat (MB).';
  }
  if (min < MEMORY_MIN_MB) return `Memori minimum dinamis minimal ${MEMORY_MIN_MB} MB.`;
  if (max > MEMORY_MAX_MB) {
    return `Memori maksimum dinamis maksimal ${MEMORY_MAX_MB} MB.`;
  }
  if (max < min) return 'Memori maksimum harus lebih besar atau sama dengan memori minimum.';
  if (!Number.isInteger(mem) || mem < min || mem > max) {
    return 'Memori startup harus berada di antara memori minimum dan maksimum.';
  }
  return '';
}

function confirmInfoFor(modal) {
  const name = modal.vmName;
  if (modal.kind === 'action') {
    switch (modal.action) {
      case 'shutdown':
        return {
          title: 'Shutdown VM?',
          description: `Perintah shutdown akan dikirim ke sistem operasi di dalam VM ${name}. Simpan pekerjaan di dalam guest terlebih dahulu bila perlu.`,
          confirmLabel: 'Kirim Shutdown',
          danger: false,
        };
      case 'turnoff':
        return {
          title: 'Matikan Paksa (Turn Off)?',
          description: `VM ${name} akan dimatikan segera tanpa shutdown dari sistem operasi guest. Data yang belum tersimpan bisa hilang.`,
          confirmLabel: 'Turn Off',
          danger: true,
        };
      case 'restart':
        return {
          title: 'Restart VM?',
          description: `VM ${name} akan di-shutdown dengan rapi lalu dinyalakan kembali. Layanan di dalam VM akan berhenti sementara.`,
          confirmLabel: 'Restart',
          danger: true,
        };
      case 'reset':
        return {
          title: 'Reset VM?',
          description: `Reset pada VM ${name} setara menekan tombol reset fisik, sistem operasi guest tidak mendapat kesempatan shutdown. Data yang belum tersimpan bisa hilang.`,
          confirmLabel: 'Reset',
          danger: true,
        };
      case 'save':
        return {
          title: 'Simpan State VM (Save)?',
          description: `VM ${name} akan dihentikan lalu state-nya disimpan ke disk (Save-VM). Setelah disimpan VM tidak berjalan; gunakan Start untuk melanjutkannya kembali.`,
          confirmLabel: 'Simpan State',
          danger: false,
        };
      default:
        return {
          title: 'Lanjutkan aksi?',
          description: `Aksi ${modal.action} akan dijalankan pada VM ${name}.`,
          confirmLabel: 'Lanjutkan',
          danger: false,
        };
    }
  }
  if (modal.kind === 'applyCheckpoint') {
    return {
      title: 'Terapkan Checkpoint?',
      description: `VM ${name} akan dikembalikan ke checkpoint ${
        modal.cpLabel || 'Checkpoint'
      }. Jika VM sedang berjalan, Hyper-V akan me-restart-nya. Perubahan setelah checkpoint akan hilang.`,
      confirmLabel: 'Terapkan',
      danger: true,
    };
  }
  if (modal.kind === 'deleteCheckpoint') {
    return {
      title: 'Hapus Checkpoint?',
      description: `Checkpoint ${
        modal.cpLabel || 'Checkpoint'
      } akan dihapus dari VM ${name}. Data disk yang terkait checkpoint tersebut akan digabungkan/dibuang dan tidak dapat dikembalikan.`,
      confirmLabel: 'Hapus',
      danger: true,
    };
  }
  return null;
}

function CreateVmDialog({ state }) {
  const modal = state.modal;
  const busy = state.modalBusy;
  const hostLp = Number(state.state.host?.logicalProcessors) || 0;
  const defaultCpu = Math.max(1, Math.min(2, hostLp || 2));

  const [vmName, setVmName] = useState('');
  const [generation, setGeneration] = useState('2');
  const [cpuCount, setCpuCount] = useState(defaultCpu);
  const [memoryMB, setMemoryMB] = useState(4096);
  const [diskGB, setDiskGB] = useState(60);
  const [dynamicMemory, setDynamicMemory] = useState(false);
  const [memoryMinMB, setMemoryMinMB] = useState(1024);
  const [memoryMaxMB, setMemoryMaxMB] = useState(8192);
  const [storagePath, setStoragePath] = useState('');
  const [switchName, setSwitchName] = useState('');
  const [isoPath, setIsoPath] = useState('');
  const [startAfterCreate, setStartAfterCreate] = useState(true);
  const nameRef = useRef(null);

  const sw = state.switches;
  const switchOptions = [
    { value: '', label: 'Tanpa koneksi jaringan' },
    ...(sw.list || []).map((s) => ({
      value: s.name,
      label: `${s.name}${s.switchType ? ` (${s.switchType})` : ''}`,
    })),
  ];

  function clampRangeForMemory(mem) {
    if (!Number.isFinite(mem) || mem < MEMORY_MIN_MB) return;
    setMemoryMinMB((prev) => {
      const value = Number(prev);
      return Number.isFinite(value) && value >= MEMORY_MIN_MB && value <= mem
        ? prev
        : Math.max(MEMORY_MIN_MB, Math.min(mem, MEMORY_MAX_MB));
    });
    setMemoryMaxMB((prev) => {
      const value = Number(prev);
      return Number.isFinite(value) && value >= mem && value <= MEMORY_MAX_MB
        ? prev
        : Math.min(MEMORY_MAX_MB, Math.max(mem, MEMORY_MIN_MB));
    });
  }

  function handleMemoryMBChange(value) {
    setMemoryMB(value);
    if (dynamicMemory) clampRangeForMemory(Number(value));
  }

  function handleDynamicChange(checked) {
    setDynamicMemory(checked);
    if (checked) {
      const mem = Number(memoryMB) || 4096;
      if (!memoryMinMB || Number(memoryMinMB) > mem) {
        setMemoryMinMB(Math.max(MEMORY_MIN_MB, Math.floor(mem / 2)));
      }
      if (memoryMaxMB == null || Number(memoryMaxMB) < mem) {
        setMemoryMaxMB(Math.min(MEMORY_MAX_MB, Math.max(mem * 2, 1024)));
      }
    }
  }

  const dynamicError = dynamicMemory
    ? validateDynamicMemory(memoryMB, memoryMinMB, memoryMaxMB)
    : '';

  function handleSubmit(e) {
    e?.preventDefault();
    if (busy) return;
    const name = vmName.trim();
    if (!name) {
      store.setModalError('Nama VM wajib diisi.');
      nameRef.current?.focus();
      return;
    }
    const startupMB = Number(memoryMB);
    if (
      !Number.isFinite(startupMB) ||
      startupMB < MEMORY_MIN_MB ||
      startupMB > MEMORY_MAX_MB
    ) {
      store.setModalError(
        `Memori startup tidak valid (minimal ${MEMORY_MIN_MB} MB, maksimal ${MEMORY_MAX_MB} MB).`,
      );
      return;
    }
    if (!Number.isInteger(startupMB)) {
      store.setModalError('Memori startup harus berupa angka bulat (MB).');
      return;
    }
    const dynamicMessage = dynamicMemory
      ? validateDynamicMemory(startupMB, memoryMinMB, memoryMaxMB)
      : '';
    if (dynamicMessage) {
      store.setModalError(dynamicMessage);
      return;
    }
    const payload = {
      name,
      generation: Number(generation),
      cpuCount: Number(cpuCount),
      memoryMB: startupMB,
      diskGB: Number(diskGB),
      dynamicMemory,
      storagePath: storagePath.trim(),
      switchName: switchName || '',
      isoPath: isoPath.trim(),
      startAfterCreate: Boolean(startAfterCreate),
    };
    if (dynamicMemory) {
      payload.memoryMinMB = Number(memoryMinMB);
      payload.memoryMaxMB = Number(memoryMaxMB);
    }
    store.createVm(payload);
  }

  function close() {
    store.closeModal();
  }

  return (
    <Dialog
      isOpen
      onOpenChange={(open) => {
        if (!open) close();
      }}
      width={720}
      purpose="form"
    >
      <Layout
        header={<DialogHeader title="Buat VM Baru" onOpenChange={(open) => { if (!open) close(); }} />}
        content={
          <LayoutContent>
            <form id="create-form" onSubmit={handleSubmit} noValidate>
              <VStack gap={4}>
                {modal.error ? (
                  <Banner status="error" title="Gagal membuat VM" description={modal.error} />
                ) : null}

                <TextInput
                  ref={nameRef}
                  label="Nama VM"
                  value={vmName}
                  onChange={setVmName}
                  isRequired
                  placeholder="contoh: Web-Server-02"
                  description={'Tanpa karakter \\ / : * ? " < > |'}
                  maxLength={100}
                  autoComplete="off"
                  hasSpellCheck={false}
                  width="100%"
                />

                <Grid columns={2} gap={3}>
                  <Selector
                    label="Generasi"
                    isRequired
                    value={generation}
                    onChange={setGeneration}
                    options={[
                      { value: '2', label: 'Generasi 2 (UEFI)' },
                      { value: '1', label: 'Generasi 1 (BIOS)' },
                    ]}
                  />
                  <NumberInput
                    label="CPU virtual"
                    isRequired
                    value={cpuCount}
                    onChange={setCpuCount}
                    min={1}
                    max={hostLp || 240}
                    step={1}
                    description={hostLp ? `Host memiliki ${hostLp} prosesor logis` : undefined}
                  />
                </Grid>

                <Grid columns={2} gap={3}>
                  <NumberInput
                    label="Memori startup (MB)"
                    isRequired
                    value={memoryMB}
                    onChange={handleMemoryMBChange}
                    min={MEMORY_MIN_MB}
                    max={MEMORY_MAX_MB}
                    step={1}
                  />
                  <NumberInput
                    label="Ukuran disk (GB)"
                    isRequired
                    value={diskGB}
                    onChange={setDiskGB}
                    min={1}
                    max={65536}
                    step={1}
                  />
                </Grid>

                <CheckboxInput
                  label="Memori dinamis (Dynamic Memory)"
                  value={dynamicMemory}
                  onChange={handleDynamicChange}
                />

                {dynamicMemory ? (
                  <VStack gap={2}>
                    <Grid columns={2} gap={3}>
                      <NumberInput
                        label="Memori minimum (MB)"
                        value={memoryMinMB}
                        onChange={setMemoryMinMB}
                        min={MEMORY_MIN_MB}
                        max={MEMORY_MAX_MB}
                        step={1}
                      />
                      <NumberInput
                        label="Memori maksimum (MB)"
                        value={memoryMaxMB}
                        onChange={setMemoryMaxMB}
                        min={MEMORY_MIN_MB}
                        max={MEMORY_MAX_MB}
                        step={1}
                      />
                    </Grid>
                    {dynamicError ? (
                      <Banner
                        status="error"
                        title="Memori dinamis tidak valid"
                        description={dynamicError}
                      />
                    ) : null}
                  </VStack>
                ) : null}

                <TextInput
                  label="Lokasi penyimpanan"
                  value={storagePath}
                  onChange={setStoragePath}
                  placeholder="Kosongkan untuk lokasi default Hyper-V"
                  description="Folder tempat file VM dan disk virtual (VHDX) akan dibuat."
                  autoComplete="off"
                  hasSpellCheck={false}
                  width="100%"
                />

                <VStack gap={2}>
                  <Selector
                    label="Virtual switch"
                    value={switchName}
                    onChange={setSwitchName}
                    options={switchOptions}
                    isLoading={sw.loading && !sw.loaded}
                  />
                  {sw.error ? (
                    <Banner
                      status="error"
                      title="Gagal memuat daftar virtual switch"
                      description={sw.error}
                      endContent={
                        <Button
                          label="Coba lagi"
                          variant="ghost"
                          size="sm"
                          isLoading={sw.loading}
                          onClick={() => store.loadSwitches()}
                        />
                      }
                    />
                  ) : null}
                </VStack>

                <TextInput
                  label="File ISO installer (opsional)"
                  value={isoPath}
                  onChange={setIsoPath}
                  placeholder="D:\ISO\windows.iso"
                  description="ISO dipasang ke drive DVD VM. Untuk VM Generasi 2, ISO harus mendukung boot UEFI."
                  autoComplete="off"
                  hasSpellCheck={false}
                  width="100%"
                />

                <CheckboxInput
                  label="Nyalakan VM setelah dibuat"
                  value={startAfterCreate}
                  onChange={setStartAfterCreate}
                />
              </VStack>
            </form>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack gap={2} hAlign="end">
              <Button label="Batal" variant="secondary" isDisabled={busy} onClick={close} />
              <Button
                type="submit"
                form="create-form"
                label="Buat VM"
                variant="primary"
                icon={<Plus size={16} />}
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

function CheckpointDialog({ state, modal }) {
  const busy = state.modalBusy;
  const [cpName, setCpName] = useState('');
  const vm = store.findVm(modal.vmName);
  const running = vm && (vm.state === 'Running' || vm.state === 'Paused' || vm.state === 'PausedCritical');

  function handleSubmit(e) {
    e?.preventDefault();
    if (busy) return;
    store.createCheckpoint(modal.vmName, cpName.trim());
  }

  function close() {
    store.closeModal();
  }

  return (
    <Dialog
      isOpen
      onOpenChange={(open) => {
        if (!open) close();
      }}
      width={480}
      purpose="form"
    >
      <Layout
        header={<DialogHeader title="Buat Checkpoint" onOpenChange={(open) => { if (!open) close(); }} />}
        content={
          <LayoutContent>
            <form id="checkpoint-form" onSubmit={handleSubmit} noValidate>
              <VStack gap={4}>
                {modal.error ? (
                  <Banner status="error" title="Gagal membuat checkpoint" description={modal.error} />
                ) : null}
                <Text type="body">
                  Checkpoint (snapshot) akan dibuat untuk VM{' '}
                  <Text as="span" weight="semibold">{modal.vmName}</Text>.
                  {running
                    ? ' Karena VM sedang aktif, VM akan dijeda sesaat selama proses checkpoint.'
                    : ''}{' '}
                  Gunakan checkpoint sebelum perubahan berisiko (update, instalasi, migrasi).
                </Text>
                <TextInput
                  label="Nama checkpoint (opsional)"
                  value={cpName}
                  onChange={setCpName}
                  placeholder="Kosongkan untuk nama otomatis"
                  maxLength={100}
                  autoComplete="off"
                  width="100%"
                />
              </VStack>
            </form>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack gap={2} hAlign="end">
              <Button label="Batal" variant="secondary" isDisabled={busy} onClick={close} />
              <Button
                type="submit"
                form="checkpoint-form"
                label="Buat Checkpoint"
                variant="primary"
                icon={<Camera size={15} />}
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

function DeleteVmDialog({ state, modal }) {
  const busy = state.modalBusy;
  const [deleteVhds, setDeleteVhds] = useState(false);

  function close() {
    store.closeModal();
  }

  return (
    <Dialog
      isOpen
      onOpenChange={(open) => {
        if (!open) close();
      }}
      width={480}
      purpose="form"
    >
      <Layout
        header={<DialogHeader title="Hapus VM?" onOpenChange={(open) => { if (!open) close(); }} />}
        content={
          <LayoutContent>
            <VStack gap={4}>
              {modal.error ? (
                <Banner status="error" title="Gagal menghapus VM" description={modal.error} />
              ) : null}
              <Text type="body">
                VM <Text as="span" weight="semibold">{modal.vmName}</Text> beserta konfigurasinya
                akan dihapus permanen. Tindakan ini tidak dapat dibatalkan.
              </Text>
              <CheckboxInput
                label="Hapus juga file disk virtual (VHDX/VHD) milik VM"
                value={deleteVhds}
                onChange={setDeleteVhds}
                isDisabled={busy}
              />
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack gap={2} hAlign="end">
              <Button label="Batal" variant="secondary" isDisabled={busy} onClick={close} />
              <Button
                label="Hapus VM"
                variant="destructive"
                icon={<Trash2 size={15} />}
                isLoading={busy}
                isDisabled={busy}
                onClick={() => store.confirmModal(deleteVhds)}
              />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}

function ModalsContent({ state }) {
  const modal = state.modal;
  if (!modal) return null;

  if (modal.kind === 'create') return <CreateVmDialog state={state} modal={modal} />;
  if (modal.kind === 'checkpoint') {
    return <CheckpointDialog key={`${modal.vmName}`} state={state} modal={modal} />;
  }
  if (modal.kind === 'deleteVm') return <DeleteVmDialog state={state} modal={modal} />;

  const info = confirmInfoFor(modal);
  if (!info) return null;
  const description = modal.error ? `${info.description} Gagal: ${modal.error}` : info.description;

  return (
    <AlertDialog
      isOpen
      onOpenChange={(open) => {
        if (!open) store.closeModal();
      }}
      title={info.title}
      description={description}
      actionLabel={info.confirmLabel}
      actionVariant={info.danger ? 'destructive' : 'primary'}
      isActionLoading={state.modalBusy}
      cancelLabel="Batal"
      onAction={() => store.confirmModal()}
    />
  );
}

export default function Modals() {
  const modal = useStoreSelector(selectModal);
  if (!modal) return null;
  return <ModalsOpen />;
}

function ModalsOpen() {
  const state = useStoreState();
  return <ModalsContent state={state} />;
}
