import { Heading } from '@astryxdesign/core/Heading';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import VmGrid, { VmPageActions, VmToolbar } from '../components/VmGrid.jsx';

export default function VmsPage() {
  return (
    <VStack gap={5}>
      <HStack hAlign="between" vAlign="center" gap={3} wrap="wrap">
        <Heading level={1}>Virtual machines</Heading>
        <VmPageActions />
      </HStack>
      <VStack className="vm-section" gap={4}>
        <VmToolbar />
        <VmGrid />
      </VStack>
    </VStack>
  );
}
