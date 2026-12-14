import { createPlayer, type Player } from '@crumb/player';
import '@crumb/player/styles.css';

import './styles.css';
import { resolveAsset } from './assets';
import { createLocalStorageSaveStore } from './storage';
import story from './story/main.crumb.md';

const mount = document.getElementById('app');
if (!mount) {
  throw new Error('Missing #app mount point.');
}

const player = createPlayer({
  story,
  mount,
  saveStore: createLocalStorageSaveStore(window.localStorage),
  seed: 1,
  resolveAsset,
});

declare global {
  interface Window {
    crumbPlayer?: Player;
    // Only populated in dev; the inspector never ships in a production build.
    crumbInspector?: unknown;
  }
}

window.crumbPlayer = player;

if (import.meta.env.DEV) {
  void import('@crumb/player/inspector.css');
  const { createPlayerInspector } = await import('@crumb/player/inspector');
  window.crumbInspector = createPlayerInspector(player, {
    devApi: true,
    hotkey: true,
  });
}
