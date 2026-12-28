import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Agent } from '../src/hyperv.js';
import { createFakeChild, delay } from './helpers.js';

function spawnFixed(child) {
  let count = 0;
  const fn = () => {
    count += 1;
    return child;
  };
  fn.count = () => count;
  return fn;
}

test('script PowerShell tidak memiliki definisi fungsi ganda', () => {
  for (const file of ['scripts/agent.ps1', 'scripts/ops.ps1']) {
    const text = readFileSync(file, 'utf8');
    const names = [...text.matchAll(/^function\s+([A-Za-z0-9_-]+)/gim)].map((m) => m[1]);
    const duplicates = names.filter((name, index) => names.indexOf(name) !== index);
    assert.deepEqual(duplicates, [], `${file} mendefinisikan fungsi ganda: ${duplicates.join(', ')}`);
  }
});

test('request antre tidak kehilangan jatah timeout karena menunggu', async () => {
  const child = createFakeChild((c, req) => {
    if (req.cmd === 'action') setTimeout(() => c.respond(req.id, true, { message: 'ok' }), 60);
    if (req.cmd === 'snapshot') setTimeout(() => c.respond(req.id, true, { host: {}, vms: [] }), 5);
  });
  const agent = new Agent('agent.ps1', { spawn: () => child });
  try {
    const actionP = agent.request('action', { vmName: 'A', action: 'start' }, 1000);
    const snapshotP = agent.request('snapshot', {}, 30);
    let snapshotSettled = false;
    snapshotP.then(
      () => {
        snapshotSettled = true;
      },
      () => {
        snapshotSettled = true;
      },
    );

    await delay(15);
    assert.equal(child.requests.length, 1);
    assert.equal(child.requests[0].cmd, 'action');
    assert.equal(agent.queue.length, 1);
    assert.equal(agent.queue[0].status, 'queued');

    await delay(35);
    assert.equal(snapshotSettled, false, 'snapshot tidak boleh timeout saat masih antre');

    assert.deepEqual(await actionP, { message: 'ok' });
    assert.deepEqual(await snapshotP, { host: {}, vms: [] });
    assert.deepEqual(
      child.requests.map((r) => r.cmd),
      ['action', 'snapshot'],
    );
  } finally {
    agent.dispose();
  }
});

test('snapshot timeout tidak menolak action dan respons terlambat diabaikan', async () => {
  let snapshotId = null;
  const child = createFakeChild((c, req) => {
    if (req.cmd === 'snapshot') snapshotId = req.id;
    if (req.cmd === 'action') setTimeout(() => c.respond(req.id, true, { message: 'started' }), 5);
  });
  let spawnCount = 0;
  const agent = new Agent('agent.ps1', {
    readHardGraceMs: 1000,
    spawn: () => {
      spawnCount += 1;
      return child;
    },
  });
  try {
    const snapshotP = agent.request('snapshot', {}, 20);
    const actionOutcome = agent.request('action', { vmName: 'A', action: 'start' }, 500).then(
      (value) => ({ ok: true, value }),
      (error) => ({ ok: false, error }),
    );

    await assert.rejects(snapshotP, (err) => err.code === 'AGENT_TIMEOUT');
    assert.equal(child.killed, false, 'timeout baca tidak boleh membunuh agent');
    assert.equal(child.requests.length, 1, 'action tetap antre selama snapshot fisik berjalan');
    assert.equal(spawnCount, 1);

    await delay(10);
    child.respond(snapshotId, true, { host: {}, vms: [] });

    const outcome = await actionOutcome;
    assert.equal(outcome.ok, true);
    assert.deepEqual(outcome.value, { message: 'started' });
    assert.deepEqual(
      child.requests.map((r) => r.cmd),
      ['snapshot', 'action'],
    );
    assert.equal(child.requests[1].args.action, 'start');
    assert.equal(child.killed, false);
  } finally {
    agent.dispose();
  }
});

test('timeout aksi tulis ditandai INDETERMINATE tanpa restart agent', async () => {
  let actionId = null;
  const child = createFakeChild((c, req) => {
    if (req.cmd === 'action') actionId = req.id;
    if (req.cmd === 'ping') c.respond(req.id, true, { pong: true });
  });
  const spawn = spawnFixed(child);
  const agent = new Agent('agent.ps1', { spawn, readHardGraceMs: 50 });
  try {
    await assert.rejects(
      agent.request('action', { vmName: 'A', action: 'start' }, 20),
      (err) =>
        err.code === 'INDETERMINATE' &&
        err.indeterminate === true &&
        /check the VM state/i.test(err.message),
    );
    assert.equal(spawn.count(), 1);
    assert.equal(child.killed, false);

    const pingP = agent.request('ping', {}, 200);
    await delay(10);
    assert.equal(child.requests.length, 1, 'request berikutnya menunggu operasi tulis selesai');
    assert.equal(child.killed, false);
    assert.equal(spawn.count(), 1);

    child.respond(actionId, true, { message: 'late' });
    assert.deepEqual(await pingP, { pong: true });
    assert.equal(spawn.count(), 1);
    assert.equal(child.killed, false);
  } finally {
    agent.dispose();
  }
});

