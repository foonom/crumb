import type {
  Command,
  Condition,
  Diagnostic,
  DiagnosticCode,
  DiagnosticSeverity,
  ExpressionNode,
  JsonValue,
  SourceLocation,
  StoryDefinition,
} from './types';

type ExprType = 'string' | 'number' | 'boolean' | 'null' | 'array' | 'object' | 'unknown';

function makeDiagnostic(
  severity: DiagnosticSeverity,
  code: DiagnosticCode,
  message: string,
  source?: SourceLocation,
  suggestion?: string,
): Diagnostic {
  return {
    severity,
    code,
    message,
    ...(source
      ? {
          file: source.file,
          line: source.line,
          ...(source.column === undefined ? {} : { column: source.column }),
          ...(source.length === undefined ? {} : { length: source.length }),
        }
      : {}),
    ...(suggestion === undefined ? {} : { suggestion }),
  };
}

function error(
  code: DiagnosticCode,
  message: string,
  source?: SourceLocation,
  suggestion?: string,
): Diagnostic {
  return makeDiagnostic('error', code, message, source, suggestion);
}

function warning(
  code: DiagnosticCode,
  message: string,
  source?: SourceLocation,
  suggestion?: string,
): Diagnostic {
  return makeDiagnostic('warning', code, message, source, suggestion);
}

function levenshtein(left: string, right: string): number {
  const rows = Array.from({ length: left.length + 1 }, (_, index) => index);
  for (let column = 1; column <= right.length; column += 1) {
    let previous = rows[0] as number;
    rows[0] = column;
    for (let row = 1; row <= left.length; row += 1) {
      const current = rows[row] as number;
      const substitution = previous + (left[row - 1] === right[column - 1] ? 0 : 1);
      rows[row] = Math.min((rows[row] as number) + 1, (rows[row - 1] as number) + 1, substitution);
      previous = current;
    }
  }
  return rows[left.length] as number;
}

export function suggestName(name: string, candidates: readonly string[]): string | undefined {
  let best: { candidate: string; distance: number } | undefined;
  for (const candidate of candidates) {
    if (candidate === name) {
      continue;
    }
    const distance = levenshtein(name, candidate);
    if (!best || distance < best.distance) {
      best = { candidate, distance };
    }
  }
  if (!best) {
    return undefined;
  }
  const threshold = Math.max(2, Math.floor(name.length / 3));
  return best.distance <= threshold ? best.candidate : undefined;
}

function exprTypeOfLiteral(value: JsonValue): ExprType {
  if (value === null) {
    return 'null';
  }
  if (Array.isArray(value)) {
    return 'array';
  }
  return typeof value as ExprType;
}

interface ExprCheckContext {
  vars: Record<string, JsonValue>;
  diagnostics: Diagnostic[];
}

function addTypeError(
  context: ExprCheckContext,
  message: string,
  source?: SourceLocation,
): ExprType {
  context.diagnostics.push(error('CRB004', message, source));
  return 'unknown';
}

