import {
  bg,
  choose,
  custom,
  defineStory,
  end,
  goto,
  hide,
  ifThen,
  music,
  narrate,
  run,
  say,
  set,
  sfx,
  show,
  stopMusic,
  wait,
} from '@crumb/core';

import { components, handlers } from './extensions';

export default defineStory({
  id: 'the-lighthouse',
  title: 'The Lighthouse',
  start: 'start',
  version: '0.1.0',
  vars: {
    trust: 1,
    hasKey: false,
    inventory: [],
    note: '',
  },
  characters: {
    mara: { name: 'Mara', color: '#d8a657' },
  },
  player: {
    presentation: 'vn',
    rewind: 'choices',
    textSpeed: 'normal',
    autoAdvance: false,
    showUnavailableChoices: false,
  },
  build: {
    targets: ['web', 'windows', 'android'],
    appId: 'com.example.lighthouse',
  },
  handlers,
  components,
  scenes: {
    start: [
      narrate('The light has been out for three days.'),
      say('mara', 'You came. Trust: {{ trust }}.'),
      choose([
        { text: 'Climb the stairs', to: 'stairs' },
        {
          text: 'Ask about the light',
          to: 'ask',
          when: (ctx) => Number(ctx.vars.trust) >= 1,
          do: [set('trust', 1, '+='), run('recordVisit')],
        },
      ]),
    ],
    stairs: [
      bg('lighthouse-stairs'),
      music('wind', true, 500),
      sfx('creak'),
      show('mara', 'neutral', 'left'),
      wait(250),
      say('mara', 'Careful, the third step is rotten.'),
      ifThen(
        (ctx) => Number(ctx.vars.trust) >= 2 || ctx.vars.hasKey === true,
        [narrate('The stairs hold your weight.')],
        [narrate('The stairs groan underfoot.')],
      ),
      choose([
        { text: 'Open the inventory', to: 'top' },
        { text: 'Keep climbing', to: 'top' },
      ]),
    ],
    ask: [
      set('hasKey', true),
      set('inventory', ['key']),
      set('note', null),
      say('mara', '"No one has come in years."'),
      goto('start'),
    ],
    top: [
      hide('mara', 300),
      stopMusic(500),
      custom('inventory', { mode: 'inspect' }),
      say('mara', 'The lamp is cold.'),
      ifThen(
        (ctx) =>
          (((Number(ctx.vars.trust) + 1) * 2) % 3 >= 1 &&
            (Number(ctx.vars.trust) - 1) / 1 < 2 &&
            Array.isArray(ctx.vars.inventory) &&
            ctx.vars.inventory.length <= 5 &&
            ctx.vars.hasKey !== true) ||
          (Array.isArray(ctx.vars.inventory) &&
            ctx.vars.inventory.includes('key') &&
            ctx.vars.seen?.('ask') === true),
        [narrate('You carry the key.')],
        [narrate('Your pockets are empty.')],
      ),
      choose([
        {
          text: 'Stay with the lamp',
          to: 'ending',
          when: (ctx) =>
            !ctx.chance(0.5) &&
            (ctx.visited.stairs ?? 0) >= 1 &&
            ctx.seen?.('ask') === true,
        },
        {
          text: 'Leave the lighthouse',
          to: 'ending',
          when: (ctx) =>
            ctx.vars.note === null ||
            (Array.isArray(ctx.vars.inventory) && ctx.vars.inventory.includes('key')),
        },
      ]),
    ],
    ending: [end('ending-lamp')],
  },
});
