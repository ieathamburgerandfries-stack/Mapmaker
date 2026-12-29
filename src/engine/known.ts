import type { KnownMap } from '../lib/known';

/** On a phone only the engine's page holds the published maps: twice would be 1.5 MB more to download. Without the page, corners are placed by hand. */
export const known: KnownMap[] | undefined = undefined;
