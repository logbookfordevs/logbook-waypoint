import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';

import { Client, StreamableHTTPClientTransport, UnauthorizedError } from '@modelcontextprotocol/client';

import { isProjectUrl, projectBase } from './project-scope.js';
import { MAX_T3_MESSAGE_LENGTH, MAX_T3_SCREENSHOTS } from './t3-message.js';

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const THREAD_ID = /^[A-Za-z0-9:_-]{1,256}$/;
const REQUEST_ID = /^[A-Za-z0-9_-]{8,128}$/;
const MAX_THREADS = 20;
const CALL_TIMEOUT_MS = 30_000;

export class T3NotConnectedError extends Error {
  constructor(message = 'Waypoint is not connected to T3 Code. Run `waypoint t3 login --url <MCP URL>` first.') {
    super(message);
    this.name = 'T3NotConnectedError';
  }
}

export class T3AccessError extends Error {
  constructor() {
    super('This thread runs with more access than Waypoint was approved for. Run `waypoint t3 login` again and choose Full access, or pick another thread.');
    this.name = 'T3AccessError';
  }
}

export function t3Endpoint(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new TypeError('Use the MCP URL from T3 Settings → Connections.');
  }
  const loopback = LOOPBACK_HOSTS.has(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) {
    throw new TypeError('T3 requires HTTPS, or HTTP on loopback for a local environment.');
  }
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/mcp') {
    throw new TypeError('Use the MCP URL from T3 Settings → Connections, ending in /mcp without credentials or query parameters.');
  }
  return url;
}

export function nudgeScope(pageUrl) {
  const base = projectBase(pageUrl);
  if (base === null) throw new TypeError('T3 nudges need a loopback or local file page');
  return `${base}/*`;
}

export function nudgeMessage(scope) {
  return `Waypoint: annotations are ready for ${scope}. Use the waypoint skill to read them (\`waypoint read ${scope}\`) and work through them.`;
}

function normalizedLoopbackOrigin(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (!LOOPBACK_HOSTS.has(url.hostname)) return null;
    return `${url.protocol}//127.0.0.1:${url.port || (url.protocol === 'https:' ? '443' : '80')}`;
  } catch {
    return null;
  }
}

function isInsideFolder(filePath, folder) {
  if (typeof folder !== 'string' || !folder.startsWith('/')) return false;
  const root = folder.endsWith('/') ? folder : `${folder}/`;
  return filePath.startsWith(root);
}

export function matchingProjectIds(pageUrl, projects) {
  const url = new URL(pageUrl);
  const matches = new Set();

  for (const project of projects) {
    if (url.protocol === 'file:') {
      const filePath = decodeURIComponent(url.pathname);
      const folders = [project.workspaceRoot, ...(project.trackedFolders ?? []).map(folder => folder?.path)];
      if (folders.some(folder => isInsideFolder(filePath, folder))) matches.add(project.id);
      continue;
    }

    const pageOrigin = normalizedLoopbackOrigin(pageUrl);
    const previewOrigins = (project.scripts ?? []).map(script => normalizedLoopbackOrigin(script?.previewUrl));
    if (pageOrigin && previewOrigins.includes(pageOrigin)) matches.add(project.id);
  }

  return matches;
}

export function rankThreads(pageUrl, threads, projects) {
  const projectTitles = new Map(projects.map(project => [project.id, project.title]));
  const suggestedProjects = matchingProjectIds(pageUrl, projects);
  const byRecency = (left, right) => String(right.updatedAt).localeCompare(String(left.updatedAt));

  return threads
    .filter(thread => THREAD_ID.test(thread?.threadId ?? '') && !thread.parentThreadId && thread.settled !== true)
    .map(thread => ({
      threadId: thread.threadId,
      title: thread.title || 'Untitled thread',
      status: thread.status,
      projectTitle: projectTitles.get(thread.projectId) ?? null,
      updatedAt: thread.updatedAt,
      suggested: suggestedProjects.has(thread.projectId),
      fullAccess: thread.runtimeMode === 'full-access',
    }))
    .sort((left, right) => (
      Number(right.suggested) - Number(left.suggested)
      || byRecency(left, right)
    ))
    .slice(0, MAX_THREADS);
}

