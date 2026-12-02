import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createProjectScope,
  matchesProjectScope,
  projectBase,
} from '../lib/project-scope.js';

test('project scopes are restricted to loopback URLs and preserve URL components for exact matches', () => {
  const scope = createProjectScope('http://localhost:3000/app?tab=open#feedback');

  assert.equal(matchesProjectScope('http://localhost:3000/app?tab=open#feedback', scope), true);
  assert.equal(matchesProjectScope('http://localhost:3000/app?tab=closed#feedback', scope), false);
  assert.throws(() => createProjectScope('https://example.com/app'), /loopback/i);
});

test('a Page scope without view state includes query and hash variants', () => {
  const scope = createProjectScope('http://localhost:3000/account');

  assert.equal(matchesProjectScope('http://localhost:3000/account?active=Profile', scope), true);
  assert.equal(matchesProjectScope('http://localhost:3000/account?active=Notifications#email', scope), true);
  assert.equal(matchesProjectScope('http://localhost:3000/accounts', scope), false);
});

test('a scoped View State still requires its complete query and hash', () => {
  const scope = createProjectScope('http://localhost:3000/account#details');

  assert.equal(matchesProjectScope('http://localhost:3000/account#details', scope), true);
  assert.equal(matchesProjectScope('http://localhost:3000/account?active=Profile#details', scope), false);
});

test('project scope wildcards respect host, port, and path boundaries', () => {
  const scope = createProjectScope('http://127.0.0.1:3000/app/*');

  assert.equal(matchesProjectScope('http://127.0.0.1:3000/app/settings?mode=dark#panel', scope), true);
  assert.equal(matchesProjectScope('http://127.0.0.1:3000/apple', scope), false);
  assert.equal(matchesProjectScope('http://127.0.0.1:30000/app/settings', scope), false);
  assert.equal(matchesProjectScope('http://example.com/app/settings', scope), false);
});

test('localhost and IPv4 loopback scopes are aliases without merging ports or View States', () => {
  for (const [host, alias] of [['localhost', '127.0.0.1'], ['127.0.0.1', 'localhost']]) {
    const scope = createProjectScope(`http://${host}:3000/app?tab=open#note`);
    assert.equal(matchesProjectScope(`http://${alias}:3000/app?tab=open#note`, scope), true);
    assert.equal(matchesProjectScope(`http://${alias}:3001/app?tab=open#note`, scope), false);
    assert.equal(matchesProjectScope(`https://${alias}:3000/app?tab=open#note`, scope), false);
    assert.equal(matchesProjectScope(`http://${alias}:3000/app?tab=closed#note`, scope), false);
  }
});

test('local file scopes match HTML files by directory or exact Page', () => {
  const directory = createProjectScope('file:///Users/me/site/*');

  assert.equal(matchesProjectScope('file:///Users/me/site/index.html', directory), true);
  assert.equal(matchesProjectScope('file:///Users/me/site/pages/about.html#team', directory), true);
  assert.equal(matchesProjectScope('file:///Users/me/site-old/index.html', directory), false);
  assert.equal(matchesProjectScope('http://localhost:3000/Users/me/site/index.html', directory), false);

  const page = createProjectScope('file:///Users/me/site/index.html');
  assert.equal(matchesProjectScope('file:///Users/me/site/index.html?draft=1', page), true);
  assert.equal(matchesProjectScope('file:///Users/me/site/about.html', page), false);

  assert.equal(matchesProjectScope('file://localhost/Users/me/site/index.html', directory), true);
});

test('loopback scopes never match local files and remote file hosts are rejected', () => {
  assert.equal(matchesProjectScope('file:///Users/me/site/index.html', createProjectScope('http://localhost:3000/*')), false);
  assert.throws(() => createProjectScope('file://fileserver/share/site/*'), /local/i);
  assert.equal(matchesProjectScope('file://fileserver/share/site/index.html', createProjectScope('file:///*')), false);
});

test('project bases group local files by directory and loopback URLs by origin', () => {
  assert.equal(projectBase('file:///Users/me/site/pages/about.html'), 'file:///Users/me/site/pages');
  assert.equal(projectBase('http://localhost:3000/account?tab=1'), 'http://localhost:3000');
  assert.equal(projectBase('https://example.com/account'), null);
  assert.equal(projectBase('file://fileserver/share/index.html'), null);
});
