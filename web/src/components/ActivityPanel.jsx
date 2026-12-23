import { memo, useMemo, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { List, ListItem } from '@astryxdesign/core/List';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Text } from '@astryxdesign/core/Text';
import {
  Camera,
  Download,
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
  { value: 'all', label: 'All' },
  { value: 'vm', label: 'VM' },
  { value: 'auth', label: 'Login' },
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
      `activity-${stamp}.json`,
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
    `activity-${stamp}.csv`,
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
        <Bold>{entry.user}</Bold> signed in
      </>
    );
  } else if (action === 'auth.login_failed') {
    Icon = TriangleAlert;
    text = (
      <>
        <Bold>{entry.target || entry.user}</Bold> failed to sign in
      </>
    );
  } else if (action === 'auth.logout') {
    Icon = LogOut;
    text = (
      <>
        <Bold>{entry.user}</Bold> signed out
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

  return { Icon, text, isError };
}

const PAGE_SIZE = 12;

export const ActivityPanel = memo(function ActivityPanel({ list = [], hosts = [] }) {
  const entries = useMemo(() => (Array.isArray(list) ? list : []), [list]);
  const hostNames = useMemo(
    () => new Map((Array.isArray(hosts) ? hosts : []).map((h) => [h.id, h.name])),
    [hosts],
  );
  const [filter, setFilter] = useState('all');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const visible = useMemo(
    () => (filter === 'all' ? entries : entries.filter((entry) => matchActivityFilter(entry, filter))),
    [entries, filter],
  );
  const shown = visible.slice(0, limit);

  function changeFilter(value) {
    setFilter(value);
    setLimit(PAGE_SIZE);
  }

  return (
    <Card className="activity-panel" padding={5}>
      <VStack gap={4}>
        <HStack gap={2} vAlign="center" hAlign="between">
          <Text as="h2" weight="medium" className="section-title">
            Activity
          </Text>
          <DropdownMenu
            button={{
              label: 'Download activity',
              isIconOnly: true,
              icon: <Download size={16} />,
              variant: 'ghost',
              size: 'sm',
              tooltip: 'Download shown activity',
              isDisabled: !visible.length,
            }}
            placement="below"
            alignment="end"
            items={[
              {
                label: 'Download CSV',
                icon: <FileSpreadsheet size={16} />,
                onClick: () => exportActivity(visible, 'csv'),
              },
              {
                label: 'Download JSON',
                icon: <FileJson size={16} />,
                onClick: () => exportActivity(visible, 'json'),
              },
            ]}
          />
        </HStack>
        <SegmentedControl
          label="Activity filter"
          value={filter}
          onChange={changeFilter}
          size="sm"
          layout="fill"
        >
          {ACTIVITY_FILTERS.map((item) => (
            <SegmentedControlItem key={item.value} value={item.value} label={item.label} />
          ))}
        </SegmentedControl>
        {!entries.length ? (
          <Text type="supporting" className="activity-empty">
            No activity yet.
          </Text>
        ) : !visible.length ? (
          <Text type="supporting" className="activity-empty">
            No activity for this filter.
          </Text>
        ) : (
          <VStack gap={2}>
            <List
              className="activity-list"
              density="compact"
              listStyle="none"
              aria-label="Recent activity"
            >
              {shown.map((entry) => {
                const { Icon, text, isError } = activityView(entry);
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
            {visible.length > shown.length ? (
              <Button
                label={`Show more (${visible.length - shown.length})`}
                variant="ghost"
                size="sm"
                width="100%"
                onClick={() => setLimit((n) => n + PAGE_SIZE * 2)}
              />
            ) : null}
          </VStack>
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
