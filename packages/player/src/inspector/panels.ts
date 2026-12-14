import type {
  BacklogEntry,
  Command,
  JsonObject,
  JsonValue,
  Session,
  StoryDefinition,
  TimelineEntry,
} from '@crumb/core';

export interface StatePanelHandlers {
  onSetVar(name: string, value: JsonValue): void;
  onResetState(): void;
  onImportState(vars: JsonObject): void;
}

export interface SceneGraphEdge {
  from: string;
  to: string;
  label?: string;
}

export interface SceneGraph {
  scenes: string[];
  edges: SceneGraphEdge[];
  broken: SceneGraphEdge[];
  unreachable: string[];
}

export interface AssetReference {
  asset: string;
  kind: 'background' | 'music' | 'sound';
  scene: string;
  count: number;
}

export interface PanelHandlers {
  onSetVar(name: string, value: JsonValue): void;
  onResetState(): void;
  onImportState(vars: JsonObject): void;
  onJump(scene: string): void;
  onRewind(timelineId: number): void;
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) {
    node.className = className;
  }
  return node;
}

function panel(id: string): HTMLElement {
  const section = element('section', 'crumb-inspector-section');
  section.dataset.crumbInspectorPanel = id;
  return section;
}

function heading(text: string): HTMLHeadingElement {
  const title = element('h3', 'crumb-inspector-subheading');
  title.textContent = text;
  return title;
}

function empty(text: string): HTMLParagraphElement {
  const note = element('p', 'crumb-inspector-empty');
  note.textContent = text;
  return note;
}

function formatValue(value: JsonValue): string {
  return JSON.stringify(value);
}

function collectEdgesFrom(commands: readonly Command[], from: string): SceneGraphEdge[] {
  const edges: SceneGraphEdge[] = [];
  for (const command of commands) {
    if (command.type === 'choice') {
      for (const option of command.options) {
        edges.push({ from, to: option.to, label: option.text });
        if (option.do) {
          edges.push(...collectEdgesFrom(option.do, from));
        }
      }
      continue;
    }
    if (command.type === 'goto') {
      edges.push({ from, to: command.to });
      continue;
    }
    if (command.type === 'if') {
      edges.push(...collectEdgesFrom(command.consequent, from));
      if (command.alternate) {
        edges.push(...collectEdgesFrom(command.alternate, from));
      }
    }
  }
  return edges;
}

/** Build the authored scene/choice graph, including dead links. */
export function buildSceneGraph(story: StoryDefinition): SceneGraph {
  const scenes = Object.keys(story.scenes);
  const edges = scenes.flatMap((scene) => collectEdgesFrom(story.scenes[scene] ?? [], scene));
  const known = new Set(scenes);
  const broken = edges.filter((edge) => !known.has(edge.to));

  const reachable = new Set<string>();
  const queue = known.has(story.start) ? [story.start] : [];
  while (queue.length > 0) {
    const scene = queue.shift() as string;
    if (reachable.has(scene)) {
      continue;
    }
    reachable.add(scene);
    for (const edge of edges) {
      if (edge.from === scene && known.has(edge.to) && !reachable.has(edge.to)) {
        queue.push(edge.to);
      }
    }
  }

  return {
    scenes,
    edges,
    broken,
    unreachable: scenes.filter((scene) => !reachable.has(scene)),
  };
}

/** Collect every background, music, and sound asset referenced by the story. */
export function collectAssets(story: StoryDefinition): AssetReference[] {
  const references = new Map<string, AssetReference>();

  function visit(commands: readonly Command[], scene: string): void {
    for (const command of commands) {
      if (command.type === 'bg' || command.type === 'music' || command.type === 'sfx') {
        const kind =
          command.type === 'bg' ? 'background' : command.type === 'music' ? 'music' : 'sound';
        const key = `${kind}:${command.asset}`;
        const existing = references.get(key);
        if (existing) {
          existing.count += 1;
        } else {
          references.set(key, { asset: command.asset, kind, scene, count: 1 });
        }
        continue;
      }
      if (command.type === 'if') {
        visit(command.consequent, scene);
        if (command.alternate) {
          visit(command.alternate, scene);
        }
        continue;
      }
      if (command.type === 'choice') {
        for (const option of command.options) {
          if (option.do) {
            visit(option.do, scene);
          }
        }
      }
    }
  }

  for (const [scene, commands] of Object.entries(story.scenes)) {
    visit(commands, scene);
  }

  return [...references.values()];
}

