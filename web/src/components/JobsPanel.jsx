import { memo, useEffect, useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Spinner } from '@astryxdesign/core/Spinner';
import { VStack } from '@astryxdesign/core/Layout';
import { store } from '../store.js';
import { useStoreSelector } from './useStoreState.js';

const EMPTY_JOBS = [];
const MAX_VISIBLE = 5;

const selectJobs = (state) => state.jobs || EMPTY_JOBS;
const selectHostId = (state) => state.selectedHostId || state.state?.hostId || 'local';

function fmtElapsed(ms) {
  const total = Math.max(0, Math.floor(Number(ms) / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  if (minutes > 0) return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
  return `${seconds}s`;
}

function elapsedFor(job, now) {
  const start = new Date(job?.startedAt).getTime();
  const end = job?.finishedAt ? new Date(job.finishedAt).getTime() : now;
  if (!Number.isFinite(start) || !Number.isFinite(end)) return '';
  return fmtElapsed(Math.max(0, end - start));
}

function ReplicateJobBanner({ job, now }) {
  const duration = elapsedFor(job, now);
  if (job.status === 'running') {
    return (
      <Banner
        container="section"
        status="info"
        icon={<Spinner size="sm" shade="inherit" aria-label={`Copying image ${job.imageName}`} />}
        title={`Copying image '${job.imageName}' from ${job.sourceLabel} to ${job.targetLabel}.`}
        description={`Started by ${job.user}${duration ? ` · ${duration} elapsed` : ''}. This runs in the background on the server - you can keep working or close this page.`}
      />
    );
  }
  const isError = job.status === 'error';
  return (
    <Banner
      container="section"
      status={isError ? 'error' : 'success'}
      title={isError ? `Couldn't copy image '${job.imageName}'` : `Image '${job.imageName}' copied to ${job.targetLabel}`}
      description={`${job.message || ''}${duration ? ` (${duration})` : ''}`}
      isDismissable
      dismissLabel={`Dismiss ${job.imageName} job`}
      onDismiss={() => store.dismissJob(job.id)}
    />
  );
}

export default memo(function JobsPanel() {
  const jobs = useStoreSelector(selectJobs);
  const hostId = useStoreSelector(selectHostId);
  const visible = jobs
    .filter(
      (job) =>
        (job.hostId || 'local') === hostId &&
        (job.status === 'running' || job.live === true),
    )
    .slice(-MAX_VISIBLE);
  const hasRunning = visible.some((job) => job.status === 'running');
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!hasRunning) return undefined;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [hasRunning]);

  if (!visible.length) return null;

  return (
    <VStack gap={2} className="jobs-panel" aria-label="Background jobs">
      {visible.map((job) => {
        if (job.kind === 'image-replicate') return <ReplicateJobBanner key={job.id} job={job} now={now} />;
        if (job.status === 'running') {
          const elapsed = elapsedFor(job, now);
          return (
            <Banner
              key={job.id}
              container="section"
              status="info"
              icon={<Spinner size="sm" shade="inherit" aria-label={`Creating VM ${job.vmName}`} />}
              title={`Creating VM '${job.vmName}'…`}
              description={`Started by ${job.user}${elapsed ? ` · ${elapsed} elapsed` : ''}. This runs in the background on the server — you can keep working or close this page.`}
            />
          );
        }
        const isError = job.status === 'error';
        const duration = elapsedFor(job, now);
        return (
          <Banner
            key={job.id}
            container="section"
            status={isError ? 'error' : 'success'}
            title={
              isError ? `Couldn't create VM '${job.vmName}'` : `VM '${job.vmName}' created`
            }
            description={`${job.message || ''}${duration ? ` (${duration})` : ''}`}
            isDismissable
            dismissLabel={`Dismiss ${job.vmName} job`}
            onDismiss={() => store.dismissJob(job.id)}
          />
        );
      })}
    </VStack>
  );
});
