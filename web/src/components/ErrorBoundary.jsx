import { Component } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { RefreshCw } from 'lucide-react';

export default class ErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('Terjadi kesalahan render:', error, info?.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    const detail = error?.message || String(error);
    return (
      <VStack className="boot-screen" hAlign="center" vAlign="center" gap={4} role="alert">
        <Card className="login-card" padding={6}>
          <VStack gap={4} hAlign="center">
            <VStack gap={1} hAlign="center">
              <Heading level={1}>HyperV Web Manager</Heading>
              <Text type="supporting">Terjadi kesalahan saat menampilkan halaman ini</Text>
            </VStack>
            <Text type="body" className="text-error">
              {detail}
            </Text>
            <Text type="supporting">
              Muat ulang halaman untuk mencoba lagi. Jika masalah berlanjut, periksa log browser atau server.
            </Text>
            {import.meta.env?.DEV && error?.stack ? (
              <Text as="span" type="code" className="error-stack">
                {error.stack}
              </Text>
            ) : null}
            <Button
              label="Muat Ulang"
              variant="primary"
              size="lg"
              icon={<RefreshCw size={16} />}
              onClick={() => window.location.reload()}
            />
          </VStack>
        </Card>
      </VStack>
    );
  }
}