function inferExpression(
  node: ExpressionNode,
  context: ExprCheckContext,
  source?: SourceLocation,
): ExprType {
  switch (node.type) {
    case 'literal':
      return exprTypeOfLiteral(node.value);
    case 'variable': {
      if (!Object.hasOwn(context.vars, node.name)) {
        const suggestion = suggestName(node.name, Object.keys(context.vars));
        context.diagnostics.push(
          error(
            'CRB003',
            `Undefined variable "${node.name}".`,
            source,
            suggestion ? `Did you mean "${suggestion}"?` : undefined,
          ),
        );
        return 'unknown';
      }
      return exprTypeOfLiteral(context.vars[node.name] as JsonValue);
    }
    case 'unary': {
      const operand = inferExpression(node.operand, context, source);
      if (node.operator === '!') {
        return operand === 'boolean' || operand === 'unknown'
          ? 'boolean'
          : addTypeError(context, `"!" expects a boolean, got ${operand}.`, source);
      }
      return operand === 'number' || operand === 'unknown'
        ? 'number'
        : addTypeError(context, `Unary "-" expects a number, got ${operand}.`, source);
    }
    case 'binary': {
      const left = inferExpression(node.left, context, source);
      const right = inferExpression(node.right, context, source);
      const known = left !== 'unknown' && right !== 'unknown';
      switch (node.operator) {
        case '&&':
        case '||':
          if (known && (left !== 'boolean' || right !== 'boolean')) {
            return addTypeError(
              context,
              `"${node.operator}" expects booleans, got ${left} and ${right}.`,
              source,
            );
          }
          return 'boolean';
        case '+':
          if (known && left === 'string' && right === 'string') {
            return 'string';
          }
          if (known && left === 'number' && right === 'number') {
            return 'number';
          }
          if (known) {
            return addTypeError(
              context,
              `"+" expects two numbers or two strings, got ${left} and ${right}.`,
              source,
            );
          }
          return 'unknown';
        case '-':
        case '*':
        case '/':
        case '%':
          if (known && (left !== 'number' || right !== 'number')) {
            return addTypeError(
              context,
              `"${node.operator}" expects numbers, got ${left} and ${right}.`,
              source,
            );
          }
          return 'number';
        case '==':
        case '!=':
          return 'boolean';
        case '<':
        case '<=':
        case '>':
        case '>=':
          if (
            known &&
            !(
              (left === 'number' && right === 'number') ||
              (left === 'string' && right === 'string')
            )
          ) {
            return addTypeError(
              context,
              `"${node.operator}" expects two numbers or two strings, got ${left} and ${right}.`,
              source,
            );
          }
          return 'boolean';
      }
      return 'unknown';
    }
    case 'call': {
      const args = node.args.map((arg) => inferExpression(arg, context, source));
      const check = (condition: boolean, message: string): ExprType =>
        condition ? 'unknown' : addTypeError(context, message, source);
      switch (node.name) {
        case 'length':
          if (args.length !== 1) {
            return addTypeError(
              context,
              `length() expects 1 argument, got ${args.length}.`,
              source,
            );
          }
          return check(
            (args[0] as ExprType) !== 'string' &&
              (args[0] as ExprType) !== 'array' &&
              (args[0] as ExprType) !== 'unknown',
            `length() does not accept ${args[0]}.`,
          );
        case 'contains':
          if (args.length !== 2) {
            return addTypeError(
              context,
              `contains() expects 2 arguments, got ${args.length}.`,
              source,
            );
          }
          if (
            (args[0] as ExprType) !== 'string' &&
            (args[0] as ExprType) !== 'array' &&
            (args[0] as ExprType) !== 'unknown'
          ) {
            return addTypeError(context, `contains() does not accept ${args[0]}.`, source);
          }
          if ((args[0] as ExprType) === 'string' && (args[1] as ExprType) !== 'string') {
            return addTypeError(
              context,
              `contains() on a string expects a string needle, got ${args[1]}.`,
              source,
            );
          }
          return 'boolean';
        case 'visited':
        case 'seen':
          if (args.length !== 1) {
            return addTypeError(
              context,
              `${node.name}() expects 1 argument, got ${args.length}.`,
              source,
            );
          }
          return check(
            (args[0] as ExprType) !== 'string' && (args[0] as ExprType) !== 'unknown',
            `${node.name}() expects a scene ID string, got ${args[0]}.`,
          );
        case 'chance':
          if (args.length !== 1) {
            return addTypeError(
              context,
              `chance() expects 1 argument, got ${args.length}.`,
              source,
            );
          }
          return check(
            (args[0] as ExprType) !== 'number' && (args[0] as ExprType) !== 'unknown',
            `chance() expects a number, got ${args[0]}.`,
          );
      }
    }
  }
}

function checkCondition(
  condition: Condition,
  context: ExprCheckContext,
  source?: SourceLocation,
): void {
  if (typeof condition === 'function' || typeof condition === 'boolean') {
    return;
  }
  const type = inferExpression(condition, context, source);
  if (type !== 'boolean' && type !== 'unknown') {
    addTypeError(context, `Condition must be a boolean, got ${type}.`, source);
  }
}

