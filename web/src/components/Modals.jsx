import { useEffect, useRef, useState } from 'react';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Collapsible } from '@astryxdesign/core/Collapsible';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Divider } from '@astryxdesign/core/Divider';
import { Grid } from '@astryxdesign/core/Grid';
import { Layout, LayoutContent, LayoutFooter, HStack, VStack } from '@astryxdesign/core/Layout';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Selector } from '@astryxdesign/core/Selector';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Camera, Plus, Trash2 } from 'lucide-react';
import { store } from '../store.js';
import {
  CLOUD_INIT_PASSWORD_MIN_LENGTH,
  deriveCloudInitHostname,
  generateCloudInitPassword,
  validateCloudInitForm,
} from '../cloudInit.js';
import {
  AUTOMATIC_START_OPTIONS,
  AUTOMATIC_STOP_OPTIONS,
  BOOT_DEVICE_OPTIONS,
  CHECKPOINT_TYPE_OPTIONS,
  MAX_NETWORK_ADAPTERS,
  MEMORY_MAX_MB,
  MEMORY_MIN_MB,
  NOTES_MAX_LENGTH,
  SECURE_BOOT_TEMPLATE_OPTIONS,
} from '../constants.js';
import { ChangePasswordDialog } from './UserModals.jsx';
import { useStoreSelector, useStoreState } from './useStoreState.js';

const selectModal = (state) => state.modal;

function confirmInfoFor(modal) {
  const name = modal.vmName;
  if (modal.kind === 'action') {
    switch (modal.action) {
      case 'shutdown':
        return {
          title: 'Shutdown VM?',
          description: `A shutdown command will be sent to the guest operating system in ${name}. Save any work in the guest first if needed.`,
          confirmLabel: 'Send shutdown',
          danger: false,
        };
      case 'turnoff':
        return {
          title: 'Force power off (Turn Off)?',
          description: `${name} will power off immediately without a guest shutdown. Unsaved data may be lost.`,
          confirmLabel: 'Turn Off',
          danger: true,
        };
      case 'restart':
        return {
          title: 'Restart VM?',
          description: `${name} will shut down cleanly and start again. Services in the VM will stop briefly.`,
          confirmLabel: 'Restart',
          danger: true,
        };
      case 'reset':
        return {
          title: 'Reset VM?',
          description: `Resetting ${name} is like pressing a physical reset button. The guest operating system can't shut down first. Unsaved data may be lost.`,
          confirmLabel: 'Reset',
          danger: true,
        };
      case 'save':
        return {
          title: 'Save VM state (Save)?',
          description: `${name} will stop and its state will be saved to disk (Save-VM). The VM won't run until you use Start to resume it.`,
          confirmLabel: 'Save state',
          danger: false,
        };
      default:
        return {
          title: 'Continue?',
          description: `${modal.action} will run on ${name}.`,
          confirmLabel: 'Continue',
          danger: false,
        };
    }
  }
  if (modal.kind === 'bulkAction') {
    const names = Array.isArray(modal.vmNames) ? modal.vmNames : [];
    return {
      title: `Shutdown ${names.length} VMs?`,
      description: `A shutdown command will be sent to these ${names.length} VMs: ${names.join(
        ', ',
      )}. Save any work in the guests first if needed.`,
      confirmLabel: 'Send shutdown',
      danger: false,
    };
  }
  if (modal.kind === 'applyCheckpoint') {
    return {
      title: 'Apply checkpoint?',
      description: `${name} will revert to checkpoint ${
        modal.cpLabel || 'Checkpoint'
      }. If the VM is running, Hyper-V will restart it. Changes made after the checkpoint will be lost.`,
      confirmLabel: 'Apply',
      danger: true,
    };
  }
  if (modal.kind === 'deleteCheckpoint') {
    return {
      title: 'Delete checkpoint?',
      description: `Checkpoint ${
        modal.cpLabel || 'Checkpoint'
      } will be deleted from ${name}. Its disk data will be merged or discarded and can't be recovered.`,
      confirmLabel: 'Delete',
      danger: true,
    };
  }
  return null;
}

function validateDynamicMemoryEn(memoryMB, memoryMinMB, memoryMaxMB) {
  const mem = Number(memoryMB);
  const min = Number(memoryMinMB);
  const max = Number(memoryMaxMB);
  if (!Number.isInteger(min) || !Number.isInteger(max)) {
    return 'Minimum and maximum memory must be whole numbers (MB).';
  }
  if (min < MEMORY_MIN_MB) return `Minimum memory must be at least ${MEMORY_MIN_MB} MB.`;
  if (max > MEMORY_MAX_MB) return `Maximum memory can't exceed ${MEMORY_MAX_MB} MB.`;
  if (max < min) return 'Maximum memory must be greater than or equal to minimum memory.';
  if (!Number.isInteger(mem) || mem < min || mem > max) {
    return 'Startup memory must be between minimum and maximum memory.';
  }
  return '';
}

