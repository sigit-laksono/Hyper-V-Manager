import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Layout, LayoutContent, LayoutFooter, HStack, VStack } from '@astryxdesign/core/Layout';
import { Selector } from '@astryxdesign/core/Selector';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { pixel, proportional, Table } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import {
  Ellipsis,
  Globe,
  Lock,
  Network,
  Pencil,
  Plus,
  RefreshCw,
  Settings2,
  Trash2,
} from 'lucide-react';
import { api } from '../api.js';
import { store } from '../store.js';
import { useStoreSelector } from '../components/useStoreState.js';

const EMPTY_LIST = [];
const EMPTY_VALUE = '—';

const selectHostId = (state) => state.selectedHostId || state.state?.hostId || 'local';
const selectRole = (state) => state.me?.role || '';
const selectVms = (state) => state.state.vms || EMPTY_LIST;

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

const SWITCH_TYPE_ICONS = {
  External: Globe,
  Internal: Network,
  Private: Lock,
};

const NAME_HINT = 'No \\ / : * ? " < > | characters';

const DHCP_BADGES = {
  running: { label: 'Running', variant: 'success' },
  stopped: { label: 'Stopped', variant: 'warning' },
  error: { label: 'Error', variant: 'error' },
  external: { label: 'Blocked', variant: 'warning' },
};

const DHCP_TEXT_STATUS = {
  'not-configured': 'Not configured',
  disabled: 'Host IP only',
};

const NAT_BADGES = {
  running: { label: 'Running', variant: 'success' },
  error: { label: 'Error', variant: 'error' },
};

function parseUpstreamList(text) {
  const list = String(text || '')
    .split(/[\s,]+/)
    .map((entry) => entry.trim())
    .filter(Boolean);
  if (list.length > 3) {
    return { list, error: 'Enter at most 3 upstream DNS servers.' };
  }
  const ipv4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
  const invalid = list.find((entry) => !ipv4.test(entry));
  if (invalid) {
    return { list, error: `'${invalid}' is not a valid IPv4 address.` };
  }
  return { list, error: '' };
}

function natHint(sw) {
  const nat = sw?.nat;
  if (!nat) return '';
  if (nat.status === 'error') return nat.error || nat.reason || '';
  if (nat.status === 'running') {
    const parts = [];
    if (nat.network) parts.push(nat.network);
    parts.push(nat.dnsForwarder?.enabled ? 'DNS forwarder' : 'DNS off');
    return parts.join(' · ');
  }
  if (nat.enabled) return nat.reason || '';
  return '';
}

function hostAddressItems(hostAdapter) {
  if (!hostAdapter) return [];
  if (Array.isArray(hostAdapter.addresses) && hostAdapter.addresses.length > 0) {
    return hostAdapter.addresses.filter((item) => item?.address);
  }
  return hostAdapter.ipAddress
    ? [{ address: hostAdapter.ipAddress, prefixLength: hostAdapter.prefixLength }]
    : [];
}

function hostPrimaryLabel(sw) {
  const hostAdapter = sw?.hostAdapter;
  if (!hostAdapter) return '';
  const items = hostAddressItems(hostAdapter);
  const primary = hostAdapter.ipAddress
    ? { address: hostAdapter.ipAddress, prefixLength: hostAdapter.prefixLength }
    : items[0];
  if (!primary?.address) return '';
  const prefix = Number(primary.prefixLength);
  return Number.isFinite(prefix) && prefix >= 0 ? `${primary.address}/${prefix}` : primary.address;
}

function hostAddressSupporting(sw) {
  const hostAdapter = sw?.hostAdapter;
  if (!hostAdapter) return '';
  const extra = Math.max(0, hostAddressItems(hostAdapter).length - 1);
  const parts = [];
  if (!hostAdapter.ipAddress) parts.push('No address');
  else if (hostAdapter.isApipa) parts.push('APIPA (not configured)');
  else if (hostAdapter.name) parts.push(hostAdapter.name);
  if (extra > 0) parts.push(`+${extra} more`);
  return parts.join(' · ');
}

function dhcpHint(sw) {
  const dhcp = sw?.dhcp;
  if (!dhcp) return '';
  if (dhcp.status === 'external' || dhcp.status === 'stopped') {
    if (dhcp.reason) return dhcp.reason;
  }
  if (dhcp.status === 'error') return dhcp.error || dhcp.reason || '';
  if ((dhcp.status === 'running' || dhcp.status === 'stopped') && dhcp.config) {
    let hint = `${dhcp.config.rangeStart} – ${dhcp.config.rangeEnd}`;
    const leaseCount = Array.isArray(dhcp.leases) ? dhcp.leases.length : 0;
    if (dhcp.status === 'running' && leaseCount > 0) {
      hint += ` · ${leaseCount} lease${leaseCount === 1 ? '' : 's'}`;
    }
    return hint;
  }
  return dhcp.reason || '';
}

