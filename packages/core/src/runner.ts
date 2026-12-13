import type {
  ChoiceCommand,
  ChoiceOption,
  Command,
  Condition,
  IfCommand,
  SourceLocation,
} from './types';

type SimpleCommand = Exclude<Command, IfCommand | ChoiceCommand>;

export interface CommandInstruction {
  kind: 'command';
  command: SimpleCommand;
}

export interface ChoiceInstruction {
  kind: 'choice';
  command: ChoiceCommand;
  /** Parallel to command.options; undefined when the option has no effect scene. */
  effectScenes: Array<string | undefined>;
}

export interface JumpInstruction {
  kind: 'jump';
  target: number;
}

export interface JumpIfFalseInstruction {
  kind: 'jumpIfFalse';
  condition: Condition;
  target: number;
  source?: SourceLocation;
}

export type Instruction =
  CommandInstruction | ChoiceInstruction | JumpInstruction | JumpIfFalseInstruction;

export interface RuntimeScene {
  id: string;
  /** Author-visible scene that owns this instruction list. */
  authorScene: string;
  synthetic: boolean;
  instructions: Instruction[];
}

export interface RuntimeStory {
  storyId: string;
  scenes: Map<string, RuntimeScene>;
  authorScenes: Set<string>;
}

const SYNTHETIC_PREFIX = '\u0000choice:';

function addSyntheticScene(
  runtime: RuntimeStory,
  authorScene: string,
  commands: Command[],
): string {
  const id = `${SYNTHETIC_PREFIX}${runtime.scenes.size}`;
  const scene: RuntimeScene = {
    id,
    authorScene,
    synthetic: true,
    instructions: [],
  };
  runtime.scenes.set(id, scene);
  compileInto(scene.instructions, commands, runtime, authorScene);
  return id;
}

function compileChoice(
  command: ChoiceCommand,
  output: Instruction[],
  runtime: RuntimeStory,
  authorScene: string,
): void {
  const effectScenes = command.options.map((option: ChoiceOption) => {
    if (!option.do || option.do.length === 0) {
      return undefined;
    }
    return addSyntheticScene(runtime, authorScene, [...option.do, { type: 'goto', to: option.to }]);
  });

  output.push({ kind: 'choice', command, effectScenes });
}

function compileIf(
  command: IfCommand,
  output: Instruction[],
  runtime: RuntimeStory,
  authorScene: string,
): void {
  const jumpIfFalse: JumpIfFalseInstruction = {
    kind: 'jumpIfFalse',
    condition: command.condition,
    target: 0,
    ...(command.source === undefined ? {} : { source: command.source }),
  };
  output.push(jumpIfFalse);
  compileInto(output, command.consequent, runtime, authorScene);

  if (command.alternate) {
    const jumpEnd: JumpInstruction = { kind: 'jump', target: 0 };
    output.push(jumpEnd);
    jumpIfFalse.target = output.length;
    compileInto(output, command.alternate, runtime, authorScene);
    jumpEnd.target = output.length;
  } else {
    jumpIfFalse.target = output.length;
  }
}

function compileInto(
  output: Instruction[],
  commands: readonly Command[],
  runtime: RuntimeStory,
  authorScene: string,
): void {
  for (const command of commands) {
    if (command.type === 'if') {
      compileIf(command, output, runtime, authorScene);
      continue;
    }
    if (command.type === 'choice') {
      compileChoice(command, output, runtime, authorScene);
      continue;
    }
    output.push({ kind: 'command', command });
  }
}

export function compileStory(story: {
  id: string;
  scenes: Record<string, Command[]>;
}): RuntimeStory {
  const runtime: RuntimeStory = {
    storyId: story.id,
    scenes: new Map(),
    authorScenes: new Set(Object.keys(story.scenes)),
  };

  for (const [sceneId, commands] of Object.entries(story.scenes)) {
    const scene: RuntimeScene = {
      id: sceneId,
      authorScene: sceneId,
      synthetic: false,
      instructions: [],
    };
    runtime.scenes.set(sceneId, scene);
    compileInto(scene.instructions, commands, runtime, sceneId);
  }

  return runtime;
}

export function isBlockingCommand(
  command: SimpleCommand,
): command is Extract<SimpleCommand, { type: 'narrate' | 'say' | 'custom' | 'end' }> {
  return (
    command.type === 'narrate' ||
    command.type === 'say' ||
    command.type === 'custom' ||
    command.type === 'end'
  );
}
