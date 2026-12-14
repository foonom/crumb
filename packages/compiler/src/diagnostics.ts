import type {
  Diagnostic,
  DiagnosticCode,
  DiagnosticReport,
  DiagnosticSeverity,
  SourceLocation,
} from '@crumb/core';

export const DIAGNOSTIC_REPORT_VERSION = 1 as const;

export interface DiagnosticInput {
  severity: DiagnosticSeverity;
  code: DiagnosticCode;
  message: string;
  source?: SourceLocation;
  suggestion?: string;
  docsUrl?: string;
}

function sourceFields(source: SourceLocation | undefined): Partial<Diagnostic> {
  if (source === undefined) {
    return {};
  }
  return {
    file: source.file,
    line: source.line,
    ...(source.column === undefined ? {} : { column: source.column }),
    ...(source.length === undefined ? {} : { length: source.length }),
  };
}

/** Build a diagnostic with a consistent field order and optional location. */
export function createDiagnostic(input: DiagnosticInput): Diagnostic {
  return {
    severity: input.severity,
    code: input.code,
    message: input.message,
    ...sourceFields(input.source),
    ...(input.suggestion === undefined ? {} : { suggestion: input.suggestion }),
    ...(input.docsUrl === undefined ? {} : { docsUrl: input.docsUrl }),
  };
}

export function errorDiagnostic(
  code: DiagnosticCode,
  message: string,
  source?: SourceLocation,
  suggestion?: string,
): Diagnostic {
  return createDiagnostic({
    severity: 'error',
    code,
    message,
    ...(source === undefined ? {} : { source }),
    ...(suggestion === undefined ? {} : { suggestion }),
  });
}

export function warningDiagnostic(
  code: DiagnosticCode,
  message: string,
  source?: SourceLocation,
  suggestion?: string,
): Diagnostic {
  return createDiagnostic({
    severity: 'warning',
    code,
    message,
    ...(source === undefined ? {} : { source }),
    ...(suggestion === undefined ? {} : { suggestion }),
  });
}

function compare(left: string | number | undefined, right: string | number | undefined): number {
  if (left === right) {
    return 0;
  }
  if (left === undefined) {
    return 1;
  }
  if (right === undefined) {
    return -1;
  }
  return left < right ? -1 : 1;
}

/** Stable ordering by file, line, column, code, and message. */
export function sortDiagnostics(diagnostics: readonly Diagnostic[]): Diagnostic[] {
  return [...diagnostics].sort(
    (left, right) =>
      compare(left.file, right.file) ||
      compare(left.line, right.line) ||
      compare(left.column, right.column) ||
      compare(left.code, right.code) ||
      compare(left.message, right.message),
  );
}

/** Remove exact duplicates while keeping the first stable occurrence. */
export function dedupeDiagnostics(diagnostics: readonly Diagnostic[]): Diagnostic[] {
  const seen = new Set<string>();
  const result: Diagnostic[] = [];
  for (const diagnostic of diagnostics) {
    const key = [
      diagnostic.severity,
      diagnostic.code,
      diagnostic.file ?? '',
      diagnostic.line ?? '',
      diagnostic.column ?? '',
      diagnostic.message,
    ].join('\u0000');
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(diagnostic);
  }
  return result;
}

/** Machine-readable `--json` report shared by compiler and CLI. */
export function diagnosticsToJson(diagnostics: readonly Diagnostic[]): DiagnosticReport {
  const sorted = sortDiagnostics(dedupeDiagnostics(diagnostics));
  const errors = sorted.filter((diagnostic) => diagnostic.severity === 'error');
  const warnings = sorted.filter((diagnostic) => diagnostic.severity === 'warning');
  return {
    version: DIAGNOSTIC_REPORT_VERSION,
    ok: errors.length === 0,
    errors,
    warnings,
  };
}

/** Stable JSON string suitable for CLI output and snapshot tests. */
export function formatDiagnosticsJson(diagnostics: readonly Diagnostic[]): string {
  return `${JSON.stringify(diagnosticsToJson(diagnostics), null, 2)}\n`;
}