export function renderStatePanel(
  session: Session,
  story: StoryDefinition,
  handlers: StatePanelHandlers,
): HTMLElement {
  const section = panel('state');
  const state = session.state;

  const summary = element('p', 'crumb-inspector-meta');
  summary.textContent = `scene ${state.scene} · pc ${state.pc} · rng ${state.rng.seed}/${state.rng.counter}`;
  section.append(heading('Variables'), summary);

  if (Object.keys(state.vars).length === 0) {
    section.append(empty('No variables.'));
  } else {
    const list = element('div', 'crumb-inspector-vars');
    for (const [name, value] of Object.entries(state.vars)) {
      const row = element('label', 'crumb-inspector-var');
      const label = element('span', 'crumb-inspector-var-name');
      label.textContent = name;
      const input = element('input', 'crumb-inspector-input');
      input.type = 'text';
      input.value = formatValue(value);
      input.dataset.crumbVar = name;
      input.setAttribute('aria-label', `Value for ${name}`);
      input.addEventListener('change', () => {
        try {
          const parsed = JSON.parse(input.value) as JsonValue;
          input.removeAttribute('aria-invalid');
          input.removeAttribute('title');
          handlers.onSetVar(name, parsed);
        } catch {
          input.setAttribute('aria-invalid', 'true');
          input.title = 'Enter a JSON value, for example "text", 3, true, or null.';
        }
      });
      row.append(label, input);
      list.append(row);
    }
    section.append(list);
  }

  const exportArea = element('textarea', 'crumb-inspector-textarea');
  exportArea.rows = 4;
  exportArea.dataset.crumbStateJson = 'true';
  exportArea.setAttribute('aria-label', 'Story variables JSON');

  const actions = element('div', 'crumb-inspector-actions');
  const exportButton = element('button', 'crumb-button crumb-inspector-action');
  exportButton.type = 'button';
  exportButton.textContent = 'Export state';
  exportButton.addEventListener('click', () => {
    exportArea.value = JSON.stringify(session.state.vars, null, 2);
  });
  const importButton = element('button', 'crumb-button crumb-inspector-action');
  importButton.type = 'button';
  importButton.textContent = 'Import state';
  importButton.addEventListener('click', () => {
    try {
      const parsed = JSON.parse(exportArea.value) as unknown;
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        throw new Error('State must be a JSON object.');
      }
      exportArea.removeAttribute('aria-invalid');
      exportArea.removeAttribute('title');
      handlers.onImportState(parsed as JsonObject);
    } catch {
      exportArea.setAttribute('aria-invalid', 'true');
      exportArea.title = 'State must be a JSON object.';
    }
  });
  const resetButton = element('button', 'crumb-button crumb-inspector-action');
  resetButton.type = 'button';
  resetButton.textContent = 'Reset variables';
  resetButton.addEventListener('click', () => handlers.onResetState());

  actions.append(exportButton, importButton, resetButton);
  section.append(actions, exportArea);

  if (Object.keys(story.vars).length > 0) {
    const defaults = element('p', 'crumb-inspector-meta');
    defaults.textContent = `Defaults: ${formatValue(story.vars)}`;
    section.append(defaults);
  }

  return section;
}

export function renderScenesPanel(
  story: StoryDefinition,
  session: Session,
  handlers: Pick<PanelHandlers, 'onJump'>,
): HTMLElement {
  const section = panel('scenes');
  const graph = buildSceneGraph(story);
  const summary = element('p', 'crumb-inspector-meta');
  summary.textContent = `${graph.scenes.length} scenes · ${graph.edges.length} edges · ${graph.broken.length} broken · ${graph.unreachable.length} unreachable`;
  section.append(heading('Scenes'), summary);

  const list = element('div', 'crumb-inspector-scenes');
  for (const id of graph.scenes) {
    const row = element('article', 'crumb-inspector-scene');
    row.dataset.crumbScene = id;
    row.dataset.current = String(session.state.scene === id);
    row.dataset.unreachable = String(graph.unreachable.includes(id));

    const jump = element('button', 'crumb-button crumb-inspector-scene-jump');
    jump.type = 'button';
    jump.dataset.crumbJump = id;
    jump.textContent = id;
    jump.addEventListener('click', () => handlers.onJump(id));
    row.append(jump);

    const visited = session.state.visited[id] ?? 0;
    const meta = element('span', 'crumb-inspector-meta');
    meta.textContent = `${visited} visit${visited === 1 ? '' : 's'}`;
    row.append(meta);

    if (graph.unreachable.includes(id)) {
      const badge = element('span', 'crumb-inspector-badge');
      badge.dataset.crumbUnreachable = 'true';
      badge.textContent = 'unreachable';
      row.append(badge);
    }

    const edges = graph.edges.filter((edge) => edge.from === id);
    if (edges.length > 0) {
      const targets = element('ul', 'crumb-inspector-edges');
      for (const edge of edges) {
        const item = element('li', 'crumb-inspector-edge');
        item.dataset.crumbEdge = edge.to;
        item.dataset.broken = String(!(edge.to in story.scenes));
        item.textContent = `${edge.label ? `${edge.label} → ` : '→ '}${edge.to}`;
        targets.append(item);
      }
      row.append(targets);
    }

    list.append(row);
  }
  section.append(list);

  if (graph.broken.length > 0) {
    const broken = element('div', 'crumb-inspector-broken');
    broken.append(heading('Broken links'));
    for (const edge of graph.broken) {
      const item = element('p', 'crumb-inspector-error');
      item.dataset.crumbBrokenLink = `${edge.from}->${edge.to}`;
      item.textContent = `${edge.from} → ${edge.to}`;
      broken.append(item);
    }
    section.append(broken);
  }

  return section;
}

