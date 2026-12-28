import { memo, useSyncExternalStore } from 'react';
import {
  SideNav,
  SideNavHeading,
  SideNavItem,
  SideNavSection,
  useSideNavCollapse,
} from '@astryxdesign/core/SideNav';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/Layout';
import {
  HardDrive,
  LayoutDashboard,
  Moon,
  Network,
  Server,
  Settings,
  Sun,
  Users,
} from 'lucide-react';
import { pageHash } from '../navigation.js';
import { store } from '../store.js';
import { getThemeMode, subscribeThemeMode, toggleThemeMode } from '../themeMode.js';
import BrandMark from './BrandMark.jsx';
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

function SidebarFooter({ version }) {
  const { isCollapsed } = useSideNavCollapse();
  const mode = useSyncExternalStore(subscribeThemeMode, getThemeMode, getThemeMode);
  const label = mode === 'dark' ? 'Light mode' : 'Dark mode';

  if (isCollapsed) {
    return (
      <VStack className="sidebar-footer" gap={1} hAlign="center">
        <IconButton
          className="sidebar-mode-btn"
          label={label}
          tooltip={label}
          variant="ghost"
          size="sm"
          icon={mode === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
          onClick={toggleThemeMode}
        />
      </VStack>
    );
  }

  return (
    <VStack className="sidebar-footer" gap={1}>
      <Button
        className="sidebar-mode-btn"
        label={label}
        variant="ghost"
        size="sm"
        width="100%"
        icon={mode === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
        onClick={toggleThemeMode}
      />
      <Text as="span" type="supporting" className="sidebar-version">
        {version ? `v${version}` : 'HyperV Web Manager'}
      </Text>
    </VStack>
  );
}

export default memo(function SideBar() {
  const { page, role, vmCount, version } = useStoreSelector(selectNav, shallowEqual);
  const isAdmin = role === 'admin';

  return (
    <SideNav
      className="app-sidebar"
      aria-label="Page navigation"
      collapsible={{ defaultIsCollapsed: false, hasButton: true }}
      header={
        <SideNavHeading
          icon={<BrandMark size={36} />}
          heading="HyperV"
          subheading="Web Manager"
          headingHref={pageHash('dashboard')}
        />
      }
      footer={<SidebarFooter version={version} />}
    >
      <SideNavSection title="Platform">
        <SideNavItem
          label="Dashboard"
          icon={<LayoutDashboard size={16} />}
          href={pageHash('dashboard')}
          isSelected={page === 'dashboard'}
          onClick={navClick('dashboard')}
        />
        <SideNavItem
          label="Virtual machines"
          icon={<Server size={16} />}
          href={pageHash('vms')}
          isSelected={page === 'vms'}
          onClick={navClick('vms')}
          endContent={
            vmCount ? (
              <Text as="span" className="nav-count">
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
      </SideNavSection>
      {isAdmin ? (
        <SideNavSection title="Manage">
          <SideNavItem
            label="Images"
            icon={<HardDrive size={16} />}
            href={pageHash('images')}
            isSelected={page === 'images'}
            onClick={navClick('images')}
          />
          <SideNavItem
            label="Users"
            icon={<Users size={16} />}
            href={pageHash('users')}
            isSelected={page === 'users'}
            onClick={navClick('users')}
          />
          <SideNavItem
            label="Settings"
            icon={<Settings size={16} />}
            href={pageHash('settings')}
            isSelected={page === 'settings'}
            onClick={navClick('settings')}
          />
        </SideNavSection>
      ) : null}
    </SideNav>
  );
});
