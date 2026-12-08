export const ambientChannels = [
  { key: 'brownNoise', label: 'Brown Noise', hint: 'Deep low-frequency rumble', icon: 'waves' },
  { key: 'rain', label: 'Soft Rain', hint: 'Filtered rainfall modulation', icon: 'cloud-rain' },
  { key: 'whiteNoise', label: 'White Noise', hint: 'Gentle filtered static', icon: 'wind' },
];

export const defaultAmbientVolumes = () => ({ brownNoise: 0, rain: 0, whiteNoise: 0 });

const maxGain = {
  brownNoise: 0.62,
  rain: 0.42,
  whiteNoise: 0.2,
};

function clampVolume(value) {
  const numeric = Math.round(Number(value) || 0);
  return Math.max(0, Math.min(100, numeric));
}

function gainForVolume(key, volume) {
  if (volume <= 0) return 0;
  return Math.pow(volume / 100, 1.6) * maxGain[key];
}

function crossfadeLoop(data, sampleRate) {
  const fadeSamples = Math.min(Math.floor(sampleRate * 0.12), Math.floor(data.length / 8));
  for (let i = 0; i < fadeSamples; i++) {
    const t = i / fadeSamples;
    const endIndex = data.length - fadeSamples + i;
    data[i] = data[i] * t + data[endIndex] * (1 - t);
  }
}

function createNoiseBuffer(ctx, type, durationSeconds = 4) {
  const sampleRate = ctx.sampleRate;
  const length = Math.floor(sampleRate * durationSeconds);
  const buffer = ctx.createBuffer(2, length, sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const output = buffer.getChannelData(ch);
    if (type === 'whiteNoise') {
      for (let i = 0; i < length; i++) {
        output[i] = Math.random() * 2 - 1;
      }
    } else if (type === 'brownNoise') {
      let lastOut = 0;
      let peak = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.02 * white) / 1.02;
        output[i] = lastOut;
        const abs = Math.abs(lastOut);
        if (abs > peak) peak = abs;
      }
      const scale = peak > 0 ? 0.85 / peak : 1;
      for (let i = 0; i < length; i++) output[i] *= scale;
    } else {
      // Paul Kellet's refined pink noise filter for soft rain texture.
      let b0 = 0; let b1 = 0; let b2 = 0; let b3 = 0; let b4 = 0; let b5 = 0; let b6 = 0;
      let peak = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        const sample = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
        b6 = white * 0.115926;
        output[i] = sample;
        const abs = Math.abs(sample);
        if (abs > peak) peak = abs;
      }
      const scale = peak > 0 ? 0.85 / peak : 1;
      for (let i = 0; i < length; i++) output[i] *= scale;
    }
    crossfadeLoop(output, sampleRate);
  }
  return buffer;
}

