import { lazy, Suspense } from 'react';
import { AppShell as Shell } from '@astryxdesign/core/AppShell';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Text } from '@astryxdesign/core/Text';
import { useStoreSelector } from './useStoreState.js';
import TopBar from './TopBar.jsx';
import SideBar from './SideBar.jsx';
import Banners from './Banners.jsx';
import JobsPanel from './JobsPanel.jsx';
import DashboardPage from '../pages/DashboardPage.jsx';
import VmsPage from '../pages/VmsPage.jsx';
import NetworkPage from '../pages/NetworkPage.jsx';
import UsersPage from '../pages/UsersPage.jsx';
import ImagesPage from '../pages/ImagesPage.jsx';
import SettingsPage from '../pages/SettingsPage.jsx';

const VmDetailPage = lazy(() => import('../pages/VmDetailPage.jsx'));
const CreateVmPage = lazy(() => import('../pages/CreateVmPage.jsx'));
const Modals = lazy(() => import('./Modals.jsx'));

const selectPage = (state) => state.page;
const selectRole = (state) => state.me?.role || '';
const selectDetailVm = (state) => state.drawerVm;
const selectCreateOpen = (state) => state.modal?.kind === 'create';
const selectLazyOpen = (state) => Boolean(state.modal) && state.modal.kind !== 'create';

function LazyFallback() {
  return (
    <HStack className="lazy-fallback" hAlign="center" vAlign="center" gap={2}>
      <Spinner size="sm" label="Loading panel" />
      <Text type="supporting">Loading panel…</Text>
    </HStack>
  );
}

function DetailFallback() {
  return (
    <HStack className="vm-detail-fallback" hAlign="center" vAlign="center" gap={2}>
      <Spinner size="sm" label="Loading VM details" />
      <Text type="supporting">Loading VM details…</Text>
    </HStack>
  );
}

function CreateFallback() {
  return (
    <HStack className="vm-detail-fallback" hAlign="center" vAlign="center" gap={2}>
      <Spinner size="sm" label="Loading Create VM form" />
      <Text type="supporting">Loading form…</Text>
    </HStack>
  );
}

export default function AppShell() {
  const page = useStoreSelector(selectPage);
  const role = useStoreSelector(selectRole);
  const detailVm = useStoreSelector(selectDetailVm);
  const createOpen = useStoreSelector(selectCreateOpen);
  const lazyOpen = useStoreSelector(selectLazyOpen);
  const isAdmin = role === 'admin';
  const activePage =
    (page === 'users' || page === 'settings' || page === 'images') && !isAdmin ? 'dashboard' : page;

  return (
    <>
      <Shell
        className="app-shell"
        topNav={<TopBar />}
        sideNav={<SideBar />}
        mobileNav={{ breakpoint: 'lg' }}
        height="auto"
        variant="elevated"
        contentPadding={0}
      >
        <VStack className="page-container" gap={4}>
          <Banners />
          <JobsPanel />
          {createOpen && isAdmin ? (
            <Suspense fallback={<CreateFallback />}>
              <CreateVmPage />
            </Suspense>
          ) : (
            <>
              {activePage === 'dashboard' ? <DashboardPage /> : null}
              {activePage === 'vms' ? (
                detailVm ? (
                  <Suspense fallback={<DetailFallback />}>
                    <VmDetailPage />
                  </Suspense>
                ) : (
                  <VmsPage />
                )
              ) : null}
              {activePage === 'network' ? <NetworkPage /> : null}
              {activePage === 'images' && isAdmin ? <ImagesPage /> : null}
              {activePage === 'users' && isAdmin ? <UsersPage /> : null}
              {activePage === 'settings' && isAdmin ? <SettingsPage /> : null}
            </>
          )}
        </VStack>
      </Shell>
      <Suspense fallback={lazyOpen ? <LazyFallback /> : null}>
        <Modals />
      </Suspense>
    </>
  );
}