function hostNetworkDefaults(item, suggestion) {
  const config = item?.dhcp?.config || null;
  const natConfig = item?.nat?.config || null;
  const hostAdapter = item?.hostAdapter || null;
  const adapterIp =
    hostAdapter && !hostAdapter.isApipa && hostAdapter.ipAddress
      ? { ipAddress: hostAdapter.ipAddress, prefixLength: hostAdapter.prefixLength }
      : null;
  return {
    ipAddress: config?.ipAddress || adapterIp?.ipAddress || suggestion?.ipAddress || '',
    prefixLength: String(
      config?.prefixLength || adapterIp?.prefixLength || suggestion?.prefixLength || 24,
    ),
    dhcpEnabled: config ? Boolean(config.enabled) : true,
    rangeStart: config?.rangeStart || suggestion?.rangeStart || '',
    rangeEnd: config?.rangeEnd || suggestion?.rangeEnd || '',
    gateway: config?.gateway || suggestion?.gateway || '',
    dnsServers: Array.isArray(config?.dnsServers)
      ? config.dnsServers.join(', ')
      : Array.isArray(suggestion?.dnsServers)
        ? suggestion.dnsServers.join(', ')
        : '',
    leaseSeconds: String(config?.leaseSeconds || suggestion?.leaseSeconds || 86400),
    natEnabled: natConfig ? Boolean(natConfig.enabled) : Boolean(suggestion?.nat?.enabled),
    dnsForwarder: natConfig
      ? natConfig.dnsForwarder !== false
      : suggestion?.nat?.dnsForwarder !== false,
    dnsUpstreams: Array.isArray(natConfig?.dnsUpstreams)
      ? natConfig.dnsUpstreams.join(', ')
      : Array.isArray(suggestion?.nat?.dnsUpstreams)
        ? suggestion.nat.dnsUpstreams.join(', ')
        : '',
  };
}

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

