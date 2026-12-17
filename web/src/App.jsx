import { useEffect, useRef, useSyncExternalStore } from 'react';
import { useToast } from '@astryxdesign/core/Toast';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { VStack, HStack } from '@astryxdesign/core/Layout';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { RefreshCw, Server } from 'lucide-react';
import { store } from './store.js';
import LoginScreen from './components/LoginScreen.jsx';
import AppShell from './components/AppShell.jsx';

function ToastBridge() {
  const showToast = useToast();
  useEffect(() => {
    store.setToastFn(showToast);
    return () => store.setToastFn(null);
  }, [showToast]);
  return null;
}

function BootScreen() {
  return (
    <VStack className="boot-screen" hAlign="center" vAlign="center" gap={4}>
      <HStack className="brand-mark big" hAlign="center" vAlign="center">
        <Server size={26} />
      </HStack>
      <Spinner size="lg" label="Memuat HyperV Web Manager…" />
    </VStack>
  );
}

function BootError({ message, onRetry }) {
  return (
    <VStack className="boot-screen" hAlign="center" vAlign="center" gap={4}>
      <Card className="login-card" padding={6}>
        <VStack gap={4} hAlign="center">
          <HStack className="brand-mark big" hAlign="center" vAlign="center">
            <Server size={26} />
          </HStack>
          <VStack gap={1} hAlign="center">
            <Heading level={2}>HyperV Web Manager</Heading>
            <Text type="supporting">Gagal terhubung ke server</Text>
          </VStack>
          <Text type="body" className="text-error">
            {message}
          </Text>
          <Button
            label="Coba Lagi"
            variant="primary"
            size="lg"
            icon={<RefreshCw size={17} />}
            onClick={onRetry}
          />
        </VStack>
      </Card>
    </VStack>
  );
}

export default function App() {
  const state = useSyncExternalStore(store.subscribe, store.getState);
  const booted = useRef(false);

  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    store.boot();
  }, []);

  let view;
  if (state.boot === 'loading') {
    view = <BootScreen />;
  } else if (state.boot === 'error') {
    view = <BootError message={state.bootError} onRetry={() => store.boot()} />;
  } else if (!state.me) {
    view = <LoginScreen />;
  } else {
    view = <AppShell />;
  }

  return (
    <>
      <ToastBridge />
      {view}
    </>
  );
}
