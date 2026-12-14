/**
 * Public types for the Crumb runtime.
 *
 * Story state is pure JSON so it can be serialized, cloned, diffed, and sent
 * across the Tauri bridge. Presentation state (stage, current line) is kept
 * separate from authoring commands so saves never replay story effects.
 */

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

export type PresentationMode = 'vn' | 'reader';
export type RewindMode = 'choices' | 'off';
export type TextSpeed = 'slow' | 'normal' | 'fast' | 'instant';
export type BuildTarget = 'web' | 'windows' | 'android';

export interface PlayerConfig {
  presentation: PresentationMode;
  rewind: RewindMode;
  textSpeed: TextSpeed;
  autoAdvance: boolean;
  showUnavailableChoices: boolean;
}

export interface BuildConfig {
  targets: BuildTarget[];
  appId: string;
}

export interface CharacterDef {
  name: string;
  color?: string;
}

export interface SourceLocation {
  file: string;
  line: number;
  column?: number;
  length?: number;
}

/** Diagnostic codes are stable; never reuse a code for a different meaning. */
export type DiagnosticCode = `CRB${number}`;
export type DiagnosticSeverity = 'error' | 'warning' | 'info';

export interface Diagnostic {
  severity: DiagnosticSeverity;
  code: DiagnosticCode;
  message: string;
  file?: string;
  line?: number;
  column?: number;
  length?: number;
  suggestion?: string;
  docsUrl?: string;
}

export interface DiagnosticReport {
  version: 1;
  ok: boolean;
  errors: Diagnostic[];
  warnings: Diagnostic[];
}

// ---------------------------------------------------------------------------
// Story definition
// ---------------------------------------------------------------------------

export interface StoryState {
  scene: string;
  /** Index of the command that produced the current presentation, or the next command. */
  pc: number;
  vars: JsonObject;
  visited: Record<string, number>;
  rng: { seed: number; counter: number };
}

export type SpritePosition = 'left' | 'center' | 'right';

export interface SpriteState {
  expression?: string;
  position: SpritePosition;
}

export interface StageState {
  background: string | null;
  music: { asset: string; loop: boolean } | null;
  sprites: Record<string, SpriteState>;
}

/** Context passed to trusted JS conditions, effects, and handlers. */
export interface StoryContext {
  readonly vars: JsonObject;
  readonly visited: Record<string, number>;
  random(): number;
  chance(probability: number): boolean;
  seen(scene: string): boolean;
}

export type Effect = (ctx: StoryContext) => void;

export type ExpressionFunction = 'length' | 'contains' | 'visited' | 'seen' | 'chance';
export type UnaryOperator = '!' | '-';
export type BinaryOperator =
  '+' | '-' | '*' | '/' | '%' | '==' | '!=' | '<' | '<=' | '>' | '>=' | '&&' | '||';

export type ExpressionNode =
  | { type: 'literal'; value: JsonValue }
  | { type: 'variable'; name: string }
  | { type: 'unary'; operator: UnaryOperator; operand: ExpressionNode }
  | {
      type: 'binary';
      operator: BinaryOperator;
      left: ExpressionNode;
      right: ExpressionNode;
    }
  | { type: 'call'; name: ExpressionFunction; args: ExpressionNode[] };

export type Condition = boolean | ExpressionNode | ((ctx: StoryContext) => boolean);

export interface CommandBase {
  source?: SourceLocation;
}

export interface NarrateCommand extends CommandBase {
  type: 'narrate';
  text: string;
}

export interface SayCommand extends CommandBase {
  type: 'say';
  speaker: string;
  text: string;
  /** Reserved for a future voice track; never rendered in v0.1. */
  voice?: string;
}

export interface SetCommand extends CommandBase {
  type: 'set';
  name: string;
  op: '=' | '+=' | '-=';
  value: JsonValue | ExpressionNode | Effect;
}

