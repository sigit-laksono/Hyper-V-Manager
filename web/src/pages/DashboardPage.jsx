import { Heading } from '@astryxdesign/core/Heading';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { Clock, Server } from 'lucide-react';
import ActivityPanel from '../components/ActivityPanel.jsx';
import StatsCards from '../components/StatsCards.jsx';
import { StorageVolumesPanel, VirtualMachinesPanel } from '../components/DashboardPanels.jsx';
import { fmtUptime } from '../format.js';
import { shallowEqual, useStoreSelector } from '../components/useStoreState.js';

const selectHero = (state) => ({
  host: state.state.host || null,
  agentOk: Boolean(state.state.agentOk),
  agentError: state.state.agentError || null,
});

function heroHeadline({ host, agentOk, agentError }) {
  if (agentError) {
    return { lead: 'Your host is ', accent: 'offline.', tone: 'error' };
  }
  if (host && agentOk) {
    return { lead: 'Your host is ', accent: 'up.', tone: 'accent' };
  }
  return { lead: 'Connecting to your ', accent: 'host.', tone: 'accent' };
}

function DashboardHero() {
  const { host, agentOk, agentError } = useStoreSelector(selectHero, shallowEqual);
  const headline = heroHeadline({ host, agentOk, agentError });
  const bootMs = host?.lastBootUpTime ? Date.parse(host.lastBootUpTime) : NaN;
  const uptimeMs = Number.isFinite(bootMs) ? Date.now() - bootMs : 0;
  const hasChips = Boolean(host && (host.osCaption || uptimeMs > 0));

  return (
    <HStack className="dash-hero" hAlign="between" vAlign="end" gap={4} wrap="wrap">
      <VStack gap={1} className="dash-hero-lead">
        <Heading level={1} className="dash-hero-title">
          {headline.lead}
          <Text
            as="span"
            type="inherit"
            className={`dash-hero-accent${headline.tone === 'error' ? ' is-error' : ''}`}
          >
            {headline.accent}
          </Text>
        </Heading>
      </VStack>

      {hasChips ? (
        <VStack gap={2} className="dash-hero-meta" hAlign="end">
          <HStack gap={2} wrap="wrap" vAlign="center" className="dash-hero-chips">
            {host.osCaption ? (
              <HStack className="hero-chip" gap={2} vAlign="center">
                <Server size={14} />
                <Text as="span" type="supporting" className="hero-chip-text" maxLines={1}>
                  {host.osCaption}
                </Text>
              </HStack>
            ) : null}
            {uptimeMs > 0 ? (
              <HStack className="hero-chip" gap={2} vAlign="center">
                <Clock size={14} />
                <Text as="span" type="supporting" className="hero-chip-text">
                  {`Uptime ${fmtUptime(uptimeMs)}`}
                </Text>
              </HStack>
            ) : null}
          </HStack>
        </VStack>
      ) : null}
    </HStack>
  );
}

export default function DashboardPage() {
  return (
    <VStack gap={5} className="dashboard">
      <DashboardHero />
      <StatsCards />
      <StorageVolumesPanel />
      <VStack className="dash-lower">
        <VirtualMachinesPanel />
        <ActivityPanel />
      </VStack>
    </VStack>
  );
}
