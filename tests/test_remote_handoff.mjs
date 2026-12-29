import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..', '..');

// Минимальные браузерные моки для DOM/Web API
const dispatchedEvents = [];
const windowListeners = new Map();

class MockCustomEvent {
  constructor(type, init = {}) {
    this.type = type;
    this.detail = init.detail;
  }
}

global.CustomEvent = MockCustomEvent;
global.localStorage = {
  _store: {
    sentinel_device_id: 'pc_test_device',
    sentinel_volume: '0.65',
    sentinel_muted: 'false',
    sentinel_repeat_mode: 'off'
  },
  getItem(k) { return Object.prototype.hasOwnProperty.call(this._store, k) ? this._store[k] : null; },
  setItem(k, v) { this._store[k] = String(v); },
  removeItem(k) { delete this._store[k]; },
  clear() { this._store = {}; }
};

Object.defineProperty(globalThis, 'navigator', {
  value: { userAgent: 'Chrome/130.0.0.0' },
  configurable: true
});

const audioListeners = new Map();
const mockAudioElement = {
  id: 'audioElement',
  src: '',
  currentTime: 0,
  duration: 210,
  volume: 0.65,
  muted: false,
  paused: true,
  readyState: 1,
  play() {
    this.paused = false;
    return Promise.resolve();
  },
  pause() {
    this.paused = true;
  },
  addEventListener(type, fn) {
    if (!audioListeners.has(type)) audioListeners.set(type, []);
    audioListeners.get(type).push(fn);
  },
  removeEventListener() {},
  emit(type) {
    (audioListeners.get(type) || []).forEach(fn => fn());
  },
  style: {}
};

const elements = new Map([
  ['audioElement', mockAudioElement],
  ['volumeFill', { style: {} }],
  ['expandedVolumeFill', { style: {} }],
  ['btnShuffle', { classList: { toggle() {}, add() {}, remove() {} } }],
  ['btnRepeat', { classList: { toggle() {} }, innerHTML: '' }],
  ['btnPlayerConnect', { classList: { toggle() {} }, title: '' }],
  ['playerDevicePill', { style: {} }],
  ['playerDevicePillName', { textContent: '' }]
]);

global.window = {
  location: {
    hostname: 'localhost',
    origin: 'http://localhost:8000',
    href: 'http://localhost:8000/',
    protocol: 'http:'
  },
  addEventListener(type, fn) {
    if (!windowListeners.has(type)) windowListeners.set(type, []);
    windowListeners.get(type).push(fn);
  },
  removeEventListener() {},
  dispatchEvent(ev) {
    dispatchedEvents.push(ev);
    const list = windowListeners.get(ev.type) || [];
    for (const fn of list) fn(ev);
    return true;
  }
};

const REMOTE_HANDOFF_UI_MAP = {
  'app.audioElement': 'audioElement',
  'player.volumeFill': 'volumeFill',
  'expandedPlayer.volumeFill': 'expandedVolumeFill',
  'player.shuffleBtn': 'btnShuffle',
  'expandedPlayer.shuffleBtn': 'btnShuffle',
  'player.repeatBtn': 'btnRepeat',
  'expandedPlayer.repeatBtn': 'btnRepeat',
  'player.connectBtn': 'btnPlayerConnect',
  'player.devicePill': 'playerDevicePill',
  'player.devicePillName': 'playerDevicePillName'
};

global.document = {
  visibilityState: 'visible',
  getElementById(id) { return elements.get(id) || null; },
  querySelector(selector) {
    if (typeof selector === 'string') {
      const m = selector.match(/^\[data-ui="([^"]+)"\]$/);
      if (m && REMOTE_HANDOFF_UI_MAP[m[1]]) {
        return elements.get(REMOTE_HANDOFF_UI_MAP[m[1]]) || null;
      }
      if (selector.startsWith('#')) {
        return elements.get(selector.slice(1)) || null;
      }
    }
    return null;
  },
  querySelectorAll(selector) {
    const el = this.querySelector(selector);
    return el ? [el] : [];
  },
  addEventListener() {},
  createElement() {
    return {
      style: {},
      classList: { add() {}, remove() {}, toggle() {} },
      appendChild() {},
      addEventListener() {}
    };
  },
  body: { appendChild() {} }
};

// Перехватываем fetch, чтобы отследить REST-фолбэк sendRemoteCommand
const sentCommands = [];
global.fetch = async (url, opts = {}) => {
  if (String(url).endsWith('/api/remote/command') && opts.body) {
    sentCommands.push(JSON.parse(opts.body));
  }
  return { ok: true, status: 200, json: async () => ({}) };
};

