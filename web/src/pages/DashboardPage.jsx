import { Heading } from '@astryxdesign/core/Heading';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import ActivityPanel from '../components/ActivityPanel.jsx';
import StatsCards from '../components/StatsCards.jsx';
import { useStoreSelector } from '../components/useStoreState.js';

const selectUpdatedAt = (state) => state.state.updatedAt || null;

function UpdatedAt() {
  const updatedAt = useStoreSelector(selectUpdatedAt);
  if (!updatedAt) return null;
  const time = new Date(updatedAt).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return (
    <Text as="span" type="supporting">
      Updated{' '}
      <Text as="span" type="supporting" className="mono">
        {time}
      </Text>
    </Text>
  );
}

export default function DashboardPage() {
  return (
    <VStack gap={5}>
      <HStack hAlign="between" vAlign="baseline" gap={3} wrap="wrap">
        <Heading level={1}>Dashboard</Heading>
        <UpdatedAt />
      </HStack>
      <HStack className="content-grid" gap={5} vAlign="start" wrap="wrap">
        <VStack className="dashboard-main" gap={5}>
          <StatsCards />
        </VStack>
        <ActivityPanel />
      </HStack>
    </VStack>
  );
}
