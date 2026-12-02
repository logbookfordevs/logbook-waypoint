import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { T3AccessError, T3Connection, T3NotConnectedError, nudgeMessage, nudgeScope, rankThreads, t3Endpoint } from '../lib/t3.js';

const PROJECTS = [
  { id: 'site', title: 'Site', workspaceRoot: '/Users/me/site', scripts: [] },
  { id: 'app', title: 'App', workspaceRoot: '/Users/me/app', scripts: [{ previewUrl: 'http://127.0.0.1:5173' }] },
  { id: 'docs', title: 'Docs', workspaceRoot: '/Users/me/docs', trackedFolders: [{ path: '/Users/me/shared/pages' }] },
];

const THREADS = [
  { threadId: 'thread-newest', projectId: 'docs', title: 'Newest', status: 'completed', updatedAt: '2026-12-02T10:00:00Z' },
  { threadId: 'thread-site', projectId: 'site', title: 'Site work', status: 'running', updatedAt: '2026-12-01T10:00:00Z' },
  { threadId: 'thread-app', projectId: 'app', title: 'App work', status: 'idle', updatedAt: '2026-11-30T10:00:00Z' },
  { threadId: 'thread-child', projectId: 'site', parentThreadId: 'thread-site', title: 'Subagent', updatedAt: '2026-12-02T11:00:00Z' },
];

async function connectionWith(rpcHandler) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'waypoint-t3-'));
  const calls = [];
  const connection = new T3Connection({
    directory,
    connect: async (endpoint, token) => ({
      call: async (name, args) => {
        calls.push({ endpoint: endpoint.href, token, name, args });
        return rpcHandler(name, args);
      },
      close: async () => {},
    }),
  });
  return { connection, calls, cleanup: () => rm(directory, { recursive: true, force: true }) };
}

test('nudges scope the whole local project, never page-supplied text', () => {
  assert.equal(nudgeScope('http://localhost:3000/account?tab=1#x'), 'http://localhost:3000/*');
  assert.equal(nudgeScope('file:///Users/me/site/pages/about.html'), 'file:///Users/me/site/pages/*');
  assert.throws(() => nudgeScope('https://example.com/account'), /loopback or local file/);
  assert.match(nudgeMessage('http://localhost:3000/*'), /waypoint read http:\/\/localhost:3000\/\*/);
});

test('threads from the project that owns the page come first, then the rest by recency', () => {
  const filePage = rankThreads('file:///Users/me/site/index.html', THREADS, PROJECTS);
  assert.deepEqual(filePage.map(thread => [thread.threadId, thread.suggested]), [
    ['thread-site', true],
    ['thread-newest', false],
    ['thread-app', false],
  ]);
  assert.equal(filePage[0].projectTitle, 'Site');

  const devServer = rankThreads('http://localhost:5173/dashboard', THREADS, PROJECTS);
  assert.deepEqual(devServer.filter(thread => thread.suggested).map(thread => thread.threadId), ['thread-app']);

  const trackedFolder = rankThreads('file:///Users/me/shared/pages/a.html', THREADS, PROJECTS);
  assert.deepEqual(trackedFolder.filter(thread => thread.suggested).map(thread => thread.threadId), ['thread-newest']);

  const siblingFolder = rankThreads('file:///Users/me/site-old/index.html', THREADS, PROJECTS);
  assert.equal(siblingFolder.some(thread => thread.suggested), false);
});

test('settled threads stay listed but rank below every open thread', () => {
  const threads = [
    { threadId: 'site-settled', projectId: 'site', title: 'Old site work', settled: true, updatedAt: '2026-12-02T12:00:00Z' },
    { threadId: 'other-open', projectId: 'app', title: 'App', updatedAt: '2026-11-01T00:00:00Z' },
    { threadId: 'site-open', projectId: 'site', title: 'Site', updatedAt: '2026-11-02T00:00:00Z' },
  ];
  const ranked = rankThreads('file:///Users/me/site/index.html', threads, PROJECTS);
  assert.deepEqual(ranked.map(thread => [thread.threadId, thread.suggested, thread.settled]), [
    ['site-open', true, false],
    ['other-open', false, false],
    ['site-settled', true, true],
  ]);
});