function CreateVmDialog({ state }) {
  const modal = state.modal;
  const busy = state.modalBusy;
  const hostLp = Number(state.state.host?.logicalProcessors) || 0;
  const defaultCpu = Math.max(1, Math.min(2, hostLp || 2));

  const [vmName, setVmName] = useState('');
  const [imageId, setImageId] = useState(modal.imageId || '');
  const [imageTouched, setImageTouched] = useState(Boolean(modal.imageId));
  const [hostname, setHostname] = useState('');
  const [hostnameTouched, setHostnameTouched] = useState(false);
  const [username, setUsername] = useState('ubuntu');
  const [sshKeyText, setSshKeyText] = useState('');
  const [useSshKey, setUseSshKey] = useState(false);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [generation, setGeneration] = useState('2');
  const [cpuCount, setCpuCount] = useState(defaultCpu);
  const [memoryMB, setMemoryMB] = useState(4096);
  const [diskGB, setDiskGB] = useState(60);
  const [dynamicMemory, setDynamicMemory] = useState(true);
  const [memoryMinMB, setMemoryMinMB] = useState(1024);
  const [memoryMaxMB, setMemoryMaxMB] = useState(8192);
  const [networkAdapters, setNetworkAdapters] = useState([{ switchName: '' }]);
  const [isoPath, setIsoPath] = useState('');
  const [secureBoot, setSecureBoot] = useState(true);
  const [secureBootTemplate, setSecureBootTemplate] = useState('MicrosoftWindows');
  const [startAfterCreate, setStartAfterCreate] = useState(true);
  const [isAdvancedOpen, setIsAdvancedOpen] = useState(false);
  const nameRef = useRef(null);

  function handleGeneratePassword() {
    try {
      const next = generateCloudInitPassword(16);
      setPassword(next);
      setShowPassword(true);
    } catch (err) {
      store.setModalError(err.message || "Couldn't generate a password.");
    }
  }

  const sw = state.switches;
  const images = state.images;
  const selectedImage = images.list.find((image) => image.id === imageId) || null;
  const switchOptions = [
    { value: '', label: 'Not connected' },
    ...(sw.list || []).map((s) => ({
      value: s.name,
      label: `${s.name}${s.switchType ? ` (${s.switchType})` : ''}`,
    })),
  ];
  const imageOptions = [
    { value: '', label: 'Blank disk (manual install)' },
    ...(images.list || []).map((image) => ({
      value: image.id,
      label: `${image.name}${image.diskSizeGB ? ` (${image.diskSizeGB} GB)` : ''}`,
    })),
  ];

  useEffect(() => {
    if (imageTouched || imageId || images.list.length === 0) return;
    const first = images.list[0];
    setImageId(first.id);
    setGeneration('2');
    setSecureBoot(true);
    setSecureBootTemplate('MicrosoftUEFICertificateAuthority');
    setDiskGB((prev) => Math.max(Number(prev) || 0, first.diskSizeGB || 60));
  }, [images.list, imageId, imageTouched]);

  useEffect(() => {
    if (!imageId) {
      setSecureBootTemplate('MicrosoftWindows');
      return;
    }
    const image = images.list.find((item) => item.id === imageId);
    if (!image) return;
    setGeneration('2');
    setSecureBoot(true);
    setSecureBootTemplate('MicrosoftUEFICertificateAuthority');
    setDiskGB((prev) => Math.max(Number(prev) || 0, image.diskSizeGB || 60));
    setIsoPath('');
  }, [imageId, images.list]);

  useEffect(() => {
    if (hostnameTouched) return;
    setHostname(vmName.trim() ? deriveCloudInitHostname(vmName) : '');
  }, [vmName, hostnameTouched]);

  function handleImageChange(value) {
    setImageTouched(true);
    setImageId(value || '');
  }

  function updateAdapterSwitch(index, value) {
    setNetworkAdapters((prev) =>
      prev.map((item, i) => (i === index ? { ...item, switchName: value || '' } : item)),
    );
  }

  function addNetworkAdapter() {
    setNetworkAdapters((prev) =>
      prev.length >= MAX_NETWORK_ADAPTERS ? prev : [...prev, { switchName: '' }],
    );
  }

  function removeNetworkAdapter(index) {
    setNetworkAdapters((prev) =>
      prev.length <= 1 ? prev : prev.filter((_, i) => i !== index),
    );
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
    ? validateDynamicMemoryEn(memoryMB, memoryMinMB, memoryMaxMB)
    : '';

  function handleSubmit(e) {
    e?.preventDefault();
    if (busy) return;
    const name = vmName.trim();
    if (!name) {
      store.setModalError('Enter a VM name.');
      nameRef.current?.focus();
      return;
    }
    const startupMB = Number(memoryMB);
    if (
      !Number.isFinite(startupMB) ||
      startupMB < MEMORY_MIN_MB ||
      startupMB > MEMORY_MAX_MB
    ) {
      store.setModalError(`Memory must be between ${MEMORY_MIN_MB} and ${MEMORY_MAX_MB} MB.`);
      return;
    }
    if (!Number.isInteger(startupMB)) {
      store.setModalError('Memory must be a whole number (MB).');
      return;
    }
    if (selectedImage && Number(diskGB) < selectedImage.diskSizeGB) {
      store.setModalError(`Disk must be at least ${selectedImage.diskSizeGB} GB for this image.`);
      return;
    }
    const dynamicMessage = dynamicMemory
      ? validateDynamicMemoryEn(startupMB, memoryMinMB, memoryMaxMB)
      : '';
    if (dynamicMessage) {
      setIsAdvancedOpen(true);
      store.setModalError(dynamicMessage);
      return;
    }
    let cloudInit = null;
    if (selectedImage) {
      const cloudInitResult = validateCloudInitForm({
        vmName: name,
        hostname,
        username,
        authMethod: useSshKey ? 'ssh' : 'password',
        password,
        sshKeyText,
      });
      if (cloudInitResult.error) {
        store.setModalError(cloudInitResult.error);
        return;
      }
      cloudInit = cloudInitResult.values;
      setHostname(cloudInit.hostname);
    }
    const payload = {
      name,
      generation: selectedImage ? 2 : Number(generation),
      cpuCount: Number(cpuCount),
      memoryMB: startupMB,
      diskGB: Number(diskGB),
      dynamicMemory,
      imageId: selectedImage ? selectedImage.id : '',
      networkAdapters: networkAdapters.map((adapter) => ({ switchName: adapter.switchName || '' })),
      isoPath: selectedImage ? '' : isoPath.trim(),
      startAfterCreate: Boolean(startAfterCreate),
    };
    if (cloudInit) payload.cloudInit = cloudInit;
    if (dynamicMemory) {
      payload.memoryMinMB = Number(memoryMinMB);
      payload.memoryMaxMB = Number(memoryMaxMB);
    }
    if (payload.generation === 2) {
      payload.secureBoot = selectedImage ? true : Boolean(secureBoot);
      payload.secureBootTemplate = selectedImage
        ? 'MicrosoftUEFICertificateAuthority'
        : secureBootTemplate;
    }
    store.createVm(payload);
  }

  function close() {
    store.closeModal();
  }

  const advancedSummary = [
    generation === '2' ? (secureBoot ? 'Secure Boot on' : 'Secure Boot off') : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Dialog
      isOpen
      onOpenChange={(open) => {
        if (!open) close();
      }}
      width={680}
      purpose="form"
    >
      <Layout
        header={
          <DialogHeader
            title="Create VM"
            onOpenChange={(open) => {
              if (!open) close();
            }}
          />
        }
        content={
          <LayoutContent>
            <form id="create-form" onSubmit={handleSubmit} noValidate>
              <VStack gap={5}>
                {modal.error ? <Banner status="error" title={modal.error} /> : null}

                <FormSection title="Source">
                  <Selector
                    label="Image"
                    value={imageId}
                    onChange={handleImageChange}
                    options={imageOptions}
                    isLoading={images.loading && !images.loaded}
                  />
                  {images.error ? (
                    <Banner
                      status="error"
                      title="Couldn't load images"
                      description={images.error}
                      endContent={
                        <Button
                          label="Retry"
                          variant="ghost"
                          size="sm"
                          isLoading={images.loading}
                          onClick={() => store.loadImages()}
                        />
                      }
                    />
                  ) : null}
                  {selectedImage ? (
                    <Text type="supporting">
                      {`Copies ${selectedImage.name}. The master image stays unchanged.`}
                    </Text>
                  ) : null}
                </FormSection>

                <FormSection title="Identity">

                  <TextInput
                    ref={nameRef}
                    label="Name"
                    value={vmName}
                    onChange={setVmName}
                    placeholder="Web-Server-02"
                    maxLength={100}
                    autoComplete="off"
                    hasSpellCheck={false}
                    isRequired
                    width="100%"
                  />

                  {selectedImage ? (
                    <TextInput
                      label="Hostname"
                      value={hostname}
                      onChange={(value) => {
                        setHostnameTouched(true);
                        setHostname(value);
                      }}
                      placeholder="web-server-02"
                      maxLength={63}
                      autoComplete="off"
                      hasSpellCheck={false}
                      isRequired
                      description="Lowercase letters, digits, and hyphens."
                      width="100%"
                    />
                  ) : null}
                </FormSection>

                {selectedImage ? (
                  <FormSection title="Linux access">
                    <Text type="supporting">
                      {useSshKey
                        ? 'Creates a sudo user with your SSH key; SSH password login is disabled.'
                        : 'Creates a sudo user with this password; SSH password login is enabled.'}
                    </Text>
                    <TextInput
                      label="Username"
                      value={username}
                      onChange={setUsername}
                      placeholder="ubuntu"
                      maxLength={32}
                      autoComplete="off"
                      hasSpellCheck={false}
                      isRequired
                      width="100%"
                    />
                    <CheckboxInput
                      label="Use SSH public key instead of password"
                      value={useSshKey}
                      onChange={setUseSshKey}
                    />
                    {useSshKey ? (
                      <TextArea
                        label="SSH public key"
                        value={sshKeyText}
                        onChange={setSshKeyText}
                        placeholder="ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAA... you@example.com"
                        rows={4}
                        maxLength={20000}
                        hasSpellCheck={false}
                        autoComplete="off"
                        isRequired
                        description="Paste the contents of your .pub file. Multiple keys can be placed on separate lines."
                        width="100%"
                      />
                    ) : (
                      <VStack gap={3}>
                        <TextInput
                          label="Password"
                          type={showPassword ? 'text' : 'password'}
                          value={password}
                          onChange={setPassword}
                          autoComplete="new-password"
                          hasSpellCheck={false}
                          isRequired
                          description={`Used for SSH and sudo. Minimum ${CLOUD_INIT_PASSWORD_MIN_LENGTH} characters.`}
                          width="100%"
                        />
                        <HStack gap={3} vAlign="center" wrap="wrap">
                          <Button
                            label={password ? 'Regenerate password' : 'Generate password'}
                            variant="secondary"
                            size="sm"
                            onClick={handleGeneratePassword}
                          />
                          <CheckboxInput
                            label="Show password"
                            value={showPassword}
                            onChange={setShowPassword}
                          />
                        </HStack>
                      </VStack>
                    )}
                  </FormSection>
                ) : null}

                <FormSection title="Resources">
                  <Grid columns={{ minWidth: 150, max: selectedImage ? 3 : 2 }} gap={3}>
                  {selectedImage ? null : (
                    <Selector
                      label="Generation"
                      value={generation}
                      onChange={setGeneration}
                      options={[
                        { value: '2', label: 'Gen 2 (UEFI)' },
                        { value: '1', label: 'Gen 1 (BIOS)' },
                      ]}
                    />
                  )}
                  <NumberInput
                    label="vCPU"
                    value={cpuCount}
                    onChange={setCpuCount}
                    min={1}
                    max={hostLp || 240}
                    step={1}
                  />
                  <NumberInput
                    label="Memory (MB)"
                    value={memoryMB}
                    onChange={handleMemoryMBChange}
                    min={MEMORY_MIN_MB}
                    max={MEMORY_MAX_MB}
                    step={1}
                  />
                  <NumberInput
                    label="Disk (GB)"
                    value={diskGB}
                    onChange={setDiskGB}
                    min={selectedImage?.diskSizeGB || 1}
                    max={65536}
                    step={1}
                  />
                  </Grid>
                  <VStack gap={2}>
                    <CheckboxInput
                      label="Dynamic memory"
                      value={dynamicMemory}
                      onChange={handleDynamicChange}
                      description={
                        dynamicMemory
                          ? 'Hyper-V grows or shrinks RAM between minimum and maximum as the guest needs it.'
                          : 'VM gets a fixed amount of RAM equal to startup memory.'
                      }
                    />
                    {dynamicMemory ? (
                      <VStack gap={2}>
                        <Grid columns={{ minWidth: 150, max: 2 }} gap={3}>
                          <NumberInput
                            label="Minimum (MB)"
                            value={memoryMinMB}
                            onChange={setMemoryMinMB}
                            min={MEMORY_MIN_MB}
                            max={MEMORY_MAX_MB}
                            step={1}
                          />
                          <NumberInput
                            label="Maximum (MB)"
                            value={memoryMaxMB}
                            onChange={setMemoryMaxMB}
                            min={MEMORY_MIN_MB}
                            max={MEMORY_MAX_MB}
                            step={1}
                          />
                        </Grid>
                        {dynamicError ? <Banner status="error" title={dynamicError} /> : null}
                      </VStack>
                    ) : null}
                  </VStack>
                </FormSection>

                <FormSection title="Network">
                  <VStack gap={3}>
                    {networkAdapters.map((adapter, index) => (
                      <HStack key={index} gap={2} vAlign="end">
                        <Selector
                          label={`Network adapter ${index + 1}`}
                          value={adapter.switchName}
                          onChange={(value) => updateAdapterSwitch(index, value)}
                          options={switchOptions}
                          isLoading={sw.loading && !sw.loaded}
                          width="100%"
                        />
                        {networkAdapters.length > 1 ? (
                          <Button
                            label="Remove"
                            variant="ghost"
                            size="sm"
                            icon={<Trash2 size={16} />}
                            onClick={() => removeNetworkAdapter(index)}
                          />
                        ) : null}
                      </HStack>
                    ))}
                    <HStack gap={2} vAlign="center" wrap="wrap">
                      <Button
                        label="Add network adapter"
                        variant="secondary"
                        size="sm"
                        icon={<Plus size={16} />}
                        isDisabled={networkAdapters.length >= MAX_NETWORK_ADAPTERS}
                        onClick={addNetworkAdapter}
                      />
                      {networkAdapters.length >= MAX_NETWORK_ADAPTERS ? (
                        <Text type="supporting">{`Maximum ${MAX_NETWORK_ADAPTERS} adapters.`}</Text>
                      ) : null}
                    </HStack>
                    {sw.error ? (
                      <Banner
                        status="error"
                        title="Couldn't load virtual switches"
                        description={sw.error}
                        endContent={
                          <Button
                            label="Retry"
                            variant="ghost"
                            size="sm"
                            isLoading={sw.loading}
                            onClick={() => store.loadSwitches()}
                          />
                        }
                      />
                    ) : null}
                  </VStack>
                </FormSection>

                {!selectedImage ? (
                  <TextInput
                    label="Installer ISO"
                    value={isoPath}
                    onChange={setIsoPath}
                    placeholder="Optional, e.g. D:\ISO\windows.iso"
                    autoComplete="off"
                    hasSpellCheck={false}
                    width="100%"
                  />
                ) : null}

                <Collapsible
                  isOpen={isAdvancedOpen}
                  onOpenChange={setIsAdvancedOpen}
                  trigger={
                    <HStack gap={2} vAlign="baseline" wrap="wrap">
                      <Text as="span" weight="medium">
                        Advanced
                      </Text>
                      <Text as="span" type="supporting">
                        {advancedSummary}
                      </Text>
                    </HStack>
                  }
                >
                  <VStack gap={4} className="create-advanced">
                    {generation === '2' ? (
                      <VStack gap={3}>
                        <CheckboxInput
                          label="Secure Boot"
                          value={secureBoot}
                          onChange={setSecureBoot}
                          isDisabled={Boolean(selectedImage)}
                          description="For Linux, use the UEFI Certificate Authority template."
                        />
                        <Selector
                          label="Secure Boot template"
                          value={secureBootTemplate}
                          onChange={(value) => setSecureBootTemplate(value || 'MicrosoftWindows')}
                          options={SECURE_BOOT_TEMPLATE_OPTIONS}
                          isDisabled={Boolean(selectedImage) || !secureBoot}
                          disabledMessage={
                            selectedImage
                              ? 'Linux images use the Microsoft UEFI Certificate Authority template automatically.'
                              : 'Turn on Secure Boot to pick a template.'
                          }
                        />
                      </VStack>
                    ) : null}
                  </VStack>
                </Collapsible>
              </VStack>
            </form>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
              <CheckboxInput
                label={selectedImage ? 'Start and provision after creation' : 'Start after creation'}
                value={startAfterCreate}
                onChange={setStartAfterCreate}
              />
              <HStack gap={2}>
                <Button label="Cancel" variant="secondary" isDisabled={busy} onClick={close} />
                <Button
                  type="submit"
                  form="create-form"
                  label={selectedImage ? 'Deploy VM' : 'Create VM'}
                  variant="primary"
                  icon={<Plus size={16} />}
                  isLoading={busy}
                  isDisabled={busy}
                />
              </HStack>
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
      width={440}
      purpose="form"
    >
      <Layout
        header={
          <DialogHeader
            title="Create checkpoint"
            onOpenChange={(open) => {
              if (!open) close();
            }}
          />
        }
        content={
          <LayoutContent>
            <form id="checkpoint-form" onSubmit={handleSubmit} noValidate>
              <VStack gap={4}>
                {modal.error ? <Banner status="error" title={modal.error} /> : null}
                <Text type="supporting">
                  {`Snapshot of ${modal.vmName}.${
                    running ? ' The VM pauses briefly while it is taken.' : ''
                  }`}
                </Text>
                <TextInput
                  label="Name"
                  value={cpName}
                  onChange={setCpName}
                  placeholder="Auto-generated if empty"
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
              <Button label="Cancel" variant="secondary" isDisabled={busy} onClick={close} />
              <Button
                type="submit"
                form="checkpoint-form"
                label="Create checkpoint"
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
        header={<DialogHeader title="Delete VM?" onOpenChange={(open) => { if (!open) close(); }} />}
        content={
          <LayoutContent>
            <VStack gap={4}>
              {modal.error ? (
                <Banner status="error" title="Couldn't delete VM" description={modal.error} />
              ) : null}
              <Text type="body">
                VM <Text as="span" weight="semibold">{modal.vmName}</Text> and its configuration will be
                permanently deleted. This can't be undone.
              </Text>
              <CheckboxInput
                label="Also delete the VM's virtual disk files (VHDX/VHD)"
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
              <Button label="Cancel" variant="secondary" isDisabled={busy} onClick={close} />
              <Button
                label="Delete VM"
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
  const path = String(disk.path || '');
  const sep = Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/'));
  const fileName = sep >= 0 ? path.slice(sep + 1) : path || '(no path)';
  const ctrl = `${disk.controllerType || 'Controller'} ${disk.controllerNumber ?? '?'}:${
    disk.controllerLocation ?? '?'
  }`;
  const currentText = currentBytes > 0 ? `${currentGB.toFixed(1)} GB` : '-';

  function handleSubmit(e) {
    e?.preventDefault();
    if (busy) return;
    const next = Number(sizeGB);
    if (!Number.isInteger(next) || next < 1 || next > 65536) {
      store.setModalError('Size must be a whole number between 1 and 65536 GB.');
      return;
    }
    if (currentBytes > 0 && next * 1024 * 1024 * 1024 <= currentBytes) {
      store.setModalError(`New size must be larger than ${currentText}.`);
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
      width={480}
      purpose="form"
    >
      <Layout
        header={
          <DialogHeader
            title="Resize disk"
            onOpenChange={(open) => {
              if (!open) close();
            }}
          />
        }
        content={
          <LayoutContent>
            <form id="resize-disk-form" onSubmit={handleSubmit} noValidate>
              <VStack gap={4}>
                {modal.error ? <Banner status="error" title={modal.error} /> : null}
                <VStack gap={0.5}>
                  <Text weight="medium" className="mono" maxLines={1}>
                    {fileName}
                  </Text>
                  <Text type="supporting">{`${modal.vmName} · ${ctrl} · ${currentText}`}</Text>
                </VStack>
                <NumberInput
                  label="New size (GB)"
                  value={sizeGB}
                  onChange={setSizeGB}
                  min={Math.max(1, Math.floor(currentGB) + 1)}
                  max={65536}
                  step={1}
                  description="Disks can only grow. Extend the partition inside the guest afterwards."
                />
              </VStack>
            </form>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack gap={2} hAlign="end">
              <Button label="Cancel" variant="secondary" isDisabled={busy} onClick={close} />
              <Button
                type="submit"
                form="resize-disk-form"
                label="Resize"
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
    adapters: adapters.map((a) => ({
      name: a.name || '',
      switchName: a.switchName || '',
      macAddress: a.macAddress || '',
    })),
    isoPath: iso?.path || '',
    secureBoot: Boolean(data.secureBoot),
    secureBootTemplate: data.secureBootTemplate || 'MicrosoftWindows',
    bootOrder,
    firstBootDevice: bootOrder[0] || 'HardDrive',
    isGen2: Number(data.generation) === 2,
  };
}

function FormSection({ title, children }) {
  return (
    <VStack gap={3}>
      <Text as="h3" weight="medium" className="detail-title">
        {title}
      </Text>
      {children}
    </VStack>
  );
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
        width={640}
        maxHeight="calc(100dvh - 2rem)"
        purpose="form"
      >
        <Layout
          header={
            <DialogHeader
              title="Configuration"
              subtitle={vmName}
              onOpenChange={(open) => {
                if (!open) close();
              }}
            />
          }
          content={
            <LayoutContent>
              {error ? (
                <Banner
                  status="error"
                  title="Couldn't load VM details"
                  endContent={
                    <Button
                      label="Retry"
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
                  <Text type="supporting">Loading…</Text>
                </HStack>
              )}
            </LayoutContent>
          }
          footer={
            <LayoutFooter>
              <HStack gap={2} hAlign="end">
                <Button label="Close" variant="secondary" isDisabled={state.modalBusy} onClick={close} />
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
  const offMessage = 'Turn off the VM to change this.';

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
  const [adapterRows, setAdapterRows] = useState(() =>
    initial.adapters.map((adapter) => ({ ...adapter, isNew: false })),
  );
  const [isoPath, setIsoPath] = useState(initial.isoPath);
  const [secureBoot, setSecureBoot] = useState(initial.secureBoot);
  const [secureBootTemplate, setSecureBootTemplate] = useState(initial.secureBootTemplate);
  const [firstBootDevice, setFirstBootDevice] = useState(initial.firstBootDevice);

  const sw = state.switches;
  function switchOptionsFor(current) {
    const options = [
      { value: '', label: 'Not connected' },
      ...(sw.list || []).map((s) => ({
        value: s.name,
        label: `${s.name}${s.switchType ? ` (${s.switchType})` : ''}`,
      })),
    ];
    if (current && !options.some((opt) => opt.value === current)) {
      options.push({ value: current, label: `${current} (not found)` });
    }
    return options;
  }

  function updateAdapterSwitch(index, value) {
    setAdapterRows((prev) =>
      prev.map((item, i) => (i === index ? { ...item, switchName: value || '' } : item)),
    );
  }

  function addAdapterRow() {
    if (!isOff) return;
    setAdapterRows((prev) =>
      prev.length >= MAX_NETWORK_ADAPTERS
        ? prev
        : [...prev, { name: '', switchName: '', macAddress: '', isNew: true }],
    );
  }

  function removeAdapterRow(index) {
    if (!isOff) return;
    setAdapterRows((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== index)));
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
    ? validateDynamicMemoryEn(memoryMB, memoryMinMB, memoryMaxMB)
    : '';

  function handleSubmit(e) {
    e?.preventDefault();
    if (busy) return;
    const nextName = name.trim();
    if (!nextName) {
      store.setModalError('Enter a VM name.');
      return;
    }
    const startupMB = Number(memoryMB);
    if (
      !Number.isFinite(startupMB) ||
      startupMB < MEMORY_MIN_MB ||
      startupMB > MEMORY_MAX_MB ||
      !Number.isInteger(startupMB)
    ) {
      store.setModalError(`Memory must be a whole number between ${MEMORY_MIN_MB} and ${MEMORY_MAX_MB} MB.`);
      return;
    }
    if (dynamicMemory) {
      const message = validateDynamicMemoryEn(startupMB, memoryMinMB, memoryMaxMB);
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
    const initialSwitches = new Map(
      initial.adapters.map((adapter) => [adapter.name, adapter.switchName]),
    );
    const adaptersChanged =
      adapterRows.length !== initial.adapters.length ||
      adapterRows.some(
        (adapter) => adapter.isNew || initialSwitches.get(adapter.name) !== adapter.switchName,
      );
    if (adaptersChanged) {
      patch.networkAdapters = adapterRows.map((adapter) =>
        adapter.isNew
          ? { switchName: adapter.switchName }
          : { name: adapter.name, switchName: adapter.switchName },
      );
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
      store.setModalError('No changes to save.');
      return;
    }
    store.updateVmConfig(vmName, patch);
  }

  function close() {
    store.closeModal();
  }

  const isGen2 = initial.isGen2;

  return (
    <Dialog
      isOpen
      onOpenChange={(open) => {
        if (!open) close();
      }}
      width={640}
      maxHeight="calc(100dvh - 2rem)"
      purpose="form"
    >
      <Layout
        header={
          <DialogHeader
            title="Configuration"
            subtitle={vmName}
            onOpenChange={(open) => {
              if (!open) close();
            }}
          />
        }
        content={
          <LayoutContent>
            <form id="config-form" onSubmit={handleSubmit} noValidate>
              <VStack gap={5}>
                {modal.error ? <Banner status="error" title={modal.error} /> : null}
                {!isOff ? (
                  <Banner
                    status="warning"
                    title="Turn off the VM to change name, vCPU, memory, firmware, and network adapter count."
                  />
                ) : null}

                <FormSection title="General">
                  <TextInput
                    label="Name"
                    value={name}
                    onChange={setName}
                    isDisabled={!isOff}
                    disabledMessage={!isOff ? offMessage : undefined}
                    maxLength={100}
                    autoComplete="off"
                    hasSpellCheck={false}
                    width="100%"
                  />
                  <TextArea
                    label="Notes"
                    value={notes}
                    onChange={setNotes}
                    rows={2}
                    maxLength={NOTES_MAX_LENGTH}
                    width="100%"
                  />
                </FormSection>

                <Divider />

                <FormSection title="Hardware">
                  <Grid columns={{ minWidth: 150, max: 2 }} gap={3}>
                    <NumberInput
                      label="vCPU"
                      value={cpuCount}
                      onChange={setCpuCount}
                      min={1}
                      max={hostLp || 240}
                      step={1}
                      isDisabled={!isOff}
                      disabledMessage={!isOff ? offMessage : undefined}
                      description={hostLp ? `Host has ${hostLp}` : undefined}
                    />
                    <NumberInput
                      label="Memory (MB)"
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
                    label="Dynamic memory"
                    value={dynamicMemory}
                    onChange={handleDynamicChange}
                    isDisabled={!isOff}
                    disabledMessage={!isOff ? offMessage : undefined}
                  />
                  {dynamicMemory ? (
                    <VStack gap={2}>
                      <Grid columns={{ minWidth: 150, max: 2 }} gap={3}>
                        <NumberInput
                          label="Minimum (MB)"
                          value={memoryMinMB}
                          onChange={setMemoryMinMB}
                          min={MEMORY_MIN_MB}
                          max={MEMORY_MAX_MB}
                          step={1}
                          isDisabled={!isOff}
                          disabledMessage={!isOff ? offMessage : undefined}
                        />
                        <NumberInput
                          label="Maximum (MB)"
                          value={memoryMaxMB}
                          onChange={setMemoryMaxMB}
                          min={MEMORY_MIN_MB}
                          max={MEMORY_MAX_MB}
                          step={1}
                          isDisabled={!isOff}
                          disabledMessage={!isOff ? offMessage : undefined}
                        />
                      </Grid>
                      {dynamicError ? <Banner status="error" title={dynamicError} /> : null}
                    </VStack>
                  ) : null}
                </FormSection>

                <Divider />

                <FormSection title="Network & media">
                  <VStack gap={3}>
                    {adapterRows.length === 0 ? (
                      <Text type="supporting">This VM has no network adapter.</Text>
                    ) : null}
                    {adapterRows.map((adapter, index) => (
                      <HStack
                        key={`${adapter.isNew ? 'new' : 'existing'}-${adapter.name || index}`}
                        gap={2}
                        vAlign="end"
                      >
                        <Selector
                          label={
                            adapter.isNew
                              ? `New network adapter ${index + 1}`
                              : `${adapter.name || `Adapter ${index + 1}`}${
                                  adapter.macAddress ? ` (${adapter.macAddress})` : ''
                                }`
                          }
                          value={adapter.switchName}
                          onChange={(value) => updateAdapterSwitch(index, value)}
                          options={switchOptionsFor(adapter.switchName)}
                          isLoading={sw.loading && !sw.loaded}
                          width="100%"
                        />
                        {adapterRows.length > 1 ? (
                          <Button
                            label="Remove"
                            variant="ghost"
                            size="sm"
                            icon={<Trash2 size={16} />}
                            isDisabled={!isOff}
                            onClick={() => removeAdapterRow(index)}
                          />
                        ) : null}
                      </HStack>
                    ))}
                    <HStack gap={2} vAlign="center" wrap="wrap">
                      <Button
                        label="Add network adapter"
                        variant="secondary"
                        size="sm"
                        icon={<Plus size={16} />}
                        isDisabled={!isOff || adapterRows.length >= MAX_NETWORK_ADAPTERS}
                        onClick={addAdapterRow}
                      />
                      {!isOff ? (
                        <Text type="supporting">
                          Turn off the VM to add or remove network adapters.
                        </Text>
                      ) : adapterRows.length >= MAX_NETWORK_ADAPTERS ? (
                        <Text type="supporting">{`Maximum ${MAX_NETWORK_ADAPTERS} adapters.`}</Text>
                      ) : null}
                    </HStack>
                  </VStack>
                  <TextInput
                    label="Installer ISO"
                    value={isoPath}
                    onChange={setIsoPath}
                    placeholder="Empty to eject"
                    autoComplete="off"
                    hasSpellCheck={false}
                    width="100%"
                  />
                </FormSection>

                {isGen2 ? (
                  <>
                    <Divider />
                    <FormSection title="Firmware">
                      <CheckboxInput
                        label="Secure Boot"
                        value={secureBoot}
                        onChange={setSecureBoot}
                        isDisabled={!isOff}
                        disabledMessage={!isOff ? offMessage : undefined}
                      />
                      <Grid columns={{ minWidth: 150, max: 2 }} gap={3}>
                        <Selector
                          label="Secure Boot template"
                          value={secureBootTemplate}
                          onChange={(value) => setSecureBootTemplate(value || 'MicrosoftWindows')}
                          options={SECURE_BOOT_TEMPLATE_OPTIONS}
                          isDisabled={!isOff || !secureBoot}
                          disabledMessage={
                            !isOff
                              ? offMessage
                              : !secureBoot
                                ? 'Turn on Secure Boot to pick a template.'
                                : undefined
                          }
                        />
                        <Selector
                          label="First boot device"
                          value={firstBootDevice}
                          onChange={(value) => setFirstBootDevice(value || 'HardDrive')}
                          options={BOOT_DEVICE_OPTIONS}
                          isDisabled={!isOff}
                          disabledMessage={!isOff ? offMessage : undefined}
                        />
                      </Grid>
                    </FormSection>
                  </>
                ) : null}

                <Divider />

                <FormSection title="Automation">
                  <Grid columns={{ minWidth: 150, max: 2 }} gap={3}>
                    <Selector
                      label="Automatic start"
                      value={automaticStartAction}
                      onChange={(value) => setAutomaticStartAction(value || 'None')}
                      options={AUTOMATIC_START_OPTIONS}
                    />
                    <Selector
                      label="Automatic stop"
                      value={automaticStopAction}
                      onChange={(value) => setAutomaticStopAction(value || 'Save')}
                      options={AUTOMATIC_STOP_OPTIONS}
                    />
                    <Selector
                      label="Checkpoint type"
                      value={checkpointType}
                      onChange={(value) => setCheckpointType(value || 'Production')}
                      options={CHECKPOINT_TYPE_OPTIONS}
                    />
                  </Grid>
                  <CheckboxInput
                    label="Automatic checkpoints"
                    value={automaticCheckpointsEnabled}
                    onChange={setAutomaticCheckpointsEnabled}
                  />
                </FormSection>
              </VStack>
            </form>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack gap={2} hAlign="end">
              <Button label="Cancel" variant="secondary" isDisabled={busy} onClick={close} />
              <Button
                type="submit"
                form="config-form"
                label="Save changes"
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
  const description = modal.error ? `${info.description} Error: ${modal.error}` : info.description;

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
      cancelLabel="Cancel"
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