export function renderTimelinePanel(
  timeline: readonly TimelineEntry[],
  handlers: Pick<PanelHandlers, 'onRewind'>,
  rewindEnabled: boolean,
): HTMLElement {
  const section = panel('timeline');
  section.append(heading('Timeline'));

  if (!rewindEnabled) {
    const note = element('p', 'crumb-inspector-meta');
    note.textContent = 'Rewind is disabled for this story; the log is read-only.';
    section.append(note);
  }

  if (timeline.length === 0) {
    section.append(empty('No choices yet.'));
    return section;
  }

  const list = element('ol', 'crumb-inspector-timeline');
  for (const entry of timeline) {
    const item = element('li', 'crumb-inspector-timeline-entry');
    item.dataset.crumbTimelineId = String(entry.id);
    const label = element('span', 'crumb-inspector-timeline-label');
    const selected = entry.selected === undefined ? 'unresolved' : `option ${entry.selected}`;
    label.textContent = `#${entry.id} · ${entry.scene}:${entry.pc} · ${selected}`;
    item.append(label);

    if (rewindEnabled) {
      const rewind = element('button', 'crumb-button crumb-inspector-rewind');
      rewind.type = 'button';
      rewind.dataset.crumbTimelineRewind = String(entry.id);
      rewind.textContent = 'Rewind';
      rewind.addEventListener('click', () => handlers.onRewind(entry.id));
      item.append(rewind);
    }
    list.append(item);
  }
  section.append(list);
  return section;
}

export function renderAssetsPanel(story: StoryDefinition): HTMLElement {
  const section = panel('assets');
  const assets = collectAssets(story);
  section.append(heading('Assets'));
  if (assets.length === 0) {
    section.append(empty('No background, music, or sound assets referenced.'));
    return section;
  }

  const summary = element('p', 'crumb-inspector-meta');
  summary.textContent = `${assets.length} unique assets`;
  const list = element('ul', 'crumb-inspector-assets');
  for (const ref of assets) {
    const item = element('li', 'crumb-inspector-asset');
    item.dataset.crumbAsset = ref.asset;
    item.dataset.kind = ref.kind;
    item.textContent = `${ref.asset} · ${ref.kind} · ${ref.scene}${ref.count > 1 ? ` · ${ref.count} uses` : ''}`;
    list.append(item);
  }
  section.append(summary, list);
  return section;
}

export function renderBacklogPanel(backlog: readonly BacklogEntry[]): HTMLElement {
  const section = panel('backlog');
  section.append(heading('Backlog'));
  if (backlog.length === 0) {
    section.append(empty('No history yet.'));
    return section;
  }
  const list = element('ol', 'crumb-inspector-backlog');
  for (const entry of backlog) {
    const item = element('li', 'crumb-inspector-backlog-entry');
    item.dataset.kind = entry.kind;
    item.textContent = `${entry.speaker ? `${entry.speaker}: ` : ''}${entry.text}`;
    list.append(item);
  }
  section.append(list);
  return section;
}

export function renderConsolePanel(errors: readonly string[], onClear: () => void): HTMLElement {
  const section = panel('console');
  section.append(heading('Console'));
  if (errors.length === 0) {
    section.append(empty('No runtime diagnostics.'));
    return section;
  }

  const clear = element('button', 'crumb-button crumb-inspector-action');
  clear.type = 'button';
  clear.textContent = 'Clear';
  clear.addEventListener('click', onClear);
  const list = element('ol', 'crumb-inspector-errors');
  for (const error of errors) {
    const item = element('li', 'crumb-inspector-error');
    item.dataset.crumbError = 'true';
    item.textContent = error;
    list.append(item);
  }
  section.append(clear, list);
  return section;
}
