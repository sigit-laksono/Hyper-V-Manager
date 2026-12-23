import { useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Layout, LayoutContent, LayoutFooter, HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { KeyRound } from 'lucide-react';
import { api } from '../api.js';
import { store } from '../store.js';

export function ChangePasswordDialog({ state }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const username = state.me?.username || '';

  function close() {
    if (pending) return;
    store.closeModal();
  }

  async function handleSubmit(e) {
    e?.preventDefault();
    if (pending) return;
    setError('');
    if (!currentPassword) {
      setError('Password saat ini wajib diisi.');
      return;
    }
    if (newPassword.length < 8) {
      setError('Password baru minimal 8 karakter.');
      return;
    }
    if (username && newPassword.toLowerCase() === username.toLowerCase()) {
      setError('Password tidak boleh sama dengan username.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Konfirmasi password tidak cocok.');
      return;
    }
    setPending(true);
    try {
      await api('POST', '/api/me/password', { currentPassword, newPassword });
      store.toast('success', 'Password diubah', 'Password berhasil diganti. Sesi lain telah diputus.');
      store.closeModal();
      setPending(false);
    } catch (err) {
      if (err.status !== 401) setError(err.message || 'Gagal mengganti password.');
      setPending(false);
    }
  }

  return (
    <Dialog
      isOpen
      onOpenChange={(open) => {
        if (!open) close();
      }}
      width={480}
      purpose="form"
    >
      <Layout
        header={
          <DialogHeader
            title="Ganti password"
            onOpenChange={(open) => {
              if (!open) close();
            }}
          />
        }
        content={
          <LayoutContent>
            <form id="change-password-form" onSubmit={handleSubmit} noValidate>
              <VStack gap={4}>
                {error ? (
                  <Banner status="error" title="Gagal ganti password" description={error} />
                ) : null}
                <Text type="body">
                  Masukkan password saat ini, lalu pilih password baru minimal 8 karakter dan tidak
                  sama dengan username. Semua sesi Anda di perangkat lain akan diputus setelah
                  password berhasil diganti.
                </Text>
                <TextInput
                  label="Password saat ini"
                  type="password"
                  value={currentPassword}
                  onChange={setCurrentPassword}
                  isRequired
                  autoComplete="current-password"
                  isDisabled={pending}
                  width="100%"
                />
                <TextInput
                  label="Password baru"
                  type="password"
                  value={newPassword}
                  onChange={setNewPassword}
                  isRequired
                  autoComplete="new-password"
                  isDisabled={pending}
                  width="100%"
                />
                <TextInput
                  label="Konfirmasi password baru"
                  type="password"
                  value={confirmPassword}
                  onChange={setConfirmPassword}
                  isRequired
                  autoComplete="new-password"
                  isDisabled={pending}
                  width="100%"
                />
              </VStack>
            </form>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack gap={2} hAlign="end">
              <Button label="Batal" variant="secondary" isDisabled={pending} onClick={close} />
              <Button
                type="submit"
                form="change-password-form"
                label="Ganti password"
                variant="primary"
                icon={<KeyRound size={16} />}
                isLoading={pending}
                isDisabled={pending}
              />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}