function privateWrite(file, value) {
  const temporary = `${file}.${randomBytes(8).toString('hex')}.tmp`;
  writeFileSync(temporary, JSON.stringify(value), { mode: 0o600, flag: 'wx' });
  renameSync(temporary, file);
  chmodSync(file, 0o600);
}

class T3OAuthProvider {
  constructor(endpoint, redirectUrl, authorize, save) {
    this.credentials = { endpoint: endpoint.href };
    this.redirectUrl = redirectUrl;
    this.authorize = authorize;
    this.save = save;
    this.verifier = '';
    this.discovery = undefined;
    this.expectedState = randomBytes(32).toString('base64url');
  }

  get clientMetadata() {
    return {
      client_name: 'Logbook Waypoint',
      redirect_uris: [this.redirectUrl.href],
      grant_types: ['authorization_code'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    };
  }

  state() { return this.expectedState; }
  clientInformation() { return this.credentials.client; }
  saveClientInformation(client) { this.credentials.client = client; }
  tokens() { return this.credentials.tokens; }
  saveTokens(tokens) {
    this.credentials.tokens = tokens;
    this.save(this.credentials);
  }
  saveCodeVerifier(verifier) { this.verifier = verifier; }
  codeVerifier() {
    if (!this.verifier) throw new Error('No pending T3 authorization.');
    return this.verifier;
  }
  discoveryState() { return this.discovery; }
  saveDiscoveryState(discovery) { this.discovery = discovery; }
  redirectToAuthorization(url) { return this.authorize(url); }
  invalidateCredentials(scope) {
    if (scope === 'all' || scope === 'client') delete this.credentials.client;
    if (scope === 'all' || scope === 'tokens') delete this.credentials.tokens;
    if (scope === 'all' || scope === 'verifier') this.verifier = '';
    if (scope === 'all' || scope === 'discovery') this.discovery = undefined;
  }
}

async function connectedRpc(endpoint, accessToken) {
  const client = new Client({ name: 'logbook-waypoint', version: '1.0.0' });
  try {
    await client.connect(new StreamableHTTPClientTransport(endpoint, { authProvider: { token: async () => accessToken } }));
  } catch (error) {
    await client.close().catch(() => {});
    if (error instanceof UnauthorizedError) {
      throw new T3NotConnectedError('The T3 authorization expired or was revoked. Run `waypoint t3 login` again.');
    }
    throw error;
  }

  return {
    async call(name, args) {
      const result = await client.callTool({ name, arguments: args }, { timeout: CALL_TIMEOUT_MS });
      const text = result.content.filter(block => block.type === 'text').map(block => block.text).join('\n');
      if (result.isError) throw new Error(`T3 ${name}: ${text || 'request refused'}`);
      if (result.structuredContent) return result.structuredContent;
      try {
        return JSON.parse(text);
      } catch {
        throw new Error(`T3 ${name} returned an incompatible response.`);
      }
    },
    close: () => client.close(),
  };
}

export class T3Connection {
  constructor({ directory, connect = connectedRpc, fetchImpl = fetch } = {}) {
    this.directory = directory;
    this.file = path.join(directory, 'connection.json');
    this.connect = connect;
    this.fetch = fetchImpl;
    this.inFlight = new Map();
  }

