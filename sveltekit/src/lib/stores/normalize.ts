// Port of src/state/normalize.js — sanitizes and fills missing fields on load
// Must be called after migrateState() on every load and save.

import type { AppState } from '$lib/types/state';
import { createDefaultState } from './defaults';
import { CAREER_DEFAULT_LOCATION_MODE } from '$lib/utils/feature-flags';

function sanitizePersonLetters(rawLetters: unknown[]): unknown[] {
	if (!Array.isArray(rawLetters)) return [];
	return rawLetters
		.filter((l) => l && typeof l === 'object' && !Array.isArray(l))
		.map((letter) => {
			const l = letter as Record<string, unknown>;
			const txt = String(l.text || '').trim();
			if (!txt) return null;
			let d = String(l.date || '').trim();
			if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) d = '';
			let type = String(l.type || '').trim();
			if (type === 'serious-message') type = 'text';
			const createdAt =
				typeof l.createdAt === 'number' && isFinite(l.createdAt) ? l.createdAt : Date.now();
			const archivedAtRaw = typeof l.archivedAt === 'string' ? l.archivedAt.trim() : '';
			const archivedAt =
				archivedAtRaw && !Number.isNaN(Date.parse(archivedAtRaw)) ? archivedAtRaw : '';
			const out: Record<string, unknown> = {
				id: String(l.id || 'ltr' + Math.random().toString(36).slice(2, 10)),
				date: d,
				occasion: String(l.occasion || '').trim(),
				type,
				typeNote: String(l.typeNote || '').trim(),
				tone: String(l.tone || '').trim(),
				text: txt,
				createdAt
			};
			if (archivedAt) out.archivedAt = archivedAt;
			return out;
		})
		.filter(Boolean)
		.slice(-150);
}

function normalizeCoreCollections(state: AppState): void {
	if (!state.logs || typeof state.logs !== 'object' || Array.isArray(state.logs)) state.logs = {};
	if (!state.notes || typeof state.notes !== 'object' || Array.isArray(state.notes))
		state.notes = {};
	if (!Array.isArray(state.journal)) state.journal = [];
	if (!Array.isArray(state.cats) || !state.cats.length) {
		state.cats = createDefaultState().cats.map((c) => ({ id: c.id, name: c.name, color: c.color }));
	} else {
		// Ensure any newly-added default cats are appended for existing users
		const defaults = createDefaultState().cats;
		const existingIds = new Set((state.cats as Array<{id:string}>).map((c) => c.id));
		for (const dc of defaults) {
			if (!existingIds.has(dc.id)) {
				(state.cats as Array<{id:string;name:string;color:string}>).push({ id: dc.id, name: dc.name, color: dc.color });
			}
		}
	}
}

