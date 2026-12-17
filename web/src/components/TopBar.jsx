import { Avatar } from '@astryxdesign/core/Avatar';
import { Badge } from '@astryxdesign/core/Badge';
import { IconButton } from '@astryxdesign/core/IconButton';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { LogOut, Server, Users } from 'lucide-react';
import { ROLE_LABELS } from '../constants.js';
import { store } from '../store.js';

const CONN = {
  online: { variant: 'success', label: 'Live', dot: 'Online' },
  connecting: { variant: 'warning', label: 'Menyambung…', dot: 'Menyambung' },
  offline: { variant: 'error', label: 'Terputus', dot: 'Terputus' },
};

export default function TopBar({ state }) {
  const host = state.state.host;
  const subtitle = host
    ? `${host.computerName || 'Host'} · ${host.osCaption || 'Hyper-V'}`
    : state.state.agentError
      ? 'Host Hyper-V tidak terhubung'
      : 'Menghubungkan ke host…';

  const onlineUsers = Array.isArray(state.presence?.users) ? state.presence.users : [];
  const usersTooltip = onlineUsers.length
    ? onlineUsers.map((u) => `${u.username} (${u.role})`).join(', ')
    : 'Tidak ada pengguna online';

  const conn = CONN[state.conn] || CONN.connecting;
  const demo = state.demo || state.state.demo;
  const me = state.me;

  return (
    <header className="topbar">
      <HStack className="topbar-inner" gap={4} hAlign="between" vAlign="center" wrap="wrap">
        <HStack gap={3} vAlign="center">
          <HStack className="brand-mark" hAlign="center" vAlign="center">
            <Server size={20} />
          </HStack>
          <VStack gap={0}>
            <Text weight="semibold" className="brand-title">
              HyperV Web Manager
            </Text>
            <Text type="supporting" className="brand-sub">
              {subtitle}
            </Text>
          </VStack>
        </HStack>

        <HStack gap={2} vAlign="center" wrap="wrap">
          <Tooltip content={usersTooltip}>
            <HStack className="pill" gap={1.5} vAlign="center">
              <Users size={14} />
              <Text as="span" type="supporting" color="inherit">
                {Number(state.presence?.online) || 0} online
              </Text>
            </HStack>
          </Tooltip>

          <HStack className="pill" gap={1.5} vAlign="center">
            <StatusDot
              variant={conn.variant}
              label={conn.dot}
              isPulsing={state.conn === 'online'}
            />
            <Text as="span" type="supporting" color="inherit">
              {conn.label}
            </Text>
          </HStack>

          {demo ? <Badge variant="warning" label="Mode Demo" /> : null}

          {me ? (
            <HStack gap={2} vAlign="center" className="user-menu">
              <Avatar name={me.username || '?'} size="sm" />
              <VStack gap={0} className="user-info">
                <Text weight="semibold" className="user-name">
                  {me.username}
                </Text>
                <Text type="supporting" className="user-role">
                  {ROLE_LABELS[me.role] || me.role}
                </Text>
              </VStack>
              <IconButton
                label="Keluar"
                tooltip="Keluar"
                icon={<LogOut size={18} />}
                variant="ghost"
                onClick={() => store.logout()}
              />
            </HStack>
          ) : null}
        </HStack>
      </HStack>
    </header>
  );
}