export function createAmbientMixer(onStateChange) {
  let ctx = null;
  let masterGain = null;
  const buffers = new Map();
  const layers = new Map();
  const volumes = defaultAmbientVolumes();
  let muted = false;
  let engaged = false; // Becomes true after user interacts with mixer controls.

  function hasAnyVolume() {
    return volumes.brownNoise > 0 || volumes.rain > 0 || volumes.whiteNoise > 0;
  }

  function isActive() {
    return engaged && !muted && hasAnyVolume();
  }

  function ensureContext() {
    const AudioCtor = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioCtor) return null;
    if (!ctx) {
      try {
        ctx = new AudioCtor();
        masterGain = ctx.createGain();
        masterGain.gain.value = 0;
        masterGain.connect(ctx.destination);
      } catch {
        ctx = null;
        masterGain = null;
        return null;
      }
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function startLayer(key) {
    if (layers.has(key) || !ctx || !masterGain) return;
    let buffer = buffers.get(key);
    if (!buffer) {
      buffer = createNoiseBuffer(ctx, key, key === 'rain' ? 5 : 4);
      buffers.set(key, buffer);
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;

    const gainNode = ctx.createGain();
    gainNode.gain.setValueAtTime(0, ctx.currentTime);
    const disposables = [source, gainNode];
    const oscillators = [];

    if (key === 'brownNoise') {
      const lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = 260;
      lowpass.Q.value = 0.7;
      source.connect(lowpass);
      lowpass.connect(gainNode);
      gainNode.connect(masterGain);
      disposables.push(lowpass);
    } else if (key === 'rain') {
      const bandpass = ctx.createBiquadFilter();
      bandpass.type = 'bandpass';
      bandpass.frequency.value = 1100;
      bandpass.Q.value = 0.65;

      const highshelf = ctx.createBiquadFilter();
      highshelf.type = 'highshelf';
      highshelf.frequency.value = 3400;
      highshelf.gain.value = -6;

      // Subtle slow modulation to emulate natural rainfall waves.
      const freqLfo = ctx.createOscillator();
      freqLfo.type = 'sine';
      freqLfo.frequency.value = 0.17;
      const freqDepth = ctx.createGain();
      freqDepth.gain.value = 210;
      freqLfo.connect(freqDepth);
      freqDepth.connect(bandpass.frequency);

      const ampMod = ctx.createGain();
      ampMod.gain.value = 1;
      const ampLfo = ctx.createOscillator();
      ampLfo.type = 'sine';
      ampLfo.frequency.value = 0.11;
      const ampDepth = ctx.createGain();
      ampDepth.gain.value = 0.08;
      ampLfo.connect(ampDepth);
      ampDepth.connect(ampMod.gain);

      source.connect(bandpass);
      bandpass.connect(highshelf);
      highshelf.connect(ampMod);
      ampMod.connect(gainNode);
      gainNode.connect(masterGain);

      freqLfo.start();
      ampLfo.start();
      oscillators.push(freqLfo, ampLfo);
      disposables.push(bandpass, highshelf, freqLfo, freqDepth, ampMod, ampLfo, ampDepth);
    } else {
      const highpass = ctx.createBiquadFilter();
      highpass.type = 'highpass';
      highpass.frequency.value = 180;
      highpass.Q.value = 0.5;

      const lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = 4200;
      lowpass.Q.value = 0.5;

      source.connect(highpass);
      highpass.connect(lowpass);
      lowpass.connect(gainNode);
      gainNode.connect(masterGain);
      disposables.push(highpass, lowpass);
    }

    source.start();
    layers.set(key, { source, gainNode, oscillators, disposables });
  }

  function stopLayer(key) {
    const layer = layers.get(key);
    if (!layer) return;
    layers.delete(key);
    try { layer.source.stop(); } catch {}
    for (const osc of layer.oscillators) {
      try { osc.stop(); } catch {}
    }
    for (const node of layer.disposables) {
      try { node.disconnect(); } catch {}
    }
  }

  function stopAllNodes() {
    for (const key of [...layers.keys()]) stopLayer(key);
  }

  function applyGraph() {
    if (!isActive()) {
      if (ctx && masterGain) {
        try {
          masterGain.gain.cancelScheduledValues(ctx.currentTime);
          masterGain.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
        } catch {}
      }
      stopAllNodes();
      if (ctx && ctx.state === 'running') {
        ctx.suspend().catch(() => {});
      }
      onStateChange?.();
      return;
    }

    const audio = ensureContext();
    if (!audio) {
      onStateChange?.();
      return;
    }

    const now = audio.currentTime;
    try {
      masterGain.gain.cancelScheduledValues(now);
      masterGain.gain.setTargetAtTime(1, now, 0.04);
    } catch {}

    for (const { key } of ambientChannels) {
      const vol = volumes[key];
      if (vol > 0) {
        startLayer(key);
        const layer = layers.get(key);
        if (layer) {
          layer.gainNode.gain.cancelScheduledValues(now);
          layer.gainNode.gain.setTargetAtTime(gainForVolume(key, vol), now, 0.05);
        }
      } else {
        stopLayer(key);
      }
    }
    onStateChange?.();
  }

  return {
    get volumes() {
      return { ...volumes };
    },
    get muted() {
      return muted;
    },
    get playing() {
      return isActive();
    },
    get standby() {
      return !engaged && !muted && hasAnyVolume();
    },
    get hasSavedMix() {
      return hasAnyVolume();
    },
    sync(savedVolumes) {
      const next = { ...defaultAmbientVolumes(), ...(savedVolumes || {}) };
      for (const { key } of ambientChannels) {
        volumes[key] = clampVolume(next[key]);
      }
      if (engaged) applyGraph();
      else onStateChange?.();
    },
    setVolume(key, value) {
      if (!Object.hasOwn(volumes, key)) return;
      volumes[key] = clampVolume(value);
      engaged = true;
      if (volumes[key] > 0 && muted) muted = false;
      applyGraph();
    },
    toggleMute() {
      if (!engaged && hasAnyVolume()) {
        engaged = true;
        muted = false;
      } else {
        engaged = true;
        muted = !muted;
      }
      applyGraph();
    },
    destroy() {
      stopAllNodes();
      buffers.clear();
      engaged = false;
      if (masterGain) {
        try { masterGain.disconnect(); } catch {}
        masterGain = null;
      }
      if (ctx) {
        const closing = ctx;
        ctx = null;
        closing.close().catch(() => {});
      }
      onStateChange?.();
    },
  };
}
