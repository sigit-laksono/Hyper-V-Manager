import { memo } from 'react';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Button } from '@astryxdesign/core/Button';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { Popover } from '@astryxdesign/core/Popover';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TopNav, TopNavHeading, useTopNavRenderMode } from '@astryxdesign/core/TopNav';
import { KeyRound, LogOut, MoreVertical, Users } from 'lucide-react';
import { ROLE_LABELS } from '../constants.js';
import { pageHash } from '../navigation.js';
import { store } from '../store.js';
import BrandMark from './BrandMark.jsx';
import { useStoreSelector } from './useStoreState.js';

const EMPTY_LIST = [];

const CONN = {
  online: { variant: 'success', label: 'Connected', dot: 'Online' },
  connecting: { variant: 'warning', label: 'Connecting', dot: 'Connecting' },
  offline: { variant: 'error', label: 'Disconnected', dot: 'Disconnected' },
};

const selectHostPill = (state) => {
  const host = state.state.host;
  const meta = state.hosts.find((h) => h.id === state.selectedHostId) || null;
  const name = host?.computerName || meta?.name || 'Hyper-V host';
  const status = state.state.agentError ? 'error' : state.state.agentOk ? 'success' : 'warning';
  return { name, status };
};

const selectOnline = (state) => Number(state.presence?.online) || 0;
const selectOnlineUsers = (state) => state.presence?.users || EMPTY_LIST;
const selectHosts = (state) => state.hosts || EMPTY_LIST;
const selectSelectedHostId = (state) => state.selectedHostId || '';
const selectConn = (state) => state.conn;
const selectMe = (state) => state.me;

export default memo(function TopBar() {
  const hostPill = useStoreSelector(selectHostPill);
  const online = useStoreSelector(selectOnline);
  const onlineUsers = useStoreSelector(selectOnlineUsers);
  const hosts = useStoreSelector(selectHosts);
  const selectedHostId = useStoreSelector(selectSelectedHostId);
  const connKey = useStoreSelector(selectConn);
  const me = useStoreSelector(selectMe);
  const renderMode = useTopNavRenderMode();
  const conn = CONN[connKey] || CONN.connecting;
  const isCompact = renderMode !== 'default';
  const hostOptions = hosts.map((h) => ({
    value: h.id,
    label: `${h.name}${h.agentOk ? '' : ' (offline)'}`,
  }));

  return (
    <TopNav
      className="app-topbar"
      label="App navigation"
      heading={
        isCompact ? (
          <TopNavHeading
            logo={<BrandMark size={26} />}
            heading="HyperV"
            subheading={hostPill.name}
            headingHref={pageHash('dashboard')}
          />
        ) : undefined
      }
      endContent={
        <HStack gap={3} vAlign="center" className="topbar-end">
          <HStack gap={2} vAlign="center" className="host-pill">
            <StatusDot
              variant={hostPill.status}
              label={
                hostPill.status === 'success'
                  ? 'Host connected'
                  : hostPill.status === 'error'
                    ? 'Host disconnected'
                    : 'Host connecting'
              }
            />
            {hosts.length > 1 ? (
              <Selector
                label="Select Hyper-V host"
                isLabelHidden
                value={selectedHostId}
                onChange={(value) => store.selectHost(value)}
                options={hostOptions}
                size="sm"
                width={160}
                className="host-pill-selector"
              />
            ) : (
              <Text as="span" weight="medium" className="host-pill-name" maxLines={1}>
                {hostPill.name}
              </Text>
            )}
          </HStack>

          <Popover
            label="Online users"
            placement="below"
            alignment="end"
            width={260}
            content={
              <VStack gap={2}>
                <Text weight="medium">{`Online users (${online})`}</Text>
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
                  <Text type="supporting">No online users</Text>
                )}
              </VStack>
            }
          >
            <Button
              label={`Show online users (${online} online)`}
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

          {me ? (
            <HStack gap={2} vAlign="center" className="user-pill">
              <Text as="span" weight="medium" className="topbar-user-name" maxLines={1}>
                {me.username}
              </Text>
              <Avatar name={me.username || '?'} size="sm" />
              <DropdownMenu
                button={{
                  label: 'User menu',
                  isIconOnly: true,
                  icon: <MoreVertical size={16} />,
                  variant: 'ghost',
                  size: 'sm',
                  tooltip: 'User menu',
                }}
                placement="below"
                alignment="end"
                menuWidth={220}
                items={[
                  {
                    label: 'Change password',
                    icon: <KeyRound size={16} />,
                    onClick: () => store.openPasswordModal(),
                  },
                  { type: 'divider' },
                  {
                    label: 'Sign out',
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
