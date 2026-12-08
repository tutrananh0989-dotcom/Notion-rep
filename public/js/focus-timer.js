import { methods, minuteMs, studyDate } from './study.js';

const storageKey = 'study-desk.focus-timer';
const initial = {
  method: 'pomodoro', customFocus: 25, customBreak: 5, subjectId: '', taskId: '',
  phase: 'focus', cycles: 0, elapsed: 0, startedAt: null, id: null,
};

export function phaseLength(state) {
  const method = methods[state.method];
  if (state.method === 'flowtime') return Infinity;
  if (state.method === 'custom') return (state.phase === 'focus' ? state.customFocus : state.customBreak) * minuteMs;
  return method[state.phase] * minuteMs;
}

export function timerReading(state, now = Date.now()) {
  const length = phaseLength(state);
  const elapsed = state.elapsed + (state.startedAt === null ? 0 : Math.max(0, now - state.startedAt));
  const countingUp = !Number.isFinite(length);
  const seconds = countingUp ? Math.floor(elapsed / 1000) : Math.ceil(Math.max(0, length - elapsed) / 1000);
  return {
    elapsed, countingUp, running: state.startedAt !== null, engaged: state.id !== null,
    clock: [Math.floor(seconds / 60), seconds % 60].map(value => String(value).padStart(2, '0')).join(':'),
    progress: countingUp ? 0 : Math.min(100, elapsed / length * 100),
  };
}

function restoreTimer() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey));
    if (saved && Array.isArray(saved.pending) && Object.hasOwn(methods, saved.state?.method)) return saved;
  } catch {
    // A blocked or unavailable browser store still permits an in-page timer.
  }
  return { state: { ...initial }, pending: [] };
}

export function createStudyTimer({ paint, onLog, onComplete, notify }) {
  const { state, pending } = restoreTimer();
  let audio;
  let active = false;
  let flushing = false;
  let retryAt = 0;

  function persist() {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify({ state, pending }));
    } catch {
      // Keep the live state when session storage is unavailable.
    }
  }

  function resetPhase() {
    Object.assign(state, { elapsed: 0, startedAt: null, id: null });
  }

  function advance(completed) {
    if (state.phase === 'focus' && state.method !== 'flowtime') {
      if (completed && state.method === 'pomodoro') state.cycles = (state.cycles + 1) % 4;
      state.phase = completed && state.method === 'pomodoro' && state.cycles === 0 ? 'longBreak' : 'break';
    } else {
      state.phase = 'focus';
    }
    resetPhase();
  }

  function entry(at, minutes) {
    return {
      id: state.id, date: studyDate(at), durationMinutes: minutes, subjectId: state.subjectId,
      taskId: state.taskId || null, method: state.method, timestamp: new Date(at).toISOString(),
      summary: '', focusRating: null,
    };
  }

  async function flush(now) {
    if (!active || flushing || !pending.length || now < retryAt) return;
    flushing = true;
    try {
      while (pending.length) {
        const record = pending[0];
        await onLog(record, state.workspaceId);
        if (pending[0] === record) pending.shift();
        persist();
      }
      retryAt = 0;
    } catch {
      if (!retryAt) notify('Study session is waiting to sync. The app will retry.', true);
      retryAt = Date.now() + 10000;
    } finally {
      flushing = false;
    }
  }

  function wakeAudio() {
    if (!globalThis.AudioContext) return;
    try {
      audio ??= new AudioContext();
      if (audio.state === 'suspended') audio.resume().catch(() => {});
    } catch {
      // The timer still completes if the device has no available audio output.
    }
  }

  function chime() {
    if (audio?.state !== 'running') return;
    const now = audio.currentTime;
    [523.25, 659.25].forEach((pitch, index) => {
      const start = now + index * .13;
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      oscillator.frequency.value = pitch;
      gain.gain.setValueAtTime(.001, start);
      gain.gain.linearRampToValueAtTime(.075, start + .025);
      gain.gain.exponentialRampToValueAtTime(.001, start + .25);
      oscillator.connect(gain).connect(audio.destination);
      oscillator.start(start);
      oscillator.stop(start + .26);
    });
  }

  function tick(now = Date.now()) {
    if (!active) return;
    const length = phaseLength(state);
    if (state.startedAt !== null && timerReading(state, now).elapsed >= length) {
      const end = state.startedAt + (length - state.elapsed);
      let completedRecord = null;
      if (state.phase === 'focus') {
        completedRecord = entry(end, length / minuteMs);
        pending.push(completedRecord);
      }
      advance(true);
      persist();
      chime();
      if (completedRecord) onComplete?.({ ...completedRecord });
    }
    paint(state, timerReading(state, now));
    void flush(now);
  }

  function configure(fields) {
    tick();
    if (state.id) return;
    if (fields.method && state.method !== fields.method) Object.assign(state, { phase: 'focus', cycles: 0 });
    Object.assign(state, fields);
    persist();
    tick();
  }

  function control(command) {
    const now = Date.now();
    const previousId = state.id;
    tick(now);
    if (previousId && previousId !== state.id) return;
    switch (command) {
      case 'start':
        if (state.phase === 'focus' && !state.subjectId) return notify('Choose a subject to start studying.', true);
        if (state.startedAt !== null) return;
        wakeAudio();
        state.id ??= crypto.randomUUID();
        state.startedAt = now;
        break;
      case 'pause':
        state.elapsed = timerReading(state, now).elapsed;
        state.startedAt = null;
        break;
      case 'reset':
        resetPhase();
        break;
      case 'skip':
        advance(false);
        break;
      case 'finish': {
        if (state.method !== 'flowtime' || !state.id) return;
        const minutes = Math.floor(timerReading(state, now).elapsed / minuteMs);
        let completedRecord = null;
        if (minutes >= 1) {
          completedRecord = entry(now, minutes);
          pending.push(completedRecord);
          chime();
        } else {
          notify('Study for at least one minute to log a stopwatch session.');
        }
        resetPhase();
        if (completedRecord) {
          persist();
          tick(now);
          onComplete?.({ ...completedRecord });
          return;
        }
        break;
      }
    }
    persist();
    tick(now);
  }

  return {
    state, configure, control, tick,
    annotatePending(id, fields) {
      const target = pending.find(record => record.id === id);
      if (!target) return false;
      Object.assign(target, fields);
      persist();
      return true;
    },
    useWorkspace(id) {
      if (state.workspaceId === id) return;
      if (state.workspaceId) {
        Object.assign(state, initial);
        pending.length = 0;
        retryAt = 0;
      }
      state.workspaceId = id;
      persist();
    },
    activate() {
      if (!active) {
        active = true;
        setInterval(() => tick(), 250);
        document.addEventListener('visibilitychange', () => tick());
        window.addEventListener('pageshow', () => tick());
        window.addEventListener('online', () => { retryAt = 0; tick(); });
      }
      tick();
    },
  };
}
