import { onBackButtonPress } from '@tauri-apps/api/app';
import { isTauri, type PluginListener } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import toneUrl from './assets/spike.wav';

const tauri = isTauri();
const isAndroid = tauri && /Android/i.test(navigator.userAgent);

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error(`Missing element #${id}`);
  }
  return element as T;
}

type BadgeState = 'idle' | 'ok' | 'warn';

function setBadge(element: HTMLElement, text: string, state: BadgeState): void {
  element.textContent = text;
  element.dataset.state = state;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const tone = byId<HTMLAudioElement>('tone');
tone.src = toneUrl;

const audioBadge = byId<HTMLElement>('audio-badge');
const audioButton = byId<HTMLButtonElement>('audio-button');
const audioStop = byId<HTMLButtonElement>('audio-stop');
const audioReadout = byId<HTMLElement>('audio-readout');

const fullscreenBadge = byId<HTMLElement>('fullscreen-badge');
const fullscreenButton = byId<HTMLButtonElement>('fullscreen-button');

const lifecycleBadge = byId<HTMLElement>('lifecycle-badge');
const autosaveReadout = byId<HTMLElement>('autosave-readout');
const backReadout = byId<HTMLElement>('back-readout');

const diagRuntime = byId<HTMLElement>('diag-runtime');
const diagViewport = byId<HTMLElement>('diag-viewport');
const diagSafeArea = byId<HTMLElement>('diag-safe-area');
const diagVisibility = byId<HTMLElement>('diag-visibility');
const diagAudio = byId<HTMLElement>('diag-audio');
const diagHistory = byId<HTMLElement>('diag-history');

const safeProbe = byId<HTMLElement>('safe-probe');
const buildStamp = byId<HTMLElement>('build-stamp');

const menu = byId<HTMLDialogElement>('menu');
const menuButton = byId<HTMLButtonElement>('menu-button');
const menuClose = byId<HTMLButtonElement>('menu-close');

let audioWasPlaying = false;
let backListener: PluginListener | null = null;

const AUTOSAVE_KEY = 'crumb.spike.autosave.v1';

interface SpikeAutosave {
  at: string;
  reason: string;
  visible: boolean;
  menuOpen: boolean;
  audioPlaying: boolean;
}

function describeAudio(): string {
  if (tone.paused) {
    return tone.currentTime > 0 ? `paused at ${tone.currentTime.toFixed(1)}s` : 'paused';
  }
  return `playing at ${tone.currentTime.toFixed(1)}s, volume ${tone.volume.toFixed(2)}`;
}

function syncAudioDiagnostics(): void {
  diagAudio.textContent = describeAudio();
}

function audioFailure(error: unknown, extra = 'Tap again to unlock audio.'): void {
  setBadge(audioBadge, 'blocked', 'warn');
  audioReadout.textContent = `${errorMessage(error)} ${extra}`;
  audioButton.textContent = 'Play tone';
  syncAudioDiagnostics();
}

async function toggleAudio(): Promise<void> {
  if (!tone.paused) {
    tone.pause();
    return;
  }

  try {
    await tone.play();
  } catch (error) {
    audioFailure(error);
  }
}

function stopAudio(): void {
  tone.pause();
  tone.currentTime = 0;
  audioReadout.textContent = 'Stopped at the start of the tone.';
  syncAudioDiagnostics();
}

tone.addEventListener('play', () => {
  setBadge(audioBadge, 'playing', 'ok');
  audioButton.textContent = 'Pause tone';
  audioReadout.textContent = 'Tone playing. Background the app to test pause/resume.';
  syncAudioDiagnostics();
});

tone.addEventListener('pause', () => {
  setBadge(audioBadge, tone.currentTime > 0 ? 'paused' : 'idle', 'idle');
  audioButton.textContent = 'Play tone';
  syncAudioDiagnostics();
});

tone.addEventListener('error', () => {
  audioFailure(tone.error, 'Check that the bundled WAV asset loaded.');
});

tone.addEventListener('timeupdate', syncAudioDiagnostics);

audioButton.addEventListener('click', () => {
  void toggleAudio();
});

audioStop.addEventListener('click', stopAudio);

function setFullscreenUi(active: boolean): void {
  setBadge(fullscreenBadge, active ? 'fullscreen' : 'windowed', active ? 'ok' : 'idle');
  fullscreenButton.textContent = active ? 'Exit fullscreen' : 'Enter fullscreen';
}

async function refreshFullscreen(): Promise<void> {
  try {
    if (tauri) {
      setFullscreenUi(await getCurrentWindow().isFullscreen());
      return;
    }
    setFullscreenUi(Boolean(document.fullscreenElement));
  } catch {
    // isFullscreen needs a capability; the button still reports its own result.
  }
}

async function toggleFullscreen(): Promise<void> {
  try {
    if (tauri) {
      const appWindow = getCurrentWindow();
      const next = !(await appWindow.isFullscreen());
      await appWindow.setFullscreen(next);
      setFullscreenUi(next);
      return;
    }

    if (document.fullscreenElement) {
      await document.exitFullscreen();
      setFullscreenUi(false);
      return;
    }

    await document.documentElement.requestFullscreen();
    setFullscreenUi(true);
  } catch (error) {
    fullscreenBadge.textContent = 'blocked';
    fullscreenBadge.dataset.state = 'warn';
    fullscreenBadge.title = errorMessage(error);
  }
}

fullscreenButton.addEventListener('click', () => {
  void toggleFullscreen();
});

document.addEventListener('fullscreenchange', () => {
  if (!tauri) {
    setFullscreenUi(Boolean(document.fullscreenElement));
  }
});

function readAutosave(): SpikeAutosave | null {
  try {
    const raw = localStorage.getItem(AUTOSAVE_KEY);
    if (!raw) {
      return null;
    }
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) {
      return null;
    }
    const record = value as Record<string, unknown>;
    if (typeof record.at !== 'string') {
      return null;
    }
    return {
      at: record.at,
      reason: typeof record.reason === 'string' ? record.reason : 'unknown',
      visible: record.visible === true,
      menuOpen: record.menuOpen === true,
      audioPlaying: record.audioPlaying === true,
    };
  } catch {
    return null;
  }
}

