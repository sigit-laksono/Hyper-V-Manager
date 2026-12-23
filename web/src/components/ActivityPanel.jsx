import { memo, useMemo, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { IconButton } from '@astryxdesign/core/IconButton';
import { List, ListItem } from '@astryxdesign/core/List';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import {
  Camera,
  FileJson,
  FileSpreadsheet,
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
import RelativeTime from './RelativeTime.jsx';
import { useStoreSelector } from './useStoreState.js';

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

const ACTIVITY_FILTERS = [
  { value: 'all', label: 'Semua' },
  { value: 'vm', label: 'Aksi VM' },
  { value: 'auth', label: 'Autentikasi' },
  { value: 'error', label: 'Error' },
];

function matchActivityFilter(entry, filter) {
  if (filter === 'all') return true;
  const action = String(entry.action || '');
  if (filter === 'auth') return action.startsWith('auth.');
  if (filter === 'vm') return action.startsWith('vm.') || action.startsWith('checkpoint.');
  if (filter === 'error') return entry.result === 'error';
  return true;
}

function csvCell(value) {
  const s = value == null ? '' : String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function downloadFile(filename, content, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportActivity(entries, format) {
  if (!entries.length) return;
  const stamp = new Date().toISOString().slice(0, 10);
  if (format === 'json') {
    downloadFile(
      `aktivitas-${stamp}.json`,
      JSON.stringify(entries, null, 2),
      'application/json;charset=utf-8',
    );
    return;
  }
  const cols = ['ts', 'user', 'role', 'host', 'action', 'target', 'result', 'message', 'detail', 'ip'];
  const lines = [cols.join(',')];
  for (const entry of entries) {
    lines.push(cols.map((col) => csvCell(entry[col])).join(','));
  }
  downloadFile(
    `aktivitas-${stamp}.csv`,
    `\ufeff${lines.join('\r\n')}`,
    'text/csv;charset=utf-8',
  );
}

function Bold({ children }) {
  return (
    <Text as="span" weight="medium">
      {children}
    </Text>
  );
}

function activityView(entry) {
  const action = String(entry.action || '');
  const isError = entry.result === 'error';
  let Icon;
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

  const role = entry.role && entry.role !== 'guest' && !action.startsWith('auth.') ? ` · ${entry.role}` : '';

  return { Icon, text, role, isError };
}

export const ActivityPanel = memo(function ActivityPanel({ list = [], hosts = [] }) {
  const entries = useMemo(() => (Array.isArray(list) ? list : []), [list]);
  const hostNames = useMemo(
    () => new Map((Array.isArray(hosts) ? hosts : []).map((h) => [h.id, h.name])),
    [hosts],
  );
  const [filter, setFilter] = useState('all');
  const visible = useMemo(
    () => (filter === 'all' ? entries : entries.filter((entry) => matchActivityFilter(entry, filter))),
    [entries, filter],
  );

  return (
    <Card className="activity-panel" padding={4}>
      <VStack gap={3}>
        <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
          <HStack gap={2} vAlign="center">
            <Text as="h2" weight="medium" className="section-title">
              Aktivitas
            </Text>
            {entries.length ? (
              <Text as="span" type="supporting" className="mono">
                {entries.length}
              </Text>
            ) : null}
          </HStack>
          <HStack gap={1} vAlign="center">
            <IconButton
              label="Unduh aktivitas yang tampil sebagai JSON"
              tooltip="Unduh JSON"
              icon={<FileJson size={16} />}
              variant="ghost"
              size="sm"
              isDisabled={!visible.length}
              onClick={() => exportActivity(visible, 'json')}
            />
            <IconButton
              label="Unduh aktivitas yang tampil sebagai CSV"
              tooltip="Unduh CSV"
              icon={<FileSpreadsheet size={16} />}
              variant="ghost"
              size="sm"
              isDisabled={!visible.length}
              onClick={() => exportActivity(visible, 'csv')}
            />
          </HStack>
        </HStack>
        <Selector
          label="Filter aktivitas"
          isLabelHidden
          value={filter}
          onChange={setFilter}
          options={ACTIVITY_FILTERS}
          size="sm"
          width="100%"
        />
        {!entries.length ? (
          <Text type="supporting" className="activity-empty">
            Belum ada aktivitas. Aksi pengguna akan muncul di sini secara real-time.
          </Text>
        ) : !visible.length ? (
          <VStack gap={2} className="activity-empty" hAlign="center">
            <Text type="supporting">Tidak ada aktivitas untuk filter ini.</Text>
            <Button
              label="Tampilkan semua"
              variant="ghost"
              size="sm"
              onClick={() => setFilter('all')}
            />
          </VStack>
        ) : (
          <List
            className="activity-list"
            density="compact"
            hasDividers
            listStyle="none"
            aria-label="Aktivitas terbaru"
          >
            {visible.map((entry) => {
              const { Icon, text, role, isError } = activityView(entry);
              const hostLabel =
                hosts.length > 1 && entry.host ? hostNames.get(entry.host) || entry.host : '';
              return (
                <ListItem
                  key={entry.id}
                  startContent={
                    <HStack
                      className={`activity-ico${isError ? ' is-error' : ''}`}
                      hAlign="center"
                      vAlign="center"
                    >
                      <Icon size={16} />
                    </HStack>
                  }
                  label={
                    <Text as="span" className="activity-text">
                      {text}
                      {role}
                      {hostLabel ? (
                        <Text as="span" type="supporting">
                          {` - ${hostLabel}`}
                        </Text>
                      ) : null}
                    </Text>
                  }
                  description={
                    isError && entry.message ? (
                      <VStack gap={0.5}>
                        <Text as="span" type="supporting" className="text-error">
                          {entry.message}
                        </Text>
                        <RelativeTime value={entry.ts} className="activity-time" />
                      </VStack>
                    ) : (
                      <RelativeTime value={entry.ts} className="activity-time" />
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
});

const selectActivity = (state) => state.activity;
const selectHosts = (state) => state.hosts || [];

export default function ActivityPanelConnected() {
  const list = useStoreSelector(selectActivity);
  const hosts = useStoreSelector(selectHosts);
  return <ActivityPanel list={list} hosts={hosts} />;
}