export interface GotoCommand extends CommandBase {
  type: 'goto';
  to: string;
}

export interface EndCommand extends CommandBase {
  type: 'end';
  endingId: string;
}

export interface BgCommand extends CommandBase {
  type: 'bg';
  asset: string;
  fade?: number;
}

export interface MusicCommand extends CommandBase {
  type: 'music';
  asset: string;
  loop: boolean;
  fade?: number;
}

export interface SfxCommand extends CommandBase {
  type: 'sfx';
  asset: string;
}

export interface StopMusicCommand extends CommandBase {
  type: 'stopMusic';
  fade?: number;
}

export interface ShowCommand extends CommandBase {
  type: 'show';
  character: string;
  expression?: string;
  position: SpritePosition;
  fade?: number;
}

export interface HideCommand extends CommandBase {
  type: 'hide';
  character: string;
  fade?: number;
}

export interface WaitCommand extends CommandBase {
  type: 'wait';
  ms: number;
}

export interface RunCommand extends CommandBase {
  type: 'run';
  handler: string;
}

export interface CustomCommand extends CommandBase {
  type: 'custom';
  name: string;
  props?: JsonValue;
}

export interface IfCommand extends CommandBase {
  type: 'if';
  condition: Condition;
  consequent: Command[];
  alternate?: Command[];
}

export interface ChoiceOption {
  text: string;
  to: string;
  when?: Condition;
  /** Commands that run after selection and before jumping to `to`. */
  do?: Command[];
  source?: SourceLocation;
}

export interface ChoiceCommand extends CommandBase {
  type: 'choice';
  options: ChoiceOption[];
}

export type Command =
  | NarrateCommand
  | SayCommand
  | SetCommand
  | GotoCommand
  | EndCommand
  | BgCommand
  | MusicCommand
  | SfxCommand
  | StopMusicCommand
  | ShowCommand
  | HideCommand
  | WaitCommand
  | RunCommand
  | CustomCommand
  | IfCommand
  | ChoiceCommand;

export interface StoryConfig {
  id: string;
  title: string;
  start: string;
  version?: string;
  vars?: JsonObject;
  characters?: Record<string, CharacterDef>;
  player?: Partial<PlayerConfig>;
  build?: Partial<BuildConfig>;
  /** Markdown only: project-relative module exporting handlers and components. */
  extensions?: string;
  scenes?: Record<string, Command[]>;
  handlers?: Record<string, Handler>;
  components?: Record<string, ComponentDef>;
}

/** Normalized story with every default applied. */
export interface StoryDefinition {
  id: string;
  title: string;
  start: string;
  version: string;
  vars: JsonObject;
  characters: Record<string, CharacterDef>;
  scenes: Record<string, Command[]>;
  player: PlayerConfig;
  build: BuildConfig;
  handlers?: Record<string, Handler>;
  components?: Record<string, ComponentDef>;
}

export interface HandlerContext extends StoryContext {
  set(name: string, value: JsonValue | Effect, op?: '=' | '+=' | '-='): void;
  goto(scene: string): void;
  end(endingId: string): void;
  showComponent(name: string, props?: JsonValue): void;
}

export type Handler = (ctx: HandlerContext) => void;

export interface ComponentContext extends StoryContext {
  done(): void;
}

export interface ComponentInstance {
  element: HTMLElement;
  destroy(): void;
}

export interface ComponentDef {
  render(props: JsonValue, ctx: ComponentContext): ComponentInstance;
}

// ---------------------------------------------------------------------------
// Presentations
// ---------------------------------------------------------------------------

export interface PresentationBase {
  id: string;
  source?: SourceLocation;
  /** True when this line was read before the current session reached it. */
  seen?: boolean;
}

export interface NarratePresentation extends PresentationBase {
  kind: 'narrate';
  text: string;
}

export interface SayPresentation extends PresentationBase {
  kind: 'say';
  speaker: string;
  text: string;
}

