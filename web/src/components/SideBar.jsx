import { memo } from 'react';
import { SideNav, SideNavItem, SideNavSection } from '@astryxdesign/core/SideNav';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/Layout';
import { LayoutDashboard, Network, Server, Users } from 'lucide-react';
import { pageHash } from '../navigation.js';
import { store } from '../store.js';
import { shallowEqual, useStoreSelector } from './useStoreState.js';

const selectNav = (state) => ({
  page: state.page,
  role: state.me?.role || '',
  vmCount: Array.isArray(state.state.vms) ? state.state.vms.length : 0,
  version: state.version || '',
});

function navClick(page) {
  return (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return;
    }
    event.preventDefault();
    store.navigate(page);
  };
}

export default memo(function SideBar() {
  const { page, role, vmCount, version } = useStoreSelector(selectNav, shallowEqual);
  const isAdmin = role === 'admin';

  return (
    <SideNav
      aria-label="Navigasi halaman"
      collapsible={{ defaultIsCollapsed: false, buttonLabel: 'Ciutkan atau bentangkan sidebar' }}
      footer={
        <VStack gap={0} className="sidenav-footer">
          <Text type="supporting">
            HyperV Web Manager{version ? ` v${version}` : ''}
          </Text>
        </VStack>
      }
    >
      <SideNavSection title="Menu">
        <SideNavItem
          label="Dashboard"
          icon={<LayoutDashboard size={16} />}
          href={pageHash('dashboard')}
          isSelected={page === 'dashboard'}
          onClick={navClick('dashboard')}
        />
        <SideNavItem
          label="Daftar VM"
          icon={<Server size={16} />}
          href={pageHash('vms')}
          isSelected={page === 'vms'}
          onClick={navClick('vms')}
          endContent={
            vmCount ? (
              <Text as="span" type="supporting">
                {vmCount}
              </Text>
            ) : null
          }
        />
        <SideNavItem
          label="Jaringan"
          icon={<Network size={16} />}
          href={pageHash('network')}
          isSelected={page === 'network'}
          onClick={navClick('network')}
        />
        {isAdmin ? (
          <SideNavItem
            label="Pengguna"
            icon={<Users size={16} />}
            href={pageHash('users')}
            isSelected={page === 'users'}
            onClick={navClick('users')}
          />
        ) : null}
      </SideNavSection>
    </SideNav>
  );
});
