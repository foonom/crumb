import type { SaveData, StoryState, TimelineEntry } from '@crumb/core';

export const DEV_API_KEY = '__CRUMB__';

/** Dev-only agent and Playwright surface described by the v0.1 spec. */
export interface DevApi {
  getState(): StoryState;
  getTimeline(): TimelineEntry[];
  choose(index: number): void;
  rewindTo(timelineId: number): void;
  jump(scene: string): void;
  exportSave(): SaveData;
}

export type DevApiTarget = Window & typeof globalThis;

declare global {
  interface Window {
    __CRUMB__?: DevApi;
  }
}

/**
 * Install the inspector bridge on `window.__CRUMB__`. Returns an uninstall
 * function that only removes the bridge when it still points at this instance.
 */
export function installDevApi(api: DevApi, target: DevApiTarget = window): () => void {
  const previous = target.__CRUMB__;
  target.__CRUMB__ = api;
  return () => {
    if (target.__CRUMB__ !== api) {
      return;
    }
    if (previous) {
      target.__CRUMB__ = previous;
    } else {
      delete target.__CRUMB__;
    }
  };
}
