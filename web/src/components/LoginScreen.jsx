import { useEffect, useRef, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Banner } from '@astryxdesign/core/Banner';
import { VStack, HStack, Stack } from '@astryxdesign/core/Layout';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { Eye, EyeOff, Lock, LogIn, ShieldCheck } from 'lucide-react';
import { store } from '../store.js';
import { useStoreState } from './useStoreState.js';
import ThemeToggle from './ThemeToggle.jsx';

export default function LoginScreen() {
  const state = useStoreState();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const usernameRef = useRef(null);
  const passwordRef = useRef(null);

  useEffect(() => {
    usernameRef.current?.focus();
  }, []);

  async function handleSubmit(e) {
    e?.preventDefault();
    const ok = await store.login(username.trim(), password);
    if (!ok) {
      setPassword('');
      passwordRef.current?.focus();
    }
  }

  return (
    <HStack className="login-shell" gap={0} vAlign="stretch">
      <VStack className="login-brand" gap={8} justify="between">
        <VStack gap={4} className="login-brand-copy">
          <Heading level={1} className="login-title">
            HyperV Web Manager
          </Heading>
          <Text type="body" className="login-tagline">
            Panel kendali Hyper-V dari browser, real-time &amp; multi-pengguna
          </Text>
        </VStack>
        <VStack gap={3} className="login-meta">
          <HStack gap={2} vAlign="start">
            <ShieldCheck size={16} />
            <Text type="supporting">Butuh hak Administrator di server Hyper-V</Text>
          </HStack>
          <HStack gap={2} vAlign="start">
            <Lock size={16} />
            <Text type="supporting">
              Terhubung ke <Text as="span" type="code">{location.host}</Text>. Gunakan HTTPS atau
              reverse proxy bila diakses dari internet.
            </Text>
          </HStack>
        </VStack>
      </VStack>

      <ThemeToggle className="login-theme-toggle" />

      <VStack className="login-panel" gap={6} vAlign="center" hAlign="center">
        <VStack className="login-form-wrap" gap={5}>
          <VStack gap={1}>
            <Heading level={2} className="login-form-title">
              Masuk
            </Heading>
            <Text type="supporting">Masuk untuk mengelola host Hyper-V.</Text>
          </VStack>

          {state.loginInfo && !state.loginError ? (
            <Banner status="info" title="Informasi" description={state.loginInfo} />
          ) : null}
          {state.loginError ? (
            <Banner status="error" title="Login gagal" description={state.loginError} />
          ) : null}

          <form className="login-form" onSubmit={handleSubmit} noValidate>
            <VStack gap={4}>
              <TextInput
                ref={usernameRef}
                label="Username"
                value={username}
                onChange={setUsername}
                isRequired
                autoComplete="username"
                autoCapitalize="none"
                hasSpellCheck={false}
                width="100%"
                isDisabled={state.loggingIn}
              />
              <HStack gap={2} vAlign="end" width="100%">
                <Stack width="100%">
                  <TextInput
                    ref={passwordRef}
                    label="Password"
                    type={showPw ? 'text' : 'password'}
                    value={password}
                    onChange={setPassword}
                    isRequired
                    autoComplete="current-password"
                    width="100%"
                    isDisabled={state.loggingIn}
                  />
                </Stack>
                <IconButton
                  label={showPw ? 'Sembunyikan password' : 'Tampilkan password'}
                  tooltip={showPw ? 'Sembunyikan password' : 'Tampilkan password'}
                  icon={showPw ? <EyeOff size={16} /> : <Eye size={16} />}
                  variant="ghost"
                  onClick={() => setShowPw((v) => !v)}
                />
              </HStack>
              <Button
                type="submit"
                label="Masuk"
                variant="primary"
                size="lg"
                icon={<LogIn size={16} />}
                isLoading={state.loggingIn}
                isDisabled={state.loggingIn}
                width="100%"
              />
            </VStack>
          </form>
        </VStack>
        <Text as="footer" type="supporting" className="login-credit">
          {`HyperV Web Manager${state.version ? ` v${state.version}` : ''}`}
        </Text>
      </VStack>
    </HStack>
  );
}
