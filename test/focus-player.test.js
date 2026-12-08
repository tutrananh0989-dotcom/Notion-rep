import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAmbientMixer } from '../public/js/focus-ambient.js';
import { createFocusPlayer } from '../public/js/focus-player.js';
import { createStudyTimer } from '../public/js/focus-timer.js';
import { breakPrompts, minuteMs } from '../public/js/study.js';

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

test('ambient sound mixer initializes AudioContext lazily, cleans up on mute and destroy', async t => {
  let createdContexts = 0;
  let startedSources = 0;
  let stoppedSources = 0;
  let resumed = 0;
  let suspended = 0;
  let closed = 0;

  class MockAudioParam {
    value = 0;
    setValueAtTime(v) { this.value = v; }
    setTargetAtTime(v) { this.value = v; }
    cancelScheduledValues() {}
  }
  class MockNode {
    connect() { return this; }
    disconnect() {}
  }
  class MockAudioContext {
    sampleRate = 8000;
    currentTime = 0;
    state = 'suspended';
    destination = new MockNode();
    constructor() { createdContexts++; }
    async resume() { resumed++; this.state = 'running'; }
    async suspend() { suspended++; this.state = 'suspended'; }
    async close() { closed++; this.state = 'closed'; }
    createGain() { return Object.assign(new MockNode(), { gain: new MockAudioParam() }); }
    createBiquadFilter() {
      return Object.assign(new MockNode(), {
        type: 'lowpass',
        frequency: new MockAudioParam(),
        Q: new MockAudioParam(),
        gain: new MockAudioParam(),
      });
    }
    createBuffer(channels, length) {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return { getChannelData: ch => data[ch] };
    }
    createBufferSource() {
      return Object.assign(new MockNode(), {
        buffer: null,
        loop: false,
        start() { startedSources++; },
        stop() { stoppedSources++; },
      });
    }
    createOscillator() {
      return Object.assign(new MockNode(), {
        type: 'sine',
        frequency: new MockAudioParam(),
        start() {},
        stop() {},
      });
    }
  }

  const prevAudio = Object.getOwnPropertyDescriptor(globalThis, 'AudioContext');
  Object.defineProperty(globalThis, 'AudioContext', { configurable: true, value: MockAudioContext });
  t.after(() => prevAudio ? Object.defineProperty(globalThis, 'AudioContext', prevAudio) : delete globalThis.AudioContext);

  const mixer = createAmbientMixer();
  // Syncing saved volumes before user interaction must NOT create AudioContext (autoplay-safe)
  mixer.sync({ brownNoise: 30, rain: 50, whiteNoise: 0 });
  assert.equal(createdContexts, 0);
  assert.equal(mixer.standby, true);
  assert.equal(mixer.playing, false);

  // User clicks Play/Unmute -> AudioContext created & resumed, 2 noise layers started
  mixer.toggleMute();
  assert.equal(createdContexts, 1);
  assert.equal(resumed, 1);
  assert.equal(startedSources, 2);
  assert.equal(mixer.playing, true);

  // Muting stops active source nodes and suspends AudioContext
  mixer.toggleMute();
  assert.equal(mixer.muted, true);
  assert.equal(mixer.playing, false);
  assert.equal(stoppedSources, 2);
  assert.equal(suspended, 1);

  // Moving a slider unmutes and starts that layer
  mixer.setVolume('whiteNoise', 40);
  assert.equal(mixer.muted, false);
  assert.equal(mixer.playing, true);
  assert.equal(startedSources, 5); // brown + rain + white started fresh

  // Destroying mixer on leave stops all active nodes and closes AudioContext
  mixer.destroy();
  assert.equal(stoppedSources, 5);
  assert.equal(closed, 1);
  assert.equal(mixer.playing, false);
});

test('study timer triggers onComplete for finished focus & >=1m flowtime sessions and exposes curated break prompts', () => {
  assert.ok(breakPrompts.length >= 5);
  assert.ok(breakPrompts.every(tip => tip.id && tip.title && tip.description && tip.icon));

  const completed = [];
  const logged = [];
  const timer = createStudyTimer({
    paint() {},
    onLog: async record => { logged.push(record); },
    onComplete: record => { completed.push(record); },
    notify() {},
  });

  // Flowtime session >= 1 minute triggers onComplete
  timer.configure({ method: 'flowtime', subjectId: 'sub-1' });
  timer.state.id = 'flow-1';
  timer.state.elapsed = 2 * minuteMs;
  timer.state.startedAt = null;
  timer.control('finish');
  assert.equal(completed.length, 1);
  assert.equal(completed[0].id, 'flow-1');
  assert.equal(completed[0].durationMinutes, 2);

  // Annotating a pending record updates its summary & focusRating before sync
  assert.equal(timer.annotatePending('flow-1', { summary: 'Solved 2 problems', focusRating: 4 }), true);

  // Flowtime session < 1 minute does NOT trigger onComplete
  timer.state.id = 'flow-short';
  timer.state.elapsed = 30 * 1000;
  timer.state.startedAt = null;
  timer.control('finish');
  assert.equal(completed.length, 1);
});
