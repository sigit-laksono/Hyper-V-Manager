import { Card } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { List, ListItem } from '@astryxdesign/core/List';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import {
  Activity,
  Camera,
  Info,
  LogOut,
  Pause,
  Play,
  Power,
  RotateCw,
  Save,
  Server,
  ShieldCheck,
  Trash2,
  TriangleAlert,
  Zap,
} from 'lucide-react';
import { ACTIVITY_PHRASE } from '../constants.js';
import { fmtDateTime, fmtRelative } from '../format.js';

const ACTION_ICON = {
  'vm.start': Play,
  'vm.resume': Play,
  'vm.pause': Pause,
  'vm.save': Save,
  'vm.restart': RotateCw,
  'vm.reset': Zap,
  'vm.shutdown': Power,
  'vm.turnoff': Power,
  'vm.create': Server,
  'vm.delete': Trash2,
};

function Bold({ children }) {
  return <Text as="span" weight="semibold">{children}</Text>;
}

function activityView(entry) {
  const action = String(entry.action || '');
  const isError = entry.result === 'error';
  const isAuth = action.startsWith('auth.');
  let Icon = Info;
  let text;

  if (action === 'auth.login') {
    Icon = ShieldCheck;
    text = (
      <>
        <Bold>{entry.user}</Bold> masuk ke aplikasi
      </>
    );
  } else if (action === 'auth.login_failed') {
    Icon = TriangleAlert;
    text = (
      <>
        <Bold>{entry.target || entry.user}</Bold> gagal login
      </>
    );
  } else if (action === 'auth.logout') {
    Icon = LogOut;
    text = (
      <>
        <Bold>{entry.user}</Bold> keluar dari aplikasi
      </>
    );
  } else {
    const phrase = ACTIVITY_PHRASE[action];
    if (phrase) {
      if (isError) Icon = TriangleAlert;
      else if (action.startsWith('checkpoint.')) Icon = Camera;
      else Icon = ACTION_ICON[action] || Info;

      text = (
        <>
          <Bold>{entry.user}</Bold> {phrase} <Bold>{entry.target}</Bold>
          {action === 'checkpoint.create' && entry.detail ? (
            <> “<Text as="span" color="secondary">{entry.detail}</Text>”</>
          ) : null}
        </>
      );
    } else {
      Icon = Info;
      text = (
        <>
          <Bold>{entry.user}</Bold> {action} <Bold>{entry.target || ''}</Bold>
        </>
      );
    }
  }

  const role =
    entry.role && entry.role !== 'guest' && !isAuth ? ` · ${entry.role}` : '';

  return { Icon, text, role, isError, isAuth };
}

export default function ActivityPanel({ state }) {
  const list = Array.isArray(state.activity) ? state.activity : [];

  return (
    <Card className="activity-panel" padding={4}>
      <VStack gap={3}>
        <HStack hAlign="between" vAlign="center" gap={2}>
          <HStack gap={2} vAlign="center">
            <Activity size={17} />
            <Text weight="semibold">Aktivitas</Text>
          </HStack>
          <HStack className="live-tag" gap={1.5} vAlign="center">
            <StatusDot variant="success" label="Live" isPulsing />
            <Text as="span" type="supporting" className="live-text">LIVE</Text>
          </HStack>
        </HStack>
        <Divider />
        {!list.length ? (
          <Text type="supporting" className="activity-empty">
            Belum ada aktivitas. Aksi pengguna akan muncul di sini secara real-time.
          </Text>
        ) : (
          <List
            className="activity-list"
            density="compact"
            hasDividers
            listStyle="none"
            aria-label="Aktivitas terbaru"
          >
            {list.map((entry) => {
              const { Icon, text, role, isError, isAuth } = activityView(entry);
              return (
                <ListItem
                  key={entry.id}
                  startContent={
                    <HStack
                      className={`activity-ico${isError ? ' is-error' : ''}${isAuth ? ' is-auth' : ''}`}
                      hAlign="center"
                      vAlign="center"
                    >
                      <Icon size={15} />
                    </HStack>
                  }
                  label={
                    <Text as="span" className="activity-text">
                      {text}
                      {role}
                    </Text>
                  }
                  description={
                    isError && entry.message ? (
                      <VStack gap={0.5}>
                        <Text as="span" type="supporting" className="text-error">
                          {entry.message}
                        </Text>
                        <Text
                          as="span"
                          type="supporting"
                          title={fmtDateTime(entry.ts)}
                          className="activity-time"
                        >
                          {fmtRelative(entry.ts)}
                        </Text>
                      </VStack>
                    ) : (
                      <Text
                        as="span"
                        type="supporting"
                        title={fmtDateTime(entry.ts)}
                        className="activity-time"
                      >
                        {fmtRelative(entry.ts)}
                      </Text>
                    )
                  }
                />
              );
            })}
          </List>
        )}
      </VStack>
    </Card>
  );
}
