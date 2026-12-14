import type { UserConfig } from 'vite';

import { type CrumbPluginOptions, crumbPlugin } from './plugin';

export interface CrumbViteConfigOptions extends CrumbPluginOptions {
  /** Vite project root; passed through to the config when provided. */
  root?: string;
}

/**
 * Convenience Vite config for a Markdown-first Crumb app.
 *
 * Merge it with your own config (`mergeConfig`) when the app needs extra
 * aliases, assets, or plugins.
 */
export function crumbViteConfig(options: CrumbViteConfigOptions = {}): UserConfig {
  const { root, ...pluginOptions } = options;
  return {
    ...(root === undefined ? {} : { root }),
    plugins: [crumbPlugin(pluginOptions)],
  };
}

export const defineCrumbConfig = crumbViteConfig;
