import { useCallback, useEffect, useState } from 'react';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Heading } from '@astryxdesign/core/Heading';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Layout, LayoutContent, LayoutFooter, HStack, VStack } from '@astryxdesign/core/Layout';
import { Selector } from '@astryxdesign/core/Selector';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { pixel, proportional, Table } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Check, Copy, Ellipsis, KeyRound, Plus, RefreshCw, Trash2, Users } from 'lucide-react';
import { api } from '../api.js';
import { ROLE_LABELS } from '../constants.js';
import { store } from '../store.js';
import { useStoreSelector } from '../components/useStoreState.js';

const selectMyName = (state) => state.me?.username?.toLowerCase() || '';

const USER_ROLE_OPTIONS = [
  { value: 'admin', label: 'Administrator', description: 'Full access' },
  { value: 'viewer', label: 'Viewer', description: 'Read-only' },
];

async function copyToClipboard(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Lanjut ke fallback untuk HTTP LAN yang tidak punya Clipboard API.
  }
  try {
    const input = document.createElement('textarea');
    input.value = text;
    input.setAttribute('readonly', '');
    input.style.position = 'fixed';
    input.style.opacity = '0';
    document.body.appendChild(input);
    input.select();
    const ok = document.execCommand('copy');
    input.remove();
    return ok;
  } catch {
    return false;
  }
}

