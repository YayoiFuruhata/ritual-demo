// Svelte 5 rune-based UIState store
// Using $state() rune — reactive by default in Svelte 5
// CRITICAL: $effect() auto-save is NOT set up here — must be in +layout.svelte onMount (CI-3)

import { createDefaultUI } from './defaults';
import type { UIState } from '$lib/types/state';

/** Reactive UI state — transient, partially persisted (skillsSubtab) */
export const uiState: UIState = $state(createDefaultUI());