test('setelah proses agent exit, request berikutnya spawn ulang dan sukses', async () => {
  const children = [];
  const spawn = () => {
    const child = createFakeChild((c, req) => {
      if (req.cmd === 'ping') setTimeout(() => c.respond(req.id, true, { pong: true }), 2);
    });
    children.push(child);
    return child;
  };
  const agent = new Agent('agent.ps1', { spawn, backoffMs: [0, 1000] });
  try {
    const firstOutcome = agent.request('snapshot', {}, 500).then(
      (value) => ({ ok: true, value }),
      (error) => ({ ok: false, error }),
    );
    await delay(5);
    assert.equal(children.length, 1);
    children[0].emit('exit', 1, null);

    const outcome = await firstOutcome;
    assert.equal(outcome.ok, false);
    assert.equal(outcome.error.code, 'AGENT_EXITED');

    assert.deepEqual(await agent.request('ping', {}, 500), { pong: true });
    assert.equal(children.length, 2);
  } finally {
    agent.dispose();
  }
});

test('spawn ulang yang gagal berulang memakai backoff', async () => {
  let now = 100000;
  const children = [];
  const spawn = () => {
    const child = createFakeChild();
    children.push(child);
    return child;
  };
  const agent = new Agent('agent.ps1', {
    spawn,
    now: () => now,
    backoffMs: [0, 1000, 2000],
  });
  try {
    const p1 = agent.request('snapshot', {}, 500);
    children[0].emit('exit', 1, null);
    await assert.rejects(p1, (err) => err.code === 'AGENT_EXITED');

    const p2 = agent.request('snapshot', {}, 500);
    assert.equal(children.length, 2, 'kegagalan pertama langsung boleh spawn ulang');
    children[1].emit('exit', 1, null);
    await assert.rejects(p2, (err) => err.code === 'AGENT_EXITED');

    await assert.rejects(agent.request('snapshot', {}, 500), (err) => err.code === 'AGENT_BUSY');
    assert.equal(children.length, 2);

    now += 1001;
    const p3 = agent.request('ping', {}, 500);
    assert.equal(children.length, 3);
    children[2].respond(children[2].requests[0].id, true, { ok: true });
    assert.deepEqual(await p3, { ok: true });

    children[2].emit('exit', 1, null);
    const p4 = agent.request('ping', {}, 500);
    assert.equal(children.length, 4, 'agent sehat yang exit langsung spawn ulang');
    children[3].respond(children[3].requests[0].id, true, { ok: true });
    assert.deepEqual(await p4, { ok: true });
  } finally {
    agent.dispose();
  }
});

test('antrean penuh menolak cepat dengan AGENT_BUSY', async () => {
  let firstId = null;
  let secondId = null;
  const child = createFakeChild((c, req) => {
    if (req.cmd === 'snapshot') firstId = req.id;
    if (req.cmd === 'details') secondId = req.id;
  });
  const agent = new Agent('agent.ps1', { spawn: () => child, maxQueue: 1 });
  try {
    const p1 = agent.request('snapshot', {}, 500);
    const p2 = agent.request('details', { vmName: 'A' }, 500);
    await assert.rejects(agent.request('ping', {}, 500), (err) => err.code === 'AGENT_BUSY');
    assert.equal(agent.queue.length, 1);

    child.respond(firstId, true, {});
    assert.deepEqual(await p1, {});
    child.respond(secondId, true, { vmName: 'A' });
    assert.deepEqual(await p2, { vmName: 'A' });
  } finally {
    agent.dispose();
  }
});

test('read yang benar-benar macet direstart setelah grace tanpa kehilangan antrean action', async () => {
  const children = [];
  const spawn = () => {
    const child = createFakeChild((c, req) => {
      if (req.cmd === 'action') setTimeout(() => c.respond(req.id, true, { message: 'ok' }), 2);
    });
    children.push(child);
    return child;
  };
  const agent = new Agent('agent.ps1', { spawn, readHardGraceMs: 30 });
  try {
    const snapshotP = agent.request('snapshot', {}, 15);
    const actionOutcome = agent.request('action', { vmName: 'A', action: 'start' }, 500).then(
      (value) => ({ ok: true, value }),
      (error) => ({ ok: false, error }),
    );

    await assert.rejects(snapshotP, (err) => err.code === 'AGENT_TIMEOUT');
    const outcome = await actionOutcome;
    assert.equal(outcome.ok, true);
    assert.deepEqual(outcome.value, { message: 'ok' });
    assert.equal(children.length, 2);
    assert.equal(children[0].killed, true);
    assert.deepEqual(
      children[1].requests.map((r) => r.cmd),
      ['action'],
    );
  } finally {
    agent.dispose();
  }
});

test('dispose membersihkan timer dan menghentikan proses', async () => {
  const child = createFakeChild();
  const agent = new Agent('agent.ps1', { spawn: () => child });
  const outcome = agent.request('snapshot', {}, 10000).then(
    (value) => ({ ok: true, value }),
    (error) => ({ ok: false, error }),
  );
  agent.dispose();
  assert.equal(child.killed, true);
  const resolved = await outcome;
  assert.equal(resolved.ok, false);
  assert.equal(resolved.error.code, 'AGENT_EXITED');
  await assert.rejects(agent.request('ping', {}, 100), (err) => err.code === 'AGENT_EXITED');
});
