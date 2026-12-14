import { choose, defineStory, end, narrate, say } from '@crumb/core';

import { createPlayer } from '../../src/index';
import '../../src/styles.css';

const story = defineStory({
  id: 'e2e-player',
  title: 'E2E Player',
  start: 'start',
  scenes: {
    start: [
      narrate('The lighthouse keeper waits at the top of the stairs.'),
      say('Ada', 'Which way should we go?'),
      choose([
        { text: 'Climb the stairs', to: 'stairs' },
        { text: 'Open the cellar door', to: 'cellar' },
      ]),
    ],
    stairs: [narrate('You climb the stairs.'), end('stairs-end')],
    cellar: [narrate('You descend into the cellar.'), end('cellar-end')],
  },
});

const mount = document.getElementById('app');
if (!mount) {
  throw new Error('Missing #app mount point');
}

const player = createPlayer({
  story,
  mount,
  config: { textSpeed: 'instant' },
  seed: 1,
});

declare global {
  interface Window {
    crumbPlayer?: typeof player;
  }
}
window.crumbPlayer = player;
