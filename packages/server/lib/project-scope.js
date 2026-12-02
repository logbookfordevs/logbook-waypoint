const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

function isLocalFileUrl(url) {
  return url.protocol === 'file:' && url.hostname === '';
}

function isLoopbackHttpUrl(url) {
  return (url.protocol === 'http:' || url.protocol === 'https:')
    && LOOPBACK_HOSTS.has(url.hostname.toLowerCase());
}

function parseProjectUrl(value, label) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new TypeError(`${label} must be a URL`);
  }

  let url;
  try {
    url = new URL(value);
  } catch {
    throw new TypeError(`${label} must be a valid loopback or local file URL`);
  }

  if (
    !(isLoopbackHttpUrl(url) || isLocalFileUrl(url))
    || url.username
    || url.password
  ) {
    throw new TypeError(`${label} must be a loopback or local file URL`);
  }

  if (url.hostname === 'localhost') url.hostname = '127.0.0.1';
  return url;
}

// file: URLs report origin "null", so local files share one synthetic origin.
function projectOrigin(url) {
  return url.protocol === 'file:' ? 'file://' : url.origin;
}

export function isProjectUrl(value) {
  try {
    parseProjectUrl(value, 'Project URL');
    return true;
  } catch {
    return false;
  }
}

export function projectBase(value) {
  if (!isProjectUrl(value)) return null;

  const url = new URL(value);
  if (!isLocalFileUrl(url)) return url.origin;
  const directory = url.pathname.slice(0, url.pathname.lastIndexOf('/'));
  return `file://${directory}`;
}

export function createProjectScope(value) {
  if (typeof value !== 'string') throw new TypeError('Project URL must be a URL');

  const hasWildcard = value.endsWith('*');
  if (value.includes('*') && !hasWildcard) {
    throw new TypeError('Project URL wildcard must appear at the end');
  }

  const url = parseProjectUrl(hasWildcard ? value.slice(0, -1) : value, 'Project URL');
  if (hasWildcard && (url.search || url.hash)) {
    throw new TypeError('Project URL wildcard cannot include a query or hash');
  }

  return {
    origin: projectOrigin(url),
    pathname: url.pathname,
    search: url.search,
    hash: url.hash,
    viewState: Boolean(url.search || url.hash),
    wildcard: hasWildcard,
    projectRoot: !hasWildcard && url.pathname === '/' && !url.search && !url.hash,
  };
}

export function matchesProjectScope(annotationUrl, scope) {
  const normalizedScope = typeof scope === 'string' ? createProjectScope(scope) : scope;
  if (!normalizedScope || typeof normalizedScope !== 'object') return false;

  let url;
  try {
    url = parseProjectUrl(annotationUrl, 'Annotation URL');
  } catch {
    return false;
  }

  if (projectOrigin(url) !== normalizedScope.origin) return false;
  if (normalizedScope.projectRoot) return true;
  if (normalizedScope.wildcard) {
    const scopeRoot = normalizedScope.pathname.endsWith('/')
      ? normalizedScope.pathname.slice(0, -1)
      : normalizedScope.pathname;
    return url.pathname === scopeRoot || url.pathname.startsWith(normalizedScope.pathname);
  }

  if (url.pathname !== normalizedScope.pathname) return false;
  if (!normalizedScope.viewState) return true;
  return url.search === normalizedScope.search && url.hash === normalizedScope.hash;
}
