import { lazy, Suspense } from 'react';
import { AppShell as Shell } from '@astryxdesign/core/AppShell';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Text } from '@astryxdesign/core/Text';
import { useStoreSelector } from './useStoreState.js';
import TopBar from './TopBar.jsx';
import SideBar from './SideBar.jsx';
import Banners from './Banners.jsx';
import DashboardPage from '../pages/DashboardPage.jsx';
import VmsPage from '../pages/VmsPage.jsx';
import NetworkPage from '../pages/NetworkPage.jsx';
import UsersPage from '../pages/UsersPage.jsx';

const VmDrawer = lazy(() => import('./VmDrawer.jsx'));
const Modals = lazy(() => import('./Modals.jsx'));

const selectPage = (state) => state.page;
const selectRole = (state) => state.me?.role || '';
const selectLazyOpen = (state) => Boolean(state.drawerVm || state.modal);

function LazyFallback() {
  return (
    <HStack className="lazy-fallback" hAlign="center" vAlign="center" gap={2}>
      <Spinner size="sm" label="Memuat panel." />
      <Text type="supporting">Memuat panel.</Text>
    </HStack>
  );
}

export default function AppShell() {
  const page = useStoreSelector(selectPage);
  const role = useStoreSelector(selectRole);
  const lazyOpen = useStoreSelector(selectLazyOpen);
  const isAdmin = role === 'admin';
  const activePage = page === 'users' && !isAdmin ? 'dashboard' : page;

  return (
    <>
      <Shell
        topNav={<TopBar />}
        sideNav={<SideBar />}
        mobileNav={{ breakpoint: 'lg' }}
        height="auto"
        variant="elevated"
        contentPadding={0}
      >
        <VStack className="page-container" gap={4}>
          <Banners />
          {activePage === 'dashboard' ? <DashboardPage /> : null}
          {activePage === 'vms' ? <VmsPage /> : null}
          {activePage === 'network' ? <NetworkPage /> : null}
          {activePage === 'users' && isAdmin ? <UsersPage /> : null}
        </VStack>
      </Shell>
      <Suspense fallback={lazyOpen ? <LazyFallback /> : null}>
        <VmDrawer />
        <Modals />
      </Suspense>
    </>
  );
}
