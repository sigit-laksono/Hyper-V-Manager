import { useEffect, useRef } from 'react';
import { useToast } from '@astryxdesign/core/Toast';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { VStack } from '@astryxdesign/core/Layout';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { RefreshCw } from 'lucide-react';
import { store } from './store.js';
import LoginScreen from './components/LoginScreen.jsx';
import AppShell from './components/AppShell.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import { useStoreSelector } from './components/useStoreState.js';

const selectBoot = (state) => state.boot;
const selectBootError = (state) => state.bootError;
const selectMe = (state) => state.me;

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
      <Spinner size="lg" label="Loading HyperV Web Manager…" />
    </VStack>
  );
}

function BootError({ message, onRetry }) {
  return (
    <VStack className="boot-screen" hAlign="center" vAlign="center" gap={4}>
      <Card className="login-card" padding={6}>
        <VStack gap={4} hAlign="center">
          <VStack gap={1} hAlign="center">
            <Heading level={1}>HyperV Web Manager</Heading>
            <Text type="supporting">Couldn't connect to the server</Text>
          </VStack>
          <Text type="body" className="text-error">
            {message}
          </Text>
          <Button
            label="Try again"
            variant="primary"
            size="lg"
            icon={<RefreshCw size={16} />}
            onClick={onRetry}
          />
        </VStack>
      </Card>
    </VStack>
  );
}

export default function App() {
  const boot = useStoreSelector(selectBoot);
  const bootError = useStoreSelector(selectBootError);
  const me = useStoreSelector(selectMe);
  const booted = useRef(false);

  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    store.installUrlSync();
    store.boot();
  }, []);

  let view;
  if (boot === 'loading') {
    view = <BootScreen />;
  } else if (boot === 'error') {
    view = <BootError message={bootError} onRetry={() => store.boot()} />;
  } else if (!me) {
    view = <LoginScreen />;
  } else {
    view = <AppShell />;
  }

  return (
    <>
      <ToastBridge />
      <ErrorBoundary>{view}</ErrorBoundary>
    </>
  );
}

