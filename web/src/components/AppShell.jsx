import { lazy, Suspense } from 'react';
import { HStack, Stack } from '@astryxdesign/core/Layout';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Text } from '@astryxdesign/core/Text';
import { useStoreSelector } from './useStoreState.js';
import TopBar from './TopBar.jsx';
import Banners from './Banners.jsx';
import StatsCards from './StatsCards.jsx';
import VmGrid, { VmToolbar } from './VmGrid.jsx';
import ActivityPanel from './ActivityPanel.jsx';

const VmDrawer = lazy(() => import('./VmDrawer.jsx'));
const Modals = lazy(() => import('./Modals.jsx'));

const selectVersion = (state) => state.version || '';
const selectLazyOpen = (state) => Boolean(state.drawerVm || state.modal);

function LazyFallback() {
  return (
    <HStack className="lazy-fallback" hAlign="center" vAlign="center" gap={2}>
      <Spinner size="sm" label="Memuat panel…" />
      <Text type="supporting">Memuat panel…</Text>
    </HStack>
  );
}

export default function AppShell() {
  const version = useStoreSelector(selectVersion);
  const lazyOpen = useStoreSelector(selectLazyOpen);

  return (
    <Stack className="app-shell" direction="vertical" gap={0}>
      <TopBar />
      <Stack as="main" className="main" direction="vertical" gap={4}>
        <Banners />
        <StatsCards />
        <HStack className="content-grid" gap={4} vAlign="start" wrap="wrap">
          <Stack className="vm-section" direction="vertical" gap={3}>
            <VmToolbar />
            <VmGrid />
          </Stack>
          <ActivityPanel />
        </HStack>
      </Stack>
      <Stack as="footer" className="app-footer" direction="horizontal" hAlign="center" gap={2}>
        <Text type="supporting">HyperV Web Manager{version ? ` v${version}` : ''}</Text>
      </Stack>
      <Suspense fallback={lazyOpen ? <LazyFallback /> : null}>
        <VmDrawer />
        <Modals />
      </Suspense>
    </Stack>
  );
}
