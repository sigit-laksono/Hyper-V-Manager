import { createRoot } from 'react-dom/client';
import '@astryxdesign/theme-neutral/fonts.css';
import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import '@astryxdesign/theme-neutral/theme.css';
import './styles/app.css';
import { Theme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral/built';
import { InternationalizationProvider } from '@astryxdesign/core/i18n';
import App from './App.jsx';

// Astryx belum punya katalog locale Indonesia; set locale "id" + terjemahkan label bawaan yang tampil.
const idOverrides = {
  id: {
    '@astryx.field.required': 'Wajib',
    '@astryx.slider.required': 'Wajib',
    '@astryx.fileInput.required': 'Wajib',
  },
};

createRoot(document.getElementById('root')).render(
  <Theme theme={neutralTheme} mode="dark">
    <InternationalizationProvider locale="id" overrides={idOverrides}>
      <App />
    </InternationalizationProvider>
  </Theme>,
);
