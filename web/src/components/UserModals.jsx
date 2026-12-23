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
      setError('Enter your current password.');
      return;
    }
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    if (username && newPassword.toLowerCase() === username.toLowerCase()) {
      setError("Password can't be the same as the username.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords don't match.");
      return;
    }
    setPending(true);
    try {
      await api('POST', '/api/me/password', { currentPassword, newPassword });
      store.toast('success', 'Password changed', 'Your password was changed. Other sessions were signed out.');
      store.closeModal();
      setPending(false);
    } catch (err) {
      if (err.status !== 401) setError(err.message || "Couldn't change password.");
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
            title="Change password"
            onOpenChange={(open) => {
              if (!open) close();
            }}
          />
        }
        content={
          <LayoutContent>
            <form id="change-password-form" onSubmit={handleSubmit} noValidate>
              <VStack gap={4}>
                {error ? <Banner status="error" title={error} /> : null}
                <TextInput
                  label="Current password"
                  type="password"
                  value={currentPassword}
                  onChange={setCurrentPassword}
                  isRequired
                  autoComplete="current-password"
                  isDisabled={pending}
                  width="100%"
                />
                <TextInput
                  label="New password"
                  type="password"
                  value={newPassword}
                  onChange={setNewPassword}
                  isRequired
                  description="At least 8 characters, not your username."
                  autoComplete="new-password"
                  isDisabled={pending}
                  width="100%"
                />
                <TextInput
                  label="Confirm new password"
                  type="password"
                  value={confirmPassword}
                  onChange={setConfirmPassword}
                  isRequired
                  autoComplete="new-password"
                  isDisabled={pending}
                  width="100%"
                />
                <Text type="supporting">Other devices will be signed out.</Text>
              </VStack>
            </form>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack gap={2} hAlign="end">
              <Button label="Cancel" variant="secondary" isDisabled={pending} onClick={close} />
              <Button
                type="submit"
                form="change-password-form"
                label="Change password"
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
