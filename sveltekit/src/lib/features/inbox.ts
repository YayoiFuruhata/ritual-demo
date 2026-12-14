/**
 * Inbox data layer — pure functions for the Summary page inbox widget (ql5n).
 *
 * Algorithm overview
 * ──────────────────
 * 1. Build a Map<personId, { date, type }> in a single O(m) pass over all social sessions.
 *    "most recent" is the lexicographically largest YYYY-MM-DD date key.
 * 2. For each person in O(n), look up their entry, compute daysSince, and classify status.
 * 3. Filter to actionable items (overdue | pending) and sort by urgency.
 *
 * Total: O(n + m) — no nested loops, no per-render re-sort.
 */

import type { Person, SocialLog, SocialSession } from '$lib/types/domain';
import type { InboxItem, InboxStatus } from '$lib/types/domain';

// Used for all date math in inbox algorithms (avoid timezone bugs)
const MS_PER_DAY = 1000 * 60 * 60 * 24;

/** Days threshold that tips a pending item into overdue. */
export const OVERDUE_THRESHOLD_DAYS = 3;

/** Interaction types that imply a reply may be expected from the other person. */
const RESPONSE_NEEDED = new Set<SocialSession['type']>(['texted', 'called']);

const URGENCY_RANK: Record<InboxStatus, number> = {
	overdue: 0,
	pending: 1,
	seen: 2,
	'never-contacted': 3
};

// ─── Date helpers ─────────────────────────────────────────────────────────────

/** Returns today as YYYY-MM-DD (local time). */
export function todayKey(): string {
	const d = new Date();
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Calculate full calendar days between a YYYY-MM-DD date string and today.
 *
 * Uses noon (T12:00:00) to avoid DST-boundary off-by-one errors.
 * Returns 0 for same-day or future dates (future = data error, handled gracefully).
 * Returns null for missing, empty, or unparseable input.
 */
// Returns days since a date, clamping future dates to 0 to avoid DST/clock bugs
export function daysAgo(dateString: string | null | undefined, today: string = todayKey()): number | null {
	if (!dateString || typeof dateString !== 'string') return null;
	const d = new Date(`${dateString}T12:00:00`);
	if (isNaN(d.getTime())) return null;
	const t = new Date(`${today}T12:00:00`);
	if (isNaN(t.getTime())) return null;
	const diff = Math.floor((t.getTime() - d.getTime()) / MS_PER_DAY);
	// Clamp future dates to 0 — they're data errors, not "very recent"
	return Math.max(0, diff);
}

// ─── Status classification ────────────────────────────────────────────────────

/**
 * Determine inbox status from days-since and last interaction type.
 *
 * | interaction   | days | status         |
 * |---------------|------|----------------|
 * | null          | any  | never-contacted|
 * | saw / online  | any  | seen           |
 * | texted/called | > 3  | overdue        |
 * | texted/called | 1–3  | pending        |
 * | texted/called | 0    | seen (fresh)   |
 */
// Classifies inbox status based on recency and interaction type (see table above)
export function getStatusFlag(
	daysSince: number | null,
	interactionType: SocialSession['type'] | null
): InboxStatus {
	if (daysSince === null || interactionType === null) return 'never-contacted';
	if (!RESPONSE_NEEDED.has(interactionType)) return 'seen';
	if (daysSince > OVERDUE_THRESHOLD_DAYS) return 'overdue';
	if (daysSince >= 1) return 'pending';
	return 'seen'; // same-day — no action needed yet
}

// ─── Index builder ────────────────────────────────────────────────────────────

/**
 * Build a {personId → most-recent session} index in O(m).
 * YYYY-MM-DD strings sort lexicographically, so string comparison is safe.
 */
function buildLastSessionIndex(
	social: SocialLog
): Map<string, { date: string; type: SocialSession['type'] }> {
	const index = new Map<string, { date: string; type: SocialSession['type'] }>();
	if (!social || typeof social !== 'object') return index;

	for (const [date, sessions] of Object.entries(social)) {
		if (!date || !Array.isArray(sessions)) continue;
		for (const session of sessions) {
			if (!session || !Array.isArray(session.people)) continue;
			for (const personId of session.people) {
				if (!personId) continue;
				const existing = index.get(personId);
				if (!existing || date > existing.date) {
					index.set(personId, { date, type: session.type });
				}
			}
		}
	}
	return index;
}

// ─── Sorting ──────────────────────────────────────────────────────────────────

/**
 * Sort inbox items by urgency (overdue → pending → seen → never-contacted).
 * Within the same status tier, oldest interaction first (most overdue at top).
 * Pure — does not mutate the input array.
 */
export function sortInboxByUrgency(items: InboxItem[]): InboxItem[] {
	return [...items].sort((a, b) => {
		const rankDiff = URGENCY_RANK[a.status] - URGENCY_RANK[b.status];
		if (rankDiff !== 0) return rankDiff;
		// Same tier: most days-overdue first (nulls last)
		const aDays = a.daysSince ?? -1;
		const bDays = b.daysSince ?? -1;
		return bDays - aDays;
	});
}

// ─── Main extraction ──────────────────────────────────────────────────────────

/**
 * Extract actionable inbox items from app state.
 *
 * Returns only `overdue` and `pending` items (the caller shows "All caught up!"
 * when the result is empty).
 *
 * O(n + m) — one pass to build the index, one pass over people.
 *
 * @param people   - appState.people array
 * @param social   - appState.social record (Record<YYYY-MM-DD, SocialSession[]>)
 * @param today    - optional override for the reference date (YYYY-MM-DD); defaults to real today
 */
export function extractInboxItems(
	people: Person[],
	social: SocialLog,
	today: string = todayKey()
): InboxItem[] {
	if (!Array.isArray(people) || people.length === 0) return [];
	if (!social || typeof social !== 'object') return [];

	const lastSession = buildLastSessionIndex(social);
	const items: InboxItem[] = [];

	for (const person of people) {
		if (!person?.id) continue;

		const entry = lastSession.get(person.id) ?? null;
		const lastInteractionDate = entry?.date ?? null;
		const lastInteractionType = entry?.type ?? null;
		const days = daysAgo(lastInteractionDate, today);
		const status = getStatusFlag(days, lastInteractionType);

		// Only surface items that need attention
		if (status !== 'overdue' && status !== 'pending') continue;

		items.push({
			personId: person.id,
			personName: person.name ?? '(unknown)',
			lastInteractionType,
			lastInteractionDate,
			daysSince: days,
			status,
			contactGoal: person.contactGoal ?? ''
		});
	}

	return sortInboxByUrgency(items);
}
