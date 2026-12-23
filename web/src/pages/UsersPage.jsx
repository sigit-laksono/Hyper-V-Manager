import { useCallback, useEffect, useState } from 'react';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Heading } from '@astryxdesign/core/Heading';
import { IconButton } from '@astryxdesign/core/IconButton';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Selector } from '@astryxdesign/core/Selector';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Table } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Check, Copy, KeyRound, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { api } from '../api.js';
import { ROLE_LABELS, ROLE_OPTIONS } from '../constants.js';
import { store } from '../store.js';

function formatDate(value) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
}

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

export default function UsersPage() {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [pendingAction, setPendingAction] = useState(null);
  const [form, setForm] = useState({ username: '', role: 'viewer', password: '' });
  const [generatedPassword, setGeneratedPassword] = useState(null);
  const [copied, setCopied] = useState(false);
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
      if (err.status !== 401) setLoadError(err.message || 'Gagal memuat daftar pengguna.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const adminCount = users.filter((u) => u.role === 'admin').length;

  async function handleAdd(e) {
    e?.preventDefault();
    if (busy) return;
    setActionError('');
    const username = form.username.trim();
    if (!username) {
      setActionError('Username wajib diisi.');
      return;
    }
    if (form.password && form.password.length < 8) {
      setActionError('Password minimal 8 karakter.');
      return;
    }
    setPendingAction('add');
    try {
      const body = { username, role: form.role };
      if (form.password) body.password = form.password;
      const res = await api('POST', '/api/users', body);
      if (res?.generatedPassword) {
        setGeneratedPassword({ username: res.user.username, password: res.generatedPassword });
        setCopied(false);
      } else {
        setGeneratedPassword(null);
      }
      setForm({ username: '', role: form.role, password: '' });
      store.toast(
        'success',
        'Pengguna ditambahkan',
        `Pengguna '${res.user.username}' (${ROLE_LABELS[res.user.role] || res.user.role}) berhasil dibuat.`,
      );
      await loadUsers();
    } catch (err) {
      if (err.status !== 401) setActionError(err.message || 'Gagal menambahkan pengguna.');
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
        'Peran diubah',
        `Peran '${user.username}' menjadi ${ROLE_LABELS[role] || role}.`,
      );
      if (store.state.me?.username?.toLowerCase() === user.username.toLowerCase()) {
        store.updateMe({ role });
      }
      await loadUsers();
    } catch (err) {
      if (err.status !== 401) setActionError(err.message || 'Gagal mengubah peran.');
    } finally {
      setPendingAction(null);
    }
  }

  async function handleCopyPassword() {
    if (!generatedPassword) return;
    const ok = await copyToClipboard(generatedPassword.password);
    if (ok) {
      setCopied(true);
    } else {
      setActionError('Gagal menyalin otomatis. Salin password secara manual.');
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
          setCopied(false);
        }
        store.toast(
          'success',
          'Password direset',
          `Password '${username}' direset; semua sesi pengguna diputus.`,
        );
      } else {
        await api('DELETE', `/api/users/${encodeURIComponent(username)}`);
        if (generatedPassword?.username?.toLowerCase() === username.toLowerCase()) {
          setGeneratedPassword(null);
        }
        store.toast('success', 'Pengguna dihapus', `Pengguna '${username}' dihapus.`);
        if (store.state.me?.username?.toLowerCase() === username.toLowerCase()) {
          shouldReload = false;
          store.sessionLost('Akun Anda telah dihapus. Silakan masuk kembali.');
        }
      }
      setConfirm(null);
      if (shouldReload) await loadUsers();
    } catch (err) {
      if (err.status !== 401) {
        setActionError(err.message || 'Operasi gagal.');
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
      width: 150,
      renderCell: (user) => (
        <Text as="span" weight="medium">
          {user.username}
        </Text>
      ),
    },
    {
      key: 'role',
      header: 'Peran',
      width: 200,
      renderCell: (user) => {
        const isLastAdmin = user.role === 'admin' && adminCount <= 1;
        return (
          <Selector
            label={`Peran ${user.username}`}
            isLabelHidden
            value={user.role}
            onChange={(role) => handleRoleChange(user, role)}
            options={ROLE_OPTIONS}
            isDisabled={busy || isLastAdmin}
            disabledMessage={
              isLastAdmin ? 'Admin terakhir tidak dapat diturunkan perannya.' : undefined
            }
            size="sm"
          />
        );
      },
    },
    {
      key: 'createdAt',
      header: 'Dibuat',
      width: 180,
      renderCell: (user) => (
        <Text as="span" type="supporting">
          {formatDate(user.createdAt)}
        </Text>
      ),
    },
    {
      key: 'actions',
      header: 'Aksi',
      width: 130,
      renderCell: (user) => {
        const isLastAdmin = user.role === 'admin' && adminCount <= 1;
        return (
          <HStack gap={1} vAlign="center" wrap="nowrap">
            <Button
              label="Reset"
              size="sm"
              variant="ghost"
              icon={<KeyRound size={16} />}
              tooltip="Reset password"
              isDisabled={busy}
              onClick={() => setConfirm({ kind: 'reset', username: user.username })}
            />
            <IconButton
              label={`Hapus pengguna ${user.username}`}
              tooltip={isLastAdmin ? 'Admin terakhir tidak dapat dihapus.' : 'Hapus'}
              icon={<Trash2 size={16} />}
              variant="ghost"
              size="sm"
              isDisabled={busy || isLastAdmin}
              onClick={() => setConfirm({ kind: 'delete', username: user.username })}
            />
          </HStack>
        );
      },
    },
  ];

  const confirmInfo = confirm
    ? confirm.kind === 'delete'
      ? {
          title: 'Hapus pengguna?',
          description: `Pengguna '${confirm.username}' akan dihapus permanen dan semua sesi aktifnya diputus. Tindakan ini tidak dapat dibatalkan.`,
          actionLabel: 'Hapus',
          danger: true,
        }
      : {
          title: 'Reset password?',
          description: `Password untuk '${confirm.username}' akan direset ke password acak baru. Semua sesi aktif pengguna tersebut akan diputus dan password baru hanya ditampilkan sekali.`,
          actionLabel: 'Reset password',
          danger: true,
        }
    : null;

  return (
    <VStack gap={5} className="users-page">
      <VStack gap={1}>
        <Heading level={1}>Pengguna</Heading>
        <Text type="supporting">
          Kelola akun admin dan viewer. Perubahan berlaku tanpa restart server.
        </Text>
      </VStack>

      {actionError ? (
        <Banner
          status="error"
          title="Operasi gagal"
          description={actionError}
          isDismissable
          dismissLabel="Tutup pesan"
          onDismiss={() => setActionError('')}
        />
      ) : null}

      <HStack className="users-layout" gap={6} vAlign="start" wrap="wrap">
        <VStack className="users-main" gap={4}>
          {generatedPassword ? (
            <Banner
              status="warning"
              title={`Password untuk '${generatedPassword.username}'`}
              description={
                <VStack gap={2}>
                  <Text as="span">
                    Password sementara ini hanya ditampilkan sekali. Salin sekarang sebelum
                    meninggalkan halaman.
                  </Text>
                  <HStack gap={3} vAlign="center" wrap="wrap">
                    <Text as="span" type="code">
                      {generatedPassword.password}
                    </Text>
                    <Button
                      label={copied ? 'Tersalin' : 'Salin password'}
                      size="sm"
                      variant="secondary"
                      icon={copied ? <Check size={16} /> : <Copy size={16} />}
                      onClick={handleCopyPassword}
                    />
                  </HStack>
                </VStack>
              }
              isDismissable
              dismissLabel="Tutup password"
              onDismiss={() => {
                setGeneratedPassword(null);
                setCopied(false);
              }}
            />
          ) : null}

          <VStack gap={3}>
            <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
              <HStack gap={2} vAlign="center">
                <Text as="h2" weight="medium" className="section-title">
                  Daftar pengguna
                </Text>
                {!loadError ? (
                  <Text as="span" type="supporting" className="mono">
                    {loading ? 'Memuat…' : `${users.length} pengguna`}
                  </Text>
                ) : null}
              </HStack>
              <Button
                label="Muat ulang"
                variant="ghost"
                size="sm"
                icon={<RefreshCw size={16} />}
                isLoading={loading && users.length > 0}
                isDisabled={busy || loading}
                onClick={loadUsers}
              />
            </HStack>

            {loadError ? (
              <Banner
                status="error"
                title="Gagal memuat daftar pengguna"
                description={loadError}
                endContent={
                  <Button
                    label="Coba lagi"
                    variant="ghost"
                    size="sm"
                    isLoading={loading}
                    onClick={loadUsers}
                  />
                }
              />
            ) : null}

            {loading && users.length === 0 ? (
              <HStack gap={2} vAlign="center">
                <Spinner size="sm" aria-label="Memuat daftar pengguna" />
                <Text type="supporting">Memuat daftar pengguna…</Text>
              </HStack>
            ) : (
              <Card padding={0} className="users-table-card">
                <Table
                  data={users}
                  columns={columns}
                  idKey="username"
                  density="compact"
                  hasHover
                  emptyState={
                    <EmptyState
                      title="Belum ada pengguna"
                      description="Tambahkan pengguna pertama melalui formulir di samping."
                      isCompact
                    />
                  }
                />
              </Card>
            )}
          </VStack>
        </VStack>

        <Card padding={5} className="user-add-card">
          <VStack gap={4}>
            <VStack gap={1}>
              <Text as="h2" weight="medium" className="section-title">
                Tambah pengguna
              </Text>
              <Text type="supporting">Akun baru langsung dapat digunakan.</Text>
            </VStack>
            <form id="add-user-form" onSubmit={handleAdd} noValidate>
              <VStack gap={3}>
                <TextInput
                  label="Username"
                  value={form.username}
                  onChange={(username) => setForm((prev) => ({ ...prev, username }))}
                  isRequired
                  placeholder="contoh: budi"
                  description="2–32 karakter: huruf, angka, titik, garis bawah, atau tanda hubung."
                  maxLength={32}
                  autoComplete="off"
                  hasSpellCheck={false}
                  isDisabled={busy}
                  width="100%"
                />
                <Selector
                  label="Peran"
                  isRequired
                  value={form.role}
                  onChange={(role) => setForm((prev) => ({ ...prev, role: role || 'viewer' }))}
                  options={ROLE_OPTIONS}
                  isDisabled={busy}
                />
                <TextInput
                  label="Password (opsional)"
                  type="password"
                  value={form.password}
                  onChange={(password) => setForm((prev) => ({ ...prev, password }))}
                  description="Minimal 8 karakter. Kosongkan untuk dibuat otomatis."
                  autoComplete="new-password"
                  isDisabled={busy}
                  width="100%"
                />
                <Button
                  type="submit"
                  form="add-user-form"
                  label="Tambah pengguna"
                  variant="primary"
                  icon={<Plus size={16} />}
                  isLoading={pendingAction === 'add'}
                  isDisabled={busy}
                  width="100%"
                />
              </VStack>
            </form>
          </VStack>
        </Card>
      </HStack>

      {confirmInfo ? (
        <AlertDialog
          isOpen
          onOpenChange={(open) => {
            if (!open && !confirmBusy) setConfirm(null);
          }}
          title={confirmInfo.title}
          description={confirmInfo.description}
          actionLabel={confirmInfo.actionLabel}
          actionVariant={confirmInfo.danger ? 'destructive' : 'primary'}
          isActionLoading={confirmBusy}
          cancelLabel="Batal"
          onAction={handleConfirmAction}
        />
      ) : null}
    </VStack>
  );
}