function AddUserDialog({ busy, error, onClose, onSubmit }) {
  const [username, setUsername] = useState('');
  const [role, setRole] = useState('viewer');
  const [password, setPassword] = useState('');

  function handleOpenChange(open) {
    if (!open) onClose();
  }

  function handleSubmit(e) {
    e?.preventDefault();
    if (busy) return;
    const name = username.trim();
    if (!name) {
      onSubmit(null, 'Enter a username.');
      return;
    }
    if (password && password.length < 8) {
      onSubmit(null, 'Password must be at least 8 characters.');
      return;
    }
    const body = { username: name, role };
    if (password) body.password = password;
    onSubmit(body);
  }

  return (
    <Dialog isOpen onOpenChange={handleOpenChange} width={480} purpose="form">
      <Layout
        header={<DialogHeader title="Add user" onOpenChange={handleOpenChange} />}
        content={
          <LayoutContent>
            <form id="add-user-form" onSubmit={handleSubmit} noValidate>
              <VStack gap={4}>
                {error ? <Banner status="error" title={error} /> : null}
                <TextInput
                  label="Username"
                  value={username}
                  onChange={setUsername}
                  isRequired
                  placeholder="alex"
                  description="2–32 letters, numbers, . _ or -"
                  maxLength={32}
                  autoComplete="off"
                  hasSpellCheck={false}
                  isDisabled={busy}
                  width="100%"
                />
                <Selector
                  label="Role"
                  isRequired
                  value={role}
                  onChange={(value) => setRole(value || 'viewer')}
                  options={USER_ROLE_OPTIONS}
                  isDisabled={busy}
                />
                <TextInput
                  label="Password"
                  isOptional
                  type="password"
                  value={password}
                  onChange={setPassword}
                  description="At least 8 characters. Leave empty to generate one."
                  autoComplete="new-password"
                  isDisabled={busy}
                  width="100%"
                />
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
                form="add-user-form"
                label="Add user"
                variant="primary"
                icon={<Plus size={16} />}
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

function TemporaryPasswordDialog({ item, onClose }) {
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);

  async function handleCopy() {
    const ok = await copyToClipboard(item.password);
    setCopied(ok);
    setCopyFailed(!ok);
  }

  function handleOpenChange(open) {
    if (!open) onClose();
  }

  return (
    <Dialog isOpen onOpenChange={handleOpenChange} width={440} purpose="form">
      <Layout
        header={
          <DialogHeader
            title="Temporary password"
            subtitle={item.username}
            onOpenChange={handleOpenChange}
          />
        }
        content={
          <LayoutContent>
            <VStack gap={4}>
              {copyFailed ? (
                <Banner status="warning" title="Couldn't copy. Copy the password manually." />
              ) : null}
              <Text type="supporting">This password is shown only once.</Text>
              <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
                <Text as="span" type="code">
                  {item.password}
                </Text>
                <Button
                  label={copied ? 'Copied' : 'Copy'}
                  size="sm"
                  variant="secondary"
                  icon={copied ? <Check size={16} /> : <Copy size={16} />}
                  onClick={handleCopy}
                />
              </HStack>
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack gap={2} hAlign="end">
              <Button label="Done" variant="primary" onClick={onClose} />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}

export default function UsersPage() {
  const myName = useStoreSelector(selectMyName);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [pendingAction, setPendingAction] = useState(null);
  const [isAddOpen, setAddOpen] = useState(false);
  const [addError, setAddError] = useState('');
  const [generatedPassword, setGeneratedPassword] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const busy = pendingAction !== null;

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await api('GET', '/api/users');
      setUsers(Array.isArray(res?.users) ? res.users : []);
    } catch (err) {
      if (err.status !== 401) setLoadError(err.message || "Couldn't load users.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const adminCount = users.filter((u) => u.role === 'admin').length;

  function openAdd() {
    setAddError('');
    setAddOpen(true);
  }

  async function handleAddSubmit(body, validationMessage = '') {
    if (busy) return;
    if (validationMessage) {
      setAddError(validationMessage);
      return;
    }
    setAddError('');
    setPendingAction('add');
    try {
      const res = await api('POST', '/api/users', body);
      setAddOpen(false);
      if (res?.generatedPassword) {
        setGeneratedPassword({ username: res.user.username, password: res.generatedPassword });
      }
      store.toast(
        'success',
        'User added',
        `User '${res.user.username}' (${ROLE_LABELS[res.user.role] || res.user.role}) created.`,
      );
      await loadUsers();
    } catch (err) {
      if (err.status !== 401) setAddError(err.message || "Couldn't add user.");
    } finally {
      setPendingAction(null);
    }
  }

  async function handleRoleChange(user, role) {
    if (!role || role === user.role || busy) return;
    setActionError('');
    setPendingAction(`role:${user.username}`);
    try {
      await api('PATCH', `/api/users/${encodeURIComponent(user.username)}`, { role });
      store.toast(
        'success',
        'Role changed',
        `'${user.username}' is now ${ROLE_LABELS[role] || role}.`,
      );
      if (store.state.me?.username?.toLowerCase() === user.username.toLowerCase()) {
        store.updateMe({ role });
      }
      await loadUsers();
    } catch (err) {
      if (err.status !== 401) setActionError(err.message || "Couldn't change role.");
    } finally {
      setPendingAction(null);
    }
  }

  async function handleConfirmAction() {
    if (!confirm || confirmBusy) return;
    const { kind, username } = confirm;
    setConfirmBusy(true);
    setActionError('');
    let shouldReload = true;
    try {
      if (kind === 'reset') {
        const res = await api('PATCH', `/api/users/${encodeURIComponent(username)}`, {
          password: '',
        });
        if (res?.generatedPassword) {
          setGeneratedPassword({ username, password: res.generatedPassword });
        }
        store.toast(
          'success',
          'Password reset',
          `Password for '${username}' was reset. All of their sessions were signed out.`,
        );
      } else {
        await api('DELETE', `/api/users/${encodeURIComponent(username)}`);
        store.toast('success', 'User deleted', `User '${username}' deleted.`);
        if (store.state.me?.username?.toLowerCase() === username.toLowerCase()) {
          shouldReload = false;
          store.sessionLost('Your account was deleted. Sign in again.');
        }
      }
      setConfirm(null);
      if (shouldReload) await loadUsers();
    } catch (err) {
      if (err.status !== 401) {
        setActionError(err.message || 'Operation failed.');
        setConfirm(null);
      }
    } finally {
      setConfirmBusy(false);
    }
  }

  const columns = [
    {
      key: 'username',
      header: 'Username',
      width: proportional(3, { minWidth: 180 }),
      renderCell: (user) => (
        <HStack gap={2} vAlign="center" wrap="nowrap">
          <Avatar name={user.username || '?'} size="sm" />
          <Text as="span" weight="medium" maxLines={1}>
            {user.username}
          </Text>
          {user.username.toLowerCase() === myName ? (
            <Text as="span" type="supporting">
              (you)
            </Text>
          ) : null}
        </HStack>
      ),
    },
    {
      key: 'role',
      header: 'Role',
      width: pixel(180),
      renderCell: (user) => {
        const isLastAdmin = user.role === 'admin' && adminCount <= 1;
        return (
          <Selector
            label={`Role for ${user.username}`}
            isLabelHidden
            value={user.role}
            onChange={(role) => handleRoleChange(user, role)}
            options={USER_ROLE_OPTIONS}
            isDisabled={busy || isLastAdmin}
            disabledMessage={isLastAdmin ? "The last admin's role can't be changed." : undefined}
            size="sm"
            width="100%"
          />
        );
      },
    },
    {
      key: 'actions',
      header: '',
      width: pixel(56),
      renderCell: (user) => {
        const isLastAdmin = user.role === 'admin' && adminCount <= 1;
        return (
          <DropdownMenu
            button={{
              label: `More actions ${user.username}`,
              isIconOnly: true,
              icon: <Ellipsis size={16} />,
              variant: 'ghost',
              size: 'sm',
              tooltip: 'More actions',
              isDisabled: busy,
            }}
            placement="below"
            alignment="end"
            items={[
              {
                id: 'reset',
                label: 'Reset password',
                icon: <KeyRound size={16} />,
                onClick: () => setConfirm({ kind: 'reset', username: user.username }),
              },
              { type: 'divider' },
              {
                id: 'delete',
                label: 'Delete',
                description: isLastAdmin ? "The last admin can't be deleted" : undefined,
                icon: <Trash2 size={16} />,
                variant: 'destructive',
                isDisabled: isLastAdmin,
                onClick: () => setConfirm({ kind: 'delete', username: user.username }),
              },
            ]}
          />
        );
      },
    },
  ];

  const confirmInfo = confirm
    ? confirm.kind === 'delete'
      ? {
          title: 'Delete user?',
          description: `'${confirm.username}' will be deleted and signed out everywhere. This can't be undone.`,
          actionLabel: 'Delete',
        }
      : {
          title: 'Reset password?',
          description: `'${confirm.username}' gets a new random password and is signed out everywhere.`,
          actionLabel: 'Reset password',
        }
    : null;

  return (
    <VStack gap={5}>
      <HStack hAlign="between" vAlign="center" gap={3} wrap="wrap">
        <Heading level={1}>Users</Heading>
        <HStack gap={2} vAlign="center">
          <IconButton
            label="Reload"
            tooltip="Reload"
            icon={<RefreshCw size={16} />}
            variant="ghost"
            size="sm"
            isLoading={loading && users.length > 0}
            isDisabled={busy || loading}
            onClick={loadUsers}
          />
          <Button
            label="Add user"
            variant="primary"
            size="sm"
            icon={<Plus size={16} />}
            isDisabled={busy}
            onClick={openAdd}
          />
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
            <Button label="Retry" variant="ghost" size="sm" isLoading={loading} onClick={loadUsers} />
          }
        />
      ) : null}

      {loading && users.length === 0 ? (
        <Card padding={5} className="users-table-card">
          <VStack gap={4} className="users-skeleton" aria-label="Loading users">
            {[0, 1, 2, 3].map((i) => (
              <HStack key={i} gap={3} vAlign="center">
                <Skeleton width={28} height={28} radius={9999} index={i} />
                <Skeleton width={140} height={14} index={i + 1} />
                <HStack className="users-skeleton-role">
                  <Skeleton width={180} height={28} radius={2} index={i + 2} />
                </HStack>
              </HStack>
            ))}
          </VStack>
        </Card>
      ) : (
        <Card padding={0} className="users-table-card">
          <Table
            data={users}
            columns={columns}
            idKey="username"
            density="balanced"
            hasHover
            emptyState={
              <EmptyState
                icon={<Users size={20} />}
                title="No users"
                actions={
                  <Button
                    label="Add user"
                    variant="secondary"
                    size="sm"
                    icon={<Plus size={16} />}
                    onClick={openAdd}
                  />
                }
                isCompact
              />
            }
          />
        </Card>
      )}

      {isAddOpen ? (
        <AddUserDialog
          busy={pendingAction === 'add'}
          error={addError}
          onClose={() => {
            if (pendingAction === 'add') return;
            setAddOpen(false);
            setAddError('');
          }}
          onSubmit={handleAddSubmit}
        />
      ) : null}

      {generatedPassword ? (
        <TemporaryPasswordDialog
          key={generatedPassword.password}
          item={generatedPassword}
          onClose={() => setGeneratedPassword(null)}
        />
      ) : null}

      {confirmInfo ? (
        <AlertDialog
          isOpen
          onOpenChange={(open) => {
            if (!open && !confirmBusy) setConfirm(null);
          }}
          title={confirmInfo.title}
          description={confirmInfo.description}
          actionLabel={confirmInfo.actionLabel}
          actionVariant="destructive"
          isActionLoading={confirmBusy}
          cancelLabel="Cancel"
          onAction={handleConfirmAction}
        />
      ) : null}
    </VStack>
  );
}
