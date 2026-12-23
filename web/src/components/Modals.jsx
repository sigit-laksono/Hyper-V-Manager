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
import { Spinner } from '@astryxdesign/core/Spinner';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Camera, Plus, Settings, Trash2 } from 'lucide-react';
import { store } from '../store.js';
import {
  AUTOMATIC_START_OPTIONS,
  AUTOMATIC_STOP_OPTIONS,
  BOOT_DEVICE_OPTIONS,
  CHECKPOINT_TYPE_OPTIONS,
  MEMORY_MAX_MB,
  MEMORY_MIN_MB,
  NOTES_MAX_LENGTH,
  SECURE_BOOT_TEMPLATE_OPTIONS,
} from '../constants.js';
import { ChangePasswordDialog } from './UserModals.jsx';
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
          confirmLabel: 'Kirim shutdown',
          danger: false,
        };
      case 'turnoff':
        return {
          title: 'Matikan paksa (Turn Off)?',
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
          title: 'Simpan state VM (Save)?',
          description: `VM ${name} akan dihentikan lalu state-nya disimpan ke disk (Save-VM). Setelah disimpan VM tidak berjalan; gunakan Start untuk melanjutkannya kembali.`,
          confirmLabel: 'Simpan state',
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
  if (modal.kind === 'bulkAction') {
    const names = Array.isArray(modal.vmNames) ? modal.vmNames : [];
    return {
      title: `Shutdown ${names.length} VM?`,
      description: `Perintah shutdown akan dikirim ke ${names.length} VM berikut: ${names.join(
        ', ',
      )}. Simpan pekerjaan di dalam guest terlebih dahulu bila perlu.`,
      confirmLabel: 'Kirim shutdown',
      danger: false,
    };
  }
  if (modal.kind === 'applyCheckpoint') {
    return {
      title: 'Terapkan checkpoint?',
      description: `VM ${name} akan dikembalikan ke checkpoint ${
        modal.cpLabel || 'Checkpoint'
      }. Jika VM sedang berjalan, Hyper-V akan me-restart-nya. Perubahan setelah checkpoint akan hilang.`,
      confirmLabel: 'Terapkan',
      danger: true,
    };
  }
  if (modal.kind === 'deleteCheckpoint') {
    return {
      title: 'Hapus checkpoint?',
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
  const [secureBoot, setSecureBoot] = useState(true);
  const [secureBootTemplate, setSecureBootTemplate] = useState('MicrosoftWindows');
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
    if (Number(generation) === 2) {
      payload.secureBoot = Boolean(secureBoot);
      payload.secureBootTemplate = secureBootTemplate;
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
        header={<DialogHeader title="Buat VM" onOpenChange={(open) => { if (!open) close(); }} />}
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

                <Grid columns={{ minWidth: 190, max: 2 }} gap={3}>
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

                <Grid columns={{ minWidth: 190, max: 2 }} gap={3}>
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
                    <Grid columns={{ minWidth: 190, max: 2 }} gap={3}>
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

                {generation === '2' ? (
                  <VStack gap={3}>
                    <CheckboxInput
                      label="Aktifkan Secure Boot"
                      value={secureBoot}
                      onChange={setSecureBoot}
                      description="Untuk sistem operasi Linux, gunakan template Microsoft UEFI Certificate Authority atau matikan Secure Boot."
                    />
                    <Selector
                      label="Template Secure Boot"
                      value={secureBootTemplate}
                      onChange={(value) => setSecureBootTemplate(value || 'MicrosoftWindows')}
                      options={SECURE_BOOT_TEMPLATE_OPTIONS}
                      isDisabled={!secureBoot}
                      disabledMessage="Aktifkan Secure Boot untuk memilih template."
                    />
                  </VStack>
                ) : null}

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
        header={<DialogHeader title="Buat checkpoint" onOpenChange={(open) => { if (!open) close(); }} />}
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
                label="Buat checkpoint"
                variant="primary"
                icon={<Camera size={16} />}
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
                icon={<Trash2 size={16} />}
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

function ResizeDiskDialog({ state, modal }) {
  const busy = state.modalBusy;
  const disk = modal.disk || {};
  const currentBytes = Number(disk.size) || 0;
  const currentGB = currentBytes > 0 ? currentBytes / (1024 * 1024 * 1024) : 0;
  const suggestedGB = currentGB > 0 ? Math.ceil(currentGB) + 10 : 20;
  const [sizeGB, setSizeGB] = useState(suggestedGB);
  const ctrl = `${disk.controllerType || 'Controller'} ${disk.controllerNumber ?? '?'}:${
    disk.controllerLocation ?? '?'
  }`;

  function handleSubmit(e) {
    e?.preventDefault();
    if (busy) return;
    const next = Number(sizeGB);
    if (!Number.isInteger(next) || next < 1 || next > 65536) {
      store.setModalError('Ukuran disk harus berupa angka bulat antara 1 dan 65536 GB.');
      return;
    }
    if (currentBytes > 0 && next * 1024 * 1024 * 1024 <= currentBytes) {
      store.setModalError(
        `Ukuran baru harus lebih besar dari ukuran saat ini (${currentGB.toFixed(2)} GB).`,
      );
      return;
    }
    store.resizeDisk(
      modal.vmName,
      {
        controllerType: disk.controllerType,
        controllerNumber: disk.controllerNumber,
        controllerLocation: disk.controllerLocation,
      },
      next,
    );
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
      width={520}
      purpose="form"
    >
      <Layout
        header={<DialogHeader title={`Resize disk: ${modal.vmName}`} onOpenChange={(open) => { if (!open) close(); }} />}
        content={
          <LayoutContent>
            <form id="resize-disk-form" onSubmit={handleSubmit} noValidate>
              <VStack gap={4}>
                {modal.error ? (
                  <Banner status="error" title="Gagal me-resize disk" description={modal.error} />
                ) : null}
                <Text type="body">
                  Disk <Text as="span" type="code">{ctrl}</Text> pada VM{' '}
                  <Text as="span" weight="semibold">{modal.vmName}</Text> akan diperbesar. VM wajib
                  dalam keadaan Off. Setelah resize, perluas partisi/filesystem di dalam guest agar
                  ruang tambahan terpakai.
                </Text>
                <Text type="supporting" className="mono">
                  {disk.path || '(tanpa path)'}
                </Text>
                <Text type="supporting">
                  Ukuran saat ini: {currentBytes > 0 ? `${currentGB.toFixed(2)} GB` : '-'}
                </Text>
                <NumberInput
                  label="Ukuran baru (GB)"
                  isRequired
                  value={sizeGB}
                  onChange={setSizeGB}
                  min={Math.max(1, Math.floor(currentGB) + 1)}
                  max={65536}
                  step={1}
                  description="Hyper-V hanya mendukung memperbesar disk (tidak bisa shrink)."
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
                form="resize-disk-form"
                label="Resize disk"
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

function initialConfigFrom(data) {
  const adapters = Array.isArray(data.adapters) ? data.adapters : [];
  const dvds = Array.isArray(data.dvdDrives) ? data.dvdDrives : [];
  const iso = dvds.find((d) => d && d.path);
  const bootOrder =
    Array.isArray(data.bootOrder) && data.bootOrder.length > 0
      ? [...data.bootOrder]
      : ['HardDrive', 'DvdDrive', 'Network'];
  const memoryMB = Math.max(
    MEMORY_MIN_MB,
    Math.round((Number(data.memoryStartup) || 0) / (1024 * 1024)) || 1024,
  );
  const memoryMinMB = Math.max(
    MEMORY_MIN_MB,
    Math.round((Number(data.memoryMinimum) || 0) / (1024 * 1024)) || memoryMB,
  );
  const memoryMaxMB = Math.max(
    memoryMinMB,
    Math.round((Number(data.memoryMaximum) || 0) / (1024 * 1024)) || memoryMB,
  );
  return {
    name: data.name || '',
    cpuCount: Number(data.processorCount) || 1,
    memoryMB,
    dynamicMemory: Boolean(data.dynamicMemoryEnabled),
    memoryMinMB,
    memoryMaxMB,
    notes: data.notes || '',
    automaticStartAction: data.automaticStartAction || 'StartIfRunning',
    automaticStopAction: data.automaticStopAction || 'Save',
    automaticCheckpointsEnabled: Boolean(data.automaticCheckpointsEnabled),
    checkpointType: data.checkpointType || 'Production',
    adapterName: adapters[0]?.name || '',
    switchName: adapters[0]?.switchName || '',
    isoPath: iso?.path || '',
    secureBoot: Boolean(data.secureBoot),
    secureBootTemplate: data.secureBootTemplate || 'MicrosoftWindows',
    bootOrder,
    firstBootDevice: bootOrder[0] || 'HardDrive',
    isGen2: Number(data.generation) === 2,
  };
}

function EditConfigDialog({ state, modal }) {
  const vmName = modal.vmName;
  const matched = state.details.vmName === vmName;
  const data = matched ? state.details.data : null;
  const loading = matched ? state.details.loading : true;
  const error = matched ? state.details.error : null;

  function close() {
    store.closeModal();
  }

  if (!data) {
    return (
      <Dialog
        isOpen
        onOpenChange={(open) => {
          if (!open) close();
        }}
        width={1120}
        maxHeight="calc(100dvh - 2rem)"
        purpose="form"
      >
        <Layout
          header={<DialogHeader title={`Edit konfigurasi: ${vmName}`} onOpenChange={(open) => { if (!open) close(); }} />}
          content={
            <LayoutContent>
              <VStack gap={4}>
                {error ? (
                  <Banner
                    status="error"
                    title="Gagal memuat detail VM"
                    description={error}
                    endContent={
                      <Button
                        label="Coba lagi"
                        variant="ghost"
                        size="sm"
                        isLoading={loading}
                        onClick={() => store.retryDetails()}
                      />
                    }
                  />
                ) : (
                  <HStack gap={2} vAlign="center">
                    <Spinner size="sm" />
                    <Text type="supporting">Memuat detail VM…</Text>
                  </HStack>
                )}
              </VStack>
            </LayoutContent>
          }
          footer={
            <LayoutFooter>
              <HStack gap={2} hAlign="end">
                <Button label="Tutup" variant="secondary" isDisabled={state.modalBusy} onClick={close} />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>
    );
  }

  return <EditConfigForm key={vmName} state={state} modal={modal} data={data} />;
}

function EditConfigForm({ state, modal, data }) {
  const vmName = modal.vmName;
  const busy = state.modalBusy;
  const hostLp = Number(state.state.host?.logicalProcessors) || 0;
  const [initial] = useState(() => initialConfigFrom(data));
  const liveVm = store.findVm(vmName);
  const vmState = liveVm?.state || data.state || '';
  const isOff = vmState === 'Off';
  const offMessage = 'Wajib VM Off (Mati) untuk mengubah field ini.';

  const [name, setName] = useState(initial.name);
  const [cpuCount, setCpuCount] = useState(initial.cpuCount);
  const [memoryMB, setMemoryMB] = useState(initial.memoryMB);
  const [dynamicMemory, setDynamicMemory] = useState(initial.dynamicMemory);
  const [memoryMinMB, setMemoryMinMB] = useState(initial.memoryMinMB);
  const [memoryMaxMB, setMemoryMaxMB] = useState(initial.memoryMaxMB);
  const [notes, setNotes] = useState(initial.notes);
  const [automaticStartAction, setAutomaticStartAction] = useState(initial.automaticStartAction);
  const [automaticStopAction, setAutomaticStopAction] = useState(initial.automaticStopAction);
  const [automaticCheckpointsEnabled, setAutomaticCheckpointsEnabled] = useState(
    initial.automaticCheckpointsEnabled,
  );
  const [checkpointType, setCheckpointType] = useState(initial.checkpointType);
  const [adapterName, setAdapterName] = useState(initial.adapterName);
  const [switchName, setSwitchName] = useState(initial.switchName);
  const [isoPath, setIsoPath] = useState(initial.isoPath);
  const [secureBoot, setSecureBoot] = useState(initial.secureBoot);
  const [secureBootTemplate, setSecureBootTemplate] = useState(initial.secureBootTemplate);
  const [firstBootDevice, setFirstBootDevice] = useState(initial.firstBootDevice);

  const adapters = Array.isArray(data.adapters) ? data.adapters : [];
  const adapterOptions = adapters.map((a) => ({
    value: a.name,
    label: `${a.name || 'Adapter'}${a.switchName ? ` · ${a.switchName}` : ''}`,
  }));
  if (adapterName && !adapterOptions.some((opt) => opt.value === adapterName)) {
    adapterOptions.unshift({ value: adapterName, label: adapterName });
  }
  const sw = state.switches;
  const switchOptions = [
    { value: '', label: 'Tidak terhubung (disconnect)' },
    ...(sw.list || []).map((s) => ({
      value: s.name,
      label: `${s.name}${s.switchType ? ` (${s.switchType})` : ''}`,
    })),
  ];
  if (switchName && !switchOptions.some((opt) => opt.value === switchName)) {
    switchOptions.push({ value: switchName, label: `${switchName} (tidak ada di daftar)` });
  }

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
      const mem = Number(memoryMB) || initial.memoryMB;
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
    const nextName = name.trim();
    if (!nextName) {
      store.setModalError('Nama VM wajib diisi.');
      return;
    }
    const startupMB = Number(memoryMB);
    if (
      !Number.isFinite(startupMB) ||
      startupMB < MEMORY_MIN_MB ||
      startupMB > MEMORY_MAX_MB ||
      !Number.isInteger(startupMB)
    ) {
      store.setModalError(
        `Memori startup tidak valid (angka bulat antara ${MEMORY_MIN_MB} dan ${MEMORY_MAX_MB} MB).`,
      );
      return;
    }
    if (dynamicMemory) {
      const message = validateDynamicMemory(startupMB, memoryMinMB, memoryMaxMB);
      if (message) {
        store.setModalError(message);
        return;
      }
    }

    const patch = {};
    if (Number(cpuCount) !== initial.cpuCount) patch.cpuCount = Number(cpuCount);
    if (startupMB !== initial.memoryMB) patch.memoryMB = startupMB;
    if (dynamicMemory !== initial.dynamicMemory) patch.dynamicMemory = dynamicMemory;
    if (dynamicMemory) {
      if (Number(memoryMinMB) !== initial.memoryMinMB) patch.memoryMinMB = Number(memoryMinMB);
      if (Number(memoryMaxMB) !== initial.memoryMaxMB) patch.memoryMaxMB = Number(memoryMaxMB);
    }
    const nextNotes = notes.trim();
    if (nextNotes !== initial.notes.trim()) patch.notes = nextNotes;
    if (automaticStartAction !== initial.automaticStartAction) {
      patch.automaticStartAction = automaticStartAction;
    }
    if (automaticStopAction !== initial.automaticStopAction) {
      patch.automaticStopAction = automaticStopAction;
    }
    if (automaticCheckpointsEnabled !== initial.automaticCheckpointsEnabled) {
      patch.automaticCheckpointsEnabled = automaticCheckpointsEnabled;
    }
    if (checkpointType !== initial.checkpointType) patch.checkpointType = checkpointType;
    if (adapterName !== initial.adapterName || switchName !== initial.switchName) {
      if (adapterName) patch.adapterName = adapterName;
      patch.switchName = switchName;
    }
    const nextIso = isoPath.trim();
    if (nextIso !== initial.isoPath.trim()) patch.isoPath = nextIso;
    if (initial.isGen2) {
      if (secureBoot !== initial.secureBoot) patch.secureBoot = secureBoot;
      if (secureBoot && secureBootTemplate !== initial.secureBootTemplate) {
        patch.secureBootTemplate = secureBootTemplate;
      }
      if (firstBootDevice !== initial.firstBootDevice) {
        const rest = initial.bootOrder.filter((device) => device !== firstBootDevice);
        patch.bootOrder = [firstBootDevice, ...rest];
      }
    }
    if (nextName !== initial.name) patch.renameTo = nextName;

    if (Object.keys(patch).length === 0) {
      store.setModalError('Tidak ada perubahan yang diminta.');
      return;
    }
    store.updateVmConfig(vmName, patch);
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
      width={1120}
      maxHeight="calc(100dvh - 2rem)"
      purpose="form"
    >
      <Layout
        header={
          <DialogHeader
            title={`Edit konfigurasi: ${vmName}`}
            onOpenChange={(open) => {
              if (!open) close();
            }}
          />
        }
        content={
          <LayoutContent>
            <form id="config-form" onSubmit={handleSubmit} noValidate>
              <VStack gap={4}>
                {modal.error ? (
                  <Banner
                    status="error"
                    title="Gagal memperbarui konfigurasi"
                    description={modal.error}
                  />
                ) : null}
                {!isOff ? (
                  <Banner
                    status="warning"
                    title={`VM berstatus ${vmState}`}
                    description="CPU, memori, nama VM, Secure Boot, dan urutan boot hanya dapat diubah saat VM Off. Field lain tetap dapat diubah."
                  />
                ) : null}

                <Grid columns={{ minWidth: 300, max: 2 }} gap={6} align="start" width="100%" className="vm-detail-grid">
                  <VStack gap={5} className="vm-detail-col">
                    <VStack gap={3}>
                      <Text weight="semibold">Umum</Text>
                      <TextInput
                        label="Nama VM"
                        value={name}
                        onChange={setName}
                        isDisabled={!isOff}
                        disabledMessage={!isOff ? offMessage : undefined}
                        description={'Rename VM. Tanpa karakter \\ / : * ? " < > |'}
                        maxLength={100}
                        autoComplete="off"
                        hasSpellCheck={false}
                        width="100%"
                      />
                      <TextArea
                        label="Catatan"
                        value={notes}
                        onChange={setNotes}
                        rows={3}
                        maxLength={NOTES_MAX_LENGTH}
                        placeholder="Catatan operasional VM"
                        width="100%"
                      />
                    </VStack>

                    <VStack gap={3}>
                      <Text weight="semibold">CPU &amp; Memori</Text>
                      <Grid columns={{ minWidth: 190, max: 2 }} gap={3}>
                        <NumberInput
                          label="CPU virtual"
                          isRequired
                          value={cpuCount}
                          onChange={setCpuCount}
                          min={1}
                          max={hostLp || 240}
                          step={1}
                          isDisabled={!isOff}
                          disabledMessage={!isOff ? offMessage : undefined}
                          description={hostLp ? `Host memiliki ${hostLp} prosesor logis` : undefined}
                        />
                        <NumberInput
                          label="Memori startup (MB)"
                          isRequired
                          value={memoryMB}
                          onChange={handleMemoryMBChange}
                          min={MEMORY_MIN_MB}
                          max={MEMORY_MAX_MB}
                          step={1}
                          isDisabled={!isOff}
                          disabledMessage={!isOff ? offMessage : undefined}
                        />
                      </Grid>
                      <CheckboxInput
                        label="Memori dinamis (Dynamic Memory)"
                        value={dynamicMemory}
                        onChange={handleDynamicChange}
                        isDisabled={!isOff}
                        disabledMessage={!isOff ? offMessage : undefined}
                      />
                      {dynamicMemory ? (
                        <VStack gap={2}>
                          <Grid columns={{ minWidth: 190, max: 2 }} gap={3}>
                            <NumberInput
                              label="Memori minimum (MB)"
                              value={memoryMinMB}
                              onChange={setMemoryMinMB}
                              min={MEMORY_MIN_MB}
                              max={MEMORY_MAX_MB}
                              step={1}
                              isDisabled={!isOff}
                              disabledMessage={!isOff ? offMessage : undefined}
                            />
                            <NumberInput
                              label="Memori maksimum (MB)"
                              value={memoryMaxMB}
                              onChange={setMemoryMaxMB}
                              min={MEMORY_MIN_MB}
                              max={MEMORY_MAX_MB}
                              step={1}
                              isDisabled={!isOff}
                              disabledMessage={!isOff ? offMessage : undefined}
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
                    </VStack>
                  </VStack>
                  <VStack gap={5} className="vm-detail-col">
                    <VStack gap={3}>
                      <Text weight="semibold">Otomatisasi &amp; Checkpoint</Text>
                      <Grid columns={{ minWidth: 190, max: 2 }} gap={3}>
                        <Selector
                          label="Aksi start otomatis"
                          value={automaticStartAction}
                          onChange={(value) => setAutomaticStartAction(value || 'None')}
                          options={AUTOMATIC_START_OPTIONS}
                        />
                        <Selector
                          label="Aksi stop otomatis"
                          value={automaticStopAction}
                          onChange={(value) => setAutomaticStopAction(value || 'Save')}
                          options={AUTOMATIC_STOP_OPTIONS}
                        />
                      </Grid>
                      <Grid columns={{ minWidth: 190, max: 2 }} gap={3}>
                        <Selector
                          label="Jenis checkpoint"
                          value={checkpointType}
                          onChange={(value) => setCheckpointType(value || 'Production')}
                          options={CHECKPOINT_TYPE_OPTIONS}
                        />
                        <CheckboxInput
                          label="Checkpoint otomatis"
                          value={automaticCheckpointsEnabled}
                          onChange={setAutomaticCheckpointsEnabled}
                        />
                      </Grid>
                    </VStack>

                    <VStack gap={3}>
                      <Text weight="semibold">Jaringan &amp; ISO</Text>
                      <Grid columns={{ minWidth: 190, max: 2 }} gap={3}>
                        <Selector
                          label="Adapter jaringan"
                          value={adapterName}
                          onChange={(value) => setAdapterName(value || '')}
                          options={adapterOptions}
                          isDisabled={!adapters.length}
                          disabledMessage={!adapters.length ? 'VM tidak memiliki adapter jaringan.' : undefined}
                        />
                        <Selector
                          label="Virtual switch"
                          value={switchName}
                          onChange={(value) => setSwitchName(value || '')}
                          options={switchOptions}
                          isLoading={sw.loading && !sw.loaded}
                          isDisabled={!adapters.length}
                          disabledMessage={!adapters.length ? 'VM tidak memiliki adapter jaringan.' : undefined}
                        />
                      </Grid>
                      <TextInput
                        label="File ISO installer"
                        value={isoPath}
                        onChange={setIsoPath}
                        placeholder="D:\ISO\windows.iso"
                        description="Kosongkan untuk melepas ISO dari drive DVD."
                        autoComplete="off"
                        hasSpellCheck={false}
                        width="100%"
                      />
                    </VStack>

                    {initial.isGen2 ? (
                      <VStack gap={3}>
                        <Text weight="semibold">Firmware / Boot (Generasi 2)</Text>
                        <CheckboxInput
                          label="Aktifkan Secure Boot"
                          value={secureBoot}
                          onChange={setSecureBoot}
                          isDisabled={!isOff}
                          disabledMessage={!isOff ? offMessage : undefined}
                          description="Untuk Linux, pilih template Microsoft UEFI Certificate Authority atau matikan Secure Boot."
                        />
                        <Grid columns={{ minWidth: 190, max: 2 }} gap={3}>
                          <Selector
                            label="Template Secure Boot"
                            value={secureBootTemplate}
                            onChange={(value) => setSecureBootTemplate(value || 'MicrosoftWindows')}
                            options={SECURE_BOOT_TEMPLATE_OPTIONS}
                            isDisabled={!isOff || !secureBoot}
                            disabledMessage={
                              !isOff ? offMessage : !secureBoot ? 'Aktifkan Secure Boot untuk memilih template.' : undefined
                            }
                          />
                          <Selector
                            label="Perangkat boot pertama"
                            value={firstBootDevice}
                            onChange={(value) => setFirstBootDevice(value || 'HardDrive')}
                            options={BOOT_DEVICE_OPTIONS}
                            isDisabled={!isOff}
                            disabledMessage={!isOff ? offMessage : undefined}
                          />
                        </Grid>
                      </VStack>
                    ) : null}
                  </VStack>
                </Grid>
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
                form="config-form"
                label="Simpan perubahan"
                variant="primary"
                icon={<Settings size={16} />}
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

function ModalsContent({ state }) {
  const modal = state.modal;
  if (!modal) return null;

  if (modal.kind === 'create') return <CreateVmDialog state={state} modal={modal} />;
  if (modal.kind === 'checkpoint') {
    return <CheckpointDialog key={`${modal.vmName}`} state={state} modal={modal} />;
  }
  if (modal.kind === 'config') return <EditConfigDialog state={state} modal={modal} />;
  if (modal.kind === 'deleteVm') return <DeleteVmDialog state={state} modal={modal} />;
  if (modal.kind === 'resizeDisk') {
    return <ResizeDiskDialog key={`${modal.vmName}-${modal.disk?.controllerType}-${modal.disk?.controllerNumber}-${modal.disk?.controllerLocation}`} state={state} modal={modal} />;
  }
  if (modal.kind === 'changePassword') {
    return <ChangePasswordDialog state={state} modal={modal} />;
  }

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



