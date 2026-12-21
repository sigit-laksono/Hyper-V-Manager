import { memo } from 'react';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Popover } from '@astryxdesign/core/Popover';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { LogOut, Users } from 'lucide-react';
import { ROLE_LABELS } from '../constants.js';
import { store } from '../store.js';
import { useStoreSelector } from './useStoreState.js';

const EMPTY_USERS = [];

const CONN = {
  online: { variant: 'success', label: 'Live', dot: 'Online' },
  connecting: { variant: 'warning', label: 'Menyambung…', dot: 'Menyambung' },
  offline: { variant: 'error', label: 'Terputus', dot: 'Terputus' },
};

const selectSubtitle = (state) => {
  const host = state.state.host;
  if (host) return `${host.computerName || 'Host'} · ${host.osCaption || 'Hyper-V'}`;
  return state.state.agentError ? 'Host Hyper-V tidak terhubung' : 'Menghubungkan ke host…';
};

const selectOnline = (state) => Number(state.presence?.online) || 0;
const selectOnlineUsers = (state) => state.presence?.users || EMPTY_USERS;

const selectConn = (state) => state.conn;
const selectDemo = (state) => Boolean(state.demo || state.state.demo);
const selectMe = (state) => state.me;

export default memo(function TopBar() {
  const subtitle = useStoreSelector(selectSubtitle);
  const online = useStoreSelector(selectOnline);
  const onlineUsers = useStoreSelector(selectOnlineUsers);
  const connKey = useStoreSelector(selectConn);
  const demo = useStoreSelector(selectDemo);
  const me = useStoreSelector(selectMe);
  const conn = CONN[connKey] || CONN.connecting;

  return (
    <header className="topbar">
      <HStack className="topbar-inner" gap={4} hAlign="between" vAlign="center" wrap="wrap">
        <VStack gap={0} className="brand">
          <Text as="h1" weight="semibold" className="brand-title">
            HyperV Web Manager
          </Text>
          <Text type="supporting" className="brand-sub">
            {subtitle}
          </Text>
        </VStack>

        <HStack gap={2} vAlign="center" wrap="wrap">
          <Popover
            label="Pengguna online"
            placement="below"
            alignment="end"
            width={260}
            content={
              <VStack gap={2}>
                <Text weight="semibold">Pengguna online ({online})</Text>
                {onlineUsers.length ? (
                  <VStack gap={1}>
                    {onlineUsers.map((u) => (
                      <HStack key={u.username} gap={2} hAlign="between" vAlign="center">
                        <Text as="span" weight="semibold">{u.username}</Text>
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
              icon={<Users size={14} />}
              className="pill"
            >
              <Text as="span" type="supporting" color="inherit">
                {online} online
              </Text>
            </Button>
          </Popover>

          <HStack className="pill" gap={1.5} vAlign="center">
            <StatusDot variant={conn.variant} label={conn.dot} />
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
});
