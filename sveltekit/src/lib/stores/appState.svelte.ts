// Svelte 5 rune-based AppState store
// Using $state() rune — reactive by default in Svelte 5
// CRITICAL: $effect() auto-save is NOT set up here — must be in +layout.svelte onMount (CI-3)

import { createDefaultState } from './defaults';
import type { AppState } from '$lib/types/state';

/** Reactive app state — persisted to localStorage under key 'ritual_v5' */
export const appState: AppState = $state(createDefaultState());