test('T3 endpoints must be the MCP URL over HTTPS or loopback HTTP', () => {
  assert.equal(t3Endpoint('http://127.0.0.1:3773/mcp').href, 'http://127.0.0.1:3773/mcp');
  assert.throws(() => t3Endpoint('http://example.com/mcp'), /HTTPS/);
  assert.throws(() => t3Endpoint('http://127.0.0.1:3773/mcp?token=x'), /ending in \/mcp/);
});

test('a nudge queues one fixed message into the chosen thread with a retry key', async () => {
  const { connection, calls, cleanup } = await connectionWith((name, args) => ({
    threadId: args.threadId, messageId: 'm1', runId: 'r1', status: 'queued', delivery: 'queued',
  }));
  try {
    connection.save({ endpoint: 'http://127.0.0.1:3773/mcp', tokens: { access_token: 'secret', token_type: 'bearer' } });
    const result = await connection.nudge({ threadId: 'thread-site', pageUrl: 'file:///Users/me/site/index.html', requestId: 'abc12345' });

    assert.deepEqual(result, { scope: 'file:///Users/me/site/*', threadId: 'thread-site', delivery: 'queued', status: 'queued' });
    assert.deepEqual(calls, [{
      endpoint: 'http://127.0.0.1:3773/mcp',
      token: 'secret',
      name: 't3_thread_send',
      args: {
        threadId: 'thread-site',
        message: nudgeMessage('file:///Users/me/site/*'),
        mode: 'queue',
        clientRequestId: 'waypoint-abc12345',
      },
    }]);
    assert.equal((await stat(connection.file)).mode & 0o777, 0o600);
  } finally {
    await cleanup();
  }
});

test('nudges refuse bad input before calling T3, and need a saved connection', async () => {
  const { connection, calls, cleanup } = await connectionWith(() => ({}));
  try {
    await assert.rejects(
      connection.nudge({ threadId: 'thread-site', pageUrl: 'http://localhost:3000/', requestId: 'abc12345' }),
      T3NotConnectedError,
    );
    connection.save({ endpoint: 'http://127.0.0.1:3773/mcp', tokens: { access_token: 'secret', token_type: 'bearer' } });
    await assert.rejects(connection.nudge({ threadId: 'bad id', pageUrl: 'http://localhost:3000/', requestId: 'abc12345' }), /thread ID/);
    await assert.rejects(connection.nudge({ threadId: 'thread-site', pageUrl: 'https://example.com/', requestId: 'abc12345' }), /loopback or local file/);
    await assert.rejects(connection.nudge({ threadId: 'thread-site', pageUrl: 'http://localhost:3000/', requestId: 'x' }), /request ID/);
    assert.deepEqual(calls, []);

    await connection.logout({ localOnly: true });
    assert.deepEqual(connection.status(), { connected: false, endpoint: null });
  } finally {
    await cleanup();
  }
});

test('thread suggestions read T3 threads across projects', async () => {
  const { connection, calls, cleanup } = await connectionWith(name => (
    name === 't3_thread_list' ? { threads: THREADS } : { projects: PROJECTS }
  ));
  try {
    connection.save({ endpoint: 'http://127.0.0.1:3773/mcp', tokens: { access_token: 'secret', token_type: 'bearer' } });
    const result = await connection.threadsFor('http://localhost:5173/');
    assert.equal(result.scope, 'http://localhost:5173/*');
    assert.equal(result.threads[0].threadId, 'thread-app');
    assert.deepEqual(calls.find(call => call.name === 't3_thread_list').args, { allProjects: true, limit: 50 });
  } finally {
    await cleanup();
  }
});

