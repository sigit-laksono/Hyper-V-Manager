import { Heading } from '@astryxdesign/core/Heading';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import ActivityPanel from '../components/ActivityPanel.jsx';
import StatsCards from '../components/StatsCards.jsx';

export default function DashboardPage() {
  return (
    <VStack gap={6}>
      <VStack gap={1}>
        <Heading level={1}>Dashboard</Heading>
        <Text type="supporting">
          Status host, tren 15 menit, penyimpanan, dan aktivitas terbaru.
        </Text>
      </VStack>
      <HStack className="content-grid" gap={6} vAlign="start" wrap="wrap">
        <VStack className="dashboard-main" gap={6}>
          <StatsCards />
        </VStack>
        <ActivityPanel />
      </HStack>
    </VStack>
  );
}
