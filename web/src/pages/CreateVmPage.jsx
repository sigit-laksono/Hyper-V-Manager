import { useEffect, useRef, useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { BreadcrumbItem, Breadcrumbs } from '@astryxdesign/core/Breadcrumbs';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Plus, Trash2 } from 'lucide-react';
import {
  CLOUD_INIT_PASSWORD_MIN_LENGTH,
  deriveCloudInitHostname,
  generateCloudInitPassword,
  validateCloudInitForm,
} from '../cloudInit.js';
import {
  DYNAMIC_MEMORY_MIN_MB,
  MAX_NETWORK_ADAPTERS,
  MEMORY_MAX_MB,
  MEMORY_MIN_MB,
  SECURE_BOOT_TEMPLATE_OPTIONS,
} from '../constants.js';
import { fmtBytes } from '../format.js';
import { dynamicMemoryLimits, validateDynamicMemoryEn } from '../memory.js';
import { pageHash } from '../navigation.js';
import { store } from '../store.js';
import { useStoreState } from '../components/useStoreState.js';

const PAGE_LABELS = {
  dashboard: 'Dashboard',
  vms: 'Virtual machines',
  network: 'Network',
  images: 'Images',
  users: 'Users',
  settings: 'Settings',
};

function FormCard({ title, children }) {
  return (
    <Card padding={5} className="detail-card">
      <VStack gap={3}>
        <Text as="h2" weight="medium" className="detail-title">
          {title}
        </Text>
        {children}
      </VStack>
    </Card>
  );
}

