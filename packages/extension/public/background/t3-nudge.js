var WaypointT3Nudge = (() => {
  const TARGETS_KEY = 'waypointT3Targets';

  function create({ serverUrl, fetchImpl = fetch, storage, syncAnnotations, randomId }) {
    async function request(path, options) {
      let response;
      try {
        response = await fetchImpl(`${serverUrl()}${path}`, options);
      } catch {
        throw new Error('Waypoint server is unavailable. Run `waypoint start`.');
      }
      const payload = await response.json().catch(() => ({}));
      if (response.status === 409) return { notConnected: true, error: payload.error };
      if (!response.ok) throw new Error(payload.error || `Waypoint server returned ${response.status}`);
      return payload;
    }

    async function rememberedTargets() {
      const result = await storage.get([TARGETS_KEY]);
      return result[TARGETS_KEY] && typeof result[TARGETS_KEY] === 'object' ? result[TARGETS_KEY] : {};
    }

    async function threads(pageUrl) {
      const result = await request('/api/t3/threads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ page: pageUrl }),
      });
      if (result.notConnected) return { connected: false, error: result.error };
      const lastThreadId = (await rememberedTargets())[result.scope] ?? null;
      const known = result.threads.some(thread => thread.threadId === lastThreadId);
      return { connected: true, scope: result.scope, threads: result.threads, lastThreadId: known ? lastThreadId : null };
    }

    async function draft(pageUrl) {
      await syncAnnotations();
      const result = await request('/api/t3/draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ page: pageUrl }),
      });
      if (result.notConnected) return { connected: false, error: result.error };
      return { connected: true, ...result };
    }

    async function send(pageUrl, threadId, { message, annotationIds, markDone = false } = {}) {
      await syncAnnotations();
      const result = await request('/api/t3/nudge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ threadId, page: pageUrl, requestId: randomId(), message, annotationIds, markDone }),
      });
      if (result.notConnected) return { connected: false, error: result.error };
      const targets = await rememberedTargets();
      await storage.set({ [TARGETS_KEY]: { ...targets, [result.scope]: threadId } });
      return { connected: true, ...result };
    }

    return { threads, draft, send };
  }

  return { create };
})();

globalThis.WaypointT3Nudge = WaypointT3Nudge;