function sceneExists(story: StoryDefinition, scene: string): boolean {
  return Object.hasOwn(story.scenes, scene);
}

function checkSet(command: Extract<Command, { type: 'set' }>, context: ExprCheckContext): void {
  const targetType = Object.hasOwn(context.vars, command.name)
    ? exprTypeOfLiteral(context.vars[command.name] as JsonValue)
    : undefined;

  if (!targetType) {
    const suggestion = suggestName(command.name, Object.keys(context.vars));
    context.diagnostics.push(
      error(
        'CRB003',
        `Undefined variable "${command.name}".`,
        command.source,
        suggestion ? `Did you mean "${suggestion}"?` : undefined,
      ),
    );
  }

  if (typeof command.value === 'function') {
    if (command.op !== '=') {
      addTypeError(context, `Set "${command.op}" cannot use a function value.`, command.source);
    }
    return;
  }

  const valueType =
    typeof command.value === 'object' &&
    command.value !== null &&
    !Array.isArray(command.value) &&
    'type' in command.value
      ? inferExpression(command.value as ExpressionNode, context, command.source)
      : exprTypeOfLiteral(command.value);

  if (!targetType || valueType === 'unknown' || targetType === 'unknown') {
    return;
  }

  if (command.op === '=') {
    if (targetType !== valueType) {
      addTypeError(
        context,
        `Cannot assign ${valueType} to ${targetType} variable "${command.name}".`,
        command.source,
      );
    }
    return;
  }

  if (targetType !== 'number' && targetType !== 'string') {
    addTypeError(
      context,
      `"${command.op}" requires a number or string variable, got ${targetType}.`,
      command.source,
    );
    return;
  }
  if (valueType !== targetType) {
    addTypeError(
      context,
      `"${command.op}" requires a ${targetType} value, got ${valueType}.`,
      command.source,
    );
  }
}

function checkCommands(
  commands: readonly Command[],
  context: ExprCheckContext,
  story: StoryDefinition,
): void {
  for (const command of commands) {
    switch (command.type) {
      case 'set':
        checkSet(command, context);
        break;
      case 'goto':
        if (!sceneExists(story, command.to)) {
          const suggestion = suggestName(command.to, Object.keys(story.scenes));
          context.diagnostics.push(
            error(
              'CRB001',
              `Unknown scene "${command.to}".`,
              command.source,
              suggestion ? `Did you mean "${suggestion}"?` : undefined,
            ),
          );
        }
        break;
      case 'choice':
        if (command.options.length === 0) {
          context.diagnostics.push(error('CRB005', 'Choice has no options.', command.source));
        }
        for (const option of command.options) {
          if (!sceneExists(story, option.to)) {
            const suggestion = suggestName(option.to, Object.keys(story.scenes));
            context.diagnostics.push(
              error(
                'CRB001',
                `Unknown scene "${option.to}" in choice "${option.text}".`,
                option.source ?? command.source,
                suggestion ? `Did you mean "${suggestion}"?` : undefined,
              ),
            );
          }
          if (option.when !== undefined) {
            checkCondition(option.when, context, option.source ?? command.source);
          }
          if (option.do) {
            checkCommands(option.do, context, story);
          }
        }
        break;
      case 'if':
        checkCondition(command.condition, context, command.source);
        checkCommands(command.consequent, context, story);
        if (command.alternate) {
          checkCommands(command.alternate, context, story);
        }
        break;
      case 'run':
        if (!story.handlers || !Object.hasOwn(story.handlers, command.handler)) {
          context.diagnostics.push(
            error('CRB011', `Unknown handler "${command.handler}".`, command.source),
          );
        }
        break;
      case 'custom':
        if (!story.components || !Object.hasOwn(story.components, command.name)) {
          context.diagnostics.push(
            error('CRB011', `Unknown component "${command.name}".`, command.source),
          );
        }
        break;
      case 'narrate':
      case 'say':
      case 'end':
      case 'bg':
      case 'music':
      case 'sfx':
      case 'stopMusic':
      case 'show':
      case 'hide':
      case 'wait':
        break;
    }
  }
}

