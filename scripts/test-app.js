'use strict';

const assert = require('node:assert/strict');
const { once } = require('node:events');
const { setTimeout: wait } = require('node:timers/promises');

// Exercise the real launcher, IPC, navigation events and isolated preload without
// accessing YouTube, the user's profile or the global keyboard hook.
module.exports = async function testApp({ win, session, ensureView }) {
  const ui = (code) => win.webContents.executeJavaScript(code);
  const click = () => ui("document.querySelector('#open-youtube').click()");
  const state = () => ui('window.airframe.getState()');
  const pending = Promise.withResolvers();
  const release = Promise.withResolvers();
  let requests = 0;
  session.protocol.handle('https', (request) => {
    if (request.url !== 'https://www.youtube.com/') return new Response(null, { status: 204 });
    requests += 1;
    if (requests === 1) return Response.error();
    if (requests === 2) {
      pending.resolve();
      return release.promise;
    }
    if (requests === 3) return new Response('Unavailable', { status: 503 });
    return new Response('<!doctype html><body><ytd-app>Offline fixture</ytd-app></body>', {
      headers: { 'Content-Type': 'text/html' },
    });
  });
  const view = ensureView();
  const wc = view.webContents;
  const next = (event) => once(wc, event, { signal: AbortSignal.timeout(5000) });

  async function assertRetryable() {
    const current = await state();
    assert.equal(current.mode, 'home');
    assert.equal(current.loaded, false);
    assert.equal(current.loading, false);
    assert.equal(view.getVisible(), false);
    assert.equal(await ui("document.querySelector('#loading').hidden"), true);
  }

  assert.equal((await state()).opacity, 0.93);
  console.log('[test] Simulating a network failure (ERR_FAILED is expected)');
  await Promise.all([next('did-stop-loading'), click()]);
  await assertRetryable();
  console.log('[test] Failed navigation returns to the launcher');

  await Promise.all([
    next('did-stop-loading'),
    click(),
    pending.promise.then(async () => {
      assert.equal((await state()).loading, true);
      wc.stop();
      release.resolve(Response.error());
    }),
  ]);
  await assertRetryable();
  console.log('[test] Cancelling a pending load clears the spinner');

  await Promise.all([next('did-stop-loading'), click()]);
  await assertRetryable();
  console.log('[test] HTTP 503 does not become the cached page');

  await Promise.all([next('did-stop-loading'), click()]);
  assert.equal(requests, 4);
  assert.equal((await state()).loaded, true);
  assert.equal(view.getVisible(), true);
  assert.equal(await wc.executeJavaScript("!!document.querySelector('#airframe-clean')"), true);
  await ui("window.airframe.act('home')");
  await click();
  assert.equal((await state()).mode, 'youtube');
  assert.equal(requests, 4);
  console.log('[test] Retry loads a real document and reopening reuses it');

  const home = wc.getURL();
  await Promise.all([
    next('did-navigate-in-page'),
    // Supply the user gesture that normally comes from clicking a video.
    wc.executeJavaScript("history.pushState({}, '', '/watch')", true),
  ]);
  assert.equal(wc.navigationHistory.canGoBack(), true);
  const swipe = (deltas) => wc.executeJavaScript(
    JSON.stringify(deltas) + ".forEach(deltaX => window.dispatchEvent(new WheelEvent('wheel', {deltaX})))"
  );
  await swipe([-100, -90, 5, 100]);
  await wait(300);
  assert.equal(wc.getURL(), home + 'watch', 'reversing the swipe should cancel it');
  await Promise.all([next('did-navigate-in-page'), swipe([-100, -90])]);
  assert.equal(wc.getURL(), home);
  await Promise.all([next('did-navigate-in-page'), swipe([100, 90])]);
  assert.equal(wc.getURL(), home + 'watch');
  console.log('[test] Swipe cancellation, back and forward passed');
};
