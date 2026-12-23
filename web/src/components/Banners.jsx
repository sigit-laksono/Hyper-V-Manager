import { memo } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { VStack } from '@astryxdesign/core/Layout';
import { Eye } from 'lucide-react';
import { useStoreSelector } from './useStoreState.js';

const selectAgentError = (state) => (!state.state.agentOk && state.state.agentError) || null;
const selectRole = (state) => state.me?.role || '';
const selectSelectedHostName = (state) => {
  if (!state.hosts || state.hosts.length <= 1) return '';
  const host = state.hosts.find((h) => h.id === state.selectedHostId);
  return host?.name || '';
};

export default memo(function Banners() {
  const agentError = useStoreSelector(selectAgentError);
  const role = useStoreSelector(selectRole);
  const hostName = useStoreSelector(selectSelectedHostName);
  const showAgent = Boolean(agentError);
  const showViewer = role === 'viewer';
  if (!showAgent && !showViewer) return null;

  return (
    <VStack gap={2}>
      {showAgent ? (
        <Banner
          status="error"
          title={hostName ? `Hyper-V tidak dapat diakses (${hostName})` : 'Hyper-V tidak dapat diakses'}
          description={agentError}
        />
      ) : null}
      {showViewer ? (
        <Banner
          status="info"
          icon={<Eye size={16} />}
          title="Mode lihat saja"
          description="Akun Anda (viewer) hanya dapat memantau status VM dan aktivitas. Semua tombol kendali disembunyikan."
        />
      ) : null}
    </VStack>
  );
});
