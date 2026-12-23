import test from 'node:test';
import assert from 'node:assert/strict';
import { Manager } from '../src/manager.js';
import { MetricsStore } from '../src/metrics.js';

function makeAudit() {
  return { entries: [], add(entry) { this.entries.push(entry); } };
}

const GB = 1024 ** 3;

test('Manager.poll mencatat metrik host dan VM dari snapshot sukses', async () => {
  const service = {
    async snapshot() {
      return {
        host: { cpuLoad: 33, memoryTotal: 16 * GB, memoryFree: 4 * GB },
        vms: [{ name: 'App-1', state: 'Running', cpuUsage: 10, memoryAssigned: 2 * GB }],
      };
    },
  };
  const metrics = new MetricsStore({ intervalMs: 1000 });
  const manager = new Manager({ service, audit: makeAudit(), config: { pollIntervalMs: 60000 }, metrics });
  try {
    await manager.poll();
    assert.equal(metrics.hostPoints.length, 1);
    assert.equal(metrics.hostPoints[0].cpuLoad, 33);
    assert.equal(metrics.hostPoints[0].memoryUsed, 12 * GB);
    assert.equal(metrics.size.vms, 1);
    const vmPoint = metrics.vmPoints.get('app-1').points[0];
    assert.equal(vmPoint.cpuUsage, 10);
    assert.deepEqual(Object.keys(vmPoint).sort(), ['cpuUsage', 'ts']);
  } finally {
    manager.stop();
  }
});

test('Manager.poll tidak mencatat metrik saat snapshot gagal', async () => {
  const metrics = new MetricsStore({ intervalMs: 1000 });
  const service = {
    async snapshot() {
      throw new Error('agent mati');
    },
  };
  const manager = new Manager({ service, audit: makeAudit(), config: { pollIntervalMs: 60000 }, metrics });
  try {
    await manager.poll();
    assert.equal(manager.agentOk, false);
    assert.equal(metrics.hostPoints.length, 0);
  } finally {
    manager.stop();
  }
});

test('Manager.getMetrics memvalidasi rentang dan nama VM', async () => {
  const metrics = new MetricsStore({ intervalMs: 1000 });
  const now = Date.now();
  metrics.record({ cpuLoad: 50, memoryTotal: 8 * GB, memoryFree: 2 * GB }, [{ name: 'Vm-1', cpuUsage: 5 }], now - 2000);
  const service = {
    async snapshot() {
      return { host: {}, vms: [{ name: 'Vm-1', state: 'Running' }] };
    },
  };
  const manager = new Manager({ service, audit: makeAudit(), config: { pollIntervalMs: 60000 }, metrics });
  manager.vms = [{ name: 'Vm-1', state: 'Running' }];
  try {
    const host = manager.getMetrics('15m', { now });
    assert.ok(host.points.length >= 1);
    assert.equal(host.intervalMs, 1000);

    const vm = manager.getMetrics('15m', { vmName: 'vm-1', now });
    assert.equal(vm.vmName, 'Vm-1');
    assert.equal(vm.found, true);

    assert.throws(
      () => manager.getMetrics('abc', { now }),
      (err) => err.status === 400 && /Rentang metrik/.test(err.message),
    );
    assert.throws(
      () => manager.getMetrics('15m', { vmName: 'Tidak-Ada', now }),
      (err) => err.status === 404,
    );
  } finally {
    manager.stop();
  }
});
