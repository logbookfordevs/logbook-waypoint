import assert from 'node:assert/strict';
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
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

test('settled threads are left out of the list', () => {
  const threads = [
    { threadId: 'site-settled', projectId: 'site', title: 'Old site work', settled: true, updatedAt: '2026-12-02T12:00:00Z' },
    { threadId: 'other-open', projectId: 'app', title: 'App', updatedAt: '2026-11-01T00:00:00Z' },
    { threadId: 'site-open', projectId: 'site', title: 'Site', updatedAt: '2026-11-02T00:00:00Z' },
  ];
  const ranked = rankThreads('file:///Users/me/site/index.html', threads, PROJECTS);
  assert.deepEqual(ranked.map(thread => [thread.threadId, thread.suggested]), [
    ['site-open', true],
    ['other-open', false],
  ]);
});

test('T3 endpoints must be the MCP URL over HTTPS or loopback HTTP', () => {
  assert.equal(t3Endpoint('http://127.0.0.1:3773/mcp').href, 'http://127.0.0.1:3773/mcp');
  assert.throws(() => t3Endpoint('http://example.com/mcp'), /HTTPS/);
  assert.throws(() => t3Endpoint('http://127.0.0.1:3773/mcp?token=x'), /ending in \/mcp/);
});

test('without screenshots, a nudge queues the message into the chosen thread with a retry key', async () => {
  const { connection, calls, cleanup } = await connectionWith((name, args) => ({
    threadId: args.threadId, messageId: 'm1', runId: 'r1', status: 'queued', delivery: 'queued',
  }));
  try {
    connection.save({ endpoint: 'http://127.0.0.1:3773/mcp', tokens: { access_token: 'secret', token_type: 'bearer' } });
    const result = await connection.nudge({ threadId: 'thread-site', pageUrl: 'file:///Users/me/site/index.html', requestId: 'abc12345' });

    assert.deepEqual(result, { scope: 'file:///Users/me/site/*', threadId: 'thread-site', delivery: 'queued', status: 'queued', screenshotCount: 0 });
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
    assert.deepEqual(calls.find(call => call.name === 't3_thread_list').args, { allProjects: true, limit: 100 });
  } finally {
    await cleanup();
  }
});

const PIXEL_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

async function serverWithAnnotations(t3, { note = false } = {}) {
  const { LocalAnnotationsServer } = await import('../lib/server.js');
  const directory = await mkdtemp(path.join(os.tmpdir(), 'waypoint-t3-server-'));
  const annotationsFile = path.join(directory, 'annotations.json');
  await writeFile(annotationsFile, JSON.stringify([
    {
      id: 'waypoint_1750000000000_heading01',
      url: 'http://localhost:3000/pricing',
      comment: 'Make this heading quieter',
      status: 'pending',
      created_at: '2026-12-01T10:00:00Z',
      selector: 'main > h2',
      element_context: { tag: 'h2', classes: ['title'], text: 'Plans' },
      screenshot: { data_url: PIXEL_PNG },
      ...(note ? { note: true } : {}),
    },
    { id: 'waypoint_1750000000000_resolved1', url: 'http://localhost:3000/', comment: 'Done already', status: 'resolved' },
    { id: 'waypoint_1750000000000_otherapp1', url: 'http://localhost:4000/', comment: 'Other project', status: 'pending' },
  ]));
  const server = new LocalAnnotationsServer({ annotationsFile, attachmentRoot: path.join(directory, 'attachments'), t3 });
  const listener = server.app.listen(0, '127.0.0.1');
  await new Promise(resolve => listener.once('listening', resolve));
  const base = `http://127.0.0.1:${listener.address().port}`;
  const post = (route, body, origin = `chrome-extension://${'a'.repeat(32)}`) => fetch(`${base}${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(origin ? { Origin: origin } : {}) },
    body: JSON.stringify(body),
  });
  return {
    post,
    cleanup: async () => {
      listener.close();
      await rm(directory, { recursive: true, force: true });
    },
  };
}

test('only the extension can reach T3 routes; local web pages are refused', async () => {
  const sent = [];
  const t3 = {
    status: () => ({ connected: true, endpoint: 'http://127.0.0.1:3773/mcp' }),
    threadsFor: async () => ({ scope: 'http://localhost:3000/*', threads: [] }),
    nudge: async args => { sent.push(args); return { threadId: args.threadId, delivery: 'queued' }; },
  };
  const { post, cleanup } = await serverWithAnnotations(t3);
  const body = { threadId: 'thread-site', page: 'http://localhost:3000/', requestId: 'abc12345' };
  try {
    assert.equal((await post('/api/t3/nudge', body, 'http://localhost:3000')).status, 403);
    assert.equal((await post('/api/t3/nudge', body, null)).status, 403);
    assert.equal((await post('/api/t3/draft', { page: 'http://localhost:3000/' }, 'http://localhost:3000')).status, 403);
    assert.equal(sent.length, 0);

    assert.equal((await post('/api/t3/nudge', body)).status, 200);
    assert.equal(sent.length, 1);
  } finally {
    await cleanup();
  }
});

test('the draft carries the pending comments of the page project, and the send attaches their screenshots', async () => {
  const sent = [];
  const t3 = { nudge: async args => { sent.push(args); return { threadId: args.threadId, screenshotCount: args.screenshots.length }; } };
  const { post, cleanup } = await serverWithAnnotations(t3);
  try {
    const draft = await (await post('/api/t3/draft', { page: 'http://localhost:3000/pricing' })).json();
    assert.deepEqual(draft.annotationIds, ['waypoint_1750000000000_heading01']);
    assert.equal(draft.screenshotCount, 1);
    assert.match(draft.message, /Make this heading quieter/);
    assert.match(draft.message, /<h2\.title> "Plans"/);
    assert.doesNotMatch(draft.message, /Done already|Other project/);

    const edited = `${draft.message}\nAlso keep the spacing.`;
    const response = await post('/api/t3/nudge', {
      threadId: 'thread-site', page: 'http://localhost:3000/pricing', requestId: 'abc12345', message: edited, annotationIds: draft.annotationIds,
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).annotationCount, 1);
    assert.equal(sent[0].message, edited);
    assert.equal(sent[0].screenshots.length, 1);
    assert.equal(sent[0].screenshots[0].mimeType, 'image/png');
    assert.equal(sent[0].screenshots[0].name, 'waypoint-image-1.png');
    assert.ok((await stat(sent[0].screenshots[0].path)).size > 0);
  } finally {
    await cleanup();
  }
});

test('notes are marked done only after T3 accepts the message', async () => {
  const sent = [];
  let accept = false;
  const t3 = { nudge: async args => {
    if (!accept) throw new Error('T3 is unreachable');
    sent.push(args);
    return { threadId: args.threadId };
  } };
  const { post, cleanup } = await serverWithAnnotations(t3, { note: true });
  const body = { threadId: 'thread-site', page: 'http://localhost:3000/pricing', requestId: 'abc12345' };
  const pendingIds = async () => (await (await post('/api/t3/draft', { page: 'http://localhost:3000/' })).json()).annotationIds ?? [];
  try {
    const draft = await (await post('/api/t3/draft', { page: 'http://localhost:3000/' })).json();
    assert.equal(draft.noteCount, 1);
    assert.match(draft.message, /nothing to claim or resolve/);

    assert.equal((await post('/api/t3/nudge', body)).status, 500);
    assert.deepEqual(await pendingIds(), ['waypoint_1750000000000_heading01']);

    accept = true;
    const response = await (await post('/api/t3/nudge', { ...body, requestId: 'abc12346' })).json();
    assert.equal(response.doneCount, 1);
    assert.match(sent[0].message, /nothing to claim or resolve/);
    assert.deepEqual(await pendingIds(), []);
  } finally {
    await cleanup();
  }
});

test('sending with nothing pending in the project is refused before reaching T3', async () => {
  const sent = [];
  const { post, cleanup } = await serverWithAnnotations({ nudge: async args => { sent.push(args); return {}; } });
  try {
    const response = await post('/api/t3/nudge', { threadId: 'thread-site', page: 'http://localhost:5555/', requestId: 'abc12345' });
    assert.equal(response.status, 400);
    assert.equal(sent.length, 0);
  } finally {
    await cleanup();
  }
});

function uploadingConnection({ failUpload = false } = {}) {
  return connectionWith((name, args) => {
    if (name === 't3_attachment_prepare_upload') {
      return { attachmentId: `pending-${args.upload.name}`, uploadUrl: `http://127.0.0.1:3773/api/attachments/upload/${args.upload.name}` };
    }
    if (name === 't3_thread_send_attachments') return { threadId: args.threadId, status: 'queued' };
    return {};
  }).then(context => {
    const uploads = [];
    context.connection.fetch = async (url, options) => {
      uploads.push({ url: String(url), type: options.headers['Content-Type'], bytes: options.body.byteLength });
      return { ok: !failUpload, status: failUpload ? 500 : 204 };
    };
    return { ...context, uploads };
  });
}

