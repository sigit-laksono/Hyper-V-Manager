import { Heading } from '@astryxdesign/core/Heading';
import { VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import VmGrid, { VmToolbar } from '../components/VmGrid.jsx';

export default function VmsPage() {
  return (
    <VStack gap={5}>
      <VStack gap={1}>
        <Heading level={1}>Daftar VM</Heading>
        <Text type="supporting">Cari dan kelola VM Hyper-V di host ini.</Text>
      </VStack>
      <VStack className="vm-section" gap={4}>
        <VmToolbar />
        <VmGrid />
      </VStack>
    </VStack>
  );
}