/** A scene terminates when every path reaches a choice, goto, or end. */
function terminates(commands: readonly Command[]): boolean {
  for (const command of commands) {
    if (command.type === 'goto' || command.type === 'end' || command.type === 'choice') {
      return true;
    }
    if (command.type === 'if') {
      const alternate = command.alternate;
      if (terminates(command.consequent) && alternate !== undefined && terminates(alternate)) {
        return true;
      }
    }
  }
  return false;
}

function collectTargets(commands: readonly Command[], targets: Set<string>): void {
  for (const command of commands) {
    if (command.type === 'goto') {
      targets.add(command.to);
    } else if (command.type === 'choice') {
      for (const option of command.options) {
        targets.add(option.to);
        if (option.do) {
          collectTargets(option.do, targets);
        }
      }
    } else if (command.type === 'if') {
      collectTargets(command.consequent, targets);
      if (command.alternate) {
        collectTargets(command.alternate, targets);
      }
    }
  }
}

function unreachableScenes(story: StoryDefinition): string[] {
  const reached = new Set<string>();
  const queue = [story.start];
  while (queue.length > 0) {
    const scene = queue.shift() as string;
    if (reached.has(scene) || !sceneExists(story, scene)) {
      continue;
    }
    reached.add(scene);
    const targets = new Set<string>();
    collectTargets(story.scenes[scene] as Command[], targets);
    for (const target of targets) {
      if (!reached.has(target)) {
        queue.push(target);
      }
    }
  }
  return Object.keys(story.scenes).filter((scene) => !reached.has(scene));
}

/** Detect duplicate scene IDs before they are collapsed into an object map. */
export function validateSceneIds(ids: readonly string[], source?: SourceLocation): Diagnostic[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) {
      duplicates.add(id);
    }
    seen.add(id);
  }
  return [...duplicates].map((id) => error('CRB002', `Duplicate scene ID "${id}".`, source));
}

export function validateStory(story: StoryDefinition): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];

  if (!/^[a-z][a-z0-9-]*$/.test(story.id)) {
    diagnostics.push(
      error(
        'CRB009',
        `Invalid story id "${story.id}"; expected a lowercase slug.`,
        undefined,
        'Use lowercase letters, digits, and hyphens, starting with a letter.',
      ),
    );
  }
  if (story.title.trim().length === 0) {
    diagnostics.push(error('CRB009', 'Story title must not be empty.'));
  }
  if (story.start.trim().length === 0) {
    diagnostics.push(error('CRB009', 'Story config is missing "start".'));
  } else if (!sceneExists(story, story.start)) {
    const suggestion = suggestName(story.start, Object.keys(story.scenes));
    diagnostics.push(
      error(
        'CRB001',
        `Start scene "${story.start}" is not defined.`,
        undefined,
        suggestion ? `Did you mean "${suggestion}"?` : undefined,
      ),
    );
  }
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(story.version)) {
    diagnostics.push(error('CRB009', `Invalid story version "${story.version}"; expected semver.`));
  }
  if (story.build.targets.length === 0) {
    diagnostics.push(error('CRB009', 'Build targets must not be empty.'));
  }
  if (!/^[A-Za-z][A-Za-z0-9-]*(?:\.[A-Za-z][A-Za-z0-9-]*)+$/.test(story.build.appId)) {
    diagnostics.push(
      error('CRB009', `Invalid appId "${story.build.appId}"; expected reverse-DNS.`),
    );
  }

  const context: ExprCheckContext = { vars: story.vars, diagnostics };

  for (const [scene, commands] of Object.entries(story.scenes)) {
    checkCommands(commands, context, story);
    if (!terminates(commands)) {
      const last = commands[commands.length - 1];
      diagnostics.push(
        error(
          'CRB005',
          `Scene "${scene}" never reaches a choice, goto, or end.`,
          last?.source ?? commands[0]?.source,
        ),
      );
    }
  }

  for (const scene of unreachableScenes(story)) {
    const first = story.scenes[scene]?.[0];
    diagnostics.push(
      warning('CRB006', `Scene "${scene}" is unreachable from "${story.start}".`, first?.source),
    );
  }

  return diagnostics;
}