function CreateVmForm({ state, modal }) {
  const busy = state.modalBusy;
  const hostLp = Number(state.state.host?.logicalProcessors) || 0;
  const defaultCpu = Math.max(1, Math.min(2, hostLp || 2));

  const [vmName, setVmName] = useState('');
  const [imageId, setImageId] = useState(modal.imageId || '');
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
  const [networkAdapters, setNetworkAdapters] = useState([{ switchName: '' }]);
  const [isoPath, setIsoPath] = useState('');
  const [secureBoot, setSecureBoot] = useState(true);
  const [secureBootTemplate, setSecureBootTemplate] = useState('MicrosoftWindows');
  const [startAfterCreate, setStartAfterCreate] = useState(true);
  const [cloneMode, setCloneMode] = useState('copy');
  const [linkedRiskAck, setLinkedRiskAck] = useState(false);
  const nameRef = useRef(null);

  useEffect(() => {
    try {
      window.scrollTo(0, 0);
    } catch {
      // Scroll ke atas hanya kenyamanan; abaikan bila dibatasi.
    }
    nameRef.current?.focus();
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    function onKeyDown(event) {
      if (event.key === 'Escape' && !busy) {
        event.preventDefault();
        store.closeModal();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [busy]);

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
  const locationList = state.storageLocations?.list || [];
  const hasMultipleLocations = locationList.length > 1;
  const locationId = images.locationId || 'default';
  const selectedLocation = locationList.find((item) => item.id === locationId) || null;
  const locationOptions = locationList.map((item) => ({
    value: item.id,
    label: `${item.label}${item.volume ? ` · ${fmtBytes(item.volume.free)} free` : ''}`,
    disabled: !item.isAvailable,
  }));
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

  function handleLocationChange(value) {
    if (!value || value === locationId) return;
    setImageId('');
    setCloneMode('copy');
    setLinkedRiskAck(false);
    store.loadImages(value);
  }

  function handleImageChange(value) {
    setImageId(value || '');
    setCloneMode('copy');
    setLinkedRiskAck(false);
  }

  function handleCloneModeChange(value) {
    setCloneMode(value === 'linked' ? 'linked' : 'copy');
    setLinkedRiskAck(false);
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

  const { min: memoryMinMB, max: memoryMaxMB } = dynamicMemoryLimits(memoryMB);

  function handleMemoryMBChange(value) {
    setMemoryMB(value);
  }

  function handleDynamicChange(checked) {
    setDynamicMemory(checked);
    if (checked && Number(memoryMB) < DYNAMIC_MEMORY_MIN_MB) {
      setMemoryMB(DYNAMIC_MEMORY_MIN_MB);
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
    const startupMinMB = dynamicMemory ? DYNAMIC_MEMORY_MIN_MB : MEMORY_MIN_MB;
    if (
      !Number.isFinite(startupMB) ||
      startupMB < startupMinMB ||
      startupMB > MEMORY_MAX_MB
    ) {
      store.setModalError(`Memory must be between ${startupMinMB} and ${MEMORY_MAX_MB} MB.`);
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
    if (selectedImage && cloneMode === 'linked' && !linkedRiskAck) {
      store.setModalError('Confirm that you understand the risks of a linked clone to continue.');
      return;
    }
    const dynamicMessage = dynamicMemory
      ? validateDynamicMemoryEn(startupMB, memoryMinMB, memoryMaxMB)
      : '';
    if (dynamicMessage) {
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
      locationId,
      networkAdapters: networkAdapters.map((adapter) => ({ switchName: adapter.switchName || '' })),
      isoPath: selectedImage ? '' : isoPath.trim(),
      startAfterCreate: Boolean(startAfterCreate),
    };
    if (cloudInit) payload.cloudInit = cloudInit;
    if (selectedImage && cloneMode === 'linked') {
      payload.cloneMode = 'linked';
      payload.acknowledgeLinkedRisk = true;
    }
    if (dynamicMemory) {
      payload.memoryMinMB = DYNAMIC_MEMORY_MIN_MB;
      payload.memoryMaxMB = startupMB;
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

  const originPage = PAGE_LABELS[state.page] ? state.page : 'dashboard';
  const subtitle = selectedImage
    ? `Deploy from ${selectedImage.name}. Deployment runs in the background; you can keep working while it finishes.`
    : 'Create from a blank disk. Deployment runs in the background; you can keep working while it finishes.';

  return (
    <VStack gap={5} className="vm-detail-page create-vm-page" aria-label="Create VM">
      <VStack gap={3} className="vm-detail-header">
        <Breadcrumbs variant="supporting">
          <BreadcrumbItem
            href={pageHash(originPage)}
            onClick={(e) => {
              e.preventDefault();
              close();
            }}
          >
            {PAGE_LABELS[originPage]}
          </BreadcrumbItem>
          <BreadcrumbItem isCurrent>Create VM</BreadcrumbItem>
        </Breadcrumbs>
        <VStack gap={1.5}>
          <Heading level={1}>Create VM</Heading>
          <Text type="supporting">{subtitle}</Text>
        </VStack>
      </VStack>

      <form id="create-form" onSubmit={handleSubmit} noValidate>
        <VStack gap={4}>
          {modal.error ? <Banner status="error" title={modal.error} /> : null}

          <VStack gap={4}>
            <FormCard title="Identity">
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
            </FormCard>

            <FormCard title="Source">
              {hasMultipleLocations ? (
                <Selector
                  label="Storage location"
                  value={locationId}
                  onChange={handleLocationChange}
                  options={locationOptions}
                  description={
                    selectedLocation
                      ? `VM files and disks are stored under ${selectedLocation.rootPath}.`
                      : undefined
                  }
                  width="100%"
                />
              ) : null}
              <Selector
                label="Image"
                value={imageId}
                onChange={handleImageChange}
                options={imageOptions}
                isLoading={images.loading && !images.loaded}
                width="100%"
              />
              {hasMultipleLocations && images.loaded && images.list.length === 0 ? (
                <Text type="supporting">
                  {`No images in ${selectedLocation?.label || 'this location'} yet. Use Replicate on the Images page to copy one here, or create from a blank disk.`}
                </Text>
              ) : null}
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
                <VStack gap={3}>
                  <Selector
                    label="Deploy mode"
                    value={cloneMode}
                    onChange={handleCloneModeChange}
                    options={[
                      { value: 'copy', label: 'Full copy (independent disk)' },
                      { value: 'linked', label: 'Fast clone (linked to image)' },
                    ]}
                    width="100%"
                  />
                  {cloneMode === 'linked' ? (
                    <VStack gap={3}>
                      <Banner
                        status="warning"
                        title="This VM will depend on the image"
                        description={`Fast clone creates a small disk that only stores changes and reads the rest from ${selectedImage.name}. If that image is deleted, moved, or modified, this VM and every other VM linked to it can no longer start. Use "Make standalone" on the VM later to remove the dependency.`}
                      />
                      <CheckboxInput
                        label="I understand the risks of a linked clone"
                        value={linkedRiskAck}
                        onChange={setLinkedRiskAck}
                      />
                    </VStack>
                  ) : (
                    <Text type="supporting">
                      {`Copies ${selectedImage.name}. The master image stays unchanged.`}
                    </Text>
                  )}
                </VStack>
              ) : (
                <TextInput
                  label="Installer ISO"
                  value={isoPath}
                  onChange={setIsoPath}
                  placeholder="Optional, e.g. D:\ISO\windows.iso"
                  autoComplete="off"
                  hasSpellCheck={false}
                  width="100%"
                />
              )}
            </FormCard>

            <FormCard title="Resources">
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
                    width="100%"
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
                  min={dynamicMemory ? DYNAMIC_MEMORY_MIN_MB : MEMORY_MIN_MB}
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
                        isReadOnly
                        min={DYNAMIC_MEMORY_MIN_MB}
                        max={MEMORY_MAX_MB}
                        step={1}
                      />
                      <NumberInput
                        label="Maximum (MB)"
                        value={memoryMaxMB}
                        isReadOnly
                        min={DYNAMIC_MEMORY_MIN_MB}
                        max={MEMORY_MAX_MB}
                        step={1}
                      />
                    </Grid>
                    {dynamicError ? <Banner status="error" title={dynamicError} /> : null}
                  </VStack>
                ) : null}
              </VStack>
            </FormCard>

            <FormCard title="Network">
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
            </FormCard>

            {selectedImage ? (
              <FormCard title="Linux access">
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
              </FormCard>
            ) : null}

            {generation === '2' ? (
              <FormCard title="Firmware">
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
                  width="100%"
                />
              </FormCard>
            ) : null}          </VStack>

          <Card padding={4} className="create-vm-footer">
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
          </Card>
        </VStack>
      </form>
    </VStack>
  );
}

export default function CreateVmPage() {
  const state = useStoreState();
  if (state.modal?.kind !== 'create') return null;
  return <CreateVmForm state={state} modal={state.modal} />;
}
