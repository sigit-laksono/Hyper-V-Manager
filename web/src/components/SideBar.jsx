import { memo } from 'react';
import {
  SideNav,
  SideNavCollapseButton,
  SideNavItem,
  SideNavSection,
  useSideNavCollapse,
} from '@astryxdesign/core/SideNav';
import { Text } from '@astryxdesign/core/Text';
import { HStack } from '@astryxdesign/core/Layout';
import { LayoutDashboard, Network, Server, Settings, Users, HardDrive } from 'lucide-react';
import { pageHash } from '../navigation.js';
import { store } from '../store.js';
import { shallowEqual, useStoreSelector } from './useStoreState.js';

const selectNav = (state) => ({
  page: state.page,
  role: state.me?.role || '',
  vmCount: Array.isArray(state.state.vms) ? state.state.vms.length : 0,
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

// Baris atas sidebar: judul menu + tombol ciutkan. Saat diciutkan hanya tombol yang tampil.
function SideNavTop() {
  const { isCollapsed } = useSideNavCollapse();
  return (
    <HStack
      className="sidenav-top"
      gap={2}
      vAlign="center"
      hAlign={isCollapsed ? 'center' : 'between'}
    >
      {isCollapsed ? null : (
        <Text as="span" type="supporting" weight="medium">
          Menu
        </Text>
      )}
      <SideNavCollapseButton label="Collapse or expand sidebar" size="sm" />
    </HStack>
  );
}

export default memo(function SideBar() {
  const { page, role, vmCount } = useStoreSelector(selectNav, shallowEqual);
  const isAdmin = role === 'admin';

  return (
    <SideNav
      aria-label="Page navigation"
      collapsible={{ defaultIsCollapsed: false, hasButton: false }}
      header={<SideNavTop />}
    >
      <SideNavSection title="Menu" isHeaderHidden>
        <SideNavItem
          label="Dashboard"
          icon={<LayoutDashboard size={16} />}
          href={pageHash('dashboard')}
          isSelected={page === 'dashboard'}
          onClick={navClick('dashboard')}
        />
        <SideNavItem
          label="Virtual Machine"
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
          label="Network"
          icon={<Network size={16} />}
          href={pageHash('network')}
          isSelected={page === 'network'}
          onClick={navClick('network')}
        />
        {isAdmin ? (
          <SideNavItem
            label="Images"
            icon={<HardDrive size={16} />}
            href={pageHash('images')}
            isSelected={page === 'images'}
            onClick={navClick('images')}
          />
        ) : null}
        {isAdmin ? (
          <SideNavItem
            label="User management"
            icon={<Users size={16} />}
            href={pageHash('users')}
            isSelected={page === 'users'}
            onClick={navClick('users')}
          />
        ) : null}
        {isAdmin ? (
          <SideNavItem
            label="Settings"
            icon={<Settings size={16} />}
            href={pageHash('settings')}
            isSelected={page === 'settings'}
            onClick={navClick('settings')}
          />
        ) : null}
      </SideNavSection>
    </SideNav>
  );
});