const { state, updateState } = await import('../../server/frontend/js/core/state.js');
const { audioFx } = await import('../../server/frontend/js/audioFx.js');
const {
  initPlayer,
  playTrack,
  setVolume,
  toggleMute,
  setRepeatMode,
  addToQueue,
  toggleLoudnessNormalization
} = await import('../../server/frontend/js/player.js');
const {
  setEqualizerEnabledFromUI,
  setEqualizerPresetFromUI,
  setLimiterModeFromUI
} = await import('../../server/frontend/js/ui/dialogs/equalizer.js');
const { selectPlaybackDevice, resolveDeviceQueue, syncRemoteStateToPlayerUI } = await import('../../server/frontend/js/services/remote.js');

global.localStorage.setItem('music_service_token', 'test_token');
initPlayer();

console.log('--- Тесты Sentinel Connect Handoff (Web & Desktop) ---');

// 1. Проверяем синхронизацию изменённых файлов между server/frontend и desktop/frontend
for (const rel of ['services/remote.js', 'player.js', 'lyrics.js', 'audioFx.js', 'ui/dialogs/equalizer.js']) {
  const s = fs.readFileSync(path.join(rootDir, 'server', 'frontend', 'js', rel), 'utf8').replace(/\r\n/g, '\n');
  const d = fs.readFileSync(path.join(rootDir, 'desktop', 'frontend', 'js', rel), 'utf8').replace(/\r\n/g, '\n');
  assert.strictEqual(s, d, `Файл ${rel} должен быть синхронизирован между server/frontend и desktop/frontend`);
}
console.log('✓ Все фронтенд-модули (включая DSP/EQ) синхронизированы между Web и Desktop');

// 2. Проверяем resolveDeviceQueue для формата Станции (полная очередь) и Web/Android (только предстоящие)
const trackA = { id: 10, title: 'Track A', artist: 'Artist A', duration: 180 };
const trackB = { id: 20, title: 'Track B', artist: 'Artist B', duration: 200, is_liked: true };
const trackC = { id: 30, title: 'Track C', artist: 'Artist C', duration: 220 };

const stationResolved = resolveDeviceQueue(trackB, [trackA, trackB, trackC], 1);
assert.strictEqual(stationResolved.queue.length, 3);
assert.strictEqual(stationResolved.queueIndex, 1);

const upcomingResolved = resolveDeviceQueue(trackB, [trackC], null);
assert.deepStrictEqual(upcomingResolved.queue.map(t => t.id), [20, 30]);
assert.strictEqual(upcomingResolved.queueIndex, 0);
console.log('✓ resolveDeviceQueue корректно нормализует очереди Станции и Web/Android');

// 3. Ключевой сценарий: в браузере трек на паузе (например, из localStorage), на колонке играет музыка ->
//    не должны отправлять TRANSFER_PLAYBACK и перезаписывать колонку!
const browserPausedTrack = { id: 1, title: 'Browser Paused', artist: 'PC', duration: 150 };
playTrack(browserPausedTrack, [browserPausedTrack], false, false, 42);
assert.strictEqual(mockAudioElement.paused, true);
assert.strictEqual(state.currentTrack.id, 1);

const speakerDevice = {
  id: 'yandex-station-sentinel',
  name: 'Яндекс.Станция',
  type: 'player',
  is_playing: true,
  is_flow: true,
  position_ms: 65000,
  duration_ms: 200000,
  volume: 0.4,
  is_muted: false,
  is_shuffle: true,
  repeat_mode: 'all',
  current_track: trackB,
  queue: [trackA, trackB, trackC],
  queue_index: 1
};
updateState('availableDevices', [speakerDevice]);
sentCommands.length = 0;
dispatchedEvents.length = 0;

selectPlaybackDevice(speakerDevice);
// Имитируем асинхронное событие pause, которое DOM генерирует после остановки <audio>
mockAudioElement.emit('pause');

