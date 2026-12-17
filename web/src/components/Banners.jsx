import { Banner } from '@astryxdesign/core/Banner';
import { VStack } from '@astryxdesign/core/Layout';
import { Eye } from 'lucide-react';

export default function Banners({ state }) {
  const demo = state.demo || state.state.demo;
  const showAgent = !state.state.agentOk && state.state.agentError;
  const showViewer = state.me?.role === 'viewer';
  if (!showAgent && !demo && !showViewer) return null;

  return (
    <VStack gap={2}>
      {showAgent ? (
        <Banner
          status="error"
          title="Hyper-V tidak dapat diakses."
          description={state.state.agentError}
        />
      ) : null}
      {demo ? (
        <Banner
          status="info"
          title="Mode Demo."
          description="Data VM di bawah adalah tiruan untuk mencoba tampilan — tidak ada VM sungguhan yang berubah. Jalankan tanpa --demo (dan sebagai Administrator) untuk mengelola Hyper-V asli."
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
}