function SwitchDialog({
  title,
  subtitle,
  formId,
  submitLabel,
  submitIcon,
  busy,
  error,
  width = 480,
  onClose,
  children,
  onSubmit,
}) {
  const handleOpenChange = (open) => {
    if (!open) onClose();
  };
  return (
    <Dialog isOpen onOpenChange={handleOpenChange} width={width} purpose="form">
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

function CreateSwitchDialog({ adapters, adaptersLoading, suggestion, busy, error, onClose, onSubmit }) {
  const [name, setName] = useState('');
  const [switchType, setSwitchType] = useState('External');
  const [adapterName, setAdapterName] = useState('');
  const [allowManagementOS, setAllowManagementOS] = useState(true);
  const [notes, setNotes] = useState('');
  const [configureHost, setConfigureHost] = useState(false);
  const [hostIp, setHostIp] = useState('');
  const [prefixLength, setPrefixLength] = useState('24');
  const [dhcpEnabled, setDhcpEnabled] = useState(true);
  const [rangeStart, setRangeStart] = useState('');
  const [rangeEnd, setRangeEnd] = useState('');
  const [natEnabled, setNatEnabled] = useState(true);
  const [dnsForwarder, setDnsForwarder] = useState(true);
  const [dnsUpstreams, setDnsUpstreams] = useState('');
  const isExternal = switchType === 'External';
  const isInternal = switchType === 'Internal';

  function applySuggestion() {
    setHostIp(suggestion?.ipAddress || '');
    setPrefixLength(String(suggestion?.prefixLength || 24));
    setRangeStart(suggestion?.rangeStart || '');
    setRangeEnd(suggestion?.rangeEnd || '');
  }

  function handleConfigureHostChange(checked) {
    setConfigureHost(checked);
    if (checked && !hostIp) applySuggestion();
  }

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
    if (isInternal && configureHost) {
      const ip = hostIp.trim();
      if (!ip) {
        onSubmit(null, 'Enter the host IP address.');
        return;
      }
      const prefix = Number(prefixLength);
      if (!Number.isInteger(prefix) || prefix < 8 || prefix > 30) {
        onSubmit(null, 'Prefix length must be a whole number between 8 and 30.');
        return;
      }
      const start = rangeStart.trim();
      const end = rangeEnd.trim();
      if (dhcpEnabled && (!start || !end)) {
        onSubmit(null, 'Enter the DHCP range start and end addresses.');
        return;
      }
      if (natEnabled && dnsForwarder) {
        const parsed = parseUpstreamList(dnsUpstreams);
        if (parsed.error) {
          onSubmit(null, parsed.error);
          return;
        }
      }
      const upstreams = natEnabled && dnsForwarder ? parseUpstreamList(dnsUpstreams).list : [];
      const dhcp = dhcpEnabled
        ? { enabled: true, rangeStart: start, rangeEnd: end }
        : { enabled: false };
      if (dhcpEnabled && natEnabled) {
        dhcp.gateway = ip;
        if (dnsForwarder) dhcp.dnsServers = [ip];
      }
      payload.hostNetwork = {
        ipAddress: ip,
        prefixLength: prefix,
        nat: natEnabled
          ? { enabled: true, dnsForwarder, dnsUpstreams: upstreams }
          : { enabled: false },
        dhcp,
      };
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
      width={isInternal ? 560 : 480}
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
            label="Allow host access"
            value={allowManagementOS}
            onChange={setAllowManagementOS}
            description="The host keeps network access through this adapter."
            isDisabled={busy}
          />
        </>
      ) : null}
      {isInternal ? (
        <>
          <CheckboxInput
            label="Configure host adapter and DHCP"
            value={configureHost}
            onChange={handleConfigureHostChange}
            description="Assign an IP address to the host adapter (vEthernet) and optionally run the built-in DHCP server and NAT for VMs."
            isDisabled={busy}
          />
          {configureHost ? (
            <>
              <Grid columns={2} gap={3}>
                <TextInput
                  label="Host IP"
                  value={hostIp}
                  onChange={setHostIp}
                  isRequired
                  placeholder="192.168.50.1"
                  autoComplete="off"
                  hasSpellCheck={false}
                  isDisabled={busy}
                  width="100%"
                />
                <TextInput
                  label="Prefix length"
                  value={prefixLength}
                  onChange={setPrefixLength}
                  isRequired
                  inputMode="numeric"
                  placeholder="24"
                  description="8–30 (24 = 255.255.255.0)"
                  autoComplete="off"
                  hasSpellCheck={false}
                  isDisabled={busy}
                  width="100%"
                />
              </Grid>
              <CheckboxInput
                label="Run built-in DHCP server"
                value={dhcpEnabled}
                onChange={setDhcpEnabled}
                description="VMs on this switch get an IP address automatically. Only available on the local host."
                isDisabled={busy}
              />
              <CheckboxInput
                label="Enable NAT (internet access for VMs)"
                value={natEnabled}
                onChange={setNatEnabled}
                description="VMs can reach the internet through this host. Only available on the local host."
                isDisabled={busy}
              />
              {natEnabled ? (
                <>
                  <Text type="supporting">
                    {`Gateway for VMs: ${hostIp.trim() || 'the host IP address'}`}
                  </Text>
                  <CheckboxInput
                    label="Run DNS forwarder on the host"
                    value={dnsForwarder}
                    onChange={setDnsForwarder}
                    description="VMs use the host IP as their DNS server and queries are forwarded to the upstream DNS servers."
                    isDisabled={busy}
                  />
                  {dnsForwarder ? (
                    <TextInput
                      label="Upstream DNS servers (optional)"
                      isOptional
                      value={dnsUpstreams}
                      onChange={setDnsUpstreams}
                      placeholder="Use host DNS servers"
                      description="Up to 3 IPv4 addresses, separated by commas. Leave empty to use the host DNS servers."
                      autoComplete="off"
                      hasSpellCheck={false}
                      isDisabled={busy}
                      width="100%"
                    />
                  ) : null}
                </>
              ) : null}
              {dhcpEnabled ? (
                <Grid columns={2} gap={3}>
                  <TextInput
                    label="Range start"
                    value={rangeStart}
                    onChange={setRangeStart}
                    isRequired
                    placeholder="192.168.50.100"
                    autoComplete="off"
                    hasSpellCheck={false}
                    isDisabled={busy}
                    width="100%"
                  />
                  <TextInput
                    label="Range end"
                    value={rangeEnd}
                    onChange={setRangeEnd}
                    isRequired
                    placeholder="192.168.50.200"
                    autoComplete="off"
                    hasSpellCheck={false}
                    isDisabled={busy}
                    width="100%"
                  />
                </Grid>
              ) : null}
            </>
          ) : null}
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

  const typeLabel = SWITCH_TYPE_LABELS[item.switchType] || item.switchType || '-';

  return (
    <SwitchDialog
      title="Edit switch"
      subtitle={`${item.name} · ${typeLabel}`}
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
            label="Allow host access"
            value={allowManagementOS}
            onChange={setAllowManagementOS}
            description="The host keeps network access through this adapter."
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

function HostNetworkDialog({ item, suggestion, busy, error, onClose, onSubmit }) {
  const defaults = useMemo(() => hostNetworkDefaults(item, suggestion), [item, suggestion]);
  const [ipAddress, setIpAddress] = useState(defaults.ipAddress);
  const [prefixLength, setPrefixLength] = useState(defaults.prefixLength);
  const [dhcpEnabled, setDhcpEnabled] = useState(defaults.dhcpEnabled);
  const [rangeStart, setRangeStart] = useState(defaults.rangeStart);
  const [rangeEnd, setRangeEnd] = useState(defaults.rangeEnd);
  const [gateway, setGateway] = useState(defaults.gateway);
  const [dnsServers, setDnsServers] = useState(defaults.dnsServers);
  const [leaseSeconds, setLeaseSeconds] = useState(defaults.leaseSeconds);
  const [natEnabled, setNatEnabled] = useState(defaults.natEnabled);
  const [dnsForwarder, setDnsForwarder] = useState(defaults.dnsForwarder);
  const [dnsUpstreams, setDnsUpstreams] = useState(defaults.dnsUpstreams);

  const dhcp = item.dhcp || {};
  const nat = item.nat || {};
  const leases = Array.isArray(dhcp.leases) ? dhcp.leases : [];
  const hostAdapter = item.hostAdapter;
  const config = dhcp.config;
  const natSupported = dhcp.supported && nat.supported !== false;

  const statusBanner = (() => {
    if (dhcp.reserved) {
      return { status: 'warning', title: 'This switch is managed by Windows and cannot be configured here.' };
    }
    if (!dhcp.supported) {
      return { status: 'warning', title: dhcp.reason || 'Host network configuration is not available for this switch.' };
    }
    if (dhcp.status === 'external') {
      return {
        status: 'warning',
        title: 'Another DHCP server is already using this host address.',
        description: 'Stop the other DHCP server before enabling the built-in DHCP server.',
      };
    }
    if (dhcp.status === 'error') {
      return {
        status: 'error',
        title: 'The built-in DHCP server is not running for this switch.',
        description: dhcp.error || dhcp.reason || '',
      };
    }
    return null;
  })();

  const natBanner = (() => {
    if (!nat.enabled) return null;
    if (nat.status === 'error') {
      return {
        status: 'error',
        title: 'NAT is not active for this switch.',
        description: nat.error || nat.reason || '',
      };
    }
    if (nat.dnsForwarder?.enabled && !nat.dnsForwarder.running) {
      return {
        status: 'error',
        title: 'The built-in DNS forwarder is not running for this switch.',
        description: nat.dnsForwarder.error || '',
      };
    }
    return null;
  })();

  function handleSubmit(e) {
    e?.preventDefault();
    if (busy) return;
    const ip = ipAddress.trim();
    if (!ip) {
      onSubmit(null, 'Enter the host IP address.');
      return;
    }
    const prefix = Number(prefixLength);
    if (!Number.isInteger(prefix) || prefix < 8 || prefix > 30) {
      onSubmit(null, 'Prefix length must be a whole number between 8 and 30.');
      return;
    }
    const payload = {
      ipAddress: ip,
      prefixLength: prefix,
      nat: { enabled: false },
      dhcp: { enabled: false },
    };
    let upstreams = [];
    if (natEnabled) {
      if (!natSupported) {
        onSubmit(null, nat.reason || dhcp.reason || 'NAT is not available for this switch.');
        return;
      }
      if (dnsForwarder) {
        const parsed = parseUpstreamList(dnsUpstreams);
        if (parsed.error) {
          onSubmit(null, parsed.error);
          return;
        }
        upstreams = parsed.list;
        if (upstreams.includes(ip)) {
          onSubmit(null, 'An upstream DNS server cannot be the host IP address.');
          return;
        }
      }
      payload.nat = { enabled: true, dnsForwarder, dnsUpstreams: upstreams };
    }
    if (dhcpEnabled) {
      const start = rangeStart.trim();
      const end = rangeEnd.trim();
      if (!start || !end) {
        onSubmit(null, 'Enter the DHCP range start and end addresses.');
        return;
      }
      const lease = Number(leaseSeconds);
      if (!Number.isInteger(lease) || lease < 300 || lease > 2592000) {
        onSubmit(null, 'Lease time must be a whole number between 300 and 2592000 seconds.');
        return;
      }
      const vmDns = natEnabled
        ? dnsForwarder
          ? [ip]
          : dnsServers
              .split(/[\s,]+/)
              .map((entry) => entry.trim())
              .filter(Boolean)
        : dnsServers
            .split(/[\s,]+/)
            .map((entry) => entry.trim())
            .filter(Boolean);
      payload.dhcp = {
        enabled: true,
        rangeStart: start,
        rangeEnd: end,
        gateway: natEnabled ? ip : gateway.trim() || null,
        dnsServers: vmDns,
        leaseSeconds: lease,
      };
    }
    onSubmit(payload);
  }

  const currentHostLabel = hostAdapter?.ipAddress
    ? `${hostAdapter.ipAddress}/${hostAdapter.prefixLength}`
    : '';
  const effectiveGateway = natEnabled ? ipAddress.trim() : gateway;
  const effectiveDnsServers = natEnabled && dnsForwarder ? ipAddress.trim() : dnsServers;

  return (
    <SwitchDialog
      title="Host network"
      subtitle={`${item.name} · Internal`}
      formId="host-network-form"
      submitLabel="Save host network"
      busy={busy}
      error={error}
      width={620}
      onClose={onClose}
      onSubmit={handleSubmit}
    >
      {statusBanner ? (
        <Banner
          status={statusBanner.status}
          title={statusBanner.title}
          description={statusBanner.description}
        />
      ) : null}
      {natBanner ? (
        <Banner
          status={natBanner.status}
          title={natBanner.title}
          description={natBanner.description}
        />
      ) : null}
      {dhcp.supported ? (
        <Text type="supporting">
          {hostAdapter?.name
            ? `Adapter ${hostAdapter.name}${currentHostLabel ? ` · current IP ${currentHostLabel}` : ''}${hostAdapter.status ? ` · ${hostAdapter.status}` : ''}`
            : 'Host adapter not found.'}
          {' The host adapter only receives an IP address and prefix; its default gateway and DNS are never changed.'}
        </Text>
      ) : null}
      <Grid columns={2} gap={3}>
        <TextInput
          label="Host IP address"
          value={ipAddress}
          onChange={setIpAddress}
          isRequired
          placeholder="192.168.50.1"
          description="Assigned to vEthernet (switch)."
          autoComplete="off"
          hasSpellCheck={false}
          isDisabled={busy || !dhcp.supported}
          width="100%"
        />
        <TextInput
          label="Prefix length"
          value={prefixLength}
          onChange={setPrefixLength}
          isRequired
          inputMode="numeric"
          placeholder="24"
          description="8–30 (24 = 255.255.255.0)"
          autoComplete="off"
          hasSpellCheck={false}
          isDisabled={busy || !dhcp.supported}
          width="100%"
        />
      </Grid>
      <VStack gap={2}>
        <Text weight="medium" size="sm">NAT</Text>
        <CheckboxInput
          label="Enable NAT (internet access for VMs)"
          value={natEnabled}
          onChange={setNatEnabled}
          description="VMs can reach the internet through this host. Only available on the local host."
          disabledMessage={nat.reason || 'NAT is only available on the local host.'}
          isDisabled={busy || !natSupported}
        />
        {natEnabled ? (
          <>
            <Text type="supporting">
              {`Gateway for VMs: ${ipAddress.trim() || 'the host IP address'}`}
            </Text>
            <CheckboxInput
              label="Run DNS forwarder on the host"
              value={dnsForwarder}
              onChange={setDnsForwarder}
              description="VMs use the host IP as their DNS server and queries are forwarded to the upstream DNS servers."
              isDisabled={busy || !natSupported}
            />
            {dnsForwarder ? (
              <TextInput
                label="Upstream DNS servers (optional)"
                isOptional
                value={dnsUpstreams}
                onChange={setDnsUpstreams}
                placeholder="Use host DNS servers"
                description="Up to 3 IPv4 addresses, separated by commas. Leave empty to use the host DNS servers."
                autoComplete="off"
                hasSpellCheck={false}
                isDisabled={busy || !natSupported}
                width="100%"
              />
            ) : null}
            {!dhcpEnabled ? (
              <Text type="supporting">
                DHCP is off: configure the VM gateway and DNS manually using the host IP address.
              </Text>
            ) : null}
          </>
        ) : null}
      </VStack>
      <CheckboxInput
        label="Run built-in DHCP server"
        value={dhcpEnabled}
        onChange={setDhcpEnabled}
        description="VMs on this switch get an IP address automatically. Only available on the local host."
        disabledMessage="Built-in DHCP is only available on the local host."
        isDisabled={busy || !dhcp.supported}
      />
      {dhcpEnabled ? (
        <>
          <Grid columns={2} gap={3}>
            <TextInput
              label="Range start"
              value={rangeStart}
              onChange={setRangeStart}
              isRequired
              placeholder="192.168.50.100"
              autoComplete="off"
              hasSpellCheck={false}
              isDisabled={busy || !dhcp.supported}
              width="100%"
            />
            <TextInput
              label="Range end"
              value={rangeEnd}
              onChange={setRangeEnd}
              isRequired
              placeholder="192.168.50.200"
              autoComplete="off"
              hasSpellCheck={false}
              isDisabled={busy || !dhcp.supported}
              width="100%"
            />
          </Grid>
          <Grid columns={2} gap={3}>
            <TextInput
              label="Default gateway for VMs"
              isOptional
              value={effectiveGateway}
              onChange={setGateway}
              placeholder={ipAddress.trim() || '192.168.50.1'}
              description={
                natEnabled
                  ? 'Set automatically to the host IP while NAT is enabled.'
                  : 'Leave empty when there is no NAT gateway yet.'
              }
              autoComplete="off"
              hasSpellCheck={false}
              isDisabled={busy || !dhcp.supported || natEnabled}
              width="100%"
            />
            <TextInput
              label="DNS servers for VMs"
              isOptional
              value={effectiveDnsServers}
              onChange={setDnsServers}
              placeholder="1.1.1.1, 8.8.8.8"
              description={
                natEnabled && dnsForwarder
                  ? 'Set automatically to the host IP while the DNS forwarder is enabled.'
                  : 'Up to 3, separated by commas.'
              }
              autoComplete="off"
              hasSpellCheck={false}
              isDisabled={busy || !dhcp.supported || (natEnabled && dnsForwarder)}
              width="100%"
            />
          </Grid>
          <TextInput
            label="Lease time (seconds)"
            value={leaseSeconds}
            onChange={setLeaseSeconds}
            isRequired
            inputMode="numeric"
            description="300–2592000 seconds (default 86400 = 24 hours)."
            autoComplete="off"
            hasSpellCheck={false}
            isDisabled={busy || !dhcp.supported}
            width="100%"
          />
        </>
      ) : null}
      {leases.length > 0 ? (
        <VStack gap={1}>
          <Text weight="medium" size="sm">{`Active leases (${leases.length})`}</Text>
          {leases.map((lease) => (
            <Text key={`${lease.macAddress}-${lease.ipAddress}`} type="supporting" className="mono" maxLines={1}>
              {[
                lease.ipAddress,
                lease.vmName || lease.hostname || 'unknown client',
                lease.macAddress,
                lease.expiresAt ? `until ${new Date(lease.expiresAt).toLocaleString()}` : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          ))}
        </VStack>
      ) : null}
      {config && dhcp.status === 'running' ? (
        <Text type="supporting">
          {`The DHCP server is running for ${item.name} with ${(dhcp.leases || []).length} active lease${(dhcp.leases || []).length === 1 ? '' : 's'}.`}
        </Text>
      ) : null}
      {!config ? (
        <Text type="supporting">
          This switch has no saved host network configuration yet.
        </Text>
      ) : null}
    </SwitchDialog>
  );
}

export default function NetworkPage() {
  const hostId = useStoreSelector(selectHostId);
  const role = useStoreSelector(selectRole);
  const vms = useStoreSelector(selectVms);
  const isAdmin = role === 'admin';

  const vmCounts = useMemo(() => {
    const counts = new Map();
    for (const vm of vms || []) {
      const adapters = Array.isArray(vm.adapters) ? vm.adapters : [];
      const seen = new Set();
      for (const adapter of adapters) {
        const key = String(adapter?.switchName || '').trim().toLowerCase();
        if (!key || seen.has(key)) continue;
        seen.add(key);
        if (!counts.has(key)) counts.set(key, new Set());
        counts.get(key).add(vm.name);
      }
    }
    return counts;
  }, [vms]);

  function switchVmCount(name) {
    return vmCounts.get(String(name || '').trim().toLowerCase())?.size || 0;
  }

  const [switches, setSwitches] = useState([]);
  const [adapters, setAdapters] = useState([]);
  const [suggestion, setSuggestion] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(null);
  const [isCreateOpen, setCreateOpen] = useState(false);
  const [createError, setCreateError] = useState('');
  const [editItem, setEditItem] = useState(null);
  const [editError, setEditError] = useState('');
  const [hostNetItem, setHostNetItem] = useState(null);
  const [hostNetError, setHostNetError] = useState('');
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
      setSuggestion(swRes?.hostNetworkSuggestion || null);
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

  async function handleHostNetworkSubmit(payload, validationMessage = '') {
    if (busy) return;
    if (validationMessage) {
      setHostNetError(validationMessage);
      return;
    }
    if (!hostNetItem) return;
    const name = hostNetItem.name;
    setBusy('hostNetwork');
    setHostNetError('');
    try {
      const res = await api(
        'PUT',
        store.hostApi(`/switches/${encodeURIComponent(name)}/host-network`, hostId),
        payload,
        { timeoutMs: 130000 },
      );
      store.toast(
        'success',
        'Host network saved',
        res?.message || `Host network for '${name}' was updated.`,
      );
      setHostNetItem(null);
      await afterMutation();
    } catch (err) {
      const message = apiError(err, "Couldn't update the host network.");
      if (message) setHostNetError(message);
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
      width: proportional(3, { minWidth: 200 }),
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
      width: pixel(130),
      renderCell: (sw) => {
        const TypeIcon = SWITCH_TYPE_ICONS[sw.switchType] || null;
        return (
          <HStack gap={2} vAlign="center" className="switch-type-cell">
            {TypeIcon ? <TypeIcon size={16} aria-hidden="true" className="switch-type-icon" /> : null}
            <Text as="span">{SWITCH_TYPE_LABELS[sw.switchType] || sw.switchType || EMPTY_VALUE}</Text>
          </HStack>
        );
      },
    },
    {
      key: 'netAdapter',
      header: 'Physical adapter',
      width: proportional(4, { minWidth: 220 }),
      renderCell: (sw) => {
        if (!sw.netAdapter) {
          return (
            <Text as="span" type="supporting">
              {EMPTY_VALUE}
            </Text>
          );
        }
        return (
          <VStack gap={0}>
            <Text as="span" maxLines={1}>
              {sw.netAdapter}
            </Text>
            {sw.switchType === 'External' ? (
              <Text as="span" type="supporting">
                {sw.allowManagementOS ? 'Shared' : 'Not shared'}
              </Text>
            ) : null}
          </VStack>
        );
      },
    },
    {
      key: 'hostIp',
      header: 'Host IP',
      width: proportional(3, { minWidth: 180 }),
      renderCell: (sw) => {
        if (sw.switchType !== 'Internal') {
          return (
            <Text as="span" type="supporting">
              {EMPTY_VALUE}
            </Text>
          );
        }
        const label = hostPrimaryLabel(sw);
        if (!sw.hostAdapter) {
          return (
            <Text as="span" type="supporting">
              Adapter not found
            </Text>
          );
        }
        if (!label) {
          return (
            <Text as="span" type="supporting">
              No address
            </Text>
          );
        }
        const supporting = hostAddressSupporting(sw);
        return (
          <VStack gap={0}>
            <Text as="span" weight="medium" className="mono" maxLines={1}>
              {label}
            </Text>
            {supporting ? (
              <Text as="span" type="supporting" maxLines={1}>
                {supporting}
              </Text>
            ) : null}
          </VStack>
        );
      },
    },
    {
      key: 'dhcp',
      header: 'DHCP',
      width: proportional(3, { minWidth: 170 }),
      renderCell: (sw) => {
        if (sw.switchType !== 'Internal') {
          return (
            <Text as="span" type="supporting">
              {EMPTY_VALUE}
            </Text>
          );
        }
        const dhcp = sw.dhcp;
        if (!dhcp) {
          return (
            <Text as="span" type="supporting">
              {EMPTY_VALUE}
            </Text>
          );
        }
        if (dhcp.reserved) {
          return (
            <Text as="span" type="supporting">
              Managed by Windows
            </Text>
          );
        }
        if (!dhcp.supported) {
          return (
            <VStack gap={0}>
              <Text as="span" type="supporting">
                Unavailable
              </Text>
              {dhcp.reason ? (
                <Text as="span" type="supporting" maxLines={2}>
                  {dhcp.reason}
                </Text>
              ) : null}
            </VStack>
          );
        }
        const badge = DHCP_BADGES[dhcp.status];
        const hint = dhcpHint(sw);
        if (!badge) {
          return (
            <VStack gap={0}>
              <Text as="span" type="supporting">
                {DHCP_TEXT_STATUS[dhcp.status] || dhcp.reason || EMPTY_VALUE}
              </Text>
              {hint ? (
                <Text as="span" type="supporting" maxLines={2}>
                  {hint}
                </Text>
              ) : null}
            </VStack>
          );
        }
        return (
          <VStack gap={0}>
            <HStack gap={2} vAlign="center">
              <Badge label={badge.label} variant={badge.variant} />
            </HStack>
            {hint ? (
              <Text as="span" type="supporting" maxLines={2}>
                {hint}
              </Text>
            ) : null}
          </VStack>
        );
      },
    },
    {
      key: 'nat',
      header: 'NAT',
      width: proportional(3, { minWidth: 160 }),
      renderCell: (sw) => {
        if (sw.switchType !== 'Internal') {
          return (
            <Text as="span" type="supporting">
              {EMPTY_VALUE}
            </Text>
          );
        }
        const nat = sw.nat;
        if (!nat) {
          return (
            <Text as="span" type="supporting">
              {EMPTY_VALUE}
            </Text>
          );
        }
        if (sw.dhcp?.reserved) {
          return (
            <Text as="span" type="supporting">
              {EMPTY_VALUE}
            </Text>
          );
        }
        if (!nat.supported) {
          return (
            <VStack gap={0}>
              <Text as="span" type="supporting">
                Unavailable
              </Text>
              {nat.reason ? (
                <Text as="span" type="supporting" maxLines={2}>
                  {nat.reason}
                </Text>
              ) : null}
            </VStack>
          );
        }
        const badge = NAT_BADGES[nat.status];
        const hint = natHint(sw);
        if (!badge) {
          return (
            <VStack gap={0}>
              <Text as="span" type="supporting">
                Off
              </Text>
              {hint ? (
                <Text as="span" type="supporting" maxLines={2}>
                  {hint}
                </Text>
              ) : null}
            </VStack>
          );
        }
        return (
          <VStack gap={0}>
            <HStack gap={2} vAlign="center">
              <Badge label={badge.label} variant={badge.variant} />
            </HStack>
            {hint ? (
              <Text as="span" type="supporting" maxLines={2}>
                {hint}
              </Text>
            ) : null}
          </VStack>
        );
      },
    },
    {
      key: 'vms',
      header: 'VMs',
      width: pixel(84),
      renderCell: (sw) => {
        const count = switchVmCount(sw.name);
        return count > 0 ? (
          <Text as="span" weight="medium" className="mono">
            {count}
          </Text>
        ) : (
          <Text as="span" type="supporting">
            {EMPTY_VALUE}
          </Text>
        );
      },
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
            ...(sw.switchType === 'Internal' && sw.dhcp?.supported
              ? [
                  {
                    id: 'hostNetwork',
                    label: 'Host network',
                    icon: <Settings2 size={16} />,
                    onClick: () => {
                      setHostNetError('');
                      setHostNetItem(sw);
                    },
                  },
                ]
              : []),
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

  const deleteVmCount = confirmDelete ? switchVmCount(confirmDelete.name) : 0;
  const deleteDescription = !confirmDelete
    ? ''
    : deleteVmCount > 0
      ? `'${confirmDelete.name}' is used by ${deleteVmCount} VM${
          deleteVmCount === 1 ? '' : 's'
        }. Disconnect ${deleteVmCount === 1 ? 'its adapter' : 'their adapters'} first.`
      : `'${confirmDelete.name}' will be removed from the host.`;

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
        <Card padding={5} className="network-table-card">
          <VStack gap={4} className="network-skeleton">
            {[0, 1, 2, 3].map((i) => (
              <HStack key={i} gap={4} vAlign="center">
                <Skeleton width="32%" height={14} index={i} />
                <Skeleton width={72} height={12} index={i + 1} />
                <Skeleton width="30%" height={12} index={i + 2} />
                <Skeleton width={32} height={12} index={i + 3} />
              </HStack>
            ))}
          </VStack>
        </Card>
      ) : (
        <Card padding={0} className="network-table-card">
          <Table
            data={switches}
            columns={columns}
            idKey="name"
            density="balanced"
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
          suggestion={suggestion}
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

      {hostNetItem ? (
        <HostNetworkDialog
          key={hostNetItem.name}
          item={hostNetItem}
          suggestion={suggestion}
          busy={busy === 'hostNetwork'}
          error={hostNetError}
          onClose={() => {
            if (busy === 'hostNetwork') return;
            setHostNetItem(null);
            setHostNetError('');
          }}
          onSubmit={handleHostNetworkSubmit}
        />
      ) : null}

      {confirmDelete ? (
        <AlertDialog
          isOpen
          onOpenChange={(open) => {
            if (!open && busy !== 'delete') setConfirmDelete(null);
          }}
          title="Delete switch?"
          description={deleteDescription}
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