export interface PresentedChoiceOption {
  text: string;
  to: string;
  disabled?: boolean;
}

export interface ChoicePresentation extends PresentationBase {
  kind: 'choice';
  options: PresentedChoiceOption[];
}

export interface ComponentPresentation extends PresentationBase {
  kind: 'component';
  name: string;
  props: JsonValue;
}

export interface EndPresentation extends PresentationBase {
  kind: 'end';
  endingId: string;
}

export type Presentation =
  | NarratePresentation
  | SayPresentation
  | ChoicePresentation
  | ComponentPresentation
  | EndPresentation;

// ---------------------------------------------------------------------------
// History and saves
// ---------------------------------------------------------------------------

export interface BacklogEntry {
  id: number;
  kind: 'narrate' | 'say' | 'choice' | 'end';
  scene: string;
  text: string;
  speaker?: string;
  timelineId?: number;
  selected?: number;
}

export interface TimelineEntry {
  id: number;
  kind: 'choice';
  scene: string;
  pc: number;
  state: StoryState;
  stage: StageState;
  selected?: number;
}

export interface SaveData {
  formatVersion: 1;
  storyId: string;
  storyVersion: string;
  savedAt: string;
  state: StoryState;
  stage: StageState;
  timeline: TimelineEntry[];
  backlog: BacklogEntry[];
}

export interface ProgressStore {
  isSeen(key: string): boolean;
  markSeen(key: string): void;
  reset(): void;
}

export interface SaveSlotInfo {
  id: string;
  storyId: string;
  storyVersion: string;
  savedAt: string;
  scene: string;
  label?: string;
}

export interface SaveStore {
  list(): Promise<SaveSlotInfo[]>;
  read(id: string): Promise<SaveData | null>;
  write(id: string, data: SaveData): Promise<void>;
  delete(id: string): Promise<void>;
}

export interface SessionSnapshot {
  current: Presentation | null;
  state: StoryState;
  stage: StageState;
  timeline: readonly TimelineEntry[];
  backlog: readonly BacklogEntry[];
  /** One-shot commands handled since the previous notification (for example SFX). */
  events: readonly SessionEvent[];
}

/** Transient runtime events that are not part of saved state. */
export interface SfxSessionEvent {
  type: 'sfx';
  asset: string;
  source?: SourceLocation;
}

export type SessionEvent = SfxSessionEvent;

export type SessionListener = (snapshot: SessionSnapshot) => void;

export interface SessionOptions {
  seed?: number;
  rewind?: RewindMode;
  timelineCap?: number;
  backlogCap?: number;
  progress?: ProgressStore;
  onRewind?: (snapshot: SessionSnapshot) => void;
}

export interface Session {
  start(): void;
  readonly current: Presentation | null;
  readonly state: StoryState;
  readonly stage: StageState;
  readonly timeline: readonly TimelineEntry[];
  readonly backlog: readonly BacklogEntry[];
  /** Session-backed context for custom components. */
  readonly context: StoryContext;
  advance(): void;
  choose(index: number): void;
  rewindTo(timelineId: number): void;
  serialize(): SaveData;
  subscribe(listener: SessionListener): () => void;
}

// ---------------------------------------------------------------------------
// Story index
// ---------------------------------------------------------------------------

export interface StoryIndexStory {
  id: string;
  title: string;
  start: string;
  version: string;
}

export interface StoryIndexChoice {
  text: string;
  to: string;
  condition?: string;
}

export interface StoryIndexCommand {
  type: Command['type'];
  source?: SourceLocation;
  [key: string]: unknown;
}

export interface StoryIndexScene {
  source: SourceLocation;
  commands: StoryIndexCommand[];
}

export interface StoryIndex {
  formatVersion: 1;
  story: StoryIndexStory;
  scenes: Record<string, StoryIndexScene>;
  assets: string[];
  characters: string[];
}
