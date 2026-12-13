import type {
  BgCommand,
  BuildConfig,
  ChoiceCommand,
  ChoiceOption,
  Command,
  CustomCommand,
  EndCommand,
  GotoCommand,
  HideCommand,
  IfCommand,
  MusicCommand,
  NarrateCommand,
  PlayerConfig,
  SayCommand,
  SetCommand,
  SfxCommand,
  ShowCommand,
  SpritePosition,
  StopMusicCommand,
  StoryConfig,
  StoryDefinition,
  WaitCommand,
} from './types';

export const DEFAULT_PLAYER_CONFIG: Readonly<PlayerConfig> = Object.freeze({
  presentation: 'vn',
  rewind: 'choices',
  textSpeed: 'normal',
  autoAdvance: false,
  showUnavailableChoices: false,
});

export const DEFAULT_BUILD_TARGETS = Object.freeze(['web'] as const);

export function defaultBuildConfig(storyId: string): BuildConfig {
  return {
    targets: [...DEFAULT_BUILD_TARGETS],
    appId: `com.crumb.${storyId}`,
  };
}

/** Normalize a story config, applying defaults without sharing mutable objects. */
export function defineStory(config: StoryConfig): StoryDefinition {
  const player: PlayerConfig = { ...DEFAULT_PLAYER_CONFIG, ...config.player };
  const build: BuildConfig = {
    targets: config.build?.targets ? [...config.build.targets] : [...DEFAULT_BUILD_TARGETS],
    appId: config.build?.appId ?? `com.crumb.${config.id}`,
  };

  return {
    id: config.id,
    title: config.title,
    start: config.start,
    version: config.version ?? '0.1.0',
    vars: structuredClone(config.vars ?? {}),
    characters: structuredClone(config.characters ?? {}),
    scenes: { ...config.scenes },
    player,
    build,
    ...(config.handlers ? { handlers: config.handlers } : {}),
    ...(config.components ? { components: config.components } : {}),
  };
}

export function narrate(text: string): NarrateCommand {
  return { type: 'narrate', text };
}

export function say(speaker: string, text: string): SayCommand {
  return { type: 'say', speaker, text };
}

export function choose(options: ChoiceOption[]): ChoiceCommand {
  return { type: 'choice', options };
}

export function set(
  name: string,
  value: SetCommand['value'],
  op: SetCommand['op'] = '=',
): SetCommand {
  return { type: 'set', name, op, value };
}

export function goto(scene: string): GotoCommand {
  return { type: 'goto', to: scene };
}

export function end(endingId: string): EndCommand {
  return { type: 'end', endingId };
}

export function bg(asset: string, fade?: number): BgCommand {
  return fade === undefined ? { type: 'bg', asset } : { type: 'bg', asset, fade };
}

export function music(asset: string, loop = true, fade?: number): MusicCommand {
  return fade === undefined ? { type: 'music', asset, loop } : { type: 'music', asset, loop, fade };
}

export function sfx(asset: string): SfxCommand {
  return { type: 'sfx', asset };
}

export function stopMusic(fade?: number): StopMusicCommand {
  return fade === undefined ? { type: 'stopMusic' } : { type: 'stopMusic', fade };
}

export function show(
  character: string,
  expression?: string,
  position: SpritePosition = 'center',
  fade?: number,
): ShowCommand {
  return {
    type: 'show',
    character,
    position,
    ...(expression === undefined ? {} : { expression }),
    ...(fade === undefined ? {} : { fade }),
  };
}

export function hide(character: string, fade?: number): HideCommand {
  return fade === undefined ? { type: 'hide', character } : { type: 'hide', character, fade };
}

export function wait(ms: number): WaitCommand {
  return { type: 'wait', ms };
}

export function run(handler: string): Command {
  return { type: 'run', handler };
}

export function custom(name: string, props?: CustomCommand['props']): CustomCommand {
  return props === undefined ? { type: 'custom', name } : { type: 'custom', name, props };
}

export function ifThen(
  condition: IfCommand['condition'],
  consequent: Command[],
  alternate?: Command[],
): IfCommand {
  return {
    type: 'if',
    condition,
    consequent,
    ...(alternate === undefined ? {} : { alternate }),
  };
}