function normalizeCareerApplicationsAndTargets(state: AppState): void {
	if (!Array.isArray(state.applications)) state.applications = [];
	state.applications.forEach((a) => {
		if (!a || typeof a !== 'object') return;
		const app = a as unknown as Record<string, unknown>;
		if (!app.stage) app.stage = 'applied';
		if (app.appliedDate == null || typeof app.appliedDate !== 'string') app.appliedDate = '';
		if (app.followUpDate != null && typeof app.followUpDate !== 'string') app.followUpDate = '';
		if (app.gmailId == null || typeof app.gmailId !== 'string') app.gmailId = '';
		if (app.linkedinId == null || typeof app.linkedinId !== 'string') app.linkedinId = '';
		if (!Array.isArray(app.prepChecklist)) app.prepChecklist = [];
		if (!Array.isArray(app.interviewDates)) app.interviewDates = [];
		if (app.companyResearchNotes == null) app.companyResearchNotes = '';
		if (app.questionsForThem == null) app.questionsForThem = '';
		if (app.prepOutline == null) app.prepOutline = '';
		app.prepChecklist = (app.prepChecklist as unknown[])
			.filter((x) => x && typeof x === 'object')
			.map((x) => {
				const c = x as Record<string, unknown>;
				return {
					id: String(c.id || 'pc' + Math.random().toString(36).slice(2, 10)),
					text: String(c.text || ''),
					done: !!c.done
				};
			});
		app.interviewDates = ((app.interviewDates as unknown[]) || [])
			.filter((d) => typeof d === 'string')
			.slice(0, 8);
	});

	if (!Array.isArray(state.careerTargets)) state.careerTargets = [];
	state.careerTargets = state.careerTargets
		.filter((t) => t && typeof t === 'object')
		.map((t) => {
			const target = t as unknown as Record<string, unknown>;
			return {
				id: String(target.id || 'ct' + Math.random().toString(36).slice(2, 10)),
				name: String(target.name || ''),
				url: String(target.url || ''),
				notes: String(target.notes || '')
			};
		}) as AppState['careerTargets'];

	if (!state.careerMeta || typeof state.careerMeta !== 'object' || Array.isArray(state.careerMeta))
		(state as unknown as Record<string, unknown>).careerMeta = {};

	const cm = state.careerMeta as unknown as Record<string, unknown>;
	if (typeof cm.lastGapReviewMonth !== 'string') cm.lastGapReviewMonth = '';
	if (typeof cm.outreachWeekId !== 'string') cm.outreachWeekId = '';
	if (typeof cm.outreachCount !== 'number' || (cm.outreachCount as number) < 0)
		cm.outreachCount = 0;
	if (!Array.isArray(cm.outreachLog)) cm.outreachLog = [];
	cm.outreachLog = (cm.outreachLog as unknown[])
		.filter(
			(e) =>
				e && typeof e === 'object' && !Array.isArray(e) && typeof (e as Record<string, unknown>).wk === 'string'
		)
		.map((e) => {
			const entry = e as Record<string, unknown>;
			return {
				wk: String(entry.wk),
				ts: typeof entry.ts === 'number' ? entry.ts : 0,
				targetId: typeof entry.targetId === 'string' ? entry.targetId : '',
				appId: typeof entry.appId === 'string' ? entry.appId : ''
			};
		})
		.slice(-200);

	if (typeof cm.weeklyApplyGoal !== 'number' || (cm.weeklyApplyGoal as number) < 1 || (cm.weeklyApplyGoal as number) > 10)
		cm.weeklyApplyGoal = 2;
	if (!cm.interestedApplyOpened || typeof cm.interestedApplyOpened !== 'object' || Array.isArray(cm.interestedApplyOpened))
		cm.interestedApplyOpened = {};

	// Sanitize interestedApplyOpened keys
	const iaOpen: Record<string, boolean> = {};
	for (const iak of Object.keys(cm.interestedApplyOpened as Record<string, unknown>)) {
		if (iak) iaOpen[iak] = !!((cm.interestedApplyOpened as Record<string, unknown>)[iak]);
	}
	cm.interestedApplyOpened = iaOpen;

	if (typeof cm.lastJobsFetchAt !== 'string') cm.lastJobsFetchAt = '';

	// Reset outreach counter on new week
	const d = new Date();
	const day = d.getDay();
	const diff = d.getDate() - day + (day === 0 ? -6 : 1);
	const mon = new Date(d.getTime());
	mon.setDate(diff);
	mon.setHours(0, 0, 0, 0);
	const wk = mon.toISOString().slice(0, 10);
	if (cm.outreachWeekId !== wk) {
		cm.outreachWeekId = wk;
		cm.outreachCount = 0;
	}

	if (!Array.isArray(state.interestedJobs)) state.interestedJobs = [];
	state.interestedJobs = state.interestedJobs
		.filter((r) => {
			const row = r as unknown as Record<string, unknown>;
			return r && typeof r === 'object' && !Array.isArray(r) && typeof row.jobRef === 'string' && row.jobRef;
		})
		.slice(0, 500)
		.map((r) => {
			const row = r as unknown as Record<string, unknown>;
			return {
				id: String(row.id || 'int-' + row.jobRef),
				jobRef: String(row.jobRef),
				title: String(row.title || ''),
				company: String(row.company || ''),
				companySummary: String(row.companySummary || ''),
				location: String(row.location || ''),
				remote: String(row.remote || ''),
				salary: String(row.salary || ''),
				industry: String(row.industry || ''),
				tags: Array.isArray(row.tags) ? (row.tags as unknown[]).filter(Boolean) : [],
				applyUrl: String(row.applyUrl || ''),
				match: typeof row.match === 'number' ? row.match : 0,
				postedAt: String(row.postedAt || ''),
				sourceCreatedAt: String(row.sourceCreatedAt || row.postedAt || ''),
				...(row.source ? { source: row.source as 'board' | 'manual' } : {}),
				...(row.description ? { description: String(row.description) } : {}),
				...(row.urls && typeof row.urls === 'object' && !Array.isArray(row.urls) ? { urls: row.urls as { company?: string; linkedin?: string; other?: string[] } } : {}),
				// kf1f: preserve the user's "pinned" toggle so ★ Save sticks
				// across reloads and the persistence/normalize cycle.
				...(row.pinned === true ? { pinned: true } : {})
			};
		}) as AppState['interestedJobs'];
}

