/// <reference types="vite/client" />

declare module '*.crumb.md' {
  import type { Diagnostic, StoryDefinition } from '@crumb/core';

  const story: StoryDefinition;
  export const diagnostics: readonly Diagnostic[];
  export default story;
}