test('only the extension can reach T3 routes; local web pages are refused', async () => {
  const { LocalAnnotationsServer } = await import('../lib/server.js');
  const sent = [];
  const t3 = {
    status: () => ({ connected: true, endpoint: 'http://127.0.0.1:3773/mcp' }),
    threadsFor: async () => ({ scope: 'http://localhost:3000/*', threads: [] }),
    nudge: async args => { sent.push(args); return { threadId: args.threadId, delivery: 'queued' }; },
  };
  const server = new LocalAnnotationsServer({ t3 });
  const listener = server.app.listen(0, '127.0.0.1');
  await new Promise(resolve => listener.once('listening', resolve));
  const base = `http://127.0.0.1:${listener.address().port}`;
  const nudge = origin => fetch(`${base}/api/t3/nudge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(origin ? { Origin: origin } : {}) },
    body: JSON.stringify({ threadId: 'thread-site', page: 'http://localhost:3000/', requestId: 'abc12345' }),
  });
  try {
    assert.equal((await nudge('http://localhost:3000')).status, 403);
    assert.equal((await nudge(null)).status, 403);
    assert.equal(sent.length, 0);

    const accepted = await nudge(`chrome-extension://${'a'.repeat(32)}`);
    assert.equal(accepted.status, 200);
    assert.deepEqual(sent, [{ threadId: 'thread-site', pageUrl: 'http://localhost:3000/', requestId: 'abc12345' }]);
  } finally {
    listener.close();
  }
});

test('a thread above the grant\'s access level explains how to fix it', async () => {
  const { connection, cleanup } = await connectionWith(() => {
    throw new Error('T3 t3_thread_send: {"_tag":"OrchestratorMcpFailure","code":"runtime_mode_escalation_denied"}');
  });
  try {
    connection.save({ endpoint: 'http://127.0.0.1:3773/mcp', tokens: { access_token: 'secret', token_type: 'bearer' } });
    await assert.rejects(
      connection.nudge({ threadId: 'thread-site', pageUrl: 'http://localhost:3000/', requestId: 'abc12345' }),
      error => error instanceof T3AccessError && /waypoint t3 login/.test(error.message) && /Full access/.test(error.message),
    );
  } finally {
    await cleanup();
  }
});

test('thread suggestions flag full-access threads', () => {
  const [thread] = rankThreads('http://localhost:3000/', [{ threadId: 't1', projectId: 'x', runtimeMode: 'full-access' }], []);
  assert.equal(thread.fullAccess, true);
});

async function revocableConnection(revocationStatus = 200) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'waypoint-t3-'));
  const requests = [];
  const connection = new T3Connection({
    directory,
    fetchImpl: async (url, options = {}) => {
      requests.push({ url: String(url), method: options.method ?? 'GET', body: options.body ? String(options.body) : null });
      if (String(url).endsWith('/.well-known/oauth-authorization-server')) {
        return { ok: true, status: 200, json: async () => ({ revocation_endpoint: 'http://127.0.0.1:3773/oauth/mcp/revoke' }) };
      }
      return { ok: revocationStatus < 400, status: revocationStatus, json: async () => ({}) };
    },
  });
  connection.save({
    endpoint: 'http://127.0.0.1:3773/mcp',
    client: { client_id: 'client-1', issuer: 'http://127.0.0.1:3773' },
    tokens: { access_token: 'secret', token_type: 'bearer', issuer: 'http://127.0.0.1:3773' },
  });
  return { connection, requests, cleanup: () => rm(directory, { recursive: true, force: true }) };
}

test('logout revokes the sign-in in T3 before forgetting it', async () => {
  const { connection, requests, cleanup } = await revocableConnection();
  try {
    assert.deepEqual(await connection.logout(), { revoked: true, removed: true });
    assert.deepEqual(requests.map(request => [request.method, request.url]), [
      ['GET', 'http://127.0.0.1:3773/.well-known/oauth-authorization-server'],
      ['POST', 'http://127.0.0.1:3773/oauth/mcp/revoke'],
    ]);
    assert.equal(requests[1].body, 'token=secret&token_type_hint=access_token&client_id=client-1');
    assert.equal(connection.status().connected, false);
  } finally {
    await cleanup();
  }
});

test('a refused revocation keeps the sign-in so it can be retried', async () => {
  const { connection, cleanup } = await revocableConnection(500);
  try {
    await assert.rejects(connection.logout(), /refused the revocation/);
    assert.equal(connection.status().connected, true);
  } finally {
    await cleanup();
  }
});
