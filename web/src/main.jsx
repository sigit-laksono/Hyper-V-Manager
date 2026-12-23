import { useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/ibm-plex-sans/latin-400.css';
import '@fontsource/ibm-plex-sans/latin-500.css';
import '@fontsource/ibm-plex-sans/latin-600.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import './theme/rack.css';
import './styles/app.css';
import { Theme } from '@astryxdesign/core/theme';
import { rackTheme } from './theme/rack.js';
import { InternationalizationProvider } from '@astryxdesign/core/i18n';
import { getThemeMode, subscribeThemeMode } from './themeMode.js';
import App from './App.jsx';

// Astryx belum punya katalog locale Indonesia; set locale "id" + terjemahkan label bawaan yang tampil.
const idOverrides = {
  id: {
    '@astryx.field.required': 'Wajib',
    '@astryx.slider.required': 'Wajib',
    '@astryx.fileInput.required': 'Wajib',
    '@astryx.appShell.mobileNavigation': 'Navigasi seluler',
    '@astryx.appShell.skipToContent': 'Lewati ke konten',
    '@astryx.mobileNav.toggle.open': 'Buka navigasi',
    '@astryx.mobileNav.closeNavigation': 'Tutup navigasi',
    '@astryx.mobileNav.navigation': 'Navigasi',
    '@astryx.sideNav.label': 'Navigasi samping',
    '@astryx.sideNav.resizeSidebar': 'Ubah lebar sidebar',
    '@astryx.sideNavCollapseButton.collapseSidebar': 'Ciutkan sidebar',
    '@astryx.sideNavCollapseButton.expandSidebar': 'Bentangkan sidebar',
  },
};

function Root() {
  const mode = useSyncExternalStore(subscribeThemeMode, getThemeMode, getThemeMode);

  return (
    <Theme theme={rackTheme} mode={mode}>
      <InternationalizationProvider locale="id" overrides={idOverrides}>
        <App />
      </InternationalizationProvider>
    </Theme>
  );
}

createRoot(document.getElementById('root')).render(<Root />);
