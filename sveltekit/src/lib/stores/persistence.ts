// Port of src/state/persistence.js — localStorage load/save for Ritual App
// CRITICAL: Key is 'ritual_v5' (src/constants/core.js SKEY)
// CRITICAL: skillsSubtab lives in UI only — never in state
// CRITICAL: $effect() auto-save must be set up in +layout.svelte onMount, NOT here

import type { AppState, UIState, PersistedEnvelope } from '$lib/types/state';
import { createDefaultState, createDefaultUI, STORAGE_KEY } from './defaults';
import { migrateState } from './migrate';
import { normalizePeopleSocialMood } from './normalize';

/** When true, saveState() becomes a no-op (prevents race during clearStorageAndReload) */
let saveLocked = false;

/** Apply fields from a persisted payload onto mutable state + ui objects */
function applyPersistedPayload(
	state: AppState,
	ui: UIState,
	p: Partial<AppState & { skillsSubtab?: string }>
): void {
	if (!p || typeof p !== 'object' || Array.isArray(p)) return;

	if (p.habits) state.habits = p.habits;
	if (p.logs) state.logs = p.logs;
	if (p.notes) state.notes = p.notes;
	if (p.cats && p.cats.length) state.cats = p.cats;
	if (p.goals) state.goals = p.goals;
	if (p.mood) state.mood = p.mood;
	if (p.people) state.people = p.people;
	if (p.social) state.social = p.social;
	if (p.journal) state.journal = p.journal;
	if (p.checkins && typeof p.checkins === 'object' && !Array.isArray(p.checkins))
		state.checkins = p.checkins;
	if (p.applications) state.applications = p.applications;
	if (
		p.careerPreferences &&
		typeof p.careerPreferences === 'object' &&
		!Array.isArray(p.careerPreferences)
	)
		state.careerPreferences = p.careerPreferences;
	if (p.careerTargets) state.careerTargets = p.careerTargets;
	if (p.careerMeta && typeof p.careerMeta === 'object' && !Array.isArray(p.careerMeta))
		state.careerMeta = p.careerMeta;
	if (p.interestedJobs) state.interestedJobs = p.interestedJobs;
	if (p.hiddenCareerJobs && typeof p.hiddenCareerJobs === 'object' && !Array.isArray(p.hiddenCareerJobs))
		state.hiddenCareerJobs = p.hiddenCareerJobs;
	if (p.hiddenCareerCompanies && typeof p.hiddenCareerCompanies === 'object' && !Array.isArray(p.hiddenCareerCompanies))
		state.hiddenCareerCompanies = p.hiddenCareerCompanies;
	if (p.careerJobAnalyses && typeof p.careerJobAnalyses === 'object' && !Array.isArray(p.careerJobAnalyses))
		state.careerJobAnalyses = p.careerJobAnalyses;
	if (p.linkedinMessages) state.linkedinMessages = p.linkedinMessages;
	if (p.linkedinInvitations) state.linkedinInvitations = p.linkedinInvitations;
	if (p.dismissedGaps) state.dismissedGaps = p.dismissedGaps;
	if (p.birthdayTaskDone) state.birthdayTaskDone = p.birthdayTaskDone;
	if (p.importantDateGoalCreated) state.importantDateGoalCreated = p.importantDateGoalCreated;
	if (p.careerSkills) state.careerSkills = p.careerSkills;
	if (p.skillsFocus) state.skillsFocus = p.skillsFocus;
	// skillsSubtab lives in UI only — read from persisted payload into ui, never into state
	if (p.skillsSubtab === 'gaps' || p.skillsSubtab === 'paths') ui.skillsSubtab = p.skillsSubtab;
	if (p.news && Array.isArray(p.news.us)) state.news = p.news;
	if (p.userProfile && typeof p.userProfile === 'object' && !Array.isArray(p.userProfile))
		state.userProfile = p.userProfile;
	if (Array.isArray((p as any).textInbox)) (state as any).textInbox = (p as any).textInbox;
	if ((p as any).timePlans && typeof (p as any).timePlans === 'object' && !Array.isArray((p as any).timePlans))
		(state as any).timePlans = (p as any).timePlans;

	migrateState(state);
	normalizePeopleSocialMood(state);
}

/** Replace all state fields with defaults, then apply payload */
export function replaceStateFromBackup(
	state: AppState,
	ui: UIState,
	p: Partial<AppState>
): void {
	const fresh = createDefaultState();
	for (const k of Object.keys(fresh) as (keyof AppState)[]) {
		(state as unknown as Record<string, unknown>)[k] = fresh[k];
	}
	applyPersistedPayload(state, ui, p);
}

/** Boot sequence: load state from localStorage into mutable objects */
export function loadState(state: AppState, ui: UIState): void {
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (raw) {
			const p = JSON.parse(raw) as Partial<AppState & { skillsSubtab?: string }>;
			applyPersistedPayload(state, ui, p);
		} else {
			migrateState(state);
			normalizePeopleSocialMood(state);
		}
	} catch {
		migrateState(state);
		normalizePeopleSocialMood(state);
	}
}

/** Persist current state to localStorage */
export function saveState(state: AppState, ui: UIState): void {
	if (saveLocked) return;
	try {
		migrateState(state);
		normalizePeopleSocialMood(state);
		const json = JSON.stringify(state);
		ui.lastPersistedBytes = json.length;
		localStorage.setItem(STORAGE_KEY, json);
	} catch {
		// Storage quota exceeded or unavailable — fail silently
	}
}

export function clearStorageAndReload(): void {
	saveLocked = true;
	try {
		localStorage.removeItem(STORAGE_KEY);
	} catch {
		// ignore
	}
	location.reload();
}

/** Export current state as a downloadable JSON backup file */
export function exportBackup(state: AppState): void {
	const envelope: PersistedEnvelope = { state, ui: {} };
	const blob = new Blob([JSON.stringify(envelope, null, 2)], { type: 'application/json' });
	const url = URL.createObjectURL(blob);
	const a = document.createElement('a');
	a.href = url;
	a.download = `ritual-backup-${new Date().toISOString().slice(0, 10)}.json`;
	a.click();
	URL.revokeObjectURL(url);
}