async function screenshotFile() {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'waypoint-shot-'));
  const file = path.join(directory, 'shot.png');
  await writeFile(file, Buffer.from(PIXEL_PNG.split(',')[1], 'base64'));
  return { path: file, mimeType: 'image/png', name: 'waypoint-image-1.png' };
}

test('screenshots upload to T3 first, then go out with the message in one send', async () => {
  const { connection, calls, uploads, cleanup } = await uploadingConnection();
  try {
    connection.save({ endpoint: 'http://127.0.0.1:3773/mcp', tokens: { access_token: 'secret', token_type: 'bearer' } });
    const shot = await screenshotFile();
    const request = { threadId: 'thread-site', pageUrl: 'http://localhost:3000/', requestId: 'abc12345', message: 'Fix the heading', screenshots: [shot] };
    const [first, retry] = await Promise.all([connection.nudge(request), connection.nudge(request)]);

    assert.equal(first.screenshotCount, 1);
    assert.equal(retry, first);
    assert.deepEqual(uploads, [{ url: 'http://127.0.0.1:3773/api/attachments/upload/waypoint-image-1.png', type: 'image/png', bytes: 68 }]);
    assert.deepEqual(calls.map(call => call.name), ['t3_attachment_prepare_upload', 't3_thread_send_attachments']);
    assert.deepEqual(calls[1].args, {
      threadId: 'thread-site',
      message: 'Fix the heading',
      attachments: [{ type: 'image', name: 'waypoint-image-1.png', mimeType: 'image/png', sizeBytes: 68, id: 'pending-waypoint-image-1.png' }],
    });
  } finally {
    await cleanup();
  }
});

test('a failed screenshot upload discards what was prepared and sends nothing', async () => {
  const { connection, calls, cleanup } = await uploadingConnection({ failUpload: true });
  try {
    connection.save({ endpoint: 'http://127.0.0.1:3773/mcp', tokens: { access_token: 'secret', token_type: 'bearer' } });
    const shot = await screenshotFile();
    await assert.rejects(
      connection.nudge({ threadId: 'thread-site', pageUrl: 'http://localhost:3000/', requestId: 'abc12345', message: 'x', screenshots: [shot] }),
      /screenshot upload/,
    );
    assert.deepEqual(calls.map(call => call.name), ['t3_attachment_prepare_upload', 't3_attachment_discard']);
  } finally {
    await cleanup();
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
