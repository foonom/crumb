import type {
  ChoiceOption,
  Command,
  ComponentContext,
  ComponentInstance,
  HandlerContext,
  JsonObject,
  JsonValue,
  PlayerConfig,
  SaveData,
  Session,
  SourceLocation,
  SpriteState,
  StageState,
  StoryContext,
  StoryDefinition,
  StoryIndex,
} from './types';

const location: SourceLocation = { file: 'story/main.crumb.md', line: 12, column: 1 };

const choice: ChoiceOption = {
  text: 'Climb the stairs',
  to: 'stairs',
  when: (ctx: StoryContext) => ctx.vars.trust === 1,
  do: [{ type: 'set', name: 'trust', op: '+=', value: 1 }],
  source: location,
};

const commands: Command[] = [
  { type: 'narrate', text: 'The light has been out for three days.', source: location },
  { type: 'say', speaker: 'mara', text: 'You came.' },
  { type: 'choice', options: [choice] },
  { type: 'set', name: 'trust', op: '=', value: 1 },
  { type: 'set', name: 'trust', op: '+=', value: { type: 'literal', value: 1 } },
  { type: 'set', name: 'hasKey', op: '=', value: (ctx: StoryContext) => void ctx.vars },
  { type: 'goto', to: 'stairs' },
  { type: 'end', endingId: 'lamp-lit' },
  { type: 'bg', asset: 'lighthouse-stairs', fade: 300 },
  { type: 'music', asset: 'wind', loop: true, fade: 500 },
  { type: 'sfx', asset: 'creak' },
  { type: 'stopMusic', fade: 500 },
  { type: 'show', character: 'mara', expression: 'neutral', position: 'left' },
  { type: 'hide', character: 'mara' },
  { type: 'wait', ms: 250 },
  { type: 'run', handler: 'recordVisit' },
  { type: 'custom', name: 'inventory', props: { mode: 'inspect' } },
  {
    type: 'if',
    condition: {
      type: 'binary',
      operator: '>=',
      left: { type: 'variable', name: 'trust' },
      right: { type: 'literal', value: 1 },
    },
    consequent: [{ type: 'narrate', text: 'Trusted.' }],
    alternate: [{ type: 'narrate', text: 'Not yet.' }],
  },
];

const player: PlayerConfig = {
  presentation: 'vn',
  rewind: 'choices',
  textSpeed: 'normal',
  autoAdvance: false,
  showUnavailableChoices: false,
};

const vars: JsonObject = { trust: 1, hasKey: false, inventory: [], note: null };

const stage: StageState = {
  background: 'lighthouse-stairs',
  music: { asset: 'wind', loop: true },
  sprites: { mara: { expression: 'neutral', position: 'center' } },
};

const sprite: SpriteState = { position: 'right' };

const story: StoryDefinition = {
  id: 'the-lighthouse',
  title: 'The Lighthouse',
  start: 'start',
  version: '0.1.0',
  vars,
  characters: { mara: { name: 'Mara' } },
  scenes: { start: commands },
  player,
  build: { targets: ['web'], appId: 'com.example.lighthouse' },
};

const handler: (ctx: HandlerContext) => void = (ctx) => {
  ctx.set('trust', (inner) => {
    inner.vars.trust = 1;
  });
  ctx.goto('stairs');
  ctx.end('lamp-lit');
  ctx.showComponent('inventory');
};

const component: ComponentInstance = {
  element: document.createElement('div'),
  destroy: () => undefined,
};

const componentDef = {
  render(_props: JsonValue, ctx: ComponentContext): ComponentInstance {
    ctx.done();
    return component;
  },
};

const save: SaveData = {
  formatVersion: 1,
  storyId: story.id,
  storyVersion: story.version,
  savedAt: '2026-12-13T00:00:00.000Z',
  state: {
    scene: 'start',
    pc: 2,
    vars: { trust: 1 },
    visited: { start: 1 },
    rng: { seed: 1, counter: 0 },
  },
  stage,
  timeline: [],
  backlog: [],
};

const index: StoryIndex = {
  formatVersion: 1,
  story: { id: story.id, title: story.title, start: story.start, version: story.version },
  scenes: { start: { source: location, commands: [{ type: 'narrate', text: 'Hello' }] } },
  assets: ['lighthouse-stairs'],
  characters: ['mara'],
};

const session: Session = {
  start() {},
  current: null,
  state: save.state,
  stage,
  timeline: [],
  backlog: [],
  context: {
    vars: save.state.vars,
    visited: save.state.visited,
    random: () => 0.5,
    chance: () => true,
    seen: () => false,
  },
  advance() {},
  choose() {},
  rewindTo() {},
  serialize: () => save,
  subscribe: () => () => undefined,
};

// @ts-expect-error presentation must be a known theme
const badPresentation: PlayerConfig = { ...player, presentation: 'canvas' };

// @ts-expect-error sprite positions are left, center, or right
const badSprite: SpriteState = { position: 'middle' };

// @ts-expect-error command discriminants are closed
const badCommand: Command = { type: 'dance' };

// @ts-expect-error story vars must be JSON-compatible
const badVars: JsonObject = { handler: () => undefined };

export {
  badCommand,
  badPresentation,
  badSprite,
  badVars,
  choice,
  commands,
  componentDef,
  handler,
  index,
  location,
  save,
  session,
  sprite,
  stage,
  story,
};
