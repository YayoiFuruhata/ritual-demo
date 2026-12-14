// Port of src/state/migrate.js — forward-migrates persisted state
// RITUAL_SCHEMA_VERSION is injected by Vite define (vite.config.ts)

import type { AppState } from '$lib/types/state';

declare const RITUAL_SCHEMA_VERSION: number;

function backfillMoodSavedFlags(state: AppState): void {
const mood = state.mood;
if (!mood || typeof mood !== 'object') return;

for (const mk of Object.keys(mood)) {
const ent = mood[mk] as Record<string, unknown>;
if (!ent || typeof ent !== 'object') continue;

if (!ent.morningSaved) {
if (ent.sleepOptOut || (ent.sleepBed && ent.sleepWake) || ent.sleepLocation || ent.sharedBed) {
ent.morningSaved = true;
}
}
if (!ent.eveningSaved) {
let hasCat = false;
const cats = (ent.cats as Record<string, unknown>) || {};
for (const ck of Object.keys(cats)) {
if (cats[ck]) { hasCat = true; break; }
}
if (ent.overall || hasCat || (ent.note && String(ent.note).trim()) || (Array.isArray(ent.people) && ent.people.length)) {
ent.eveningSaved = true;
}
}
}
}

function migrateLifestyleToSocialLife(state: AppState): void {
const goals = (state as any).goals;
if (!Array.isArray(goals)) return;
for (const goal of goals) {
if (goal && typeof goal === 'object' && goal.category === 'Lifestyle') {
goal.category = 'c4';
goal.catId = 'c4';
}
}
// Also fix cats array if it still has 'Lifestyle' name
const cats = (state as any).cats;
if (Array.isArray(cats)) {
for (const cat of cats) {
if (cat && typeof cat === 'object' && cat.name === 'Lifestyle') {
cat.name = 'Social Life';
}
}
}
}

function markShowerAsQuickCheckin(state: AppState): void {
const habits = (state as any).habits;
if (!Array.isArray(habits)) return;
for (const habit of habits) {
if (habit && typeof habit === 'object' && habit.name && habit.name.includes('Shower')) {
// Ensure shower/hygiene habits are trackers in daily check-in
habit.type = 'tracker';
habit.quickCheckin = true;
}
}
}

export function migrateState(state: AppState): void {
if (!state || typeof state !== 'object' || Array.isArray(state)) return;

const target = RITUAL_SCHEMA_VERSION;
let v = typeof state.schemaVersion === 'number' && !isNaN(state.schemaVersion)
? state.schemaVersion
: 0;

// If data is from a newer app version, leave it unchanged
if (v > target) return;

while (v < target) {
if (v === 0) {
// Legacy saves had no schemaVersion; data shape is already merged from disk
}
if (v === 1) {
backfillMoodSavedFlags(state);
}
if (v === 2) {
migrateLifestyleToSocialLife(state);
}
if (v === 3) {
// Re-run cats name fix for users who were at v3 before cats migration was added
migrateLifestyleToSocialLife(state);
}
if (v === 4) {
markShowerAsQuickCheckin(state);
}
v++;
}
state.schemaVersion = target;
}
