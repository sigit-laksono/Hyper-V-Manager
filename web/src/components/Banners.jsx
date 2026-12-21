import { memo } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { VStack } from '@astryxdesign/core/Layout';
import { Eye } from 'lucide-react';
import { useStoreSelector } from './useStoreState.js';

const selectDemo = (state) => Boolean(state.demo || state.state.demo);
const selectAgentError = (state) => (!state.state.agentOk && state.state.agentError) || null;
const selectRole = (state) => state.me?.role || '';

export default memo(function Banners() {
  const demo = useStoreSelector(selectDemo);
  const agentError = useStoreSelector(selectAgentError);
  const role = useStoreSelector(selectRole);
  const showAgent = Boolean(agentError);
  const showViewer = role === 'viewer';
  if (!showAgent && !demo && !showViewer) return null;

  return (
    <VStack gap={2}>
      {showAgent ? (
        <Banner
          status="error"
          title="Hyper-V tidak dapat diakses."
          description={agentError}
        />
      ) : null}
      {demo ? (
        <Banner
          status="info"
          title="Mode Demo."
          description="Data VM di bawah adalah tiruan untuk mencoba tampilan, tidak ada VM sungguhan yang berubah. Jalankan tanpa --demo (dan sebagai Administrator) untuk mengelola Hyper-V asli."
        />
      ) : null}
      {showViewer ? (
        <Banner
          status="info"
          icon={<Eye size={18} />}
          title="Mode lihat saja."
          description="Akun Anda (viewer) hanya dapat memantau status VM dan aktivitas. Semua tombol kendali disembunyikan."
        />
      ) : null}
    </VStack>
  );
});