function renderAutosave(data: SpikeAutosave): void {
  const when = new Date(data.at);
  const time = Number.isNaN(when.getTime()) ? data.at : when.toLocaleString();
  autosaveReadout.textContent = `${time} · ${data.reason} · ${data.visible ? 'foreground' : 'background'} · audio ${data.audioPlaying ? 'on' : 'off'}`;
}

function writeAutosave(reason: string): void {
  const data: SpikeAutosave = {
    at: new Date().toISOString(),
    reason,
    visible: document.visibilityState === 'visible',
    menuOpen: menu.open,
    audioPlaying: !tone.paused,
  };

  try {
    localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(data));
    renderAutosave(data);
  } catch {
    autosaveReadout.textContent = 'Autosave failed: localStorage is unavailable.';
  }
}

function handleVisibilityChange(): void {
  const visible = document.visibilityState === 'visible';
  setBadge(lifecycleBadge, visible ? 'foreground' : 'background', visible ? 'ok' : 'warn');
  diagVisibility.textContent = document.visibilityState;

  if (!visible) {
    audioWasPlaying = !tone.paused;
    if (audioWasPlaying) {
      tone.pause();
      audioReadout.textContent = 'Paused for background; autosave written.';
    }
    writeAutosave('visibilitychange');
  } else {
    if (audioWasPlaying) {
      void tone
        .play()
        .then(() => {
          audioReadout.textContent = 'Resumed after returning to the foreground.';
        })
        .catch((error: unknown) => {
          audioFailure(error, 'Return to the app and tap Play tone.');
        })
        .finally(() => {
          audioWasPlaying = false;
        });
    }
    refreshDiagnostics();
  }
}

document.addEventListener('visibilitychange', handleVisibilityChange);
window.addEventListener('pagehide', () => writeAutosave('pagehide'));

async function registerBackListener(): Promise<void> {
  if (!isAndroid || backListener) {
    return;
  }

  try {
    backListener = await onBackButtonPress(() => {
      backReadout.textContent = 'Back press received; closing the menu.';
      menu.close();
    });
    backReadout.textContent = 'Back handler armed while the menu is open.';
  } catch (error) {
    backReadout.textContent = `Back handler unavailable: ${errorMessage(error)}`;
  }
}

function openMenu(): void {
  if (menu.open) {
    return;
  }
  menu.showModal();
  if (isAndroid) {
    backReadout.textContent = 'Menu open; waiting for a back press.';
    void registerBackListener();
  } else {
    backReadout.textContent = 'Back handling is Android-only; use Escape or Close.';
  }
}

function closeMenu(): void {
  if (menu.open) {
    menu.close();
  }
}

menuButton.addEventListener('click', openMenu);
menuClose.addEventListener('click', closeMenu);

menu.addEventListener('close', () => {
  void backListener?.unregister();
  backListener = null;
  backReadout.textContent = 'Menu closed; default back behavior restored.';
  menuButton.focus();
  refreshDiagnostics();
});

menu.addEventListener('click', (event) => {
  if (event.target === menu) {
    closeMenu();
  }
});

function readSafeArea(): string {
  const style = getComputedStyle(safeProbe);
  return `top ${style.paddingTop} · right ${style.paddingRight} · bottom ${style.paddingBottom} · left ${style.paddingLeft}`;
}

function refreshDiagnostics(): void {
  diagRuntime.textContent = tauri ? 'Tauri 2 WebView' : 'browser';
  diagViewport.textContent = `${window.innerWidth} × ${window.innerHeight} @ ${window.devicePixelRatio.toFixed(1)}x`;
  diagSafeArea.textContent = readSafeArea();
  diagVisibility.textContent = document.visibilityState;
  diagHistory.textContent = `${history.length} ${history.length === 1 ? 'entry' : 'entries'}`;
  syncAudioDiagnostics();
}

window.addEventListener('resize', refreshDiagnostics);
window.addEventListener('orientationchange', refreshDiagnostics);
window.visualViewport?.addEventListener('resize', refreshDiagnostics);

buildStamp.textContent = tauri ? 'Tauri shell' : 'web preview';
diagRuntime.textContent = tauri ? 'Tauri 2 WebView' : 'browser';

const previous = readAutosave();
if (previous) {
  renderAutosave(previous);
}

refreshDiagnostics();
void refreshFullscreen();
