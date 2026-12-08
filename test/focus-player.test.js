import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createFocusPlayer } from '../public/js/focus-player.js';

test('video end advances in the current order, stops at the end, and honors loop', async t => {
  const calls = [];
  let events, player;
  class Player {
    constructor(_frame, options) { events = options.events; player = this; }
    playVideo() { calls.push('play'); }
    loadVideoById(id) { calls.push(id); }
    seekTo(time) { calls.push(time); }
    setVolume() {}
    unMute() {}
    destroy() {}
  }
  for (const [name, value] of Object.entries({
    document: { createElement: () => ({}) }, location: { origin: 'http://localhost' },
    YT: { Player, PlayerState: { PLAYING: 1, ENDED: 0 } },
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => previous ? Object.defineProperty(globalThis, name, previous) : delete globalThis[name]);
  }
  const videos = ['aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc'].map(id => ({ id, url: 'https://youtu.be/' + id }));
  const prefs = { playlist: videos, volume: 45, muted: false, loop: false };
  const studio = createFocusPlayer(() => {});
  studio.attach({ replaceChildren() {} });
  t.after(() => studio.detach());
  studio.sync(prefs);
  await studio.play();
  events.onReady({ target: player });
  const playing = () => events.onStateChange({ data: 1 });
  const end = () => events.onStateChange({ data: 0 });
  playing();
  studio.sync({ ...prefs, playlist: [videos[0], videos[2], videos[1]] });
  end();
  end();
  assert.equal(studio.selected.id, videos[2].id);
  playing();
  end();
  playing();
  end();
  assert.deepEqual(calls, ['play', videos[2].id, videos[1].id]);
  studio.sync({ ...prefs, playlist: [videos[0], videos[1]], loop: true });
  playing();
  end();
  assert.equal(studio.selected.id, videos[0].id);
  studio.sync({ ...prefs, playlist: [videos[0]], loop: true });
  playing();
  end();
  assert.deepEqual(calls.slice(-3), [videos[0].id, 0, 'play']);
  studio.detach();
  end();
  assert.equal(calls.at(-1), 'play');
});
