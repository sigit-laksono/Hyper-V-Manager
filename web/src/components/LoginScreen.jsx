import { useEffect, useRef, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { IconButton } from '@astryxdesign/core/IconButton';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Banner } from '@astryxdesign/core/Banner';
import { VStack, HStack, Stack } from '@astryxdesign/core/Layout';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { Eye, EyeOff, Lock, LockOpen } from 'lucide-react';
import { store } from '../store.js';
import { useStoreState } from './useStoreState.js';
import BrandMark from './BrandMark.jsx';
import ThemeToggle from './ThemeToggle.jsx';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export default function LoginScreen() {
  const state = useStoreState();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const usernameRef = useRef(null);
  const passwordRef = useRef(null);
  const isInsecure = location.protocol === 'http:' && !LOCAL_HOSTS.has(location.hostname);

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
    <VStack className="login-shell" gap={0} hAlign="center" vAlign="center">
      <ThemeToggle className="login-theme-toggle" />

      <Card className="login-frame" padding={0} elevation="low">
        <HStack className="login-layout">
          <VStack className="login-brand-pane" gap={6}>
            <HStack gap={2} vAlign="center">
              <BrandMark size={36} />
              <VStack gap={0}>
                <Text as="span" weight="semibold" className="login-brand-name">
                  HyperV
                </Text>
                <Text as="span" type="supporting" className="login-brand-sub">
                  Web Manager
                </Text>
              </VStack>
            </HStack>

            <VStack className="login-brand-copy" vAlign="center">
              <Text as="p" type="display-2" className="login-brand-title">
                Your Hyper-V host,{' '}
                <Text as="span" type="inherit" className="login-brand-accent">
                  under control.
                </Text>
              </Text>
            </VStack>
          </VStack>

          <VStack className="login-form-pane" gap={6}>
            <VStack gap={5}>
              <Heading level={1} className="login-form-title">
                Sign in
              </Heading>

              {state.loginError ? (
                <Banner status="error" title={state.loginError} />
              ) : state.loginInfo ? (
                <Banner status="info" title={state.loginInfo} />
              ) : null}

              <form className="login-form" onSubmit={handleSubmit} noValidate>
                <VStack gap={4}>
                  <TextInput
                    ref={usernameRef}
                    label="Username"
                    value={username}
                    onChange={setUsername}
                    autoComplete="username"
                    autoCapitalize="none"
                    hasSpellCheck={false}
                    width="100%"
                    isDisabled={state.loggingIn}
                  />
                  <Stack className="password-field" width="100%">
                    <TextInput
                      ref={passwordRef}
                      label="Password"
                      type={showPw ? 'text' : 'password'}
                      value={password}
                      onChange={setPassword}
                      autoComplete="current-password"
                      width="100%"
                      controlClassName="password-control"
                      isDisabled={state.loggingIn}
                    />
                    <IconButton
                      className="password-toggle"
                      label={showPw ? 'Hide password' : 'Show password'}
                      tooltip={showPw ? 'Hide password' : 'Show password'}
                      icon={showPw ? <EyeOff size={16} /> : <Eye size={16} />}
                      variant="ghost"
                      size="sm"
                      onClick={() => setShowPw((v) => !v)}
                    />
                  </Stack>
                  <Button
                    type="submit"
                    label="Sign in"
                    variant="primary"
                    size="lg"
                    isLoading={state.loggingIn}
                    isDisabled={state.loggingIn}
                    width="100%"
                  />
                </VStack>
              </form>
            </VStack>

            <HStack as="footer" gap={2} vAlign="center" wrap="wrap" className="login-footer">
              {isInsecure ? <LockOpen size={14} /> : <Lock size={14} />}
              <Text as="span" type="supporting" className="mono">
                {location.host}
              </Text>
              {isInsecure ? (
                <Text as="span" type="supporting" className="login-insecure">
                  · Unencrypted HTTP
                </Text>
              ) : null}
            </HStack>
          </VStack>
        </HStack>
      </Card>
    </VStack>
  );
}