export function normalizePeopleSocialMood(state: AppState): void {
	normalizeCoreCollections(state);

	if (!Array.isArray(state.goals)) state.goals = [];
	if (!Array.isArray(state.habits)) state.habits = [];
	state.habits = state.habits.map((h) => {
		const raw = h as unknown as Record<string, unknown>;
		// Migrate legacy 'title' → 'name'
		if (!raw.name && raw.title) raw.name = raw.title;
		// Ensure archived defaults to false
		if (raw.archived === undefined) raw.archived = false;
		// Migrate old per-habit logs format ({ "YYYY-MM-DD": true }) → appState.logs[date][habitId]
		if (raw.logs && typeof raw.logs === 'object' && !Array.isArray(raw.logs)) {
			const habitLogs = raw.logs as Record<string, boolean | string>;
			const stateLogsRaw = state.logs as unknown as Record<string, Record<string, unknown>>;
			for (const [date, done] of Object.entries(habitLogs)) {
				if (!stateLogsRaw[date]) stateLogsRaw[date] = {};
				stateLogsRaw[date]![raw.id as string] = done;
			}
			delete raw.logs;
		}
		return h;
	});
	if (!Array.isArray(state.people)) state.people = [];

	state.people = state.people
		.filter((p) => p && typeof p === 'object' && !Array.isArray(p))
		.map((p) => {
			const person = p as unknown as Record<string, unknown>;
			// Migrate old 'relationship' field to 'relCat'
			if (!person.relCat && person.relationship) {
				person.relCat = person.relationship;
			}
			// Fix impossible birth years (< 1900) — store as MM-DD with birthdayYearUnknown flag
			if (typeof person.birthday === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(person.birthday)) {
				const yr = parseInt(person.birthday.slice(0, 4), 10);
				if (yr > 0 && yr < 1900) {
					person.birthday = person.birthday.slice(5);
					person.birthdayYearUnknown = true;
				}
			}
			const letters = sanitizePersonLetters(person.letters as unknown[]);
			if (letters.length) person.letters = letters;
			else if (Object.prototype.hasOwnProperty.call(person, 'letters')) delete person.letters;
			return p;
		});

	if (
		!state.careerPreferences ||
		typeof state.careerPreferences !== 'object' ||
		Array.isArray(state.careerPreferences)
	) {
		state.careerPreferences = { locationMode: CAREER_DEFAULT_LOCATION_MODE, domains: [] };
	}
	if (!Array.isArray(state.careerPreferences.domains)) state.careerPreferences.domains = [];

	// Reset stale domain filter (legacy data)
	const cd = state.careerPreferences.domains;
	if (
		cd.length === 3 &&
		[...cd].sort().join(',') === 'education,mission,school-impact'
	) {
		state.careerPreferences.domains = [];
	}
	if (!state.careerPreferences.locationMode) state.careerPreferences.locationMode = CAREER_DEFAULT_LOCATION_MODE;

	if (!state.social || typeof state.social !== 'object' || Array.isArray(state.social))
		state.social = {};
	if (!state.mood || typeof state.mood !== 'object' || Array.isArray(state.mood)) state.mood = {};
	if (!state.checkins || typeof state.checkins !== 'object' || Array.isArray(state.checkins))
		state.checkins = {};

	// Remove legacy foodSpend field from social entries
	for (const dKey of Object.keys(state.social)) {
		const rows = state.social[dKey];
		if (!Array.isArray(rows)) continue;
		for (const row of rows) {
			if (row && Object.prototype.hasOwnProperty.call(row, 'foodSpend'))
				delete (row as unknown as Record<string, unknown>).foodSpend;
		}
	}

	normalizeCareerApplicationsAndTargets(state);

	// Backfill userProfile for existing users
	if (!state.userProfile || typeof state.userProfile !== 'object') {
		state.userProfile = {
			name: '', birthday: '', mbti: '', occupation: '', company: '',
			hometown: '', city: '', college: '', likes: '', activities: '',
			dislikes: '', birthOrder: '', siblings: '', loveLang: '', notes: ''
		};
	} else {
		const p = state.userProfile as unknown as Record<string, string>;
		if (!p.dislikes) p.dislikes = '';
		if (!p.birthOrder) p.birthOrder = '';
		if (!p.siblings) p.siblings = '';
		if (!p.loveLang) p.loveLang = '';
	}
}
