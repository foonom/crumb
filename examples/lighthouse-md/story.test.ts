// @vitest-environment happy-dom

import { readFileSync } from 'node:fs';
import path from 'node:path';

import { compileMarkdown } from '@crumb/compiler';
import { runTranscript } from '@crumb/testing';
import { describe, expect, it } from 'vitest';

import { components, handlers } from './story/extensions';

const FILE = 'examples/lighthouse-md/story/main.crumb.md';
const source = readFileSync(path.join(process.cwd(), FILE), 'utf8');
const compilation = compileMarkdown(source, { file: FILE });

if (compilation.diagnostics.some((diagnostic) => diagnostic.severity === 'error')) {
  throw new Error(JSON.stringify(compilation.diagnostics, null, 2));
}

const story = {
  ...compilation.story,
  handlers,
  components,
};

const STAY_ENDING = `
  > expect "Mara stays."
  > expect "You keep the light through the rest of the storm"
  > expect "Near dawn, the wind drops"
  > expect "He would have liked this."
  > expect "She laughs, and the sound surprises you both."
  > expect "You talk about small things"
  > expect "The words are ordinary, and they hold the night together."
  > expect "When the first fishing boat rounds the point"
  > expect "You and Mara stand at the glass and watch it come home."
  > expect "dawn-together"
`;

const ALONE_ENDING = `
  > expect "Mara takes her lantern and goes down the stairs without looking back."
  > expect "You keep the light alone until the storm thins"
  > expect "At dawn, the gulls return to the cliffs"
  > expect "You learn the rhythm of the wick"
  > expect "The tower teaches you its own time"
  > expect "You write down the weather in the keeper"
  > expect "Some nights you see a lantern moving on the shore road"
  > expect "It never comes close enough"
  > expect "The light burns on."
  > expect "dawn-alone"
`;

async function run(text: string): Promise<void> {
  const result = await runTranscript(story, text);
  if (!result.ok) {
    throw new Error(result.failure?.message ?? 'Transcript failed.');
  }
  expect(result.steps.every((step) => step.status === 'passed')).toBe(true);
}

describe('lighthouse Markdown transcripts', () => {
  it('compiles without diagnostics', () => {
    expect(compilation.diagnostics).toEqual([]);
  });

  it('plays the stairs branch and earns the trust to ask Mara to stay', async () => {
    await run(`
      > start
      > expect "The lighthouse has been dark for three nights."
      > choose "Follow Mara up the stairs"
      > expect "The tower stairs spiral up through cold stone."
      > choose "Tell her why you came"
      > expect "You came because I asked. That is reason enough."
      > choose "Take her hand"
      > expect "Thank you."
      > expect "Her hand is cold and steady"
      > choose "Put your shoulder to the door"
      > expect "The great lamp stands at the center"
      > choose "Tell Mara what you fear"
      > expect "You tell her that you fear the light will not be enough."
      > choose "Ask Mara to stay"
      ${STAY_ENDING}
    `);
  });

  it('plays the boathouse branch and uses what was found', async () => {
    await run(`
      > start
      > choose "Search the boathouse first"
      > expect "The boathouse smells of tar, rope, and old rain."
      > choose "Take the brass key"
      > expect "The key is small and warm, stamped with a spiral."
      > choose "Show Mara what you found"
      > expect "You found his key."
      > choose "Use the brass key"
      > expect "The great lamp stands at the center"
      > choose "Tell Mara what you fear"
      > expect "You tell her that you fear the light will not be enough."
      > choose "Ask Mara to stay"
      ${STAY_ENDING}
    `);
  });

  it('saves at a choice, loads, and rewinds to try another branch', async () => {
    await run(`
      > start
      > expect "The lighthouse has been dark for three nights."
      > save checkpoint
      > choose "Follow Mara up the stairs"
      > expect "The tower stairs spiral up through cold stone."
      > load checkpoint
      > expect "Follow Mara up the stairs"
      > choose "Search the boathouse first"
      > expect "The boathouse smells of tar, rope, and old rain."
      > rewind 0
      > expect "Follow Mara up the stairs"
      > choose "Follow Mara up the stairs"
      > expect "The tower stairs spiral up through cold stone."
    `);
  });

  it('lets the reader leave alone when trust is low', async () => {
    await run(`
      > start
      > choose "Search the boathouse first"
      > choose "Leave the key on its hook"
      > choose "Say you found nothing"
      > choose "Put your shoulder to the door"
      > expect "The great lamp stands at the center"
      > choose "Keep it to yourself"
      > expect "You keep the fear behind your teeth"
      > choose "Let her go"
      ${ALONE_ENDING}
    `);
  });
});

describe('lantern component', () => {
  it('lights only in the right order and calls done', () => {
    let doneCalls = 0;
    const ctx = {
      vars: { lanternLit: false },
      visited: {},
      random: () => 0.5,
      chance: () => true,
      seen: () => false,
      done: () => {
        doneCalls += 1;
      },
    };
    const instance = components.lantern.render({ label: 'Test lamp' }, ctx);
    document.body.append(instance.element);

    const button = (label: string): HTMLButtonElement => {
      const found = [...instance.element.querySelectorAll('button')].find(
        (candidate) => candidate.textContent === label,
      );
      if (!found) {
        throw new Error(`Missing button ${label}`);
      }
      return found;
    };
    const status = instance.element.querySelector<HTMLElement>('[data-lantern-status="true"]');

    expect(instance.element.textContent).toContain('Test lamp');
    button('Trim the wick').click();
    expect(ctx.vars.lanternLit).toBe(false);
    expect(status?.textContent).toContain('gutter');

    button('Fill the reservoir').click();
    button('Trim the wick').click();
    button('Strike the match').click();
    expect(ctx.vars.lanternLit).toBe(true);
    expect(status?.textContent).toContain('The wick catches.');
    expect(button('Open the shutters').hidden).toBe(false);
    button('Open the shutters').click();
    expect(doneCalls).toBe(1);

    instance.destroy();
    expect(instance.element.isConnected).toBe(false);
  });
});