assert.strictEqual(
  sentCommands.some(c => c.command === 'TRANSFER_PLAYBACK'),
  false,
  'При паузе в браузере и играющей колонке TRANSFER_PLAYBACK отправляться НЕ должен'
);
assert.strictEqual(state.selectedRemoteDevice.id, 'yandex-station-sentinel');
assert.strictEqual(state.currentTrack.id, 20);
assert.strictEqual(state.isPlaying, true, 'Асинхронное событие pause от <audio> не должно сбрасывать isPlaying');
assert.strictEqual(state.currentTime, 65);
assert.strictEqual(state.queueIndex, 1);
assert.deepStrictEqual(state.queue.map(t => t.id), [10, 20, 30]);
assert.strictEqual(state.isShuffle, true);
assert.strictEqual(state.repeatMode, 'all');
assert.strictEqual(state.isStreamActive, true);
assert.strictEqual(state.volume, 0.4);
assert.ok(dispatchedEvents.some(e => e.type === 'track:changed' && e.detail.id === 20), 'Должен отправляться track:changed');
assert.ok(dispatchedEvents.some(e => e.type === 'queue:updated'), 'Должен отправляться queue:updated');
assert.ok(dispatchedEvents.some(e => e.type === 'remote:state-synced' && e.detail.trackChanged), 'Должен отправляться remote:state-synced');
console.log('✓ Пауза в браузере + музыка на колонке: подхват трека колонки без TRANSFER_PLAYBACK');

// 4. Управление колонкой (mute, volume, repeat, addToQueue) не затирает localStorage ПК и не сбрасывает трек колонки
sentCommands.length = 0;
mockAudioElement.src = ''; // например, браузер открыт заново в режиме пульта
toggleMute();
setVolume(0.55);
setRepeatMode('one');
addToQueue(trackA);

assert.strictEqual(localStorage.getItem('sentinel_volume'), '0.65', 'Громкость ПК в localStorage не должна затираться');
assert.strictEqual(localStorage.getItem('sentinel_muted'), 'false', 'Mute ПК в localStorage не должен затираться');
assert.strictEqual(localStorage.getItem('sentinel_repeat_mode'), 'off', 'Repeat ПК в localStorage не должен затираться');
assert.ok(sentCommands.some(c => c.command === 'MUTE' && c.payload.muted === true));
assert.ok(sentCommands.some(c => c.command === 'SET_VOLUME' && Math.abs(c.payload.volume - 0.55) < 1e-6));
assert.ok(sentCommands.some(c => c.command === 'REPEAT' && c.payload.repeat_mode === 'one'));
assert.ok(sentCommands.some(c => c.command === 'SET_QUEUE'));
assert.strictEqual(state.currentTrack.id, 20, 'addToQueue в режиме пульта не должен заменять текущий трек колонки');
console.log('✓ Управление громкостью, mute, repeat и очередью на колонке работает корректно');

// 5. Возврат на локальный компьютер переносит трек/позицию/очередь на паузе и восстанавливает настройки ПК
updateState('availableDevices', [{
  ...speakerDevice,
  position_ms: 88000,
  volume: 0.55,
  is_muted: true
}]);
sentCommands.length = 0;
selectPlaybackDevice(null);

assert.ok(sentCommands.some(c => c.command === 'PAUSE' && c.target_device_id === 'yandex-station-sentinel'));
assert.strictEqual(state.selectedRemoteDevice, null);
assert.strictEqual(state.isPlaying, false);
assert.strictEqual(state.currentTrack.id, 20);
assert.strictEqual(state.currentTime, 88);
assert.strictEqual(state.queueIndex, 1);
assert.strictEqual(state.volume, 0.65, 'После возврата на ПК должна восстановиться громкость ПК');
assert.strictEqual(state.isMuted, false, 'После возврата на ПК должен восстановиться mute ПК');
assert.strictEqual(state.repeatMode, 'off', 'После возврата на ПК должен восстановиться repeatMode ПК');
console.log('✓ Возврат воспроизведения с колонки на ПК корректно переносит трек и настройки');

// 6. Если в браузере РЕАЛЬНО играет музыка, TRANSFER_PLAYBACK отправляется с auto_play: true
await playTrack(trackA, [trackA, trackC], false, true, 12);
mockAudioElement.currentTime = 19.5;
mockAudioElement.paused = false;
const idleSpeaker = {
  id: 'yandex-station-sentinel',
  name: 'Яндекс.Станция',
  type: 'player',
  is_playing: false,
  current_track: null,
  queue: []
};
updateState('availableDevices', [idleSpeaker]);
sentCommands.length = 0;

selectPlaybackDevice(idleSpeaker);
const transferCmd = sentCommands.find(c => c.command === 'TRANSFER_PLAYBACK');
assert.ok(transferCmd, 'При активном воспроизведении в браузере должен отправляться TRANSFER_PLAYBACK');
assert.strictEqual(transferCmd.payload.auto_play, true);
assert.strictEqual(transferCmd.payload.track.id, 10);
assert.strictEqual(transferCmd.payload.position_ms, 19500);
assert.strictEqual(mockAudioElement.paused, true);
assert.strictEqual(mockAudioElement.currentTime, 19.5, 'Позиция локального <audio> не должна обнуляться при переключении');
console.log('✓ Активное воспроизведение в браузере переносится на колонку с auto_play: true');

