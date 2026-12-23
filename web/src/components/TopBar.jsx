import { memo } from 'react';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Button } from '@astryxdesign/core/Button';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { Popover } from '@astryxdesign/core/Popover';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TopNav, TopNavHeading } from '@astryxdesign/core/TopNav';
import { KeyRound, LogOut, MoreVertical, Users } from 'lucide-react';
import { ROLE_LABELS } from '../constants.js';
import { pageHash } from '../navigation.js';
import { store } from '../store.js';
import { useStoreSelector } from './useStoreState.js';
import ThemeToggle from './ThemeToggle.jsx';

const EMPTY_USERS = [];

const CONN = {
  online: { variant: 'success', label: 'Terhubung', dot: 'Online' },
  connecting: { variant: 'warning', label: 'Menyambung', dot: 'Menyambung' },
  offline: { variant: 'error', label: 'Terputus', dot: 'Terputus' },
};

const selectSubtitle = (state) => {
  const host = state.state.host;
  const multi = state.hosts.length > 1;
  const hostMeta = state.hosts.find((h) => h.id === state.selectedHostId) || null;
  if (host) {
    const computerName = host.computerName || 'Host';
    const os = host.osCaption || 'Hyper-V';
    if (multi && hostMeta && hostMeta.name === computerName) return `${hostMeta.name} - ${os}`;
    const prefix = multi && hostMeta ? `${hostMeta.name} - ` : '';
    return `${prefix}${computerName} - ${os}`;
  }
  const prefix = multi && hostMeta ? `${hostMeta.name} - ` : '';
  if (state.state.agentError) return `${prefix}Host Hyper-V tidak terhubung`;
  return `${prefix}Menghubungkan ke host`;
};

const selectOnline = (state) => Number(state.presence?.online) || 0;
const selectOnlineUsers = (state) => state.presence?.users || EMPTY_USERS;
const selectHosts = (state) => state.hosts || EMPTY_USERS;
const selectSelectedHostId = (state) => state.selectedHostId || '';

const selectConn = (state) => state.conn;
const selectMe = (state) => state.me;

export default memo(function TopBar() {
  const subtitle = useStoreSelector(selectSubtitle);
  const online = useStoreSelector(selectOnline);
  const onlineUsers = useStoreSelector(selectOnlineUsers);
  const hosts = useStoreSelector(selectHosts);
  const selectedHostId = useStoreSelector(selectSelectedHostId);
  const connKey = useStoreSelector(selectConn);
  const me = useStoreSelector(selectMe);
  const conn = CONN[connKey] || CONN.connecting;
  const selectedHost = hosts.find((h) => h.id === selectedHostId) || null;
  const hostOptions = hosts.map((h) => ({
    value: h.id,
    label: `${h.name}${h.agentOk ? '' : ' (offline)'}`,
  }));

  return (
    <TopNav
      label="Navigasi aplikasi"
      heading={
        <TopNavHeading
          heading="HyperV Web Manager"
          subheading={subtitle}
          headingHref={pageHash('dashboard')}
        />
      }
      endContent={
        <HStack gap={4} vAlign="center" className="topbar-end">
          {hosts.length > 1 ? (
            <HStack gap={2} vAlign="center" className="topbar-host">
              <Selector
                label="Pilih host Hyper-V"
                isLabelHidden
                value={selectedHostId}
                onChange={(value) => store.selectHost(value)}
                options={hostOptions}
                size="sm"
                width={180}
              />
              {selectedHost ? (
                <StatusDot
                  variant={selectedHost.agentOk ? 'success' : 'error'}
                  label={selectedHost.agentOk ? 'Host terhubung' : 'Host offline'}
                />
              ) : null}
            </HStack>
          ) : null}
          <Popover
            label="Pengguna online"
            placement="below"
            alignment="end"
            width={260}
            content={
              <VStack gap={2}>
                <Text weight="medium">{`Pengguna online (${online})`}</Text>
                {onlineUsers.length ? (
                  <VStack gap={1}>
                    {onlineUsers.map((u) => (
                      <HStack key={u.username} gap={2} hAlign="between" vAlign="center">
                        <Text as="span" weight="medium">
                          {u.username}
                        </Text>
                        <Text as="span" type="supporting">
                          {ROLE_LABELS[u.role] || u.role}
                        </Text>
                      </HStack>
                    ))}
                  </VStack>
                ) : (
                  <Text type="supporting">Tidak ada pengguna online</Text>
                )}
              </VStack>
            }
          >
            <Button
              label={`Lihat daftar pengguna online (${online} online)`}
              variant="ghost"
              size="sm"
              icon={<Users size={16} />}
              className="topbar-online"
            >
              <Text as="span" type="supporting" color="inherit" className="mono">
                {online} online
              </Text>
            </Button>
          </Popover>

          <HStack className="conn-status" gap={2} vAlign="center">
            <StatusDot variant={conn.variant} label={conn.dot} />
            <Text as="span" type="supporting" color="inherit" className="conn-label">
              {conn.label}
            </Text>
          </HStack>

          <ThemeToggle />

          {me ? (
            <HStack gap={3} vAlign="center" className="user-menu">
              <Avatar name={me.username || '?'} size="sm" />
              <VStack gap={0} className="user-info">
                <Text weight="medium" className="user-name">
                  {me.username}
                </Text>
                <Text type="supporting" className="user-role">
                  {ROLE_LABELS[me.role] || me.role}
                </Text>
              </VStack>
              <DropdownMenu
                button={{
                  label: 'Menu pengguna',
                  isIconOnly: true,
                  icon: <MoreVertical size={16} />,
                  variant: 'ghost',
                  size: 'sm',
                  tooltip: 'Menu pengguna',
                }}
                placement="below"
                alignment="end"
                menuWidth={220}
                items={[
                  {
                    label: 'Ganti password',
                    icon: <KeyRound size={16} />,
                    onClick: () => store.openPasswordModal(),
                  },
                  { type: 'divider' },
                  {
                    label: 'Keluar',
                    icon: <LogOut size={16} />,
                    variant: 'destructive',
                    onClick: () => store.logout(),
                  },
                ]}
              />
            </HStack>
          ) : null}
        </HStack>
      }
    />
  );
});
