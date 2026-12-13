import type { DiagnosticCode } from './types';

/** Runtime diagnostics reuse compile-time codes where the meaning matches. */
export const RuntimeCodes = {
  missingScene: 'CRB001',
  undefinedVariable: 'CRB003',
  typeError: 'CRB004',
  deadEnd: 'CRB005',
  invalidOperation: 'CRB100',
  invalidChoice: 'CRB101',
  corruptSave: 'CRB102',
  noChoice: 'CRB103',
} as const satisfies Record<string, DiagnosticCode>;

export class CrumbRuntimeError extends Error {
  readonly code: DiagnosticCode;
  readonly details: Readonly<Record<string, unknown>>;

  constructor(
    message: string,
    code: DiagnosticCode = RuntimeCodes.invalidOperation,
    details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'CrumbRuntimeError';
    this.code = code;
    this.details = details;
  }
}
