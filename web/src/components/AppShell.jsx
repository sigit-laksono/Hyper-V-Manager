import { useEffect, useState } from 'react';
import { HStack, Stack } from '@astryxdesign/core/Layout';
import { useStoreState } from './useStoreState.js';
import TopBar from './TopBar.jsx';
import Banners from './Banners.jsx';
import StatsCards from './StatsCards.jsx';
import VmGrid, { VmToolbar } from './VmGrid.jsx';
import ActivityPanel from './ActivityPanel.jsx';
import VmDrawer from './VmDrawer.jsx';
import Modals from './Modals.jsx';

export default function AppShell() {
  const state = useStoreState();
  const [, setTick] = useState(0);

  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 30000);
    return () => clearInterval(id);
  }, []);

  return (
    <Stack className="app-shell" direction="vertical" gap={0}>
      <TopBar state={state} />
      <Stack className="main" direction="vertical" gap={4}>
        <Banners state={state} />
        <StatsCards state={state} />
        <HStack className="content-grid" gap={4} vAlign="start" wrap="wrap">
          <Stack className="vm-section" direction="vertical" gap={3}>
            <VmToolbar state={state} />
            <VmGrid state={state} />
          </Stack>
          <ActivityPanel state={state} />
        </HStack>
      </Stack>
      <VmDrawer state={state} />
      <Modals state={state} />
    </Stack>
  );
}