  async revoke(credentials) {
    const endpoint = new URL(credentials.endpoint);
    const issuer = credentials.tokens?.issuer || credentials.client?.issuer || endpoint.origin;
    const metadataResponse = await this.fetch(new URL('/.well-known/oauth-authorization-server', issuer));
    if (!metadataResponse.ok) throw new Error(`T3 returned ${metadataResponse.status} for its OAuth metadata`);
    const { revocation_endpoint: revocationEndpoint } = await metadataResponse.json();
    if (!revocationEndpoint) throw new Error('This T3 environment does not support revoking sign-ins');

    const body = new URLSearchParams({ token: credentials.tokens.access_token, token_type_hint: 'access_token' });
    if (credentials.client?.client_id) body.set('client_id', credentials.client.client_id);
    const response = await this.fetch(revocationEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    if (!response.ok) throw new Error(`T3 refused the revocation (${response.status})`);
  }

  read() {
    if (!existsSync(this.file)) return null;
    const saved = JSON.parse(readFileSync(this.file, 'utf8'));
    if (typeof saved?.endpoint !== 'string' || typeof saved?.tokens?.access_token !== 'string') return null;
    return saved;
  }

  status() {
    const saved = this.read();
    return saved ? { connected: true, endpoint: saved.endpoint } : { connected: false, endpoint: null };
  }

  save(credentials) {
    mkdirSync(this.directory, { recursive: true, mode: 0o700 });
    chmodSync(this.directory, 0o700);
    privateWrite(this.file, credentials);
  }

  async logout({ localOnly = false } = {}) {
    const saved = this.read();
    if (!saved) return { revoked: false, removed: false };
    if (!localOnly) await this.revoke(saved);
    rmSync(this.file, { force: true });
    return { revoked: !localOnly, removed: true };
  }

  async withRpc(operation) {
    const saved = this.read();
    if (!saved) throw new T3NotConnectedError();
    const rpc = await this.connect(new URL(saved.endpoint), saved.tokens.access_token);
    try {
      return await operation(rpc);
    } finally {
      await rpc.close?.().catch(() => {});
    }
  }

  async threadsFor(pageUrl) {
    if (!isProjectUrl(pageUrl)) throw new TypeError('T3 nudges need a loopback or local file page');
    const scope = nudgeScope(pageUrl);
    return this.withRpc(async rpc => {
      const [threadPage, projectPage] = await Promise.all([
        rpc.call('t3_thread_list', { allProjects: true, limit: 100 }),
        rpc.call('t3_project_list', { limit: 100 }),
      ]);
      const threads = Array.isArray(threadPage?.threads) ? threadPage.threads : [];
      const projects = Array.isArray(projectPage?.projects) ? projectPage.projects : [];
      return { scope, threads: rankThreads(pageUrl, threads, projects) };
    });
  }

  async nudge({ threadId, pageUrl, requestId, message, screenshots = [] }) {
    if (typeof threadId !== 'string' || !THREAD_ID.test(threadId)) throw new TypeError('Invalid T3 thread ID');
    if (typeof requestId !== 'string' || !REQUEST_ID.test(requestId)) throw new TypeError('Invalid nudge request ID');
    if (message !== undefined && (typeof message !== 'string' || !message.trim() || message.length > MAX_T3_MESSAGE_LENGTH)) {
      throw new TypeError('The T3 message must be non-empty text under 100,000 characters');
    }
    if (!Array.isArray(screenshots) || screenshots.length > MAX_T3_SCREENSHOTS) throw new TypeError('Too many screenshots for one T3 message');
    const scope = nudgeScope(pageUrl);

    // T3's attachment send has no retry key, so a repeated request reuses the first attempt instead of posting twice.
    const key = `${threadId}:${requestId}`;
    if (!this.inFlight.has(key)) {
      const attempt = this.deliver({ threadId, scope, requestId, message: message ?? nudgeMessage(scope), screenshots });
      this.inFlight.set(key, attempt);
      attempt.catch(() => this.inFlight.delete(key));
      if (this.inFlight.size > 50) this.inFlight.delete(this.inFlight.keys().next().value);
    }
    return this.inFlight.get(key);
  }

  async deliver({ threadId, scope, requestId, message, screenshots }) {
    return this.withRpc(async rpc => {
      let sent;
      try {
        if (screenshots.length) {
          const attachments = await this.upload(rpc, new URL(this.read().endpoint), screenshots);
          sent = await rpc.call('t3_thread_send_attachments', { threadId, message, attachments }).catch(async error => {
            await Promise.all(attachments.map(({ id }) => rpc.call('t3_attachment_discard', { attachmentId: id }).catch(() => {})));
            throw error;
          });
        } else {
          sent = await rpc.call('t3_thread_send', {
            threadId,
            message,
            mode: 'queue',
            clientRequestId: `waypoint-${requestId}`,
          });
        }
      } catch (error) {
        if (String(error?.message).includes('runtime_mode_escalation_denied')) {
          throw new T3AccessError();
        }
        throw error;
      }
      if (sent?.threadId !== undefined && sent.threadId !== threadId) throw new Error('T3 did not deliver the message to the selected thread.');
      return {
        scope,
        threadId,
        delivery: sent?.delivery ?? null,
        status: sent?.status ?? null,
        screenshotCount: screenshots.length,
      };
    });
  }

  async upload(rpc, endpoint, screenshots) {
    const preparedIds = [];
    const attachments = [];
    try {
      for (const screenshot of screenshots) {
        const content = await readFile(screenshot.path);
        const upload = { type: 'image', name: screenshot.name, mimeType: screenshot.mimeType, sizeBytes: content.byteLength };
        const ticket = await rpc.call('t3_attachment_prepare_upload', { upload });
        if (typeof ticket?.attachmentId !== 'string') throw new Error('T3 did not prepare the screenshot upload.');
        preparedIds.push(ticket.attachmentId);

        const target = ticket.uploadUrl ? new URL(ticket.uploadUrl) : new URL(ticket.relativeUrl, endpoint);
        const response = await this.fetch(target, {
          method: 'POST',
          headers: { 'Content-Type': screenshot.mimeType },
          body: content,
        });
        if (!response.ok) throw new Error(`T3 refused a screenshot upload (${response.status})`);
        attachments.push({ ...upload, id: ticket.attachmentId });
      }
      return attachments;
    } catch (error) {
      await Promise.all(preparedIds.map(attachmentId => rpc.call('t3_attachment_discard', { attachmentId }).catch(() => {})));
      throw error;
    }
  }

  async login(endpointValue, openAuthorization, { timeoutMs = 300_000 } = {}) {
    const endpoint = t3Endpoint(endpointValue);
    const previous = this.read();
    let provider;
    let transport;
    let used = false;
    let resolveLogin;
    let rejectLogin;
    const completed = new Promise((resolve, reject) => {
      resolveLogin = resolve;
      rejectLogin = reject;
    });
    completed.catch(() => {});

    let port;
    const callback = createServer(async (request, response) => {
      const url = new URL(request.url, `http://127.0.0.1:${port}`);
      if (url.pathname !== '/callback' || request.method !== 'GET') {
        response.writeHead(404).end('Not found');
        return;
      }
      if (!provider || used || url.searchParams.get('state') !== provider.expectedState) {
        response.writeHead(403).end('Invalid authorization state');
        return;
      }
      used = true;
      try {
        await transport.finishAuth(url.searchParams);
        resolveLogin();
        response.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' })
          .end('Logbook Waypoint is connected to T3 Code. You can close this tab.');
      } catch {
        rejectLogin(new Error('T3 authorization was refused. Run login again to retry.'));
        response.writeHead(400).end('Authorization failed');
      }
    });
    await new Promise(resolve => callback.listen(0, '127.0.0.1', resolve));
    port = callback.address().port;
    const timer = setTimeout(() => rejectLogin(new Error('T3 login timed out.')), timeoutMs);
    const client = new Client({ name: 'logbook-waypoint', version: '1.0.0' });

    try {
      const redirectUrl = new URL(`http://127.0.0.1:${port}/callback`);
      provider = new T3OAuthProvider(endpoint, redirectUrl, openAuthorization, credentials => this.save(credentials));
      transport = new StreamableHTTPClientTransport(endpoint, { authProvider: provider, onInsufficientScope: 'throw' });
      try {
        await client.connect(transport);
      } catch (error) {
        if (!(error instanceof UnauthorizedError)) throw error;
        await completed;
      }
      const current = this.read();
      if (!current) throw new Error('T3 did not return an OAuth grant.');
      let previousRevoked = null;
      if (previous && previous.tokens.access_token !== current.tokens.access_token) {
        previousRevoked = await this.revoke(previous).then(() => true, () => false);
      }
      return { ...this.status(), previousRevoked };
    } finally {
      clearTimeout(timer);
      callback.close();
      callback.closeAllConnections();
      await client.close().catch(() => {});
    }
  }
}
