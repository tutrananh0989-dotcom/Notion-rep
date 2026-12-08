import { youtubeId } from './study.js';

let apiPromise;

function youtubeApi() {
  if (globalThis.YT?.Player) return Promise.resolve(globalThis.YT);
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const failure = () => {
      clearTimeout(timeout);
      script.remove();
      reject(new Error('YouTube could not load. Try again or open the video on YouTube.'));
    };
    const timeout = setTimeout(failure, 12000);
    globalThis.onYouTubeIframeAPIReady = () => {
      clearTimeout(timeout);
      resolve(globalThis.YT);
    };
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    script.onerror = failure;
    document.head.append(script);
  }).catch(error => {
    apiPromise = undefined;
    throw error;
  });
  return apiPromise;
}

export function createFocusPlayer(onChange, onError) {
  let host;
  let player;
  let prefs;
  let selected;
  let previousList = [];
  let revision = 0;
  let timeout;
  let ready = false;
  let played = false;
  let status = '';

  function applyAudio(fields = prefs) {
    if (!ready) return;
    player.setVolume(fields.volume);
    if (fields.muted) player.mute();
    else player.unMute();
  }

  function clearPlayer() {
    revision++;
    clearTimeout(timeout);
    player?.destroy();
    host?.replaceChildren();
    player = undefined;
    ready = played = false;
    status = '';
  }

  function fail(message) {
    clearPlayer();
    status = message;
    onChange();
    onError?.(message);
  }

  function load(id, autoplay) {
    played = false;
    if (autoplay) player.loadVideoById(id);
    else player.cueVideoById(id);
  }

  async function play(id = selected?.id) {
    const item = prefs.playlist.find(video => video.id === id);
    if (!host || !item) return;
    const sameVideo = selected?.id === id;
    selected = item;
    status = '';
    if (ready) {
      applyAudio();
      if (sameVideo) player.playVideo();
      else load(youtubeId(item.url), true);
      onChange();
      return;
    }
    clearPlayer();
    const request = revision;
    status = 'Loading YouTube…';
    onChange();
    try {
      const yt = await youtubeApi();
      if (request !== revision || !host) return;
      const video = youtubeId(selected.url);
      const frame = document.createElement('iframe');
      const params = new URLSearchParams({ enablejsapi: '1', playsinline: '1', origin: location.origin });
      frame.src = 'https://www.youtube.com/embed/' + video + '?' + params;
      frame.title = 'YouTube study video';
      frame.referrerPolicy = 'strict-origin-when-cross-origin';
      frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
      frame.allowFullscreen = true;
      host.replaceChildren(frame);
      timeout = setTimeout(() => fail('The player did not respond. Try again or open the video on YouTube.'), 15000);
      player = new yt.Player(frame, {
        events: {
          onReady(event) {
            if (request !== revision) return;
            player = event.target;
            clearTimeout(timeout);
            ready = true;
            status = '';
            applyAudio();
            const current = youtubeId(selected.url);
            if (current === video) player.playVideo();
            else load(current, true);
            onChange();
          },
          onStateChange(event) {
            if (request !== revision || !ready) return;
            if (event.data === yt.PlayerState.PLAYING) {
              played = true;
              status = '';
              onChange();
            }
            if (event.data !== yt.PlayerState.ENDED || !played) return;
            played = false;
            const list = prefs.playlist;
            const next = list[list.findIndex(item => item.id === selected.id) + 1] || (prefs.loop ? list[0] : null);
            if (next?.id === selected.id) {
              player.seekTo(0, true);
              player.playVideo();
            } else if (next) {
              void play(next.id);
            }
          },
          onAutoplayBlocked() {
            if (request !== revision) return;
            status = 'Press Play in the video player to continue.';
            onChange();
          },
          onError(event) {
            if (request !== revision) return;
            const restricted = [101, 150].includes(event.data);
            fail(restricted ? 'The creator has disabled embedded playback. Open this video on YouTube.' :
              'This video could not play here. Try another video or open it on YouTube.');
          },
        },
      });
      onChange();
    } catch (error) {
      if (request === revision) fail(error.message);
    }
  }

  function sync(settings) {
    prefs = settings;
    const list = settings.playlist;
    const current = list.find(video => video.id === selected?.id);
    const replacement = list[Math.max(0, Math.min(list.length - 1, previousList.findIndex(video => video.id === selected?.id)))];
    previousList = list;
    if (!list.length) clearPlayer();
    if (selected && (!current || selected.url !== current.url)) {
      if (replacement && ready) load(youtubeId((current || replacement).url), false);
      else if (!ready) clearPlayer();
    }
    selected = current || replacement;
    applyAudio();
  }

  return {
    attach(element) { host = element; },
    detach() { clearPlayer(); host = undefined; },
    sync, play, applyAudio,
    get selected() { return selected; },
    get status() { return status; },
    get hasFrame() { return Boolean(host?.firstChild); },
  };
}