// 7. Если на обоих устройствах пауза и колонка пустая -> подготовка с auto_play: false
selectPlaybackDevice(null);
mockAudioElement.paused = true;
playTrack(trackC, [trackC], false, false, 7);
updateState('availableDevices', [idleSpeaker]);
sentCommands.length = 0;

selectPlaybackDevice(idleSpeaker);
const prepCmd = sentCommands.find(c => c.command === 'TRANSFER_PLAYBACK');
assert.ok(prepCmd, 'При паузе в браузере и пустой колонке трек подготавливается с auto_play: false');
assert.strictEqual(prepCmd.payload.auto_play, false);
assert.strictEqual(prepCmd.payload.track.id, 30);
console.log('✓ Пауза в браузере + пустая колонка: подготовка трека с auto_play: false');

// 8. Синхронизация DSP (эквалайзер, лимитер, loudness) на колонку без перезаписи localStorage ПК
selectPlaybackDevice(null);
audioFx.setEnabled(false);
audioFx.setPreset('Обычный (Flat)');
audioFx.setLimiterMode('soft');
localStorage.setItem('sentinel_loudness_norm', 'false');
updateState('isLoudnessNormalization', false);

const speakerWithDsp = {
  ...speakerDevice,
  equalizer: {
    isEnabled: true,
    currentPreset: 'Рок',
    bandLevels: [4.5, 2.0, -1.0, 2.5, 4.5],
    bassBoostPercent: 30,
    currentLimiterMode: 'night'
  },
  limiter: {
    mode: 'night',
    is_loudness: true
  }
};
updateState('availableDevices', [speakerWithDsp]);
sentCommands.length = 0;

selectPlaybackDevice(speakerWithDsp);
assert.strictEqual(audioFx.getState().isEnabled, true, 'UI должен подхватить EQ колонки');
assert.strictEqual(audioFx.getState().currentPreset, 'Рок');
assert.strictEqual(audioFx.getState().currentLimiterMode, 'night');
assert.strictEqual(state.isLoudnessNormalization, true, 'UI должен подхватить loudness колонки');

setEqualizerEnabledFromUI(false);
setEqualizerPresetFromUI('Поп');
setLimiterModeFromUI('hard');
toggleLoudnessNormalization();

assert.ok(sentCommands.some(c => c.command === 'SET_EQUALIZER' && c.payload.enabled === false));
assert.ok(sentCommands.some(c => c.command === 'SET_EQUALIZER' && c.payload.preset === 'Поп'));
assert.ok(sentCommands.some(c => c.command === 'SET_LIMITER' && c.payload.mode === 'hard'));
assert.ok(sentCommands.some(c => c.command === 'SET_LIMITER' && c.payload.loudness_enabled === false));
assert.strictEqual(localStorage.getItem('sentinel_eq_enabled'), 'false', 'EQ localStorage ПК не должен перезаписываться');
assert.strictEqual(localStorage.getItem('sentinel_eq_preset'), 'Обычный (Flat)', 'Пресет localStorage ПК не должен перезаписываться');
assert.strictEqual(localStorage.getItem('sentinel_limiter_mode'), 'soft', 'Лимитер localStorage ПК не должен перезаписываться');
assert.strictEqual(localStorage.getItem('sentinel_loudness_norm'), 'false', 'Loudness localStorage ПК не должен перезаписываться');

// Устаревшее эхо state_update сразу после клика не откатывает UI (1.2с защита), а после возврата на ПК восстанавливаются локальные настройки
syncRemoteStateToPlayerUI(speakerWithDsp);
assert.strictEqual(audioFx.getState().currentPreset, 'Поп');

selectPlaybackDevice(null);
assert.strictEqual(audioFx.getState().isEnabled, false);
assert.strictEqual(audioFx.getState().currentPreset, 'Обычный (Flat)');
assert.strictEqual(audioFx.getState().currentLimiterMode, 'soft');
assert.strictEqual(state.isLoudnessNormalization, false);
console.log('✓ DSP (EQ/Лимитер/Loudness) синхронизируется с колонкой без затирания настроек ПК');

console.log('\n--- ВСЕ ТЕСТЫ SENTINEL CONNECT HANDOFF ПРОЙДЕНЫ! ---');
process.exit(0);
