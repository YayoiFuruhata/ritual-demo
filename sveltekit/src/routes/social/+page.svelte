<script lang="ts">
	import { onMount, onDestroy, tick, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/stores';
	import { appState, uiState } from '$lib/stores';
	import type { Person, Letter, TextEntry } from '$lib/types';
	import { ensureBirthdayGoals } from '$lib/features/birthday-goals';
	import { extractInboxItems } from '$lib/features/inbox';
	import PageTitle from '$lib/components/ui/PageTitle.svelte';
	import Button from '$lib/components/ui/Button.svelte';
	import PersonChip from '$lib/components/ui/PersonChip.svelte';
	import Avatar from '$lib/components/ui/Avatar.svelte';
	import SectionLabel from '$lib/components/ui/SectionLabel.svelte';
	import CardHead from '$lib/components/ui/CardHead.svelte';
	import Card from '$lib/components/ui/Card.svelte';
	import Sparkline from '$lib/components/ui/Sparkline.svelte';
	import ProgressBar from '$lib/components/ui/ProgressBar.svelte';
	import type { InboxItem } from '$lib/types/domain';
	import {
		parseVcfAsync,
		buildPreflightSummary,
		buildImportPlan,
		applyImportPlan,
		findDuplicateMatch,
		canonicalizeName,
		clampBirthdayYearNotFuture as ciClampBirthday,
		LIMITS as CI_LIMITS
	} from '$lib/contacts-import-pure';
	import type { VcardCandidate, ParseLimitsHit, ImportToggles } from '$lib/contacts-import-pure';

	type SocialSubtab = 'log' | 'calendar' | 'people' | 'analytics' | 'inbox';
	type PersonBucket = 'close-friends' | 'family' | 'work' | 'other';
	type SocialInteractionType = 'saw' | 'called' | 'texted' | '';
	type PlaceCategory =
		| ''
		| 'home'
		| 'cafe'
		| 'restaurant'
		| 'bar'
		| 'park'
		| 'work'
		| 'outdoors'
		| 'other';
	type LegacyPerson = Person & { relation?: string; color?: string };

	interface PersonFormState {
		name: string;
		email: string;
		occupation: string;
		company: string;
		hometown: string;
		city: string;
		relCat: string;
		contactGoal: string;
		seeGoal: string;
		tags: string;
		college: string;
		relation: string;
		birthday: string;
		birthdayYearUnknown: boolean;
		anniversary: string;
		firstMet: string;
		metThrough: string;
		lastSeen: string;
		lastContacted: string;
		mbti: string;
		likes: string;
		activities: string;
		dislikes: string;
		relStatus: string;
		partnerId: string;
		birthOrder: string;
		siblings: string;
		vibe: string;
		enneagram: string;
	}

	interface PersonFormSections {
		basics: boolean;
		dates: boolean;
		preferences: boolean;
		letters: boolean;
		insights: boolean;
	}

	interface InteractionFormState {
		date: string;
		personIds: string[];
		type: SocialInteractionType;
		rating: number;
		note: string;
		place: string;
		placeCategory: PlaceCategory;
		groupName: string;
	}

	interface LegacySocialEntry {
		personId: string;
		type: SocialInteractionType;
		rating: number;
		note: string;
		sessionId?: string;
		sessionLabel?: string;
		groupName?: string;
		place?: string;
		placeCategory?: PlaceCategory;
		venueKind?: 'food';
		geoLat?: number;
		geoLng?: number;
	}

	interface CalendarEventsPayload {
		events?: Array<{
			id?: string;
			summary?: string;
			start?: string;
			end?: string;
			location?: string;
			sourceCalendarId?: string;
			calendarSummary?: string;
		}>;
		nextPageToken?: string | null;
		window?: { start?: string; end?: string };
		error?: { code?: string; message?: string };
	}

	const SOCIAL_SUBTABS: SocialSubtab[] = ['log', 'inbox', 'calendar', 'people', 'analytics'];
	const SOCIAL_PRIMARY_SUBTABS = ['log', 'calendar', 'people', 'analytics'] as const;
	const RELATIONSHIP_OPTIONS = [
		'Partner',
		'Close Friend',
		'Family',
		'Friend',
		'Coworker',
		'Mentor',
		'Acquaintance'
	];
	const REL_CAT_BUBBLE_ORDER = [
		'Partner',
		'Family',
		'Close Friend',
		'Friend',
		'Acquaintance',
		'Mentor',
		'Coworker'
	];
	const PEOPLE_BUCKET_ORDER: Array<{ id: PersonBucket; label: string }> = [
		{ id: 'close-friends', label: 'Close friends' },
		{ id: 'family', label: 'Family' },
		{ id: 'work', label: 'Work' },
		{ id: 'other', label: 'Other' }
	];
	const PLACE_OPTIONS: Array<{ value: PlaceCategory; label: string }> = [
		{ value: 'home', label: 'Home' },
		{ value: 'restaurant', label: 'Restaurant' },
		{ value: 'bar', label: 'Bar' },
		{ value: 'cafe', label: 'Café' },
		{ value: 'park', label: 'Park' },
		{ value: 'work', label: 'Work' },
		{ value: 'other', label: 'Other' }
	];
	const INTERACTION_LABELS: Record<SocialInteractionType, string> = {
		saw: 'Saw',
		called: 'Called',
		texted: 'Texted',
		'': ''
	};
	const people = $derived(appState.people as unknown as LegacyPerson[]);

	const overdueContactsCount = $derived(getOverduePeople().length);

	const birthdaysSoon30Count = $derived.by(() => {
		const today = new Date();
		return people.filter((p) => {
			if (!p.birthday) return false;
			const bday = p.birthday.slice(5); // MM-DD
			for (let d = 0; d <= 30; d++) {
				const check = new Date(today);
				check.setDate(check.getDate() + d);
				if (check.toISOString().slice(5, 10) === bday) return true;
			}
			return false;
		}).length;
	});

	const touchedThisWeekCount = $derived.by(() => {
		const cutoff = new Date();
		cutoff.setDate(cutoff.getDate() - 7);
		const cutoffStr = cutoff.toISOString().slice(0, 10);
		const seen = new Set<string>();
		const social = appState.social as unknown as Record<string, Array<{ personId?: string }>>;
		for (const [date, entries] of Object.entries(social)) {
			if (!Array.isArray(entries) || date < cutoffStr) continue;
			for (const e of entries) {
				if (e?.personId) seen.add(e.personId);
			}
		}
		return seen.size;
	});
	const currentSubtab = $derived(getSocialSubtab($page.url.searchParams.get('subtab')));
	const socialLogMode = $derived<'log' | 'inbox'>(currentSubtab === 'inbox' ? 'inbox' : 'log');
	const peopleById = $derived.by(() => {
		const map: Record<string, LegacyPerson> = {};
		for (const person of people) {
			map[person.id] = person;
		}
		return map;
	});
	// Groups people by relationship bucket for social tab display
	const groupedPeople = $derived.by(() => {
		const grouped: Record<PersonBucket, LegacyPerson[]> = {
			'close-friends': [],
			family: [],
			work: [],
			other: []
		};

		for (const person of people) {
			grouped[getPersonBucket(person.relCat)].push(person);
		}

		for (const bucket of PEOPLE_BUCKET_ORDER) {
			grouped[bucket.id].sort((a, b) => (a.name || '').localeCompare(b.name || ''));
		}

		return grouped;
	});
	const introCounts = $derived.by(() => {
		const counts: Record<string, number> = {};
		for (const person of people) {
			const introducer = normalizeMetThrough(person.metThrough);
			if (!introducer) continue;
			counts[introducer] = (counts[introducer] ?? 0) + 1;
		}
		return counts;
	});
	// Flattens and sorts all social interactions chronologically for log/calendar
	const chronologicalInteractions = $derived.by(() => {
		const rows: Array<{
			date: string;
			entry: LegacySocialEntry;
			index: number;
			person: LegacyPerson | null;
		}> = [];
		const social = appState.social as unknown as Record<string, LegacySocialEntry[]>;
		for (const [date, entries] of Object.entries(social)) {
			if (!Array.isArray(entries)) continue;
			entries.forEach((entry, index) => {
				if (!entry || !entry.personId) return;
				rows.push({ date, entry, index, person: peopleById[entry.personId] ?? null });
			});
		}
		rows.sort((a, b) => {
			const dateCompare = b.date.localeCompare(a.date);
			if (dateCompare !== 0) return dateCompare;
			return a.index - b.index;
		});
		return rows;
	});
	const selectedDateRows = $derived.by(() =>
		chronologicalInteractions.filter((row) => row.date === selectedDate)
	);

	type RowType = {
		date: string;
		entry: LegacySocialEntry;
		index: number;
		person: LegacyPerson | null;
	};
	interface GroupedSession {
		sessionId: string | undefined;
		rows: RowType[];
		isGroup: boolean;
	}
	const loggedPersonIdsForDay = $derived(new Set(selectedDateRows.map((r) => r.entry.personId)));

	// Groups log rows by sessionId to support group interactions in UI
	const groupedDateRows = $derived.by((): GroupedSession[] => {
		const rows = selectedDateRows;
		const groups: GroupedSession[] = [];
		const sessionMap = new Map<string, GroupedSession>();
		for (const row of rows) {
			const sid = row.entry.sessionId;
			if (sid) {
				let group = sessionMap.get(sid);
				if (!group) {
					group = { sessionId: sid, rows: [], isGroup: true };
					sessionMap.set(sid, group);
					groups.push(group);
				}
				group.rows.push(row);
			} else {
				groups.push({ sessionId: undefined, rows: [row], isGroup: false });
			}
		}
		// uw44: sort each group's rows by relCat importance so the Partner category always leads
		for (const group of groups) {
			if (group.rows.length > 1) {
				group.rows.sort((a, b) => {
					const aRel = a.person?.relCat ?? '';
					const bRel = b.person?.relCat ?? '';
					const ai = REL_CAT_BUBBLE_ORDER.indexOf(aRel);
					const bi = REL_CAT_BUBBLE_ORDER.indexOf(bRel);
					const aRank = ai >= 0 ? ai : REL_CAT_BUBBLE_ORDER.length;
					const bRank = bi >= 0 ? bi : REL_CAT_BUBBLE_ORDER.length;
					if (aRank !== bRank) return aRank - bRank;
					return (a.person?.name ?? '').localeCompare(b.person?.name ?? '');
				});
			}
		}
		return groups;
	});
	// Derives analytics for each person: frequency, overdue status, and relationship health
	const analyticsRows = $derived.by(() =>
		[...people]
			.map((person) => {
				const stats = deriveInteractionStats(person.id);
				return {
					person,
					...stats,
					status: relationshipStatus(stats.lastContactDays),
					contactOverdue: isGoalOverdue(person.contactGoal, stats.lastCalledTextedDays),
					seeOverdue: isGoalOverdue(person.seeGoal, stats.lastSeenDays)
				};
			})
			.sort(
				(a, b) =>
					b.totalInteractions - a.totalInteractions ||
					(a.person.name || '').localeCompare(b.person.name || '')
			)
	);

	// Aggregates social analytics for dashboard: totals, breakdowns, quiet people, mix bars
	const analyticsDashboard = $derived.by(() => {
		const social = appState.social as unknown as Record<string, LegacySocialEntry[]>;
		const todayD = new Date(`${todayKey()}T12:00:00`);
		let rangeEnd = todayD;
		const rangeStart = new Date(todayD);
		if (analyticsRange === 'week') rangeStart.setDate(rangeStart.getDate() - 6);
		else if (analyticsRange === 'month') {
			rangeStart.setDate(1);
		} else if (analyticsRange === 'year') {
			rangeStart.setMonth(0);
			rangeStart.setDate(1);
		} else if (analyticsRange === 'custom') {
			if (analyticsCustomStart) {
				const cs = new Date(analyticsCustomStart + 'T12:00:00');
				if (!isNaN(cs.getTime())) rangeStart.setTime(cs.getTime());
				else rangeStart.setDate(1);
			} else rangeStart.setDate(1);
			if (analyticsCustomEnd) {
				const ce = new Date(analyticsCustomEnd + 'T12:00:00');
				if (!isNaN(ce.getTime()) && ce <= todayD) rangeEnd = ce;
			}
		}
		const today = rangeEnd;
		const rangeStartKey = rangeStart.toISOString().slice(0, 10);
		const rangeEndKey = today.toISOString().slice(0, 10);
		const rangeDays = Math.max(
			1,
			Math.round((today.getTime() - rangeStart.getTime()) / 86400000) + 1
		);
		let totalInteractions = 0;
		let ratingSum = 0;
		let ratingCount = 0;
		let noteCount = 0;
		let sawCount = 0,
			calledCount = 0,
			textedCount = 0;
		let sawRatingSum = 0,
			sawRatingN = 0,
			calledRatingSum = 0,
			calledRatingN = 0;
		let textedNoteCount = 0;
		const uniquePeople = new Set<string>();
		const sessionIds = new Set<string>();
		let groupSessionCount = 0;
		const personFreq: Record<string, number> = {};
		const catFreq: Record<string, number> = {};
		const dailyCounts: Record<string, number> = {};
		const placeCounts: Record<string, number> = {};
		const countedPlaceKeys = new Set<string>();
		const countedFoodKeys = new Set<string>();
		let placedOutings = 0,
			foodVenueOutings = 0;
		const contactedIds = new Set<string>();
		for (const [date, entries] of Object.entries(social)) {
			const dayKey = String(date).slice(0, 10);
			if (dayKey < rangeStartKey || dayKey > rangeEndKey || !Array.isArray(entries)) continue;
			for (const entry of entries) {
				if (!entry?.personId) continue;
				totalInteractions++;
				uniquePeople.add(entry.personId);
				contactedIds.add(entry.personId);
				personFreq[entry.personId] = (personFreq[entry.personId] ?? 0) + 1;
				if (entry.rating > 0) {
					ratingSum += entry.rating;
					ratingCount++;
				}
				if (entry.note?.trim()) noteCount++;
				if (entry.sessionId && !sessionIds.has(entry.sessionId)) {
					sessionIds.add(entry.sessionId);
					groupSessionCount++;
				}
				// Channel breakdown
				const method = (entry.type || 'saw').toLowerCase();
				if (method === 'saw' || method === 'in-person') {
					sawCount++;
					if (entry.rating > 0) {
						sawRatingSum += entry.rating;
						sawRatingN++;
					}
				} else if (method === 'called' || method === 'call') {
					calledCount++;
					if (entry.rating > 0) {
						calledRatingSum += entry.rating;
						calledRatingN++;
					}
				} else if (method === 'texted' || method === 'text') {
					textedCount++;
					if (entry.note?.trim()) textedNoteCount++;
				}
				// RelCat frequency
				const person = peopleById[entry.personId];
				if (person) {
					const cat = (person.relCat || 'Other').trim();
					catFreq[cat] = (catFreq[cat] ?? 0) + 1;
				}
				// Daily counts for sparkline
				dailyCounts[dayKey] = (dailyCounts[dayKey] ?? 0) + 1;
				// Place/food tracking (dedupe group sessions by sessionId so one session counts once)
				const place = (entry.place || '').trim();
				if (method === 'saw') {
					const dedupeBase = entry.sessionId
						? `sess:${entry.sessionId}`
						: `row:${dayKey}:${entry.personId}`;
					if (place) {
						const placeKey = `${dedupeBase}:place:${place.toLowerCase()}`;
						if (!countedPlaceKeys.has(placeKey)) {
							countedPlaceKeys.add(placeKey);
							placedOutings++;
							placeCounts[place] = (placeCounts[place] ?? 0) + 1;
						}
					}
					const isFood =
						entry.venueKind === 'food' ||
						entry.placeCategory === 'restaurant' ||
						entry.placeCategory === 'cafe';
					if (isFood) {
						const foodKey = `${dedupeBase}:food`;
						if (!countedFoodKeys.has(foodKey)) {
							countedFoodKeys.add(foodKey);
							foodVenueOutings++;
						}
					}
				}
			}
		}
		// Group session avg size
		const sessionSizes: Record<string, Set<string>> = {};
		for (const [date, entries] of Object.entries(social)) {
			const dayKey = String(date).slice(0, 10);
			if (dayKey < rangeStartKey || dayKey > rangeEndKey || !Array.isArray(entries)) continue;
			for (const entry of entries) {
				if (!entry?.sessionId || !entry?.personId) continue;
				if (!sessionSizes[entry.sessionId]) sessionSizes[entry.sessionId] = new Set();
				sessionSizes[entry.sessionId].add(entry.personId);
			}
		}
		const avgGroupSize =
			groupSessionCount >= 3
				? Math.round(
						Object.values(sessionSizes).reduce((s, set) => s + set.size, 0) / groupSessionCount
					)
				: null;
		// Goal health (all-time, not range-filtered)
		let healthTotal = 0;
		let healthOnTrack = 0;
		for (const p of people) {
			const hasGoal = goalToDays(p.seeGoal) !== null || goalToDays(p.contactGoal) !== null;
			if (!hasGoal) continue;
			healthTotal++;
			const stats = deriveInteractionStats(p.id);
			const seeOk = !isGoalOverdue(p.seeGoal, stats.lastSeenDays);
			const contactOk = !isGoalOverdue(p.contactGoal, stats.lastCalledTextedDays);
			if (seeOk && contactOk) healthOnTrack++;
		}
		const healthPct = healthTotal ? Math.round((healthOnTrack / healthTotal) * 100) : null;
		// Top people by frequency
		const topPeople = Object.entries(personFreq)
			.sort(([, a], [, b]) => b - a)
			.slice(0, 5)
			.map(([pid, count]) => ({ person: peopleById[pid], count }))
			.filter((r) => r.person);
		const avgRating = ratingCount ? Math.round((ratingSum / ratingCount) * 10) / 10 : null;
		const notesRate = totalInteractions ? Math.round((noteCount / totalInteractions) * 100) : 0;

		// Quiet people (0 interactions this period)
		const quietPeople = people
			.filter((p) => !contactedIds.has(p.id) && REL_CAT_BUBBLE_ORDER.includes(p.relCat))
			.map((p) => {
				const stats = deriveInteractionStats(p.id);
				const hasGoal = goalToDays(p.seeGoal) !== null || goalToDays(p.contactGoal) !== null;
				const over =
					isGoalOverdue(p.seeGoal, stats.lastSeenDays) ||
					isGoalOverdue(p.contactGoal, stats.lastCalledTextedDays);
				return { person: p, lastDays: stats.lastContactDays, hasGoal, over };
			})
			// njxv: exclude people with no interaction logged ever (unless they have a goal)
			.filter((item) => item.lastDays !== null || item.hasGoal)
			.sort(
				(a, b) =>
					(b.over ? 1 : 0) - (a.over ? 1 : 0) ||
					(b.hasGoal ? 1 : 0) - (a.hasGoal ? 1 : 0) ||
					(b.lastDays ?? 9999) - (a.lastDays ?? 9999)
			);
		const quietUncategorized = people.filter(
			(p) => !contactedIds.has(p.id) && !REL_CAT_BUBBLE_ORDER.includes(p.relCat)
		).length;

		// Relationship mix bars
		const catEntries = Object.entries(catFreq).sort(([catA, countA], [catB, countB]) => {
			const oa = REL_CAT_BUBBLE_ORDER.indexOf(catA);
			const idxA = oa < 0 ? 1000 : oa;
			const ob = REL_CAT_BUBBLE_ORDER.indexOf(catB);
			const idxB = ob < 0 ? 1000 : ob;
			if (idxA !== idxB) return idxA - idxB;
			return countB - countA;
		});
		const maxCatCount = catEntries.length ? catEntries[0][1] : 1;
		const relMix = catEntries.map(([cat, count]) => ({
			cat,
			count,
			pct: totalInteractions ? Math.round((count / totalInteractions) * 100) : 0,
			barPct: Math.round((count / maxCatCount) * 100)
		}));
		// Imbalance alerts
		const relAlerts: string[] = [];
		const catsWithGoals = new Map<string, number>();
		for (const p of people) {
			if (goalToDays(p.seeGoal) !== null || goalToDays(p.contactGoal) !== null) {
				const cat = (p.relCat || 'Other').trim();
				catsWithGoals.set(cat, (catsWithGoals.get(cat) ?? 0) + 1);
			}
		}
		for (const [cat, goalCount] of catsWithGoals) {
			if (!catFreq[cat] && cat !== 'Other')
				relAlerts.push(
					`No ${cat} time logged ${analyticsRange === 'year' ? 'this year' : 'this month'} — ${goalCount} ${goalCount === 1 ? 'person has' : 'people have'} see goals.`
				);
		}

		// Activity sparkline
		const sparkPoints: Array<{ label: string; count: number }> = [];
		if (rangeDays > 0) {
			const useWeekly = analyticsRange === 'year';
			if (useWeekly) {
				const weekMap: Record<string, number> = {};
				for (const [date, count] of Object.entries(dailyCounts)) {
					const d = new Date(date + 'T12:00:00');
					const weekStart = new Date(d);
					weekStart.setDate(d.getDate() - d.getDay());
					const wk = weekStart.toISOString().slice(0, 10);
					weekMap[wk] = (weekMap[wk] ?? 0) + count;
				}
				const sorted = Object.entries(weekMap).sort(([a], [b]) => a.localeCompare(b));
				for (const [wk, count] of sorted) sparkPoints.push({ label: wk, count });
			} else {
				const d = new Date(rangeStart);
				while (d <= today) {
					const dk = d.toISOString().slice(0, 10);
					sparkPoints.push({ label: dk, count: dailyCounts[dk] ?? 0 });
					d.setDate(d.getDate() + 1);
				}
			}
		}
		const sparkMax = sparkPoints.reduce((m, p) => Math.max(m, p.count), 1);
		const sparkAvg = sparkPoints.length
			? sparkPoints.reduce((s, p) => s + p.count, 0) / sparkPoints.length
			: 0;

		// Channel percentages
		const sawPct = totalInteractions ? Math.round((sawCount / totalInteractions) * 100) : 0;
		const calledPct = totalInteractions ? Math.round((calledCount / totalInteractions) * 100) : 0;
		const textedPct = totalInteractions ? Math.round((textedCount / totalInteractions) * 100) : 0;

		// Top places
		const topPlaces = Object.entries(placeCounts)
			.sort(([, a], [, b]) => b - a)
			.slice(0, 10)
			.map(([name, count]) => ({ name, count }));

		// Highest-rated people (2+ rated interactions in range, sorted by avg rating)
		const personRatings: Record<string, { sum: number; n: number }> = {};
		for (const [date, entries] of Object.entries(social)) {
			const dayKey = String(date).slice(0, 10);
			if (dayKey < rangeStartKey || dayKey > rangeEndKey || !Array.isArray(entries)) continue;
			for (const entry of entries) {
				if (!entry?.personId || !entry.rating || entry.rating <= 0) continue;
				if (!personRatings[entry.personId]) personRatings[entry.personId] = { sum: 0, n: 0 };
				personRatings[entry.personId].sum += entry.rating;
				personRatings[entry.personId].n++;
			}
		}
		const highestRated = Object.entries(personRatings)
			.filter(([, r]) => r.n >= 2)
			.map(([pid, r]) => ({
				person: peopleById[pid],
				avg: Math.round((r.sum / r.n) * 10) / 10,
				count: r.n
			}))
			.filter((r) => r.person)
			.sort((a, b) => b.avg - a.avg || b.count - a.count)
			.slice(0, 8);

		// Cadence people (2+ touchpoints in range, sorted by frequency)
		const cadencePeople = Object.entries(personFreq)
			.filter(([, count]) => count >= 2)
			.map(([pid, count]) => {
				const person = peopleById[pid];
				if (!person) return null;
				const stats = deriveInteractionStats(pid);
				const freq = rangeDays > 0 ? Math.round(rangeDays / count) : null;
				return { person, count, freq, lastDays: stats.lastContactDays };
			})
			.filter(Boolean)
			.sort((a, b) => b!.count - a!.count)
			.slice(0, 8) as Array<{
			person: LegacyPerson;
			count: number;
			freq: number | null;
			lastDays: number | null;
		}>;

		return {
			totalInteractions,
			uniquePeople: uniquePeople.size,
			rangeDays,
			avgRating,
			ratingCount,
			notesRate,
			groupSessionCount,
			avgGroupSize,
			healthPct,
			healthOnTrack,
			healthTotal,
			topPeople,
			sawCount,
			calledCount,
			textedCount,
			sawPct,
			calledPct,
			textedPct,
			sawRatingAvg: sawRatingN ? Math.round((sawRatingSum / sawRatingN) * 10) / 10 : null,
			calledRatingAvg: calledRatingN
				? Math.round((calledRatingSum / calledRatingN) * 10) / 10
				: null,
			textedNoteCount,
			textedNotePct: textedCount ? Math.round((textedNoteCount / textedCount) * 100) : 0,
			quietPeople,
			quietUncategorized,
			relMix,
			relAlerts,
			sparkPoints,
			sparkMax,
			sparkAvg,
			placedOutings,
			foodVenueOutings,
			topPlaces,
			catFreq,
			personFreq,
			highestRated,
			cadencePeople
		};
	});
	const calendarCells = $derived.by(() =>
		buildCalendarCells(calendarMonth, calendarTypeFilter, calendarPersonFilter)
	);
	const calendarYearCells = $derived.by(() => {
		if (!calendarYearView) return [];
		return Array.from({ length: 12 }, (_, i) => {
			const m = `${calendarYear}-${String(i + 1).padStart(2, '0')}`;
			return {
				month: m,
				label: new Date(calendarYear, i, 1).toLocaleDateString(undefined, {
					month: 'short',
					year: 'numeric'
				}),
				cells: buildCalendarCells(m, calendarTypeFilter, calendarPersonFilter)
			};
		});
	});
	const initialSocialDate = isDateKey(uiState.socialDate) ? uiState.socialDate : todayKey();

	let editorOpen = $state(false);
	let viewingPersonId = $state<string | null>(null);
	let personDetailTab = $state<'profile' | 'insights'>('profile');
	let personDetailBlurbOpen = $state(true);
	let personDetailNarrativeOpen = $state(true);
	let personDetailActiveChip = $state<string | null>('Synthesis');
	let importNotice = $state('');
	let editingPersonId = $state<string | null>(null);
	let deleteCandidateId = $state<string | null>(null);
	let personForm = $state(createEmptyPersonForm());
	let personLetterDraft = $state({
		date: '',
		occasion: '',
		type: '' as Letter['type'] | '',
		typeNote: '',
		text: ''
	});
	let letterGuidanceRequested = $state(false);
	let personFormSections = $state<PersonFormSections>({
		basics: false,
		dates: false,
		preferences: false,
		letters: false,
		insights: false
	});
	let insightsBlurbOpen = $state(false);
	let insightsNarrativeOpen = $state(false);
	/** Active personality chip for toggleable sub-bubble UX (7xc6) */
	let activePersonalityChip = $state<string | null>(null);
	/** Structured sibling counts for w6o0 */
	let personSibSisters = $state(0);
	let personSibBrothers = $state(0);
	let personSibHalf = $state(0);
	let selectedDate = $state(initialSocialDate);
	let calendarMonth = $state(initialSocialDate.slice(0, 7));
	let calendarTypeFilter = $state<'all' | SocialInteractionType>('all');
	let calendarPersonFilter = $state<string[]>([]);
	let calendarPersonPickerOpen = $state(false);
	let calendarPersonQuery = $state('');
	let calendarYearView = $state(false);
	let calendarYear = $state(Number(initialSocialDate.slice(0, 4)));
	let calendarEventSelectedPeople = $state<Record<string, Set<string>>>({});
	let socialHistorySubtab = $state<'calendar' | 'log'>('calendar');
	let interactionForm = $state(createEmptyInteractionForm(initialSocialDate));
	let peopleSearch = $state('');
	let peopleSearchFocused = $state(false);
	let deleteInteractionRef = $state<{ date: string; index: number; sessionId?: string } | null>(
		null
	);
	let editingInteractionRef = $state<{ date: string; index: number } | null>(null);
	let dupeWarning = $state<{ names: string; type: string; date: string } | null>(null);
	let allPeopleSearch = $state('');
	let socialLettersQuery = $state('');
	let overdueOpen = $state(false);
	let birthdayGoalConfirm = $state<{ personId: string; name: string; dateKey: string } | null>(
		null
	);
	let categoryOpen = $state<Record<string, boolean>>({});
	// tmiy: multi-select for bulk editing
	let bulkSelectMode = $state(false);
	let bulkSelected = $state<Set<string>>(new Set());
	let bulkEditField = $state('');
	let bulkEditValue = $state('');
	let bulkEdits = $state<Array<{ field: string; value: string }>>([]);
	let peopleViewMode = $state<'list' | 'met-history' | 'met-network' | 'letters'>('list');
	let logComposerMode = $state<'none' | 'individual' | 'group'>('none');
	let analyticsRange = $state<'week' | 'month' | 'year' | 'custom'>('month');
	let analyticsTab = $state<'summary' | 'people' | 'patterns'>('summary');
	let analyticsCustomStart = $state('');
	let analyticsCustomEnd = $state('');
	let showAllQuietPeople = $state(false);
	let showAllEveryonePeople = $state(false);
	let everyoneSearch = $state('');
	let metThroughSearch = $state('');
	let metThroughDropdownOpen = $state(false);
	let birthdayMonth = $state('');
	let birthdayDay = $state('');
	let birthdayMDText = $state('');
	let mbtiQuery = $state('');
	let mbtiDropdownOpen = $state(false);
	// Met history filters (72zb)
	let metHistorySort = $state<'newest' | 'oldest'>('oldest');
	let metHistoryCatFilter = $state('');
	let metHistorySearch = $state('');
	let calendarAuthPoll: number | null = null;

	onDestroy(() => {
		if (calendarAuthPoll) {
			clearInterval(calendarAuthPoll);
			calendarAuthPoll = null;
		}
	});

	function syncBirthdayFromMonthDay(): void {
		if (birthdayMonth && birthdayDay) {
			personForm.birthday = `0000-${birthdayMonth}-${birthdayDay}`;
		} else {
			personForm.birthday = '';
		}
	}

	const MONTHS_SHORT: Record<string, string> = {
		jan: '01',
		feb: '02',
		mar: '03',
		apr: '04',
		may: '05',
		jun: '06',
		jul: '07',
		aug: '08',
		sep: '09',
		oct: '10',
		nov: '11',
		dec: '12'
	};

	function syncBirthdayFromMDText(text: string): void {
		birthdayMDText = text;
		const t = text.trim();
		if (!t) {
			personForm.birthday = '';
			return;
		}
		// Try mm/dd or mm-dd numeric
		let m = t.match(/^(\d{1,2})[\/\-](\d{1,2})$/);
		if (m) {
			personForm.birthday = `0000-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
			return;
		}
		// Try "Apr 15" or "April 15"
		m = t.match(/^([a-zA-Z]+)\s+(\d{1,2})$/);
		if (m) {
			const mon = MONTHS_SHORT[m[1].toLowerCase().slice(0, 3)];
			if (mon) {
				personForm.birthday = `0000-${mon}-${m[2].padStart(2, '0')}`;
				return;
			}
		}
		// Try "15 Apr" or "15 April"
		m = t.match(/^(\d{1,2})\s+([a-zA-Z]+)$/);
		if (m) {
			const mon = MONTHS_SHORT[m[2].toLowerCase().slice(0, 3)];
			if (mon) {
				personForm.birthday = `0000-${mon}-${m[1].padStart(2, '0')}`;
				return;
			}
		}
	}

	function parseBirthdayToMonthDay(bd: string): void {
		const parts = (bd || '').split('-');
		const MONTHS_SHORT_ARR = [
			'Jan',
			'Feb',
			'Mar',
			'Apr',
			'May',
			'Jun',
			'Jul',
			'Aug',
			'Sep',
			'Oct',
			'Nov',
			'Dec'
		];
		if (parts.length >= 3) {
			birthdayMonth = parts[parts.length - 2];
			birthdayDay = parts[parts.length - 1];
			const mIdx = parseInt(birthdayMonth, 10) - 1;
			const mon = MONTHS_SHORT_ARR[mIdx] ?? birthdayMonth;
			birthdayMDText = `${mon} ${parseInt(birthdayDay, 10)}`;
		} else if (parts.length === 2 && /^\d{2}$/.test(parts[0]) && /^\d{2}$/.test(parts[1])) {
			// f7k8: MM-DD format (year-unknown stored after stripping 0000- prefix)
			birthdayMonth = parts[0];
			birthdayDay = parts[1];
			const mIdx = parseInt(birthdayMonth, 10) - 1;
			const mon = MONTHS_SHORT_ARR[mIdx] ?? birthdayMonth;
			birthdayMDText = `${mon} ${parseInt(birthdayDay, 10)}`;
		} else {
			birthdayMonth = '';
			birthdayDay = '';
			birthdayMDText = '';
		}
	}

	// If current city is not NYC, clear contact goal automatically
	$effect(() => {
		const city = personForm.city.trim().toLowerCase();
		if (
			city &&
			city !== 'nyc' &&
			city !== 'new york' &&
			city !== 'new york city' &&
			city !== 'ny'
		) {
			personForm.contactGoal = '';
		}
	});

	const metThroughSuggestions = $derived.by(() => {
		const q = metThroughSearch.trim().toLowerCase();
		if (!q) return [];
		const otherPeople = people.filter((p) => p.id !== editingPersonId);
		return otherPeople.filter((p) => (p.name || '').toLowerCase().includes(q));
	});

	const calendarPeopleFiltered = $derived.by(() => {
		const q = calendarPersonQuery.trim().toLowerCase();
		// Only show results when there's a query or already-selected people to show
		if (!q && calendarPersonFilter.length === 0) return [];
		const sorted = [...people].sort((a, b) => {
			// Selected people always first
			const aSelected = calendarPersonFilter.includes(a.id);
			const bSelected = calendarPersonFilter.includes(b.id);
			if (aSelected !== bSelected) return aSelected ? -1 : 1;
			return (a.name || '').localeCompare(b.name || '');
		});
		if (!q) return sorted.filter((p) => calendarPersonFilter.includes(p.id));
		return sorted.filter((p) => (p.name || '').toLowerCase().includes(q));
	});

	function selectMetThrough(personId: string): void {
		personForm.metThrough = personId;
		const person = people.find((p) => p.id === personId);
		metThroughSearch = person?.name ?? '';
		metThroughDropdownOpen = false;
	}

	function clearMetThrough(): void {
		personForm.metThrough = '';
		metThroughSearch = '';
		metThroughDropdownOpen = false;
	}

	function focusOnMount(node: HTMLElement) {
		node.focus();
	}

	let metThroughQuickAddOpen = $state(false);
	let metThroughQuickAddName = $state('');
	let metThroughAddModalOpen = $state(false);
	let importFileInput = $state<HTMLInputElement | null>(null);
	let partnerSearch = $state('');
	let partnerDropdownOpen = $state(false);
	let quickAddContext = $state<'metThrough' | 'partner'>('metThrough');
	let chipQuickAddModalOpen = $state(false);
	let chipQuickAddName = $state('');
	let chipQuickAddEventNote = $state('');
	let myProfileModalOpen = $state(false);
	let myProfileSection = $state<'profile' | 'insights'>('profile');
	let myProfileAboutOpen = $state(true);
	let myProfileNarrativeOpen = $state(true);
	let myActivePersonalityChip = $state<string | null>(null);
	let myProfileForm = $state({ ...appState.userProfile });
	let myProfileSibSisters = $state(0);
	let myProfileSibBrothers = $state(0);
	let myProfileSibHalf = $state(0);
	function openMyProfile() {
		myProfileForm = {
			...(appState.userProfile || {
				name: '',
				birthday: '',
				mbti: '',
				occupation: '',
				company: '',
				hometown: '',
				city: '',
				college: '',
				likes: '',
				activities: '',
				dislikes: '',
				birthOrder: '',
				siblings: '',
				loveLang: '',
				vibe: '',
				enneagram: '',
				notes: ''
			})
		};
		const parsedMySibs = parseSiblingsString((myProfileForm as any).siblings || '');
		myProfileSibSisters = parsedMySibs.sisters;
		myProfileSibBrothers = parsedMySibs.brothers;
		myProfileSibHalf = parsedMySibs.half;
		myProfileSection = 'profile';
		myProfileAboutOpen = true;
		myProfileNarrativeOpen = true;
		myActivePersonalityChip = 'Synthesis';
		myProfileModalOpen = true;
	}
	function saveMyProfile() {
		(myProfileForm as any).siblings = composeSiblingsString(
			myProfileSibSisters,
			myProfileSibBrothers,
			myProfileSibHalf
		);
		appState.userProfile = { ...myProfileForm };
		myProfileModalOpen = false;
	}
	function cancelMyProfile() {
		myProfileModalOpen = false;
	}

	function openMetThroughQuickAdd(): void {
		quickAddContext = 'metThrough';
		metThroughAddModalOpen = true;
		metThroughQuickAddName = metThroughSearch.trim();
	}

	function openPartnerQuickAdd(): void {
		quickAddContext = 'partner';
		metThroughAddModalOpen = true;
		metThroughQuickAddName = partnerSearch.trim();
	}

	function confirmMetThroughQuickAdd(): void {
		const name = metThroughQuickAddName.trim();
		if (!name) return;
		const id = 'p' + Date.now();
		const newPerson = {
			id,
			name,
			relCat: 'Other',
			contactGoal: '',
			seeGoal: '',
			tags: '',
			relation: '',
			birthday: '',
			email: '',
			metThrough: ''
		} as unknown as LegacyPerson;
		appState.people = [...appState.people, newPerson];
		if (quickAddContext === 'partner') {
			personForm.partnerId = id;
			partnerSearch = name;
		} else {
			personForm.metThrough = id;
			metThroughSearch = name;
		}
		metThroughQuickAddOpen = false;
		metThroughAddModalOpen = false;
		metThroughQuickAddName = '';
	}

	function cancelMetThroughQuickAdd(): void {
		metThroughQuickAddOpen = false;
		metThroughAddModalOpen = false;
		metThroughQuickAddName = '';
	}

	function clearAllPeople(): void {
		const count = people.length;
		if (count === 0) return;
		const confirmed = confirm(
			`Remove all ${count} ${count === 1 ? 'person' : 'people'} from your roster? They will disappear from All people and from pickers. Past days in People → Log are not deleted—open Log on those dates if you need to edit history.`
		);
		if (!confirmed) return;
		appState.people = [];
	}

	const GOAL_LABELS: Record<string, string> = {
		weekly: 'Weekly',
		biweekly: 'Every 2 weeks',
		monthly: 'Monthly',
		quarterly: 'Quarterly',
		space_1m: 'Give space (1 month+)',
		space_2w: 'Space (2 weeks)'
	};

	function suggestedGoalsForRelCat(
		relCat: string
	): { contactGoal: string; seeGoal: string } | null {
		if (!relCat) return null;
		if (relCat === 'Partner') return { contactGoal: 'weekly', seeGoal: 'weekly' };
		if (relCat === 'Close Friend') return { contactGoal: 'biweekly', seeGoal: 'biweekly' };
		if (relCat === 'Family') return { contactGoal: 'biweekly', seeGoal: 'monthly' };
		if (relCat === 'Friend') return { contactGoal: 'monthly', seeGoal: 'monthly' };
		if (relCat === 'Coworker') return { contactGoal: 'quarterly', seeGoal: 'monthly' };
		if (relCat === 'Mentor') return { contactGoal: 'monthly', seeGoal: 'quarterly' };
		if (relCat === 'Acquaintance') return { contactGoal: 'space_1m', seeGoal: 'space_1m' };
		return null;
	}

	const goalSuggestion = $derived(suggestedGoalsForRelCat(personForm.relCat));

	$effect(() => {
		uiState.socialSubtab = currentSubtab;
	});

	$effect(() => {
		uiState.socialDate = selectedDate;
	});

	function createEmptyPersonForm(): PersonFormState {
		return {
			name: '',
			email: '',
			occupation: '',
			company: '',
			hometown: '',
			city: '',
			relCat: '',
			contactGoal: '',
			seeGoal: '',
			tags: '',
			college: '',
			relation: '',
			birthday: '',
			birthdayYearUnknown: false,
			anniversary: '',
			firstMet: '',
			metThrough: '',
			lastSeen: '',
			lastContacted: '',
			mbti: '',
			likes: '',
			activities: '',
			dislikes: '',
			relStatus: '',
			partnerId: '',
			birthOrder: '',
			siblings: '',
			vibe: '',
			enneagram: ''
		};
	}

	function createEmptyInteractionForm(date: string): InteractionFormState {
		return {
			date,
			personIds: [],
			type: '',
			rating: 0,
			note: '',
			place: '',
			placeCategory: '',
			groupName: ''
		};
	}

	function getSocialSubtab(value: string | null): SocialSubtab {
		if (value && SOCIAL_SUBTABS.includes(value as SocialSubtab)) {
			return value as SocialSubtab;
		}
		const fallback = untrack(() => uiState.socialSubtab);
		if (SOCIAL_SUBTABS.includes(fallback as SocialSubtab)) {
			return fallback as SocialSubtab;
		}
		return 'log';
	}

	function setSocialSubtab(subtab: SocialSubtab): void {
		const nextUrl = new URL(resolve('/social'), $page.url);
		nextUrl.searchParams.set('subtab', subtab);
		goto(nextUrl, {
			replaceState: true,
			noScroll: true,
			keepFocus: true
		});
	}

	function todayKey(): string {
		const d = new Date();
		return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
	}

	function isDateKey(value: string): boolean {
		return /^\d{4}-\d{2}-\d{2}$/.test(value);
	}

	function isMonthDayKey(value: string): boolean {
		return /^\d{2}-\d{2}$/.test(value);
	}

	function generateId(prefix: string): string {
		return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
	}

	function getPersonBucket(relCat: string): PersonBucket {
		const normalized = relCat.trim().toLowerCase();
		if (normalized.includes('partner') || normalized.includes('close')) return 'close-friends';
		if (normalized.includes('family')) return 'family';
		if (
			normalized.includes('work') ||
			normalized.includes('cowork') ||
			normalized.includes('mentor') ||
			normalized.includes('colleague')
		) {
			return 'work';
		}
		if (normalized.includes('friend')) return 'close-friends';
		return 'other';
	}

	function normalizeMetThrough(value: string): string {
		const trimmed = value.trim();
		if (!trimmed || trimmed === 'self') return '';
		return trimmed;
	}

	function formatBirthday(value: string): string {
		if (!value) return 'Not saved';
		if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
			const date = new Date(`${value}T12:00:00`);
			return date.toLocaleDateString(undefined, {
				month: 'short',
				day: 'numeric',
				year: 'numeric'
			});
		}
		if (isMonthDayKey(value)) {
			const [m, d] = value.split('-').map((x) => Number(x));
			const date = new Date(2000, m - 1, d, 12, 0, 0, 0);
			if (!Number.isNaN(date.getTime())) {
				return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
			}
		}
		return value;
	}

	function formatLongDate(value: string): string {
		if (!isDateKey(value)) return value || 'Undated';
		const date = new Date(`${value}T12:00:00`);
		return date.toLocaleDateString(undefined, {
			weekday: 'short',
			month: 'short',
			day: 'numeric',
			year: 'numeric'
		});
	}

	function formatShortDate(value: string): string {
		if (!isDateKey(value)) return value || '—';
		const date = new Date(`${value}T12:00:00`);
		return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
	}

	function initials(name: string): string {
		const rawBits = String(name || '')
			.trim()
			.split(/\s+/)
			.filter(Boolean);
		if (!rawBits.length) return '?';
		// Skip single-letter tokens (middle initials like "S.") to get meaningful initials
		const bits = rawBits.filter((w) => w.replace(/[^A-Za-z]/g, '').length > 1);
		if (bits.length >= 2)
			return `${bits[0].slice(0, 1)}${bits[bits.length - 1].slice(0, 1)}`.toUpperCase();
		if (bits.length === 1 && rawBits.length >= 2)
			return `${rawBits[0].slice(0, 1)}${rawBits[rawBits.length - 1].slice(0, 1)}`.toUpperCase();
		if (bits.length === 1) return bits[0].slice(0, 1).toUpperCase();
		return rawBits[0].slice(0, 1).toUpperCase();
	}

	function firstName(name: string | undefined | null): string {
		const raw = String(name || '').trim();
		if (!raw) return '?';
		return raw.split(/\s+/)[0];
	}

	const NICKNAME_MAP: Record<string, string[]> = {
		matthew: ['matt'],
		matt: ['matthew'],
		michael: ['mike'],
		mike: ['michael'],
		nicholas: ['nick', 'nico'],
		nick: ['nicholas', 'nico'],
		nico: ['nicholas', 'nick'],
		william: ['will', 'bill', 'billy', 'liam'],
		will: ['william'],
		bill: ['william'],
		billy: ['william'],
		liam: ['william'],
		robert: ['rob', 'bob', 'bobby'],
		rob: ['robert'],
		bob: ['robert'],
		bobby: ['robert'],
		elizabeth: ['liz', 'beth', 'eliza', 'lizzy'],
		liz: ['elizabeth'],
		beth: ['elizabeth'],
		eliza: ['elizabeth'],
		jennifer: ['jen', 'jenny'],
		jen: ['jennifer'],
		jenny: ['jennifer'],
		katherine: ['kate', 'kathy', 'kat'],
		kate: ['katherine'],
		kathy: ['katherine'],
		kat: ['katherine'],
		christopher: ['chris'],
		chris: ['christopher'],
		benjamin: ['ben'],
		ben: ['benjamin'],
		alexander: ['alex'],
		alex: ['alexander', 'alexandra'],
		alexandra: ['alex'],
		daniel: ['dan', 'danny'],
		dan: ['daniel'],
		danny: ['daniel'],
		jonathan: ['jon', 'john'],
		jon: ['jonathan'],
		john: ['jonathan', 'johnny'],
		johnny: ['john'],
		joseph: ['joe', 'joey'],
		joe: ['joseph'],
		joey: ['joseph'],
		samuel: ['sam'],
		sam: ['samuel', 'samantha'],
		samantha: ['sam'],
		thomas: ['tom', 'tommy'],
		tom: ['thomas'],
		tommy: ['thomas'],
		james: ['jim', 'jimmy'],
		jim: ['james'],
		jimmy: ['james'],
		timothy: ['tim'],
		tim: ['timothy'],
		stephen: ['steve'],
		steve: ['stephen', 'steven'],
		steven: ['steve'],
		anthony: ['tony'],
		tony: ['anthony'],
		patricia: ['pat', 'patty'],
		pat: ['patricia', 'patrick'],
		patrick: ['pat'],
		margaret: ['maggie', 'meg'],
		maggie: ['margaret'],
		meg: ['margaret'],
		victoria: ['vicky', 'tori'],
		vicky: ['victoria'],
		tori: ['victoria'],
		natasha: ['tasha', 'nat'],
		tasha: ['natasha'],
		nat: ['natasha', 'natalie'],
		natalie: ['nat'],
		jessica: ['jess'],
		jess: ['jessica'],
		andrew: ['andy', 'drew'],
		andy: ['andrew'],
		drew: ['andrew'],
		richard: ['rick', 'rich', 'dick'],
		rick: ['richard'],
		rich: ['richard'],
		david: ['dave'],
		dave: ['david'],
		edward: ['ed', 'ted', 'eddie'],
		ed: ['edward'],
		ted: ['edward', 'theodore'],
		eddie: ['edward'],
		theodore: ['ted', 'theo'],
		theo: ['theodore'],
		catherine: ['cat', 'cathy'],
		cat: ['catherine'],
		cathy: ['catherine'],
		rebecca: ['becca', 'becky'],
		becca: ['rebecca'],
		becky: ['rebecca'],
		suzanne: ['sue', 'suzy'],
		sue: ['suzanne', 'susan'],
		suzy: ['suzanne'],
		susan: ['sue']
	};

	function extractNamesFromEventTitle(summary: string): string[] {
		const raw = String(summary || '').trim();
		if (raw.length < 2) return [];
		const rawN = raw.replace(/^\([^)]*\)\s*/, '').replace(/^[^A-Za-z]+/, '') || raw;
		const out: string[] = [];
		const seen = new Set<string>();
		const push = (segment: string): void => {
			const cleaned = String(segment || '')
				.replace(/^[\s\-–—:;.,]+|[\s\-–—:;.,!。]+$/g, '')
				.trim();
			if (!cleaned || cleaned.length > 80) return;
			const words = cleaned.split(/\s+/).filter(Boolean).slice(0, 4);
			if (!words.length) return;
			const label = words.join(' ');
			const key = label.toLowerCase();
			if (seen.has(key)) return;
			seen.add(key);
			out.push(label);
		};
		const tailWith = rawN.match(/\b(?:with|w\/|w)\s+(.+)$/i);
		if (tailWith) {
			const chunk = tailWith[1].trim();
			for (const part of chunk.split(/\s*,\s*|\s*;\s*|\s*&\s*|\s+and\s+|\s*\+\s*/i)) {
				// Trim leading "and", "or", "but" etc. that might remain after splitting
				// e.g. "Friend A, Friend B, and Friend C" splits to ["Friend A", "Friend B", "and Friend C"]
				const partTrimmed = part.replace(/^\s*(?:and|or|but|plus|with)\s+/i, '').trim();
				// Also split on ". " between names (e.g. "Friend A. Friend B. Friend C")
				// but NOT on middle initials like "S." (single letter before period)
				const subparts = partTrimmed.split(/(?<=[A-Za-z]{2,})\.\s+(?=[A-Z])/);
				for (const sp of subparts) push(sp);
			}
		}
		const pair = rawN.match(
			/^([A-Za-z][A-Za-z.\-']+(?:\s+[A-Za-z][A-Za-z.\-']+)?)\s+(?:and|&)\s+([A-Za-z][A-Za-z.\-']+(?:\s+[A-Za-z][A-Za-z.\-']+)?)$/i
		);
		if (pair) {
			push(pair[1]);
			push(pair[2]);
		}
		// scoj: fallback — extract capitalized words not in stop-list when no patterns matched
		const STOP = new Set([
			'dinner',
			'lunch',
			'coffee',
			'party',
			'meeting',
			'birthday',
			'bday',
			'brunch',
			'going',
			'away',
			'farewell',
			'happy',
			'hour',
			'night',
			'morning',
			'afternoon',
			'evening',
			'appointment',
			'call',
			'zoom',
			'video',
			'chat',
			'drinks',
			'breakfast',
			'catch',
			'grab',
			'with',
			'and',
			'the',
			'for',
			'trip',
			'visit',
			'weekend',
			'date',
			'game',
			'concert',
			'show',
			'movie',
			'walk',
			'run',
			'hike',
			'yoga',
			'gym',
			'class',
			'session',
			'soccer',
			'team',
			'women',
			'mens',
			'womens',
			'men',
			'practice',
			'league',
			'tournament',
			'match',
			'rehearsal',
			'workout',
			'club',
			'pickup',
			'scrimmage',
			'training'
		]);
		// Handle slash-separated names: "Friend A/Friend B Going Away Party"
		// Split on "/" and extract only leading name-like words (stop at event words)
		const slashParts = rawN.split(/\s*\/\s*/);
		if (slashParts.length >= 2) {
			for (const part of slashParts) {
				const words = part.split(/\s+/).filter(Boolean);
				const nameWords: string[] = [];
				for (const w of words) {
					const c = w.replace(/'s$/i, '').replace(/[^A-Za-z]/g, '');
					if (!c || c.length < 2) break;
					if (STOP.has(c.toLowerCase())) break;
					if (c[0] !== c[0].toUpperCase()) break;
					nameWords.push(c);
					if (nameWords.length >= 3) break;
				}
				if (nameWords.length) push(nameWords.join(' '));
			}
		}
		if (out.length === 0) {
			const words = rawN.split(/\s+/);
			for (const w of words) {
				const clean = w.replace(/'s$/i, '').replace(/[^A-Za-z]/g, '');
				if (clean.length < 3) continue;
				if (clean[0] !== clean[0].toUpperCase()) continue;
				if (STOP.has(clean.toLowerCase())) continue;
				const key = clean.toLowerCase();
				if (!seen.has(key)) {
					seen.add(key);
					out.push(clean);
				}
			}
		}
		return out;
	}

	function relColor(relCat: string | undefined): string {
		const v = String(relCat || '').toLowerCase();
		if (v.includes('partner')) return '#7F77DD';
		if (v.includes('close')) return '#BA7517'; // "Close Friend" — must be before generic 'friend'
		if (v.includes('family')) return '#378ADD';
		if (v.includes('friend')) return '#D4537E';
		if (v.includes('cowork') || v.includes('work')) return '#639922';
		if (v.includes('acquain')) return '#D85A30';
		if (v.includes('mentor')) return '#1D9E75';
		return '#8e8b84';
	}

	function buildMetThroughChain(person: LegacyPerson): string[] {
		const chain = [person.name];
		const seen: Record<string, boolean> = { [person.id]: true };
		let nextId = normalizeMetThrough(person.metThrough);

		while (nextId) {
			if (seen[nextId]) {
				chain.unshift('Cycle detected');
				break;
			}
			seen[nextId] = true;
			const introducer = peopleById[nextId];
			if (!introducer) {
				chain.unshift('Unknown');
				break;
			}
			chain.unshift(introducer.name);
			nextId = normalizeMetThrough(introducer.metThrough);
		}

		if (!normalizeMetThrough(person.metThrough)) {
			chain.unshift('You');
		} else if (chain[0] !== 'Cycle detected' && chain[0] !== 'Unknown') {
			chain.unshift('You');
		}

		return chain;
	}

	function escHtml(value: string): string {
		return String(value)
			.replace(/&/g, '&amp;')
			.replace(/</g, '&lt;')
			.replace(/>/g, '&gt;')
			.replace(/"/g, '&quot;')
			.replace(/'/g, '&#39;');
	}

	type MetTreeNode = {
		name: string;
		kind: 'you' | 'person';
		children: MetTreeNode[];
	};

	function buildMetTree(): MetTreeNode {
		const byId: Record<string, LegacyPerson> = {};
		for (const person of people) {
			if (person?.id) byId[person.id] = person;
		}
		const tree: MetTreeNode = { name: 'You', kind: 'you', children: [] };
		const visited: Record<string, boolean> = {};
		const queue: Array<{ person: LegacyPerson | null; node: MetTreeNode }> = [
			{ person: null, node: tree }
		];
		while (queue.length) {
			const item = queue.shift();
			if (!item) break;
			const parentId = item.person?.id ?? null;
			const childIds = Object.keys(byId).filter((pid) => {
				const p = byId[pid];
				const mt = normalizeMetThrough(p.metThrough);
				if (parentId === null) {
					// At root: show direct contacts (self-met, no metThrough, or unknown introducer)
					if (!mt) return true;
					return !byId[mt]; // broken reference → treat as direct contact
				}
				return mt === parentId;
			});
			for (const childId of childIds) {
				if (visited[childId]) continue;
				visited[childId] = true;
				const child = byId[childId];
				const childNode: MetTreeNode = {
					name: firstName(child.name) || 'Unnamed',
					kind: 'person',
					children: []
				};
				item.node.children.push(childNode);
				queue.push({ person: child, node: childNode });
			}
		}
		// 85o4: hide root-level people who met through you but introduced nobody
		tree.children = tree.children.filter((c) => c.children.length > 0);
		return tree;
	}

	function renderMetTreeHtml(node: MetTreeNode, level = 0): string {
		let html = `<div class="met-tree-node" data-level="${level}">`;
		html += '<div class="met-tree-content">';
		const cls =
			node.kind === 'you' ? 'met-tree-label met-tree-you' : 'met-tree-label met-tree-person';
		html += `<span class="${cls}">${escHtml(node.name)}</span>`;
		html += '</div>';
		if (node.children.length) {
			html += '<div class="met-tree-children">';
			for (const child of node.children) {
				html += renderMetTreeHtml(child, level + 1);
			}
			html += '</div>';
		}
		html += '</div>';
		return html;
	}

	function letterPreviewText(text: string): string {
		const cleaned = String(text || '')
			.trim()
			.replace(/\s+/g, ' ');
		if (cleaned.length <= 150) return cleaned;
		return `${cleaned.slice(0, 147)}...`;
	}

	function personLetters(person: LegacyPerson): Array<LegacyPerson['letters'][number]> {
		return Array.isArray(person.letters) ? person.letters : [];
	}

	function addLetterToVault(): void {
		if (!editingPersonId || !personLetterDraft.text.trim()) return;
		const person = people.find((p) => p.id === editingPersonId);
		if (!person) return;
		if (!Array.isArray(person.letters)) person.letters = [];
		person.letters.push({
			id: generateId('lt'),
			personId: editingPersonId,
			date: personLetterDraft.date || todayKey(),
			occasion: personLetterDraft.occasion.trim(),
			type: (personLetterDraft.type || 'other') as Letter['type'],
			typeNote: personLetterDraft.typeNote.trim(),
			text: personLetterDraft.text.trim(),
			draft: false
		} as any);
		personLetterDraft = { date: '', occasion: '', type: '', typeNote: '', text: '' };
	}

	function deleteLetterFromVault(letterId: string): void {
		if (!editingPersonId) return;
		const person = people.find((p) => p.id === editingPersonId);
		if (!person || !Array.isArray(person.letters)) return;
		person.letters = person.letters.filter((l: any) => l.id !== letterId);
	}

	const peopleLettersRows = $derived.by(() => {
		const rows: Array<{
			person: LegacyPerson;
			letter: LegacyPerson['letters'][number];
			date: string;
			createdAt: number;
		}> = [];
		for (const p of people) {
			for (const letter of personLetters(p)) {
				if (!letter || !String(letter.text || '').trim()) continue;
				rows.push({
					person: p,
					letter,
					date: String(letter.date || ''),
					createdAt:
						typeof (letter as { createdAt?: number }).createdAt === 'number'
							? ((letter as { createdAt?: number }).createdAt as number)
							: 0
				});
			}
		}
		rows.sort((a, b) => {
			if (a.date && b.date && a.date !== b.date) return a.date > b.date ? -1 : 1;
			return b.createdAt - a.createdAt;
		});
		const q = socialLettersQuery.trim().toLowerCase();
		if (!q) return rows;
		return rows.filter((r) => {
			const hay = [r.person.name, r.person.relCat, r.letter.occasion, r.letter.text]
				.join(' ')
				.toLowerCase();
			return hay.includes(q);
		});
	});

	function openNewPerson(): void {
		editingPersonId = null;
		personForm = createEmptyPersonForm();
		personFormSections.basics = false;
		personFormSections.dates = false;
		personFormSections.preferences = false;
		personFormSections.letters = false;
		personFormSections.insights = false;
		insightsBlurbOpen = false;
		insightsNarrativeOpen = false;
		metThroughSearch = '';
		birthdayMonth = '';
		birthdayDay = '';
		birthdayMDText = '';
		personSibSisters = 0;
		personSibBrothers = 0;
		personSibHalf = 0;
		editorOpen = true;
		importNotice = '';
		deleteCandidateId = null;
		uiState.editPersonId = null;
		viewingPersonId = null;
		setSocialSubtab('people');
	}

	function openNewPersonFromChip(name: string, eventNote = ''): void {
		chipQuickAddName = name.trim();
		chipQuickAddEventNote = eventNote;
		chipQuickAddModalOpen = true;
	}

	function confirmChipQuickAdd(): void {
		const name = chipQuickAddName.trim();
		if (!name) return;
		const id = generateId('p');
		const newPerson: LegacyPerson = {
			id,
			name,
			relCat: 'Other',
			email: '',
			birthday: '',
			anniversary: '',
			firstMet: '',
			lastSeen: '',
			lastContacted: '',
			metThrough: '',
			tags: '',
			likes: '',
			activities: '',
			dislikes: '',
			giftIdeas: '',
			giftIdeasGenerated: '',
			mbti: '',
			seeGoal: '',
			contactGoal: '',
			letters: [],
			relation: ''
		} as any;
		(newPerson as any).occupation = '';
		(newPerson as any).company = '';
		(newPerson as any).hometown = '';
		(newPerson as any).city = '';
		(newPerson as any).college = '';
		(newPerson as any).relStatus = '';
		(newPerson as any).partnerId = '';
		(newPerson as any).partnerName = '';
		(newPerson as any).birthOrder = '';
		(newPerson as any).siblings = '';
		(newPerson as any).vibe = '';
		appState.people = [...appState.people, newPerson];
		const eventNote = chipQuickAddEventNote;
		chipQuickAddModalOpen = false;
		chipQuickAddName = '';
		chipQuickAddEventNote = '';
		// Immediately start a log session for the newly added person
		interactionForm = {
			...createEmptyInteractionForm(selectedDate),
			personIds: [id],
			note: eventNote
		};
		logComposerMode = 'individual';
		tick().then(() =>
			document
				.getElementById('log-composer-anchor')
				?.scrollIntoView({ behavior: 'smooth', block: 'start' })
		);
	}

	function cancelChipQuickAdd(): void {
		chipQuickAddModalOpen = false;
		chipQuickAddName = '';
	}

	function openEditPerson(person: LegacyPerson): void {
		editingPersonId = person.id;
		personForm = {
			name: person.name,
			email: person.email || '',
			occupation: (person as any).occupation || '',
			company: (person as any).company || '',
			hometown: (person as any).hometown || '',
			city: (person as any).city || '',
			relCat: person.relCat || 'Other',
			contactGoal: person.contactGoal || '',
			seeGoal: person.seeGoal || '',
			tags: Array.isArray(person.tags)
				? (person.tags as unknown as string[]).join(', ')
				: person.tags || '',
			college: (person as any).college || '',
			relation: person.relation || '',
			birthday: person.birthday || '',
			birthdayYearUnknown:
				isMonthDayKey(person.birthday || '') || /^0000-\d{2}-\d{2}$/.test(person.birthday || ''),
			anniversary: person.anniversary || '',
			firstMet: person.firstMet || '',
			metThrough: normalizeMetThrough(person.metThrough || ''),
			lastSeen: person.lastSeen || '',
			lastContacted: person.lastContacted || '',
			mbti: person.mbti || '',
			likes: person.likes || '',
			activities: person.activities || '',
			dislikes: person.dislikes || '',
			relStatus: (person as any).relStatus || '',
			partnerId: (person as any).partnerId || '',
			birthOrder: (person as any).birthOrder || '',
			siblings: (person as any).siblings || '',
			vibe: (person as any).vibe || '',
			enneagram: (person as any).enneagram || ''
		};
		personFormSections.basics = false;
		personFormSections.dates = false;
		personFormSections.preferences = false;
		personFormSections.letters = false;
		personFormSections.insights = false;
		insightsBlurbOpen = false;
		insightsNarrativeOpen = false;
		const mtId = normalizeMetThrough(person.metThrough || '');
		const mtPerson = mtId ? people.find((p) => p.id === mtId) : null;
		metThroughSearch = mtPerson?.name ?? (mtId === 'self' ? 'On my own' : '');
		const ptId = (person as any).partnerId || '';
		const ptPerson = ptId ? people.find((p) => p.id === ptId) : null;
		partnerSearch = ptPerson?.name ?? (person as any).partnerName ?? '';
		parseBirthdayToMonthDay(person.birthday || '');
		// w6o0: parse structured sibling counts
		const parsedSibs = parseSiblingsString((person as any).siblings || '');
		personSibSisters = parsedSibs.sisters;
		personSibBrothers = parsedSibs.brothers;
		personSibHalf = parsedSibs.half;
		editorOpen = true;
		deleteCandidateId = null;
		importNotice = '';
		uiState.editPersonId = person.id;
		setSocialSubtab('people');
	}

	function closeEditor(): void {
		editorOpen = false;
		editingPersonId = null;
		personForm = createEmptyPersonForm();
		uiState.editPersonId = null;
	}

	function togglePersonFormSection(section: keyof PersonFormSections): void {
		personFormSections[section] = !personFormSections[section];
	}

	function jumpToPersonFormSection(section: 'basics' | 'dates' | 'preferences' | 'letters'): void {
		personFormSections.basics = section === 'basics';
		personFormSections.dates = section === 'dates';
		personFormSections.preferences = section === 'preferences';
		personFormSections.letters = section === 'letters';
		tick().then(() => {
			const container = document.querySelector(
				'.modal-scrim .person-form-editorial'
			) as HTMLElement | null;
			const el = container?.querySelector(`.person-form-section.is-open`) as HTMLElement | null;
			if (container && el) {
				container.scrollTo({ top: el.offsetTop - container.offsetTop, behavior: 'smooth' });
			}
		});
	}
	function savePerson(): void {
		const name = personForm.name.trim();
		if (!name) return;

		// xqva: warn if a person with similar name already exists (new person only)
		if (!editingPersonId) {
			const nameLower = name.toLowerCase();
			const dupe = people.find((p) => {
				const pName = (p.name || '').toLowerCase();
				return (
					pName === nameLower ||
					(pName.split(' ')[0] === nameLower.split(' ')[0] &&
						pName.split(' ').pop() === nameLower.split(' ').pop() &&
						nameLower.includes(' '))
				);
			});
			if (
				dupe &&
				!confirm(`A person named "${dupe.name}" already exists. Create another contact anyway?`)
			) {
				return;
			}
		}

		const relCat = personForm.relCat.trim() || 'Other';
		const birthdayRaw = personForm.birthday.trim();
		const birthday = personForm.birthdayYearUnknown
			? isDateKey(birthdayRaw)
				? birthdayRaw.slice(5)
				: birthdayRaw
			: birthdayRaw;
		const relation = personForm.relation.trim();
		const metThrough = normalizeMetThrough(personForm.metThrough);

		if (editingPersonId) {
			const existing = people.find((person) => person.id === editingPersonId);
			if (!existing) return;
			existing.name = name;
			existing.relCat = relCat;
			existing.email = personForm.email.trim();
			(existing as any).occupation = personForm.occupation.trim();
			(existing as any).company = personForm.company.trim();
			(existing as any).hometown = personForm.hometown.trim();
			(existing as any).city = personForm.city.trim();
			existing.birthday = birthday;
			existing.anniversary = personForm.anniversary.trim();
			existing.firstMet = personForm.firstMet.trim();
			existing.metThrough = metThrough;
			existing.relation = relation;
			existing.tags = personForm.tags.trim();
			(existing as any).college = personForm.college.trim();
			existing.mbti = personForm.mbti.trim();
			existing.seeGoal = personForm.seeGoal as LegacyPerson['seeGoal'];
			existing.contactGoal = personForm.contactGoal as LegacyPerson['contactGoal'];
			existing.likes = personForm.likes.trim();
			existing.activities = personForm.activities.trim();
			existing.dislikes = personForm.dislikes.trim();
			(existing as any).relStatus = personForm.relStatus;
			(existing as any).partnerId = personForm.partnerId || '';
			(existing as any).partnerName = personForm.partnerId ? '' : partnerSearch.trim();
			(existing as any).birthOrder = personForm.birthOrder || '';
			(existing as any).siblings = composeSiblingsString(
				personSibSisters,
				personSibBrothers,
				personSibHalf
			);
			(existing as any).vibe = personForm.vibe || '';
			(existing as any).enneagram = personForm.enneagram.trim();
			const lastSeenEdit = personForm.lastSeen.trim();
			const lastContactedEdit = personForm.lastContacted.trim();
			if (lastSeenEdit) existing.lastSeen = lastSeenEdit;
			// If lastSeen is set and lastContacted is empty or same as previous, sync it
			existing.lastContacted =
				lastContactedEdit || (lastSeenEdit ? lastSeenEdit : existing.lastContacted);
			if (!Array.isArray(existing.letters)) {
				existing.letters = [];
			}
		} else {
			const newPerson: LegacyPerson = {
				id: generateId('p'),
				name,
				relCat,
				email: personForm.email.trim(),
				birthday,
				anniversary: personForm.anniversary.trim(),
				firstMet: personForm.firstMet.trim(),
				lastSeen: personForm.lastSeen.trim(),
				lastContacted:
					personForm.lastContacted.trim() ||
					(personForm.lastSeen.trim() ? personForm.lastSeen.trim() : ''),
				metThrough,
				tags: personForm.tags.trim(),
				likes: personForm.likes.trim(),
				activities: personForm.activities.trim(),
				dislikes: personForm.dislikes.trim(),
				giftIdeas: '',
				giftIdeasGenerated: '',
				mbti: personForm.mbti.trim(),
				seeGoal: personForm.seeGoal as LegacyPerson['seeGoal'],
				contactGoal: personForm.contactGoal as LegacyPerson['contactGoal'],
				letters: [],
				relation
			} as any;
			(newPerson as any).occupation = personForm.occupation.trim();
			(newPerson as any).company = personForm.company.trim();
			(newPerson as any).hometown = personForm.hometown.trim();
			(newPerson as any).city = personForm.city.trim();
			(newPerson as any).college = personForm.college.trim();
			(newPerson as any).relStatus = personForm.relStatus;
			(newPerson as any).partnerId = personForm.partnerId || '';
			(newPerson as any).partnerName = personForm.partnerId ? '' : partnerSearch.trim();
			(newPerson as any).birthOrder = personForm.birthOrder || '';
			(newPerson as any).siblings = composeSiblingsString(
				personSibSisters,
				personSibBrothers,
				personSibHalf
			);
			(newPerson as any).vibe = personForm.vibe || '';
			(newPerson as any).enneagram = personForm.enneagram.trim();
			people.push(newPerson);
		}

		// Sync partner link: if person A sets partnerId=B, update B.partnerId=A and relStatus
		const savedId = editingPersonId || people[people.length - 1]?.id;
		const savedRelStatus = personForm.relStatus;
		const savedPartnerId = personForm.partnerId || '';
		if (savedId && savedPartnerId) {
			const partner = people.find((p) => p.id === savedPartnerId);
			if (partner) {
				(partner as any).partnerId = savedId;
				if (savedRelStatus) (partner as any).relStatus = savedRelStatus;
				if (partner.relCat !== 'Partner') partner.relCat = 'Partner';
			}
		} else if (savedId && !savedPartnerId) {
			// Cleared partner — remove back-link from old partner
			const oldPartner = people.find((p) => (p as any).partnerId === savedId);
			if (oldPartner) {
				(oldPartner as any).partnerId = '';
				(oldPartner as any).relStatus = '';
			}
		}

		closeEditor();
	}

	function requestDelete(personId: string): void {
		deleteCandidateId = personId;
	}

	// tmiy: bulk edit functions
	function toggleBulkSelect(personId: string): void {
		const next = new Set(bulkSelected);
		if (next.has(personId)) next.delete(personId);
		else next.add(personId);
		bulkSelected = next;
	}

	// gv5n: select all people in a category
	function selectAllInCategory(catPeople: LegacyPerson[]): void {
		bulkSelectMode = true;
		const next = new Set(bulkSelected);
		for (const p of catPeople) next.add(p.id);
		bulkSelected = next;
	}

	function applyBulkEdit(): void {
		if (!bulkSelected.size) return;
		// Queue current field+value if set
		const pendingEdits = [...bulkEdits];
		if (bulkEditField && bulkEditValue.trim()) {
			pendingEdits.push({ field: bulkEditField, value: bulkEditValue.trim() });
		}
		if (!pendingEdits.length) return;
		for (const pid of bulkSelected) {
			const person = people.find((p) => p.id === pid);
			if (!person) continue;
			for (const { field, value } of pendingEdits) {
				(person as any)[field] = value;
			}
		}
		bulkSelected = new Set();
		bulkEditField = '';
		bulkEditValue = '';
		bulkEdits = [];
		bulkSelectMode = false;
	}

	function addBulkEditField(): void {
		if (!bulkEditField || !bulkEditValue.trim()) return;
		// Replace existing edit for same field
		bulkEdits = [
			...bulkEdits.filter((e) => e.field !== bulkEditField),
			{ field: bulkEditField, value: bulkEditValue.trim() }
		];
		bulkEditField = '';
		bulkEditValue = '';
	}

	function cancelDelete(): void {
		deleteCandidateId = null;
	}

	function confirmDelete(): void {
		if (!deleteCandidateId) return;
		const index = people.findIndex((person) => person.id === deleteCandidateId);
		if (index === -1) return;
		people.splice(index, 1);
		for (const person of people) {
			if (normalizeMetThrough(person.metThrough) === deleteCandidateId) {
				person.metThrough = '';
			}
		}
		if (editingPersonId === deleteCandidateId) {
			closeEditor();
		}
		if (viewingPersonId === deleteCandidateId) {
			viewingPersonId = null;
		}
		deleteCandidateId = null;
	}

	interface ContactsImportState {
		open: boolean;
		step: number;
		fileName: string;
		parseError: string;
		parseBusy: boolean;
		candidates: VcardCandidate[] | null;
		included: boolean[] | null;
		limits: ParseLimitsHit | null;
		toggles: ImportToggles;
		duplicateBulk: 'update' | 'create' | 'skip';
		rowAction: Record<number, { action: string; targetId?: string }>;
		applyError: string;
		successStats: { created: number; updated: number; skipped: number } | null;
		applying: boolean;
		autoSkippedDupStep: boolean;
		bulkDefaults: { relCat: string; hometown: string; city: string; college: string };
	}

	let contactsImport = $state<ContactsImportState | null>(null);

	function ciReset(): void {
		contactsImport = {
			open: false,
			step: 1,
			fileName: '',
			parseError: '',
			parseBusy: false,
			candidates: null,
			included: null,
			limits: null,
			toggles: { importNames: true, importBirthdays: true, importOrgTags: true },
			duplicateBulk: 'update',
			rowAction: {},
			applyError: '',
			successStats: null,
			applying: false,
			autoSkippedDupStep: false,
			bulkDefaults: { relCat: '', hometown: '', city: '', college: '' }
		};
	}

	function triggerVCardImport(): void {
		ciReset();
		contactsImport!.open = true;
	}

	function ciCancel(): void {
		ciReset();
	}

	function ciPickFile(): void {
		importFileInput?.click();
	}

	async function ciOnFileChosen(event: Event): Promise<void> {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		input.value = '';
		if (!contactsImport) return;
		if (contactsImport.parseBusy || contactsImport.applying) return;

		if (file.size > CI_LIMITS.MAX_FILE_BYTES) {
			contactsImport.parseError =
				'This file is larger than 12 MB. Export a smaller group from Contacts or split the file.';
			return;
		}

		contactsImport.fileName = file.name || 'contacts.vcf';
		contactsImport.parseError = '';
		contactsImport.parseBusy = true;
		contactsImport.candidates = null;
		contactsImport.included = null;

		try {
			const text = await file.text();
			const res = await parseVcfAsync(text, {
				onProgress: (_done, _total) => {
					// progress is shown via parseBusy indicator
				}
			});
			contactsImport.parseBusy = false;
			contactsImport.candidates = res.candidates;
			contactsImport.limits = res.limits || null;
			contactsImport.included = res.candidates.map((c) => !!c.importable);
			contactsImport.rowAction = {};
		} catch (err) {
			contactsImport.parseBusy = false;
			contactsImport.parseError = "Couldn't read this file. Try another .vcf export.";
		}
	}

	function ciDuplicateIndices(): number[] {
		if (!contactsImport?.candidates || !contactsImport?.included) return [];
		const cand = contactsImport.candidates;
		const inc = contactsImport.included;
		const out: number[] = [];
		for (let i = 0; i < cand.length; i++) {
			if (inc[i] === false) continue;
			if (!cand[i].importable) continue;
			const m = findDuplicateMatch(
				appState.people as any[],
				canonicalizeName(cand[i].displayName),
				cand[i].birthday
			);
			if (m) out.push(i);
		}
		return out;
	}

	function ciBuildDecisions(): Record<number, { action: string; targetId?: string }> {
		if (!contactsImport?.candidates || !contactsImport?.included) return {};
		const cand = contactsImport.candidates;
		const inc = contactsImport.included;
		const d: Record<number, { action: string; targetId?: string }> = {};
		for (let i = 0; i < cand.length; i++) {
			if (inc[i] === false) continue;
			if (!cand[i].importable) continue;
			const match = findDuplicateMatch(
				appState.people as any[],
				canonicalizeName(cand[i].displayName),
				cand[i].birthday
			);
			const ra = contactsImport.rowAction[i];
			const bulk = contactsImport.duplicateBulk || 'update';
			if (!match) {
				d[i] = { action: 'create' };
				continue;
			}
			const action = ra?.action ? ra.action : bulk;
			d[i] = { action, targetId: ra?.targetId ?? match.id };
		}
		return d;
	}

	function ciStep2ImpactLine(): string {
		if (!contactsImport?.candidates || !contactsImport?.included) return '';
		const cand = contactsImport.candidates;
		const inc = contactsImport.included;
		const decisions = ciBuildDecisions() as any;
		const plan = buildImportPlan(
			cand,
			appState.people as any[],
			inc,
			contactsImport.toggles,
			decisions
		);
		let sel = 0,
			creatable = 0,
			updatable = 0,
			skipped = 0;
		for (const op of plan.operations) {
			if (op.type === 'create') creatable++;
			else if (op.type === 'update') updatable++;
			else if (op.type === 'skip') skipped++;
		}
		for (let j = 0; j < inc.length; j++) {
			if (inc[j] !== false && cand[j]?.importable) sel++;
		}
		return `With current choices: ${sel} selected, ${creatable} new, ${updatable} update(s), ${skipped} skipped.`;
	}

	function ciGoToStep2(): void {
		if (!contactsImport) return;
		contactsImport.step = 2;
	}

	function ciGoToStep3(): void {
		if (!contactsImport) return;
		contactsImport.step = 3;
	}

	function ciGoToStep4(): void {
		if (!contactsImport) return;
		contactsImport.step = 4;
		// skip duplicate step if no duplicates
		if (ciDuplicateIndices().length === 0) {
			contactsImport.step = 5;
			contactsImport.autoSkippedDupStep = true;
		}
	}

	function ciGoToStep5(): void {
		if (!contactsImport) return;
		contactsImport.step = 5;
	}

	function ciBack(): void {
		if (!contactsImport) return;
		if (contactsImport.step === 5 && contactsImport.autoSkippedDupStep) {
			contactsImport.step = 3;
			contactsImport.autoSkippedDupStep = false;
		} else if (contactsImport.step > 1) {
			contactsImport.step -= 1;
		}
	}

	function ciApply(): void {
		if (!contactsImport || contactsImport.applying) return;
		contactsImport.applyError = '';
		const cand = contactsImport.candidates || [];
		const inc = contactsImport.included || [];
		const decisions = ciBuildDecisions() as any;
		const plan = buildImportPlan(
			cand,
			appState.people as any[],
			inc,
			contactsImport.toggles,
			decisions
		);
		contactsImport.applying = true;
		try {
			const beforeIds = new Set((appState.people as any[]).map((p: any) => p.id));
			const out = applyImportPlan(appState.people as any[], plan, {
				clampBirthdayYearNotFuture: ciClampBirthday,
				generateId: () => generateId('p')
			});
			const bd = contactsImport.bulkDefaults;
			const hasBulk = bd.relCat || bd.hometown || bd.city || bd.college;
			if (hasBulk) {
				const updated = (out.people as any[]).map((p: any) => {
					if (beforeIds.has(p.id)) return p;
					return {
						...p,
						...(bd.relCat && !p.relCat ? { relCat: bd.relCat } : {}),
						...(bd.hometown && !p.hometown ? { hometown: bd.hometown } : {}),
						...(bd.city && !p.city ? { city: bd.city } : {}),
						...(bd.college && !p.college ? { college: bd.college } : {})
					};
				});
				appState.people = updated as unknown as typeof appState.people;
			} else {
				appState.people = out.people as unknown as typeof appState.people;
			}
			contactsImport.successStats = out.stats;
			contactsImport.step = 6;
		} catch (err) {
			contactsImport.applyError = String((err as Error)?.message || err || 'Import failed.');
		} finally {
			contactsImport.applying = false;
		}
	}

	function recreateBirthdayGoal(personId: string, birthdayDate: string): void {
		const bdYear = birthdayDate.split('-')[0];
		const flag = `${personId}:birthday:${bdYear}`;
		const person = (appState.people as any[]).find((p: any) => p.id === personId);
		if (!person) return;

		// Check if goal already exists for this key
		if ((appState.goals as any[]).some((g: any) => g.importantDateKey === flag)) {
			goto('/goals');
			return;
		}

		const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
		const bd = person.birthday || '';
		const isYearKnown = /^\d{4}-\d{2}-\d{2}$/.test(bd) && parseInt(bd.split('-')[0]) >= 1900;
		const targetYear = parseInt(bdYear);
		const birthYear = isYearKnown ? parseInt(bd.split('-')[0]) : null;
		const age = birthYear ? targetYear - birthYear : null;
		const ordSuf = (n: number) => {
			const s = ['th', 'st', 'nd', 'rd'];
			const v = n % 100;
			return n + (s[(v - 20) % 10] || s[v] || s[0]);
		};
		const label = age ? `${ordSuf(age)} Birthday` : 'Birthday';

		const todayStr = new Date().toISOString().slice(0, 10);
		const prepDate14 = (() => {
			const d = new Date(`${birthdayDate}T12:00:00`);
			d.setDate(d.getDate() - 14);
			return d.toISOString().slice(0, 10);
		})();
		const prepDate = prepDate14 < todayStr ? todayStr : prepDate14;

		const newGoal = {
			id: uid(),
			name: `${person.name} — ${label}`,
			deadline: birthdayDate,
			category: 'c4',
			color: 0,
			done: false,
			peopleTagged: [personId],
			importantDateKey: flag,
			subtasks: [
				{
					id: uid(),
					name: 'Get gift',
					status: 'not-started',
					notes: '',
					deadline: prepDate,
					subtasks: [],
					personIds: [personId]
				},
				{
					id: uid(),
					name: 'Write birthday letter',
					status: 'not-started',
					notes: '',
					deadline: prepDate,
					subtasks: [],
					personIds: [personId]
				},
				{
					id: uid(),
					name: 'Call / send birthday text',
					status: 'not-started',
					notes: '',
					deadline: birthdayDate,
					subtasks: [],
					personIds: [personId]
				}
			]
		};

		(appState.goals as any[]).push(newGoal);
		const flags = { ...((appState as any).importantDateGoalCreated ?? {}) };
		flags[flag] = true;
		(appState as any).importantDateGoalCreated = flags;
		goto(`/goals?highlight=${newGoal.id}`);
	}

	function filteredPeopleForLog(): LegacyPerson[] {
		const query = peopleSearch.trim().toLowerCase();
		const sorted = [...people].sort((a, b) => {
			const ai = REL_CAT_BUBBLE_ORDER.indexOf(a.relCat);
			const aIdx = ai >= 0 ? ai : REL_CAT_BUBBLE_ORDER.length;
			const bi = REL_CAT_BUBBLE_ORDER.indexOf(b.relCat);
			const bIdx = bi >= 0 ? bi : REL_CAT_BUBBLE_ORDER.length;
			if (aIdx !== bIdx) return aIdx - bIdx;
			return (a.name || '').localeCompare(b.name || '');
		});
		if (!query) return sorted;
		return sorted.filter((person) => filterPeopleBySearch(person, query));
	}

function sortPersonIdsByImportance(personIds: string[]): string[] {
	const deduped = [...new Set(personIds)].filter((personId) => !!peopleById[personId]);
	return deduped.sort((aId, bId) => {
		const a = peopleById[aId];
		const b = peopleById[bId];
		const ai = REL_CAT_BUBBLE_ORDER.indexOf(a?.relCat || '');
		const bi = REL_CAT_BUBBLE_ORDER.indexOf(b?.relCat || '');
		const aRank = ai >= 0 ? ai : REL_CAT_BUBBLE_ORDER.length;
		const bRank = bi >= 0 ? bi : REL_CAT_BUBBLE_ORDER.length;
		if (aRank !== bRank) return aRank - bRank;
		return (a?.name || '').localeCompare(b?.name || '');
	});
}

	function setSelectedDate(date: string): void {
		const nextDate = isDateKey(date) ? date : todayKey();
		// k3fg: discard any in-progress log entry when the user navigates to a different date
		if (logComposerMode !== 'none') {
			logComposerMode = 'none';
			interactionForm = createEmptyInteractionForm(nextDate);
		}
		selectedDate = nextDate;
		interactionForm.date = nextDate;
		if (!nextDate.startsWith(calendarMonth)) {
			calendarMonth = nextDate.slice(0, 7);
		}
		maybeAutoFetchCalendarPreview();
	}

	function shiftSelectedDate(days: number): void {
		const d = new Date(`${selectedDate}T12:00:00`);
		d.setDate(d.getDate() + days);
		setSelectedDate(d.toISOString().slice(0, 10));
	}

	function selectedDateHeading(): string {
		if (selectedDate === todayKey()) return 'Today';
		const now = new Date();
		const yesterday = new Date(now);
		yesterday.setDate(yesterday.getDate() - 1);
		if (selectedDate === yesterday.toISOString().slice(0, 10)) return 'Yesterday';
		const tomorrow = new Date(now);
		tomorrow.setDate(tomorrow.getDate() + 1);
		if (selectedDate === tomorrow.toISOString().slice(0, 10)) return 'Tomorrow';
		return formatLongDate(selectedDate);
	}

	function ritualLocalApiBase(): string {
		const override = (globalThis as { __RITUAL_LOCAL_API_BASE__?: string })
			.__RITUAL_LOCAL_API_BASE__;
		if (typeof override === 'string' && override.trim()) return override.replace(/\/$/, '');
		return '/api/local';
	}

	function calendarPreviewWindowFor(dateKey: string): { start: string; end: string } {
		// Widened window from -3/+4 to -7/+7 (kbjf): the previous range was too
		// narrow to reliably grab "yesterday" / "two days ago" events when the
		// centerKey was set on today and the user navigated backwards. Asking
		// Google for a full fortnight is still cheap and ensures any nearby day
		// the user might pick is already in the cache.
		const center = new Date(`${dateKey}T12:00:00`);
		const start = new Date(center);
		start.setDate(start.getDate() - 7);
		start.setHours(0, 0, 0, 0);
		const end = new Date(center);
		end.setDate(end.getDate() + 7);
		end.setHours(0, 0, 0, 0);
		return { start: start.toISOString(), end: end.toISOString() };
	}

	function calendarDateKeyFromStart(start: string): string {
		if (!start) return '';
		if (/^\d{4}-\d{2}-\d{2}$/.test(start)) return start;
		const d = new Date(start);
		if (Number.isNaN(d.getTime())) return '';
		// Use local date (not UTC) to avoid timezone shifting evening events to the next day
		const yyyy = d.getFullYear();
		const mm = String(d.getMonth() + 1).padStart(2, '0');
		const dd = String(d.getDate()).padStart(2, '0');
		return `${yyyy}-${mm}-${dd}`;
	}

	function shiftDateKey(dateKey: string, days: number): string {
		if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return '';
		const d = new Date(`${dateKey}T12:00:00`);
		if (Number.isNaN(d.getTime())) return '';
		d.setDate(d.getDate() + days);
		return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
	}

	function eventOverlapsDateKey(
		ev: { start?: string; end?: string },
		targetDateKey: string
	): boolean {
		const startStr = String(ev.start || '');
		const endStr = String(ev.end || '');
		if (!startStr) return false;
		const startKey = calendarDateKeyFromStart(startStr);
		if (!startKey) return false;
		if (startKey === targetDateKey) return true;
		const isAllDay = /^\d{4}-\d{2}-\d{2}$/.test(startStr);
		let rangeEnd = endStr ? calendarDateKeyFromStart(endStr) : startKey;
		if (!rangeEnd) rangeEnd = startKey;
		if (isAllDay && endStr) rangeEnd = shiftDateKey(rangeEnd, -1) || startKey;
		return targetDateKey >= startKey && targetDateKey <= rangeEnd;
	}

	const calendarEventsWithParsedNamesForSelectedDay = $derived.by(() => {
		const selected = calendarEventsForSelectedDay;
		if (!selected.length) return [];
		const rosterFirstByNorm = new Map<string, LegacyPerson>();
		for (const p of people) {
			const first = firstName(p.name).toLowerCase();
			if (first && !rosterFirstByNorm.has(first)) rosterFirstByNorm.set(first, p);
		}
		return selected.map((ev) => {
			const names = extractNamesFromEventTitle(ev.summary || '')
				.map((n) => n.trim())
				.filter(Boolean);
			const chips: Array<{ id: string | null; name: string; relCat: string }> = [];
			const seen = new Set<string>();
			for (const name of names) {
				const key = name.toLowerCase();
				if (seen.has(key)) continue;
				seen.add(key);
				const first = firstName(name).toLowerCase();
				let match = rosterFirstByNorm.get(first);
				if (!match) {
					const variants = NICKNAME_MAP[first];
					if (variants) {
						for (const v of variants) {
							match = rosterFirstByNorm.get(v);
							if (match) break;
						}
					}
				}
				chips.push({
					id: match?.id || null,
					name: match?.name || name,
					relCat: match?.relCat || 'Other'
				});
			}
			// Also match roster names found as whole words in the event title
			const titleLower = (ev.summary || '').toLowerCase();
			for (const [first, p] of rosterFirstByNorm) {
				if (first.length < 3) continue; // skip very short names to avoid false matches
				const nameLower = p.name.toLowerCase();
				if (seen.has(nameLower) || seen.has(first)) continue;
				if (
					new RegExp(`\\b${first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(titleLower)
				) {
					seen.add(nameLower);
					seen.add(first);
					chips.push({ id: p.id, name: p.name, relCat: p.relCat || 'Other' });
				}
			}
			return { ev, chips };
		});
	});

	const calendarEventsForSelectedDay = $derived.by(() =>
		(uiState.calendarPreviewEvents || []).filter((ev) => eventOverlapsDateKey(ev, selectedDate))
	);

	function formatCalendarWhen(ev: { start?: string; end?: string }): string {
		const s = String(ev.start || '');
		const e = String(ev.end || '');
		if (!s) return '';
		if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return `${s} (all day)`;
		const sd = new Date(s);
		if (Number.isNaN(sd.getTime())) return s;
		const ed = e ? new Date(e) : null;
		const startLabel = sd.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
		if (!ed || Number.isNaN(ed.getTime())) return startLabel;
		return `${startLabel}–${ed.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
	}

	function fetchCalendarPreview(append = false): void {
		if (uiState.calendarStatus !== 'connected') return;
		const windowRange = calendarPreviewWindowFor(selectedDate);
		const useAppend = append && !!uiState.calendarNextPageToken;
		const params = new URLSearchParams();
		params.set(
			'start',
			useAppend ? uiState.calendarPreviewStartIso || windowRange.start : windowRange.start
		);
		params.set(
			'end',
			useAppend ? uiState.calendarPreviewEndIso || windowRange.end : windowRange.end
		);
		params.set('merged', '1');
		if (useAppend && uiState.calendarNextPageToken)
			params.set('pageToken', uiState.calendarNextPageToken);
		uiState.calendarPreviewLoading = true;
		uiState.calendarPreviewError = '';
		uiState.calendarPreviewErrorCode = '';
		fetch(`${ritualLocalApiBase()}/calendar/events?${params.toString()}`)
			.then((response) => response.json())
			.then((payload: CalendarEventsPayload) => {
				if (payload?.error) {
					uiState.calendarPreviewError =
						payload.error.message || 'Failed to fetch calendar events.';
					uiState.calendarPreviewErrorCode = String(payload.error.code || 'UNKNOWN');
					return;
				}
				const incoming = Array.isArray(payload?.events)
					? payload.events.map((ev) => ({
							id: String(ev.id || generateId('cal_')),
							summary: String(ev.summary || '(No title)'),
							start: String(ev.start || ''),
							end: String(ev.end || ''),
							location: String(ev.location || ''),
							sourceCalendarId: String(ev.sourceCalendarId || ''),
							calendarSummary: String(ev.calendarSummary || '')
						}))
					: [];
				if (useAppend) {
					const byId = new Map((uiState.calendarPreviewEvents || []).map((ev) => [ev.id, ev]));
					for (const ev of incoming) byId.set(ev.id, ev);
					uiState.calendarPreviewEvents = [...byId.values()];
				} else {
					uiState.calendarPreviewEvents = incoming;
				}
				uiState.calendarNextPageToken = String(payload?.nextPageToken || '');
				const startIso = payload?.window?.start || windowRange.start;
				const endIso = payload?.window?.end || windowRange.end;
				uiState.calendarPreviewStartIso = startIso;
				uiState.calendarPreviewEndIso = endIso;
				uiState.calendarPreviewCenterKey = selectedDate;
				uiState.calendarPreviewRangeLabel = `${startIso.slice(0, 10)} → ${endIso.slice(0, 10)}`;
			})
			.catch(() => {
				uiState.calendarPreviewError = 'Could not fetch calendar events.';
				uiState.calendarPreviewErrorCode = 'NETWORK';
			})
			.finally(() => {
				uiState.calendarPreviewLoading = false;
			});
	}

	function fetchCalendarPreviewMore(): void {
		if (!uiState.calendarNextPageToken) return;
		fetchCalendarPreview(true);
	}

	function maybeAutoFetchCalendarPreview(): void {
		if (uiState.calendarStatus !== 'connected') return;
		if (uiState.calendarPreviewLoading) return;
		// kbjf: also re-fetch when the previously cached events do not include
		// the current selectedDate inside their window. The cached window is
		// stored on uiState.calendarPreviewStartIso/EndIso; if the picked day
		// falls outside that range we must refetch even if centerKey happens
		// to equal selectedDate (e.g. after a save/round-trip).
		const startIso = uiState.calendarPreviewStartIso || '';
		const endIso = uiState.calendarPreviewEndIso || '';
		const dayKey = selectedDate;
		const inWindow =
			startIso && endIso && dayKey >= startIso.slice(0, 10) && dayKey <= endIso.slice(0, 10);
		const hasDayMatch = (uiState.calendarPreviewEvents || []).some((ev) =>
			eventOverlapsDateKey(ev, dayKey)
		);
		if (uiState.calendarPreviewCenterKey !== selectedDate || !inWindow || !hasDayMatch) {
			fetchCalendarPreview(false);
		}
	}

	function checkCalendarStatus(): void {
		fetch(`${ritualLocalApiBase()}/calendar/status`)
			.then((response) => response.json())
			.then((payload) => {
				uiState.calendarStatus = payload?.status || 'unknown';
				uiState.calendarCsrf = payload?.csrfToken || '';
				uiState.calendarConnectedAccount = payload?.connectedAccount || '';
				uiState.calendarPreviewError = '';
				uiState.calendarPreviewErrorCode = '';
				if (uiState.calendarStatus === 'connected') maybeAutoFetchCalendarPreview();
			})
			.catch(() => {
				uiState.calendarStatus = 'unknown';
				uiState.calendarPreviewError = 'Could not reach local backend. Is npm start running?';
				uiState.calendarPreviewErrorCode = 'NETWORK';
			});
	}

	function connectCalendar(): void {
		const authUrl = `${ritualLocalApiBase()}/calendar/auth`;
		const popup = window.open(authUrl, 'calendar-auth', 'width=520,height=680');
		if (!popup) {
			uiState.calendarPreviewError = 'Popup blocked. Open calendar auth and then tap Check status.';
			uiState.calendarPreviewErrorCode = 'NETWORK';
			return;
		}
		if (calendarAuthPoll) {
			clearInterval(calendarAuthPoll);
			calendarAuthPoll = null;
		}
		calendarAuthPoll = window.setInterval(() => {
			if (popup.closed) {
				if (calendarAuthPoll) {
					clearInterval(calendarAuthPoll);
					calendarAuthPoll = null;
				}
				checkCalendarStatus();
			}
		}, 1000);
	}

	function disconnectCalendar(): void {
		if (!confirm('Disconnect Google Calendar?')) return;
		fetch(`${ritualLocalApiBase()}/calendar/disconnect`, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'x-ritual-csrf': uiState.calendarCsrf || ''
			},
			credentials: 'same-origin',
			body: '{}'
		})
			.then((response) => response.json())
			.then((payload) => {
				if (payload?.error) {
					uiState.calendarPreviewError = 'Failed to disconnect calendar.';
					uiState.calendarPreviewErrorCode = String(payload.error.code || 'UNKNOWN');
					return;
				}
				uiState.calendarStatus = 'unauthenticated';
				uiState.calendarConnectedAccount = '';
				uiState.calendarPreviewError = '';
				uiState.calendarPreviewErrorCode = '';
				checkCalendarStatus();
			})
			.catch(() => {
				uiState.calendarPreviewError = 'Failed to disconnect calendar.';
				uiState.calendarPreviewErrorCode = 'NETWORK';
			});
	}

	onMount(() => {
		checkCalendarStatus();
		// Handle ?new_person=1 param — auto-open new person form
		if ($page.url.searchParams.get('new_person') === '1') {
			uiState.socialSubtab = 'people';
			tick().then(() => openNewPerson());
		}
		// Handle ?person=<id> param — open person's profile in All People tab
		const personParam = $page.url.searchParams.get('person');
		if (personParam) {
			const target = (appState.people as any[]).find((p: any) => p.id === personParam);
			if (target) {
				tick().then(() => openPersonDetail(target));
			}
		}
		// v4ep: Handle ?date=YYYY-MM-DD param — navigate log to specific date (e.g. from Goals log button)
		const dateParam = $page.url.searchParams.get('date');
		if (dateParam && isDateKey(dateParam)) {
			selectedDate = dateParam;
			calendarMonth = dateParam.slice(0, 7);
			interactionForm = {
				...createEmptyInteractionForm(dateParam),
				personIds: interactionForm.personIds
			};
		}
		// h8nn: Handle ?compose=<personId> param — open the Log composer
		// pre-filled for that person so the Summary Inbox can deep-link
		// from "Reach out to them" straight into the action.
		const composeParam = $page.url.searchParams.get('compose');
		if (composeParam) {
			const target = (appState.people as any[]).find((p: any) => p.id === composeParam);
			if (target) {
				tick().then(() => {
					uiState.socialSubtab = 'log';
					interactionForm = {
						...createEmptyInteractionForm(selectedDate),
						personIds: [target.id],
						type: 'texted'
					};
					logComposerMode = 'individual';
				});
			}
		}
	});

	function toggleInteractionPerson(personId: string): void {
		if (interactionForm.personIds.includes(personId)) {
			interactionForm.personIds = interactionForm.personIds.filter((id) => id !== personId);
			return;
		}
		interactionForm.personIds = [...interactionForm.personIds, personId];
	}

	function ensureSocialBucket(date: string): LegacySocialEntry[] {
		const social = appState.social as unknown as Record<string, LegacySocialEntry[]>;
		if (!Array.isArray(social[date])) {
			social[date] = [];
		}
		return social[date];
	}

	function updatePersonInteractionDates(
		person: LegacyPerson,
		date: string,
		type: SocialInteractionType
	): void {
		person.lastContacted = date;
		if (type === 'saw') {
			person.lastSeen = date;
		}
	}

	function saveInteraction(): void {
		const date = isDateKey(interactionForm.date) ? interactionForm.date : selectedDate;
		const personIds = sortPersonIdsByImportance(interactionForm.personIds);
		if (!personIds.length) return;
		if (logComposerMode === 'group' && personIds.length < 1) {
			alert('Select at least 1 person for the session.');
			return;
		}
		// rv2b: warn if any selected people already have a log for this date+type
		if (!editingInteractionRef && !dupeWarning) {
			const social = appState.social as unknown as Record<string, LegacySocialEntry[]>;
			const existing = Array.isArray(social[date]) ? social[date] : [];
			const type = interactionForm.type || 'saw';
			// Group existing entries into sessions (by sessionId or solo)
			const sessions = new Map<string, Set<string>>();
			for (const e of existing) {
				if (e.type !== type) continue;
				const key = e.sessionId || `solo:${e.personId}`;
				if (!sessions.has(key)) sessions.set(key, new Set());
				sessions.get(key)!.add(e.personId);
			}
			// Warn only if an existing session has the exact same set of people
			const newSet = new Set(personIds);
			let matchedSession = false;
			for (const [, pids] of sessions) {
				if (pids.size === newSet.size && [...pids].every((p) => newSet.has(p))) {
					matchedSession = true;
					break;
				}
			}
			if (matchedSession) {
				const names = personIds.map((pid) => peopleById[pid]?.name || 'Unknown').join(', ');
				dupeWarning = { names, type, date };
				return;
			}
		}
		dupeWarning = null;
		const type = interactionForm.type || 'saw';
		const note = interactionForm.note.trim();
		const place = type === 'saw' ? interactionForm.place.trim() : '';
		const placeCategory = type === 'saw' ? interactionForm.placeCategory : '';
		const rating = type === 'texted' || date > todayKey() ? 0 : interactionForm.rating;
		const sessionId = personIds.length > 1 ? generateId('sess_') : undefined;
		if (editingInteractionRef && personIds.length === 1) {
			const social = appState.social as unknown as Record<string, LegacySocialEntry[]>;
			const oldBucket = social[editingInteractionRef.date];
			if (Array.isArray(oldBucket) && oldBucket[editingInteractionRef.index]) {
				oldBucket.splice(editingInteractionRef.index, 1);
				if (!oldBucket.length) delete social[editingInteractionRef.date];
			}
			const nextBucket = ensureSocialBucket(date);
			nextBucket.push({
				personId: personIds[0],
				type,
				rating,
				note,
				place: place || undefined,
				placeCategory: placeCategory || undefined,
				venueKind: placeCategory === 'restaurant' || placeCategory === 'cafe' ? 'food' : undefined
			});
			const person = peopleById[personIds[0]];
			if (person) updatePersonInteractionDates(person, date, type);
			editingInteractionRef = null;
			setSelectedDate(date);
			interactionForm = createEmptyInteractionForm(selectedDate);
			logComposerMode = 'none';
			return;
		}
		const bucket = ensureSocialBucket(date);

		// TODO: restore the full group-session editing state machine from src/social/social-log.js.
		// Stream C keeps the core flow simple by saving one normalized row per selected person.
		for (const personId of personIds) {
			bucket.push({
				personId,
				type,
				rating,
				note,
				sessionId,
				groupName: interactionForm.groupName.trim() || undefined,
				place: place || undefined,
				placeCategory: placeCategory || undefined,
				venueKind: placeCategory === 'restaurant' || placeCategory === 'cafe' ? 'food' : undefined
			});
			const person = peopleById[personId];
			if (person) {
				updatePersonInteractionDates(person, date, type);
			}
		}

		setSelectedDate(date);
		interactionForm = createEmptyInteractionForm(selectedDate);
		logComposerMode = 'none';
	}

	function startGroupComposer(): void {
		logComposerMode = 'group';
		editingInteractionRef = null;
		interactionForm = createEmptyInteractionForm(selectedDate);
	}

	function startIndividualComposer(): void {
		logComposerMode = 'individual';
		editingInteractionRef = null;
		interactionForm = createEmptyInteractionForm(selectedDate);
	}

	function cancelComposer(): void {
		logComposerMode = 'none';
		editingInteractionRef = null;
		interactionForm = createEmptyInteractionForm(selectedDate);
	}

	function beginEditInteraction(date: string, index: number): void {
		const social = appState.social as unknown as Record<string, LegacySocialEntry[]>;
		const bucket = social[date];
		if (!Array.isArray(bucket) || !bucket[index]) return;
		const entry = bucket[index];
		editingInteractionRef = { date, index };
		setSelectedDate(date);
		tick().then(() => {
			document
				.getElementById('log-composer-anchor')
				?.scrollIntoView({ behavior: 'smooth', block: 'start' });
		});

		// Detect group session: multiple entries share the same sessionId
		const isGroup =
			entry.sessionId && bucket.filter((e) => e.sessionId === entry.sessionId).length > 1;
		if (isGroup) {
			const groupEntries = bucket.filter((e) => e.sessionId === entry.sessionId);
			logComposerMode = 'group';
			interactionForm = {
				date,
				personIds: sortPersonIdsByImportance(groupEntries.map((e) => e.personId).filter(Boolean) as string[]),
				type: entry.type || 'saw',
				rating: entry.rating || 0,
				note: entry.note || '',
				place: entry.place || '',
				placeCategory: entry.placeCategory || '',
				groupName: entry.groupName || entry.sessionLabel || ''
			};
		} else {
			logComposerMode = 'individual';
			interactionForm = {
				date,
				personIds: entry.personId ? [entry.personId] : [],
				type: entry.type || 'saw',
				rating: entry.rating || 0,
				note: entry.note || '',
				place: entry.place || '',
				placeCategory: entry.placeCategory || '',
				groupName: entry.groupName || entry.sessionLabel || ''
			};
		}
	}

	function requestInteractionDelete(date: string, index: number, sessionId?: string): void {
		deleteInteractionRef = { date, index, sessionId };
	}

	function confirmInteractionDelete(): void {
		if (!deleteInteractionRef) return;
		const social = appState.social as unknown as Record<string, LegacySocialEntry[]>;
		const { date, index, sessionId } = deleteInteractionRef;
		// sku8: for group sessions, delete ALL entries with the same sessionId across the date bucket
		if (sessionId) {
			const bucket = social[date];
			if (Array.isArray(bucket)) {
				const newBucket = bucket.filter((e: LegacySocialEntry) => e.sessionId !== sessionId);
				if (newBucket.length) {
					(social as any)[date] = newBucket;
				} else {
					delete social[date];
				}
			}
		} else {
			const bucket = social[date];
			if (!Array.isArray(bucket)) {
				deleteInteractionRef = null;
				return;
			}
			bucket.splice(index, 1);
			if (!bucket.length) delete social[date];
		}
		deleteInteractionRef = null;
	}

	function previousMonth(month: string): string {
		const [yearString, monthString] = month.split('-');
		const year = Number(yearString);
		const monthIndex = Number(monthString) - 1;
		const date = new Date(year, monthIndex - 1, 1);
		return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
	}

	function nextMonth(month: string): string {
		const [yearString, monthString] = month.split('-');
		const year = Number(yearString);
		const monthIndex = Number(monthString) - 1;
		const date = new Date(year, monthIndex + 1, 1);
		return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
	}

	function getHeatLevel(count: number, maxCount: number): number {
		if (count === 0) return 0;
		if (maxCount <= 0) return 1;
		const ratio = count / maxCount;
		if (ratio <= 0.25) return 1;
		if (ratio <= 0.5) return 2;
		if (ratio <= 0.75) return 3;
		return 4;
	}

	function buildCalendarCells(
		month: string,
		typeFilter: 'all' | SocialInteractionType,
		personFilter: string[]
	): Array<{
		date: string;
		dayNumber: number;
		pad: boolean;
		count: number;
		heat: number;
		intSkip: boolean;
		isToday: boolean;
		isFuture: boolean;
		sawCount: number;
		callCount: number;
		textCount: number;
	}> {
		const [yearString, monthString] = month.split('-');
		const year = Number(yearString);
		const monthIndex = Number(monthString) - 1;
		const firstDay = new Date(year, monthIndex, 1);
		const leadingPad = firstDay.getDay();
		const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
		const social = appState.social as unknown as Record<string, LegacySocialEntry[]>;
		const today = todayKey();
		const personSet = personFilter.length > 0 ? new Set(personFilter) : null;

		// Build day counts first to find max — count unique sessions, not individual entries
		const dayCounts: number[] = [];
		for (let d = 1; d <= daysInMonth; d++) {
			const key = `${yearString}-${monthString}-${String(d).padStart(2, '0')}`;
			const entries = Array.isArray(social[key]) ? social[key] : [];
			const filtered = entries.filter((e) => {
				if (typeFilter !== 'all' && e.type !== typeFilter) return false;
				if (personSet && !personSet.has(e.personId)) return false;
				return true;
			});
			// Count unique sessions (entries sharing sessionId = 1 session; no sessionId = 1 each)
			const sessionIds = new Set<string>();
			let soloCount = 0;
			for (const e of filtered) {
				if (e.sessionId) sessionIds.add(e.sessionId);
				else soloCount++;
			}
			dayCounts.push(sessionIds.size + soloCount);
		}
		const maxCount = Math.max(...dayCounts, 0);

		const cells: Array<{
			date: string;
			dayNumber: number;
			pad: boolean;
			count: number;
			heat: number;
			intSkip: boolean;
			isToday: boolean;
			isFuture: boolean;
			sawCount: number;
			callCount: number;
			textCount: number;
		}> = [];

		// Leading pad cells
		for (let i = 0; i < leadingPad; i++) {
			cells.push({
				date: '',
				dayNumber: 0,
				pad: true,
				count: 0,
				heat: 0,
				intSkip: false,
				isToday: false,
				isFuture: false,
				sawCount: 0,
				callCount: 0,
				textCount: 0
			});
		}

		// Day cells
		for (let d = 1; d <= daysInMonth; d++) {
			const key = `${yearString}-${monthString}-${String(d).padStart(2, '0')}`;
			const count = dayCounts[d - 1];
			const allEntries = Array.isArray(social[key]) ? social[key] : [];
			const relevantEntries = allEntries.filter((e) => {
				if (!e?.personId) return false;
				if (personSet && !personSet.has(e.personId)) return false;
				return true;
			});
			const hasAny = relevantEntries.length > 0;
			const sawCount = relevantEntries.filter((e) => e.type === 'saw').length;
			const callCount = relevantEntries.filter((e) => e.type === 'called').length;
			const textCount = relevantEntries.filter((e) => e.type === 'texted').length;
			cells.push({
				date: key,
				dayNumber: d,
				pad: false,
				count,
				heat: getHeatLevel(count, maxCount),
				intSkip: typeFilter !== 'all' && count === 0 && hasAny,
				isToday: key === today,
				isFuture: key > today,
				sawCount,
				callCount,
				textCount
			});
		}

		// Trailing pad cells to complete final row
		const trailing = (7 - (cells.length % 7)) % 7;
		for (let i = 0; i < trailing; i++) {
			cells.push({
				date: '',
				dayNumber: 0,
				pad: true,
				count: 0,
				heat: 0,
				intSkip: false,
				isToday: false,
				isFuture: false,
				sawCount: 0,
				callCount: 0,
				textCount: 0
			});
		}

		return cells;
	}

	function openCalendarDay(date: string): void {
		setSelectedDate(date);
		setSocialSubtab('log');
	}

	// zrwh: zodiac and MBTI personality helpers for enhanced insights
	const ZODIAC = [
		{
			sign: 'Capricorn',
			emoji: '♑',
			m: 1,
			d: 1,
			traits:
				'Capricorns are the ambitious achievers of the zodiac — disciplined, responsible, and driven by long-term goals. They climb steadily and earn respect through quiet persistence rather than flashy displays.'
		},
		{
			sign: 'Aquarius',
			emoji: '♒',
			m: 1,
			d: 20,
			traits:
				"Aquarians march to their own beat — independent thinkers who care deeply about the collective good. They're the visionaries and innovators who see possibilities others miss."
		},
		{
			sign: 'Pisces',
			emoji: '♓',
			m: 2,
			d: 19,
			traits:
				"Pisces are the empaths of the zodiac — deeply compassionate, artistic, and intuitive. They absorb the emotions around them and often express what others feel but can't say."
		},
		{
			sign: 'Aries',
			emoji: '♈',
			m: 3,
			d: 21,
			traits:
				'Aries are the bold initiators — energetic, fearless, and always ready to charge ahead. They have a contagious enthusiasm and the courage to start what others only talk about.'
		},
		{
			sign: 'Taurus',
			emoji: '♉',
			m: 4,
			d: 20,
			traits:
				"Taureans are grounded and reliable — they value stability, loyalty, and the finer things in life. When a Taurus commits, they're in it for the long haul with unwavering dependability."
		},
		{
			sign: 'Gemini',
			emoji: '♊',
			m: 5,
			d: 21,
			traits:
				'Geminis are the communicators — endlessly curious, quick-witted, and adaptable. They can connect with anyone and keep conversations sparkling with their natural charm and intellectual agility.'
		},
		{
			sign: 'Cancer',
			emoji: '♋',
			m: 6,
			d: 21,
			traits:
				'Cancers are the nurturers — deeply intuitive and fiercely protective of those they love. They create safe emotional spaces and remember the little things that make people feel cared for.'
		},
		{
			sign: 'Leo',
			emoji: '♌',
			m: 7,
			d: 23,
			traits:
				"Leos radiate confidence and warmth — natural leaders who light up any room. They're generous with their time and energy, and their loyalty to friends and loved ones is legendary."
		},
		{
			sign: 'Virgo',
			emoji: '♍',
			m: 8,
			d: 23,
			traits:
				'Virgos are the thoughtful perfectionists — analytical, practical, and genuinely helpful. They notice what needs fixing and quietly make everything better with their careful attention to detail.'
		},
		{
			sign: 'Libra',
			emoji: '♎',
			m: 9,
			d: 23,
			traits:
				'Libras are the harmonizers — diplomatic, fair-minded, and deeply social. They see every side of every story and work tirelessly to create balance and beauty in their relationships.'
		},
		{
			sign: 'Scorpio',
			emoji: '♏',
			m: 10,
			d: 23,
			traits:
				'Scorpios are intense and deeply perceptive — they see beneath surfaces and value authenticity above all. Their passion and determination make them powerful allies and transformative forces.'
		},
		{
			sign: 'Sagittarius',
			emoji: '♐',
			m: 11,
			d: 22,
			traits:
				'Sagittarians are the adventurers and philosophers — optimistic, free-spirited, and always seeking the next horizon. They bring humor, honesty, and a sense of wonder to everything they do.'
		},
		{
			sign: 'Capricorn',
			emoji: '♑',
			m: 12,
			d: 22,
			traits:
				'Capricorns are the ambitious achievers of the zodiac — disciplined, responsible, and driven by long-term goals. They climb steadily and earn respect through quiet persistence rather than flashy displays.'
		}
	] as const;

	function getZodiacSign(birthday: string): { sign: string; emoji: string; traits: string } | null {
		// h0vr/m3vl: handle YYYY-MM-DD (3 parts), 0000-MM-DD (3 parts), and legacy MM-DD (2 parts)
		const parts = birthday.split('-');
		let m: number, d: number;
		if (parts.length >= 3) {
			// YYYY-MM-DD or 0000-MM-DD — month at index 1, day at index 2
			m = parseInt(parts[1], 10);
			d = parseInt(parts[2], 10);
		} else if (parts.length === 2) {
			// Legacy MM-DD format without year
			m = parseInt(parts[0], 10);
			d = parseInt(parts[1], 10);
		} else {
			return null;
		}
		if (!m || !d) return null;
		for (let i = ZODIAC.length - 1; i >= 0; i--) {
			const z = ZODIAC[i];
			if (m > z.m || (m === z.m && d >= z.d))
				return { sign: z.sign, emoji: z.emoji, traits: z.traits };
		}
		return null;
	}

	const MBTI_TYPES: Record<
		string,
		{ role: string; traits: string; energy: string; shadow: string; blurb: string }
	> = {
		INTJ: {
			role: 'Architect',
			traits: 'strategic, independent, decisive',
			energy: 'needs space to think',
			shadow:
				'can be dismissive of emotion, overly critical, and cold under stress. When overwhelmed, they may withdraw completely and become rigid in their thinking. Give them space but gently remind them that feelings are valid data too',
			blurb:
				'Architects are masterminds who see the big picture. They build systems in their heads and relentlessly pursue their vision. They value competence and deep knowledge, preferring a few close connections over a wide social network.'
		},
		INTP: {
			role: 'Thinker',
			traits: 'logical, curious, flexible',
			energy: 'energised by ideas and theory',
			shadow:
				'may overthink decisions, procrastinate, and become emotionally detached. Under stress, they retreat into their heads and can appear cold or dismissive. Patience and low-pressure check-ins work better than confrontation',
			blurb:
				'Thinkers are the philosophers of the personality world. They love diving into complex problems and building theoretical frameworks. They value truth over social harmony and often have unconventional perspectives on the world.'
		},
		ENTJ: {
			role: 'Commander',
			traits: 'assertive, organized, visionary',
			energy: 'thrives with challenges and leadership',
			shadow:
				'can steamroll others, be impatient, and prioritize results over feelings. They may become controlling when stressed, struggling to delegate. Remind them that efficiency includes emotional buy-in from others',
			blurb:
				'Commanders are born leaders who see inefficiency and want to fix it. They naturally organize people and resources toward a goal. Their directness and confidence can inspire teams, but they need to remember that not everyone processes at their speed.'
		},
		ENTP: {
			role: 'Debater',
			traits: 'quick-witted, innovative, direct',
			energy: 'loves intellectual sparring',
			shadow:
				'may argue for sport, neglect follow-through, and push boundaries without regard. They can become scattered when chasing too many ideas and dismiss emotional responses as illogical. Ground them by asking what they want to finish, not start',
			blurb:
				"Debaters thrive on mental agility and love exploring ideas from every angle. They're natural devil's advocates who challenge assumptions. Their excitement lies in possibilities, and they often have multiple projects in motion at once."
		},
		INFJ: {
			role: 'Advocate',
			traits: 'insightful, principled, private',
			energy: 'needs deep one-on-one connection',
			shadow:
				'prone to perfectionism, burnout, and shutting others out when overwhelmed. They absorb others\' emotions and may suddenly "door slam" relationships they feel are toxic. Check in on them — they rarely ask for help even when drowning',
			blurb:
				"Advocates are the rarest type — deeply empathetic idealists who feel called to help others. They have rich inner worlds and uncanny intuition about people's true feelings. They seek meaning in everything and often put others' needs before their own."
		},
		INFP: {
			role: 'Mediator',
			traits: 'idealistic, empathetic, creative',
			energy: 'values authenticity in conversations',
			shadow:
				'can be idealistic to a fault, avoid difficult conversations, and dwell in feelings. Under stress, they may spiral into self-doubt or become passive-aggressive rather than direct. A safe space to express feelings without judgment helps them open up',
			blurb:
				'Mediators are gentle, caring individuals guided by strong internal values. They see potential in everyone and everything. Their creativity is fueled by deep emotion, and they often express themselves best through art, writing, or meaningful conversations.'
		},
		ENFJ: {
			role: 'Protagonist',
			traits: 'charismatic, empathetic, organized',
			energy: 'energised by helping others grow',
			shadow:
				"may over-involve in others' lives, neglect own needs, and struggle to say no. They can become manipulative when they believe they know what's best for someone. Encourage them to prioritize their own wellbeing without guilt",
			blurb:
				'Protagonists are natural mentors and motivators who genuinely want to see others succeed. They read rooms effortlessly and often become the emotional anchor of their groups. Their warmth and vision make others feel both supported and inspired.'
		},
		ENFP: {
			role: 'Campaigner',
			traits: 'enthusiastic, creative, sociable',
			energy: 'loves brainstorming and big ideas',
			shadow:
				'can lose focus, overcommit, and leave projects unfinished when excitement fades. They may avoid hard realities by staying relentlessly positive, glossing over problems that need addressing. Gently hold them accountable without crushing their spirit',
			blurb:
				"Campaigners are bright, warm people who see life as full of possibilities. They connect deeply with others through shared enthusiasm and emotional honesty. They're the friends who make everything feel like an adventure worth having."
		},
		ISTJ: {
			role: 'Logistician',
			traits: 'reliable, thorough, practical',
			energy: 'values consistency and tradition',
			shadow:
				"may be inflexible, resistant to change, and overly rigid when rules are bent. Under stress, they double down on control and may become critical of those who don't follow established procedures. Show them that new approaches can preserve what they value",
			blurb:
				'Logisticians are the reliable backbone of any group. They believe in doing things right, honoring commitments, and maintaining order. Their word is their bond, and they show love through steady, dependable actions rather than grand gestures.'
		},
		ISFJ: {
			role: 'Defender',
			traits: 'loyal, observant, caring',
			energy: 'shows love through acts of service',
			shadow:
				"tends to avoid conflict, overextend for others, and suppress own needs. They may build resentment silently and eventually explode or withdraw. Proactively ask what they need — they won't volunteer it",
			blurb:
				"Defenders are quiet guardians who remember every detail about the people they care about. They show love through thoughtful actions — remembering preferences, anticipating needs, and creating warmth. They're often the glue holding friendships and families together."
		},
		ESTJ: {
			role: 'Executive',
			traits: 'organized, direct, dedicated',
			energy: 'leads with structure and clarity',
			shadow:
				'can be domineering, resistant to new approaches, and overlook emotional needs. They may become harsh or judgmental when their authority is challenged. Approach disagreements with facts and proposed solutions rather than emotional appeals',
			blurb:
				"Executives bring order to chaos and keep everyone on track. They're the planners and organizers who value tradition and responsibility. Their clear communication style and strong work ethic make them dependable leaders in any setting."
		},
		ESFJ: {
			role: 'Consul',
			traits: 'caring, outgoing, loyal',
			energy: 'energised by harmony and community',
			shadow:
				"may seek excessive validation, avoid hard truths, and over-worry about others' opinions. Under stress, they can become gossipy or passive-aggressive instead of addressing issues directly. Reassure them that honest feedback comes from a place of care",
			blurb:
				'Consuls are the hosts and nurturers of the personality world. They create a sense of belonging wherever they go. They remember birthdays, check in on friends, and ensure everyone feels included. Their greatest strength is bringing people together.'
		},
		ISTP: {
			role: 'Virtuoso',
			traits: 'practical, observant, rational',
			energy: 'prefers doing over discussing',
			shadow:
				'can be emotionally unavailable, detached, and resistant to commitment. They may shut down during emotional conversations or use logic to deflect feelings. Give them time to process emotions in their own way — actions often speak louder than words for them',
			blurb:
				'Virtuosos are hands-on problem solvers who learn best by doing. They have a natural talent for understanding how things work — whether machines, systems, or situations. They value freedom and prefer action to lengthy discussion.'
		},
		ISFP: {
			role: 'Adventurer',
			traits: 'artistic, gentle, flexible',
			energy: 'expresses through action and aesthetics',
			shadow:
				'prone to avoiding conflict, indecision, and taking criticism personally. They may shut down emotionally when hurt rather than communicating what went wrong. Create a judgment-free zone and let them share at their own pace',
			blurb:
				'Adventurers are quiet creatives who experience the world through their senses. They notice beauty in everyday things and express themselves through aesthetics and gentle acts of kindness. They live in the moment and value authenticity above all.'
		},
		ESTP: {
			role: 'Entrepreneur',
			traits: 'energetic, perceptive, bold',
			energy: 'thrives in fast-paced situations',
			shadow:
				'can be impulsive, take risks without fully thinking through, and resist long-term planning. They may use humor to deflect serious conversations or become restless when things feel too routine. Help them see that structure enables adventure, not limits it',
			blurb:
				"Entrepreneurs are action-oriented doers who live in the moment. They're the first to jump in, take charge in a crisis, and figure things out on the fly. Their energy and boldness make them exciting to be around, if sometimes unpredictable."
		},
		ESFP: {
			role: 'Entertainer',
			traits: 'spontaneous, energetic, playful',
			energy: 'loves shared experiences and fun',
			shadow:
				'may avoid serious matters, seek constant stimulation, and struggle with routine. Under stress, they can become dramatic or make impulsive decisions to escape discomfort. Help them sit with difficult feelings instead of running from them',
			blurb:
				'Entertainers light up every room they enter. They have an infectious enthusiasm for life and a gift for making others feel at ease. They turn ordinary moments into memories and believe life is meant to be enjoyed together.'
		}
	};

	function getChineseZodiac(
		birthday: string
	): { animal: string; emoji: string; traits: string } | null {
		const parts = birthday.split('-');
		const year = parts.length >= 3 ? parseInt(parts[0], 10) : null;
		if (!year || year < 1900) return null;
		const animals = [
			{
				animal: 'Rat',
				emoji: '🐀',
				traits:
					"Quick-witted and resourceful, Rats are natural strategists who can adapt to any situation. They're charming conversationalists with sharp instincts for opportunity."
			},
			{
				animal: 'Ox',
				emoji: '🐂',
				traits:
					'Dependable and strong-willed, Oxen are the steady workers who get things done through sheer determination. They value tradition and approach challenges with patient persistence.'
			},
			{
				animal: 'Tiger',
				emoji: '🐅',
				traits:
					'Brave and competitive, Tigers are natural leaders who act boldly and inspire confidence. Their magnetic presence draws others in, though their intensity can sometimes overwhelm.'
			},
			{
				animal: 'Rabbit',
				emoji: '🐇',
				traits:
					'Gentle and elegant, Rabbits are diplomatic peacemakers who create harmony wherever they go. They have refined taste and a talent for making others feel comfortable.'
			},
			{
				animal: 'Dragon',
				emoji: '🐉',
				traits:
					'Confident and ambitious, Dragons are natural visionaries who think big and aim high. They have an almost magnetic charisma that makes others believe in their grand plans.'
			},
			{
				animal: 'Snake',
				emoji: '🐍',
				traits:
					'Enigmatic and wise, Snakes are deep thinkers who observe before acting. They possess sharp intuition and an understated elegance that reveals itself gradually.'
			},
			{
				animal: 'Horse',
				emoji: '🐴',
				traits:
					"Energetic and free-spirited, Horses crave independence and movement. They're warm, passionate individuals who throw themselves fully into whatever captures their heart."
			},
			{
				animal: 'Goat',
				emoji: '🐐',
				traits:
					"Calm and creative, Goats have a rich inner world fueled by artistic sensibility. They're gentle souls who value beauty, peace, and close relationships over competition."
			},
			{
				animal: 'Monkey',
				emoji: '🐒',
				traits:
					'Sharp and inventive, Monkeys are playful problem-solvers who find clever solutions others miss. Their humor and quick thinking make them endlessly entertaining company.'
			},
			{
				animal: 'Rooster',
				emoji: '🐓',
				traits:
					"Observant and hardworking, Roosters are detail-oriented perfectionists who take pride in doing things right. They're honest to a fault and fiercely loyal to those they respect."
			},
			{
				animal: 'Dog',
				emoji: '🐕',
				traits:
					'Loyal and honest, Dogs are the true friends everyone deserves. They have a strong sense of justice, stand up for the underdog, and will drop everything when someone they love needs help.'
			},
			{
				animal: 'Pig',
				emoji: '🐷',
				traits:
					'Compassionate and generous, Pigs enjoy the good things in life and love sharing them with others. Their sincerity and big-heartedness make them beloved friends and family members.'
			}
		];
		return animals[(year - 4) % 12];
	}

	function getGeneration(birthday: string): { name: string; years: string; traits: string } | null {
		const parts = birthday.split('-');
		const year = parts.length >= 3 ? parseInt(parts[0], 10) : null;
		if (!year || year < 1900) return null;
		if (year <= 1945)
			return {
				name: 'Silent Generation',
				years: '1928–1945',
				traits:
					"Shaped by the Great Depression and WWII, the Silent Generation values discipline, loyalty, and respect for authority. They're known for hard work without complaint and deep commitment to family and community."
			};
		if (year <= 1964)
			return {
				name: 'Baby Boomer',
				years: '1946–1964',
				traits:
					"The post-war generation that redefined culture — from civil rights to rock 'n' roll. Boomers are optimistic, competitive, and career-driven, with a strong work ethic and a belief that hard work pays off."
			};
		if (year <= 1980)
			return {
				name: 'Gen X',
				years: '1965–1980',
				traits:
					'The latchkey generation — independent, resourceful, and skeptical of institutions. Gen Xers value work-life balance, are adaptable problem-solvers, and tend to be straightforward communicators.'
			};
		if (year <= 1996)
			return {
				name: 'Millennial',
				years: '1981–1996',
				traits:
					'Digital pioneers who grew up with the internet and came of age during the 2008 recession. Millennials are collaborative, values-driven, and seek purpose in their work. They prioritize experiences over possessions.'
			};
		if (year <= 2012)
			return {
				name: 'Gen Z',
				years: '1997–2012',
				traits:
					"True digital natives who've never known a world without smartphones. Gen Z is pragmatic, socially conscious, and entrepreneurial. They value authenticity, mental health awareness, and diverse perspectives."
			};
		return {
			name: 'Gen Alpha',
			years: '2013–',
			traits:
				'The first generation fully immersed in AI and smart technology from birth. Gen Alpha is growing up with personalized learning, global connectivity, and an evolving relationship with screens and reality.'
		};
	}

	function synthesisAgeFromBirthday(birthday: string, yearUnknown?: boolean): number | null {
		if (!birthday || yearUnknown) return null;
		const y = birthday.split('-')[0];
		const birthYear = y ? parseInt(y, 10) : 0;
		if (birthYear < 1900) return null;
		const parts = birthday.split('-');
		const m = parseInt(parts[1] || '1', 10);
		const d = parseInt(parts[2] || '1', 10);
		const now = new Date();
		const bdayThis = new Date(now.getFullYear(), m - 1, d);
		return now >= bdayThis ? now.getFullYear() - birthYear : now.getFullYear() - birthYear - 1;
	}

	const SYNTHESIS_LOVE_LANG: Record<string, string> = {
		words: 'words of affirmation',
		acts: 'acts of service',
		gifts: 'thoughtful gifts',
		time: 'quality time',
		touch: 'physical touch'
	};

	/** Only reads cultural fields explicitly saved on the record — never inferred. */
	function readExplicitCulturalNote(record?: Record<string, unknown>): string | null {
		if (!record) return null;
		const keys = [
			'culturalBackground',
			'cultural_background',
			'ethnicity',
			'race',
			'nationality',
			'language',
			'languages',
			'biculturalContext',
			'immigrantContext'
		];
		const bits = keys
			.map((k) => (typeof record[k] === 'string' ? record[k].trim() : ''))
			.filter(Boolean);
		return bits.length ? bits.join(' · ') : null;
	}

	type SynthesisProfile = {
		subjectName: string;
		relCat?: string;
		mbti?: string;
		enneagram?: string;
		birthday?: string;
		birthdayYearUnknown?: boolean;
		birthOrder?: string;
		siblings?: string;
		vibe?: string;
		loveLang?: string;
		likes?: string;
		activities?: string;
		occupation?: string;
		company?: string;
		college?: string;
		hometown?: string;
		city?: string;
	};

	const ENNEA_CORE_THEME: Record<number, string> = {
		1: 'integrity and getting things right',
		2: 'being needed and showing care',
		3: 'momentum, competence, and being seen as capable',
		4: 'authenticity, depth, and emotional resonance',
		5: 'understanding, autonomy, and mental space',
		6: 'trust, steadiness, and clear expectations',
		7: 'freedom, novelty, and an upbeat path forward',
		8: 'honesty, strength, and protecting what matters',
		9: 'harmony, comfort, and low-friction connection'
	};

	const BIRTH_ORDER_NUANCE: Record<string, string> = {
		only: 'a self-reliant, one-on-one style',
		eldest: 'a natural sense of responsibility and leadership',
		middle: 'mediating instincts and a quiet need for fairness',
		youngest: 'charm, autonomy, and a lighter social touch'
	};

	function vibeNuancePhrase(vibeKey: string): string | null {
		const map: Record<string, string> = {
			'sun-dog': 'warm, inclusive energy',
			'moon-cat': 'depth over breadth and a calmer pace',
			'moon-dog': 'gentle steadiness and loyal presence'
		};
		return map[vibeKey] || null;
	}

	function buildFusedWholePersonRead(input: {
		name: string;
		isYou: boolean;
		subj: string;
		mbtiKey: string;
		mbtiInfo: (typeof MBTI_TYPES)[string] | null;
		enneaParsed: ReturnType<typeof parseEnneagramType>;
		enneaInfo: (typeof ENNEAGRAM_TYPE_INFO)[number] | null;
		generation: ReturnType<typeof getGeneration>;
		vibeKey: string;
		vibeMeta: (typeof VIBE_INFO)[string] | null;
		birthOrderKey: string;
		siblings: string;
		occupation: string;
		company: string;
		college: string;
		hometown: string;
		city: string;
		cultural: string | null;
	}): string {
		const {
			name,
			isYou,
			subj,
			mbtiInfo,
			enneaParsed,
			enneaInfo,
			generation,
			vibeKey,
			birthOrderKey,
			siblings,
			occupation,
			company,
			college,
			hometown,
			city,
			cultural
		} = input;
		const sentences: string[] = [];

		if (mbtiInfo && enneaInfo && enneaParsed?.core) {
			const theme = ENNEA_CORE_THEME[enneaParsed.core] || enneaInfo.motivation;
			const wingPhrase =
				enneaParsed.wing && ENNEAGRAM_TYPE_INFO[enneaParsed.wing]
					? `, with a ${enneaParsed.wing}-wing pull toward ${ENNEAGRAM_TYPE_INFO[enneaParsed.wing].motivation}`
					: '';
			sentences.push(
				isYou
					? `Your profile may read as someone pulled toward ${theme}${wingPhrase}, with ${mbtiInfo.traits} shaping how you pursue it rather than defining you on their own.`
					: `${name}'s profile may read as someone pulled toward ${theme}${wingPhrase}, with ${mbtiInfo.traits} shaping how they pursue it rather than defining them on their own.`
			);
		} else if (mbtiInfo) {
			sentences.push(
				isYou
					? `Your profile may center on ${mbtiInfo.traits.toLowerCase()} — likely ${mbtiInfo.role.toLowerCase()} energy that ${mbtiInfo.energy}.`
					: `${name}'s profile may center on ${mbtiInfo.traits.toLowerCase()} — likely ${mbtiInfo.role.toLowerCase()} energy that ${mbtiInfo.energy}.`
			);
		} else if (enneaInfo && enneaParsed) {
			const theme = enneaParsed.core
				? ENNEA_CORE_THEME[enneaParsed.core] || enneaInfo.motivation
				: enneaInfo.motivation;
			sentences.push(
				isYou
					? `A useful lens is Enneagram ${enneaParsed.display} (${enneaInfo.name.toLowerCase()}) — you may be motivated by ${theme}.`
					: `A useful lens is Enneagram ${enneaParsed.display} (${enneaInfo.name.toLowerCase()}) — ${subj} may be motivated by ${theme}.`
			);
		}

		const socialBits: string[] = [];
		if (birthOrderKey && BIRTH_ORDER_NUANCE[birthOrderKey]) {
			socialBits.push(BIRTH_ORDER_NUANCE[birthOrderKey]);
		} else if (siblings) {
			socialBits.push('family-role patterns around fairness and attention');
		}
		const vibePhrase = vibeKey ? vibeNuancePhrase(vibeKey) : null;
		if (vibePhrase) socialBits.push(vibePhrase);

		if (socialBits.length === 2) {
			sentences.push(
				isYou
					? `Socially, that mix may soften into ${socialBits[0]} with ${socialBits[1]} — connection may land best when it feels sincere, not performative.`
					: `Socially, that mix may soften into ${socialBits[0]} with ${socialBits[1]} — connection may land best when it feels sincere, not performative.`
			);
		} else if (socialBits.length === 1) {
			sentences.push(
				isYou
					? `In relationships, you may bring ${socialBits[0]} to how you show up day to day.`
					: `In relationships, ${subj} may bring ${socialBits[0]} to how they show up day to day.`
			);
		} else if (generation) {
			sentences.push(
				isYou
					? `${generation.name} life-stage context may influence what feels normal in friendship and ambition — one thread, not the whole story.`
					: `${generation.name} life-stage context may influence what feels normal in friendship and ambition — one thread, not the whole story.`
			);
		}

		const contextAnchors: string[] = [];
		if (college) contextAnchors.push(college);
		if (hometown && city && hometown !== city) contextAnchors.push(`${hometown} roots and life in ${city}`);
		else if (city) contextAnchors.push(city);
		else if (hometown) contextAnchors.push(hometown);
		if (occupation) {
			contextAnchors.push(company ? `${occupation} at ${company}` : occupation);
		} else if (company) {
			contextAnchors.push(company);
		}
		if (contextAnchors.length && sentences.length < 3) {
			const anchorText = contextAnchors.slice(0, 2).join(' · ');
			sentences.push(
				isYou
					? `${anchorText} may offer shared reference points for stress and conversation — useful context, not a personality verdict.`
					: `${anchorText} may offer shared reference points for stress and conversation — useful context, not a personality verdict.`
			);
		}

		if (cultural && sentences.length < 3) {
			sentences.push(
				`Where cultural background is explicitly noted (${cultural}), treat it as belonging and care context — not a shortcut for assuming preferences.`
			);
		}

		if (!sentences.length && vibeKey && VIBE_INFO[vibeKey]) {
			const v = VIBE_INFO[vibeKey];
			sentences.push(
				isYou
					? `You may bring ${v.label.toLowerCase()} energy — ${v.text.charAt(0).toLowerCase()}${v.text.slice(1)}`
					: `${name} may bring ${v.label.toLowerCase()} energy — ${v.text.charAt(0).toLowerCase()}${v.text.slice(1)}`
			);
		}

		return sentences.slice(0, 3).join(' ');
	}

	/** Turn Enneagram support imperatives into a clause after "when you …". */
	function supportAsWhenYouPhrase(support: string): string {
		const s = support.trim();
		if (!s) return '';
		if (/^be /i.test(s)) return `you are ${s.slice(3)}`;
		return `you ${s.charAt(0).toLowerCase()}${s.slice(1)}`;
	}

	/** First support clause as an actionable connect hint ("try to …" / "focus on being …"). */
	function supportAsConnectHint(support: string): string {
		const first = (support.split(',')[0] || support).trim();
		if (!first) return 'thoughtful, specific attention';
		if (/^be /i.test(first)) return `being ${first.slice(3)}`;
		return first.charAt(0).toLowerCase() + first.slice(1);
	}

	function buildFusedNeedSentence(input: {
		isYou: boolean;
		subj: string;
		mbtiInfo: (typeof MBTI_TYPES)[string] | null;
		enneaInfo: (typeof ENNEAGRAM_TYPE_INFO)[number] | null;
		loveLang: string;
	}): string | null {
		const { isYou, subj, mbtiInfo, enneaInfo, loveLang } = input;
		const langLabel = loveLang ? SYNTHESIS_LOVE_LANG[loveLang] || loveLang : '';

		if (enneaInfo) {
			const whenYou = supportAsWhenYouPhrase(enneaInfo.support);
			let sentence = isYou
				? `You may respond best when ${whenYou}`
				: `They may respond best when ${whenYou}`;
			if (enneaInfo.stress) {
				sentence += isYou
					? ` — especially when ${enneaInfo.stress}.`
					: ` — especially when ${subj} may ${enneaInfo.stress}.`;
			} else {
				sentence += '.';
			}
			if (langLabel) {
				sentence = sentence.replace(/\.$/, `, with ${langLabel} landing especially well.`);
			}
			return sentence;
		}

		if (mbtiInfo && langLabel) {
			return isYou
				? `You may need ${mbtiInfo.energy}, with ${langLabel} as an especially meaningful signal of care.`
				: `They may need ${mbtiInfo.energy}, with ${langLabel} as an especially meaningful signal of care.`;
		}
		if (mbtiInfo) {
			return isYou ? `You may need ${mbtiInfo.energy}.` : `They may need ${mbtiInfo.energy}.`;
		}
		if (langLabel) {
			return isYou
				? `Connection may land best through ${langLabel}.`
				: `Connection may land best through ${langLabel}.`;
		}
		return null;
	}

	function buildFusedConnectSentence(input: {
		isYou: boolean;
		mbtiKey: string;
		relCat?: string;
		enneaInfo: (typeof ENNEAGRAM_TYPE_INFO)[number] | null;
		likes: string;
		activities: string;
		hometown: string;
		college: string;
	}): string | null {
		const { isYou, mbtiKey, relCat, enneaInfo, likes, activities, hometown, college } = input;
		const relHint =
			relCat && mbtiKey && MBTI_RELATIONAL[mbtiKey]?.[relCat]
				? MBTI_RELATIONAL[mbtiKey][relCat].split('.')[0]?.trim()
				: '';
		const core = enneaInfo?.support
			? supportAsConnectHint(enneaInfo.support)
			: relHint || 'thoughtful, specific attention';

		const entryPoints: string[] = [];
		const interest = activities || likes;
		if (interest) entryPoints.push(interest.split(/[,·]/)[0]?.trim() || interest);
		if (hometown) entryPoints.push(hometown);
		if (college) entryPoints.push(college);

		if (entryPoints.length) {
			const hooks = entryPoints.slice(0, 2).join(' or ');
			const lead = /^being /i.test(core) ? `Focus on ${core}` : `Try to ${core}`;
			return `${lead} — ${hooks} can be natural entry points, but genuine interest matters more than small talk.`;
		}

		const lead = /^being /i.test(core) ? `Focus on ${core}.` : `Try to ${core}.`;
		return lead;
	}

	function buildSynthesisInsightChip(
		profile: SynthesisProfile,
		record?: Record<string, unknown>
	): PersonInsightChip | null {
		const name = profile.subjectName?.trim() || 'They';
		const isYou = name === 'You';
		const subj = isYou ? 'you' : name;

		const mbtiKey = profile.mbti?.trim().toUpperCase() || '';
		const mbtiInfo = mbtiKey ? MBTI_TYPES[mbtiKey] : null;
		const enneaRaw = profile.enneagram?.trim() || '';
		const enneaParsed = enneaRaw ? parseEnneagramType(enneaRaw) : null;
		const enneaInfo = enneaParsed?.core ? ENNEAGRAM_TYPE_INFO[enneaParsed.core] : null;

		const birthday = profile.birthday?.trim() || '';
		const zodiac = birthday ? getZodiacSign(birthday) : null;
		const chineseZodiac = birthday ? getChineseZodiac(birthday) : null;
		const generation = birthday ? getGeneration(birthday) : null;
		const age = synthesisAgeFromBirthday(birthday, profile.birthdayYearUnknown);

		const vibeKey = profile.vibe?.trim() || '';
		const vibeMeta = vibeKey ? VIBE_INFO[vibeKey] : null;
		const birthOrderKey = profile.birthOrder?.trim() || '';
		const birthOrderInsight = birthOrderKey ? BIRTH_ORDER_INSIGHTS[birthOrderKey] : null;
		const siblings = profile.siblings?.trim() || '';
		const loveLang = profile.loveLang?.trim() || '';
		const likes = profile.likes?.trim() || '';
		const activities = profile.activities?.trim() || '';
		const occupation = profile.occupation?.trim() || '';
		const company = profile.company?.trim() || '';
		const college = profile.college?.trim() || '';
		const hometown = profile.hometown?.trim() || '';
		const city = profile.city?.trim() || '';
		const cultural = readExplicitCulturalNote(record);

		const hasSignal =
			!!mbtiInfo ||
			!!enneaInfo ||
			!!zodiac ||
			!!chineseZodiac ||
			!!generation ||
			age !== null ||
			!!birthOrderInsight ||
			!!siblings ||
			!!vibeMeta ||
			!!loveLang ||
			!!likes ||
			!!activities ||
			!!occupation ||
			!!company ||
			!!college ||
			!!hometown ||
			!!city ||
			!!cultural;
		if (!hasSignal) return null;

		const headlineParts: string[] = [];
		if (mbtiKey) headlineParts.push(mbtiKey);
		if (enneaParsed?.display) headlineParts.push(enneaParsed.display);
		if (generation?.name) headlineParts.push(generation.name);
		if (birthOrderInsight?.headline) headlineParts.push(birthOrderInsight.headline);
		if (vibeMeta?.label) headlineParts.push(vibeMeta.label);

		const mainPara = buildFusedWholePersonRead({
			name,
			isYou,
			subj,
			mbtiKey,
			mbtiInfo,
			enneaParsed,
			enneaInfo,
			generation,
			vibeKey,
			vibeMeta,
			birthOrderKey,
			siblings,
			occupation,
			company,
			college,
			hometown,
			city,
			cultural
		});

		const needSentence = buildFusedNeedSentence({ isYou, subj, mbtiInfo, enneaInfo, loveLang });
		const connectSentence = buildFusedConnectSentence({
			isYou,
			mbtiKey,
			relCat: profile.relCat,
			enneaInfo,
			likes,
			activities,
			hometown,
			college
		});

		const rows: { icon: string; label: string; text: string }[] = [
			{ icon: '', label: 'Whole-person read', text: mainPara }
		];
		if (needSentence) {
			rows.push({ icon: '', label: 'What they may need', text: needSentence });
		}
		if (connectSentence) {
			rows.push({ icon: '', label: 'Best way to connect', text: connectSentence });
		}

		return {
			icon: '',
			label: 'Synthesis',
			text: headlineParts.slice(0, 5).join(' · ') || 'Synthesis',
			group: 'synthesis',
			rows
		};
	}

	const MBTI_RELATIONAL: Record<string, Record<string, string>> = {
		INTJ: {
			Partner:
				"Values intellectual connection and shows love through planning, problem-solving, and future-building. Needs alone time to recharge — this isn't about you, it's how they stay present when they are with you. Will plan the best anniversary trip you've ever had, but might forget to say \"I love you\" out loud.",
			Friend:
				"Loyal but highly selective — if you're in their inner circle, you're there for life. Prefers deep 1-on-1 conversations over group hangouts and genuinely appreciates directness. Won't sugarcoat advice, but always has your best interests at heart.",
			Family:
				'May seem emotionally distant but cares deeply and shows it through practical help — fixing things, researching solutions, planning ahead. Needs family members to respect their need for quiet without taking it personally.',
			Colleague:
				'Respects competence above all and prefers written, well-thought-out communication. Gives direct feedback that can feel blunt but is always aimed at improving outcomes. Works best when given autonomy to build systems their way.'
		},
		INTP: {
			Partner:
				'Shows love through genuine curiosity about your inner world — they want to understand how you think, what you dream about, what makes you tick. May forget traditional romantic gestures but will remember obscure details about your interests for years. Needs a partner who values intellectual intimacy as much as emotional connection.',
			Friend:
				"Low-maintenance but deeply loyal — won't text every day but will drop everything when you need them. Loves exploring ideas together and can spend hours debating fascinating topics. The friend who sends you a random article at 2 AM because it made them think of you.",
			Family:
				'Needs patience with emotional expression — they feel deeply but struggle to articulate it. Bonds best over shared curiosity, projects, or learning something new together. May seem absent-minded about family events but treasures quality time.',
			Colleague:
				'Thrives with autonomy and excels at solving novel, complex problems no one else can crack. May need gentle nudging on deadlines and structured check-ins. Values being respected for their ideas more than being liked.'
		},
		ENTJ: {
			Partner:
				"Plans quality time deliberately and invests seriously in the relationship's growth. May come across as bossy out of genuine care — they want the best for both of you. Deeply respects partners who stand their ground and push back with logic and confidence.",
			Friend:
				'The one who organizes the group, makes reservations, and keeps the friend group connected. Generous with their time and resources for people they respect. Will give you brutally honest advice when you need it most.',
			Family:
				'Takes charge of family plans, vacations, and logistics with impressive efficiency. May need gentle reminders to slow down, listen without solving, and let others lead sometimes. Shows love through making things happen.',
			Colleague:
				"Natural leader who communicates with clarity and pushes teams toward excellence. Sets high standards because they believe in the team's potential. Best worked with by bringing solutions, not just problems."
		},
		ENTP: {
			Partner:
				"Keeps the relationship exciting with new ideas, spontaneous adventures, and playful banter. Loves intellectual debates as a form of bonding — it's how they feel close. May struggle with domestic routine but is deeply committed when they find the right person.",
			Friend:
				'The ultimate idea person who always has a new adventure, restaurant, or project to try. Energizing to be around and will challenge you to see things from angles you never considered. Values friends who can match their wit.',
			Family:
				'Playful and engaging — the family member who turns boring gatherings into lively discussions. Challenges everyone to think differently and grow. May need patience from more traditional family members.',
			Colleague:
				'Innovative brainstormer who generates ideas at lightning speed and challenges the status quo. Needs variety and intellectual stimulation to stay engaged. Pair them with detail-oriented teammates for best results.'
		},
		INFJ: {
			Partner:
				'Deeply intuitive about your needs, often knowing what you feel before you do. May absorb your emotions as their own, so needs reassurance that they matter too. Craves a partner who creates a safe space for vulnerability and reciprocates emotional depth.',
			Friend:
				"Maintains a small circle with infinite depth — remembers everything you've ever shared and connects dots you'd never expect. The friend who writes you a heartfelt letter during tough times. Needs friends who honor their need for occasional solitude.",
			Family:
				'The family peacemaker who absorbs tensions and tries to hold everyone together. Needs firm boundaries to avoid emotional burnout. Shows love through meaningful gestures and always remembering what matters to each person.',
			Colleague:
				'Insightful about team dynamics and champions meaningful, values-driven work. Excellent at understanding stakeholder needs and mediating conflicts. Works best in environments where their contributions have visible impact on people.'
		},
		INFP: {
			Partner:
				'Romantic and deeply devoted — writes love letters, remembers your favorite song, creates meaningful rituals. Expresses love creatively and notices small emotional shifts. Sensitive to criticism, so approach concerns with gentleness and affirm your commitment first.',
			Friend:
				'Fiercely loyal to their values and the people they love. An extraordinary listener who creates space for your most authentic self. Needs genuine, deep connection — small talk feels draining, but heart-to-hearts energize them.',
			Family:
				"The emotional heart of the family who feels everyone's joys and pains intensely. May struggle with family confrontation and retreat rather than fight. Shows love through creative expression, heartfelt words, and remembering what makes each person special.",
			Colleague:
				'Thrives in creative, meaningful roles where their work aligns with personal values. Brings empathy and ethical perspective to team decisions. Needs a non-competitive environment where authenticity is valued over performance metrics.'
		},
		ENFJ: {
			Partner:
				'Attentive and nurturing — remembers your schedule, anticipates your stress, and creates moments of connection. May over-give at the expense of their own needs, so actively ask what they need. Feels most loved when appreciation is expressed openly and specifically.',
			Friend:
				'The glue of the friend group — organizes gatherings, remembers birthdays, and checks in after hard days. Creates community wherever they go and makes everyone feel like they belong. Needs friends who reciprocate the emotional labor.',
			Family:
				"Natural family caretaker who orchestrates holidays, mediates conflicts, and keeps everyone connected. May neglect their own needs for family harmony. Remind them it's okay to rest and receive care too.",
			Colleague:
				'Inspiring mentor who builds team cohesion through genuine care and excellent communication. Creates psychologically safe spaces where people do their best work. Values being seen for their heart, not just their output.'
		},
		ENFP: {
			Partner:
				'Enthusiastic and affirming — makes you feel like the most interesting person in the world. Loves exploring new places, ideas, and experiences together. May struggle with routine domestic tasks, but brings unmatched joy, creativity, and emotional warmth to the relationship.',
			Friend:
				'Makes everyone feel uniquely special and valued. Connects different friend groups and creates spontaneous plans that become core memories. The friend who remembers your dreams and brings them up months later to cheer you on.',
			Family:
				'Brings boundless energy and optimism to family life, keeping traditions creative and fun. Encourages every family member to pursue their passions. May need grounding during stressful family moments.',
			Colleague:
				'The creative spark who generates enthusiasm and gets people excited about new directions. Excellent at brainstorming and seeing possibilities others miss. May need an accountability buddy for follow-through on long-term projects.'
		},
		ISTJ: {
			Partner:
				'Shows love through unwavering reliability — keeps every promise, handles responsibilities, and builds a stable foundation. May struggle expressing emotions verbally but demonstrates devotion through consistent, thoughtful actions. Values a partner who appreciates their steady presence.',
			Friend:
				'The dependable friend who always shows up — moves your furniture, drives you to the airport, remembers your allergies. Practical and straightforward in their loyalty. May not initiate plans often but is always there when asked.',
			Family:
				'Upholds family traditions and provides reliable structure that others can count on. Values routines and family rituals. May seem rigid about "how things should be done" but it comes from a deep respect for the family unit.',
			Colleague:
				'Thorough, organized, and never misses a deadline. Respects hierarchy and clear processes. Delivers consistently high-quality work and expects the same from others. The person you trust with the most critical deliverables.'
		},
		ISFJ: {
			Partner:
				'Remembers every detail — your coffee order, your childhood stories, the exact way you like your eggs. Shows love through acts of service and thoughtful gestures. May need encouragement to voice their own needs, so ask directly and often.',
			Friend:
				"Quietly devoted and impossibly thoughtful — the friend who sends a care package when you're sick without being asked. Remembers your preferences and makes you feel deeply known. Values reciprocity even if they'd never ask for it.",
			Family:
				'The family caretaker who preserves memories, organizes gatherings, and ensures no one is forgotten. Selflessly puts others first, sometimes to their own detriment. Needs family members to actively check in on their wellbeing.',
			Colleague:
				'Reliable team player who excels at maintaining systems and institutional knowledge. Dislikes conflict and works behind the scenes to keep things running smoothly. Deserves more recognition than they typically receive.'
		},
		ESTJ: {
			Partner:
				'Organized, dependable, and expresses love by creating a structured, comfortable life together. Values shared goals and making plans as a team. May need reminders that emotional check-ins matter as much as logistical ones.',
			Friend:
				"Plans the group activities with efficiency and follow-through. Straightforward and loyal — always tells you the truth, even when it's hard. The friend who has a spreadsheet for the road trip and makes sure everyone has fun.",
			Family:
				'Takes charge of family logistics — finances, schedules, vacations — with a strong sense of duty. Values respect and traditions. Benefits from family members who help them relax and embrace spontaneity.',
			Colleague:
				'Efficient manager with clear expectations and a results-oriented approach. Communicates directly and values accountability. Works best with teams who respect structure and deliver on commitments.'
		},
		ESFJ: {
			Partner:
				"Warm, attentive, and deeply invested in your happiness. Loves building a shared social life and making your house a home. Highly sensitive to your mood — they notice when something's off before you say a word.",
			Friend:
				"The ultimate host who creates community and makes everyone feel genuinely welcome. Interested in your life's details and follows up on things you mentioned weeks ago. Shows up with food when you're going through something.",
			Family:
				"The heart of family gatherings who remembers everyone's favorites, dietary restrictions, and sentimental preferences. Creates traditions that bind the family together. May take family criticism harder than they show.",
			Colleague:
				'Team-oriented connector who builds positive workplace culture. Great at coordination, remembering details, and making sure everyone feels included in decisions. Values harmony but can be a strong advocate when needed.'
		},
		ISTP: {
			Partner:
				"Shows love through fixing things, solving your problems, and sharing quiet activities together. Needs personal space — don't take it personally, it's how they stay balanced. Actions speak infinitely louder than words for them; watch what they do, not what they say.",
			Friend:
				"Low-key, easy-going, and the perfect adventure buddy. Respects your independence and expects the same in return. Won't text you daily but will build you a custom bookshelf or fix your car without being asked.",
			Family:
				"The quiet, practical helper who shows up and fixes what's broken — literally and figuratively. May seem emotionally reserved but observes everything and cares more than they express. Bonds best through shared activities.",
			Colleague:
				"Cool under pressure and an excellent troubleshooter who works best independently. Dislikes micromanagement and unnecessary meetings. Give them a problem, space, and tools — they'll deliver an elegant solution."
		},
		ISFP: {
			Partner:
				"Expresses love through thoughtful gestures, shared experiences, and quiet presence. Gentle, present, and attuned to beauty in everyday moments. Needs freedom to be themselves and a partner who doesn't try to change their sensitive nature.",
			Friend:
				'Loyal, genuine, and connects through shared activities — hikes, art, music, cooking together. The friend who notices when the sunset is beautiful and makes you stop to appreciate it. Values authenticity over quantity of time spent.',
			Family:
				'Quietly supportive and expresses care through doing rather than saying. Creates beauty and comfort in the home environment. May retreat when family dynamics become too intense or confrontational.',
			Colleague:
				'Creative contributor who produces their best work with flexibility and autonomy. Avoids office politics and values a peaceful work environment. Brings a unique aesthetic sensibility and attention to detail that elevates team output.'
		},
		ESTP: {
			Partner:
				'Spontaneous, fun, and keeps the relationship exciting with new experiences and adventures. Expresses love through shared activities and physical presence. May avoid heavy emotional conversations — approach feelings through action and shared experiences for better connection.',
			Friend:
				"Life of the party who always has a plan and makes everything more exciting. Generous, fun, and fiercely protective of their friends. The one who convinces you to try things outside your comfort zone — and you're always glad you did.",
			Family:
				'High-energy presence who bonds through activities, adventures, and shared experiences. May struggle with emotional family conversations but shows love through doing. Brings excitement and spontaneity to family routines.',
			Colleague:
				'Quick problem-solver who thrives in dynamic, fast-paced environments. Persuasive communicator and natural at building client relationships. Bores easily with repetitive tasks but excels when challenges keep changing.'
		},
		ESFP: {
			Partner:
				'Playful, affectionate, and fully present — makes you feel like the most important person in the world right now. Loves shared experiences and creating joyful memories together. Lives in the moment, which is beautiful but may need grounding when planning for the future.',
			Friend:
				"Makes everything more fun and has a gift for lifting spirits when you're down. Loyal, generous, and always ready for an adventure. The friend who throws the surprise party and remembers exactly what would make you smile.",
			Family:
				'Brings joy, spontaneity, and laughter to every family gathering. The natural entertainer who connects generations through play and warmth. Helps serious family members lighten up and enjoy the moment.',
			Colleague:
				'Energizes the team with positive vibes and practical optimism. Excellent at client-facing roles and building rapport quickly. Motivates through enthusiasm rather than authority and creates a fun work environment.'
		}
	};

	function deriveInteractionStats(personId: string): {
		totalInteractions: number;
		thisMonth: number;
		lastContactDate: string;
		lastSeenDate: string;
		lastCalledTextedDate: string;
		lastCalledDate: string;
		lastTextedDate: string;
		lastContactDays: number | null;
		lastSeenDays: number | null;
		lastCalledTextedDays: number | null;
		lastCalledDays: number | null;
		lastTextedDays: number | null;
	} {
		const social = appState.social as unknown as Record<string, LegacySocialEntry[]>;
		const today = new Date(`${todayKey()}T12:00:00`);
		const monthStart = todayKey().slice(0, 7);
		let totalInteractions = 0;
		let thisMonth = 0;
		let lastContactDate = '';
		let lastSeenDate = '';
		let lastCalledTextedDate = '';
		let lastCalledDate = '';
		let lastTextedDate = '';
		for (const [date, entries] of Object.entries(social)) {
			if (!Array.isArray(entries)) continue;
			for (const entry of entries) {
				if (entry.personId !== personId) continue;
				totalInteractions += 1;
				if (date.startsWith(monthStart)) thisMonth += 1;
				if (!lastContactDate || date > lastContactDate) lastContactDate = date;
				if (entry.type === 'saw' && (!lastSeenDate || date > lastSeenDate)) lastSeenDate = date;
				if (
					(entry.type === 'called' || entry.type === 'texted') &&
					(!lastCalledTextedDate || date > lastCalledTextedDate)
				)
					lastCalledTextedDate = date;
				if (entry.type === 'called' && (!lastCalledDate || date > lastCalledDate))
					lastCalledDate = date;
				if (entry.type === 'texted' && (!lastTextedDate || date > lastTextedDate))
					lastTextedDate = date;
			}
		}
		const lastContactDays = daysSince(lastContactDate, today);
		const lastSeenDays = daysSince(lastSeenDate, today);
		const lastCalledTextedDays = daysSince(lastCalledTextedDate, today);
		const lastCalledDays = daysSince(lastCalledDate, today);
		const lastTextedDays = daysSince(lastTextedDate, today);
		return {
			totalInteractions,
			thisMonth,
			lastContactDate,
			lastSeenDate,
			lastCalledTextedDate,
			lastCalledDate,
			lastTextedDate,
			lastContactDays,
			lastSeenDays,
			lastCalledTextedDays,
			lastCalledDays,
			lastTextedDays
		};
	}

	function daysSince(dateKey: string, today: Date): number | null {
		if (!isDateKey(dateKey)) return null;
		const date = new Date(`${dateKey}T12:00:00`);
		return Math.floor((today.getTime() - date.getTime()) / 86400000);
	}

	function relationshipStatus(days: number | null): string {
		if (days === null) return 'Needs a first check-in';
		if (days <= 7) return 'Warm';
		if (days <= 30) return 'Steady';
		if (days <= 60) return 'Cooling';
		return 'Quiet';
	}

	function goalToDays(goal: LegacyPerson['seeGoal'] | LegacyPerson['contactGoal']): number | null {
		if (goal === 'weekly') return 7;
		if (goal === 'biweekly') return 14;
		if (goal === 'monthly') return 30;
		if (goal === 'quarterly') return 90;
		if (goal === 'yearly') return 365;
		return null;
	}

	function isGoalOverdue(
		goal: LegacyPerson['seeGoal'] | LegacyPerson['contactGoal'],
		days: number | null
	): boolean {
		const limit = goalToDays(goal);
		if (limit === null) return false;
		if (days === null) return true; // never contacted/seen but has goal → overdue
		return days > limit;
	}

	function goalStatusInfo(
		goal: string,
		days: number | null
	): { kind: 'ok' | 'soon' | 'over'; label: string } | null {
		const limit = goalToDays(goal as LegacyPerson['seeGoal']);
		if (limit === null) return null;
		if (days === null) return { kind: 'over', label: 'No contact yet' };
		if (days > limit) return { kind: 'over', label: `${days - limit}d overdue` };
		if (days > limit * 0.75) return { kind: 'soon', label: `${limit - days}d left` };
		return { kind: 'ok', label: `${limit - days}d left` };
	}

	type PersonInsightChip = {
		icon: string;
		label: string;
		text: string;
		group: string;
		rows?: Array<{ icon: string; label: string; text: string }>;
	};

	function personTagsArray(person: LegacyPerson): string[] {
		if (Array.isArray(person.tags)) {
			return (person.tags as unknown as string[]).map((t) => String(t).trim()).filter(Boolean);
		}
		const raw = String(person.tags || '').trim();
		if (!raw) return [];
		return raw.split(',').map((t) => t.trim()).filter(Boolean);
	}

	function formatPersonLastInteraction(stats: ReturnType<typeof deriveInteractionStats>): string {
		if (!stats.lastContactDate) return 'No interactions logged';
		const d = stats.lastContactDays;
		if (d === 0) return 'Today';
		if (d === 1) return 'Yesterday';
		if (d !== null && d >= 0) return `${d}d ago`;
		return formatLongDate(stats.lastContactDate);
	}

	function formatPersonCadence(goal: string): string {
		if (!goal) return 'Not set';
		return GOAL_LABELS[goal] || goal;
	}

	function interactionTypeLabel(type: string): string {
		if (type === 'saw') return 'Saw';
		if (type === 'called') return 'Called';
		if (type === 'texted') return 'Texted';
		return type;
	}

	function personNextFollowUpLabel(
		person: LegacyPerson,
		stats: ReturnType<typeof deriveInteractionStats>
	): string {
		const contact = person.contactGoal
			? goalStatusInfo(person.contactGoal, stats.lastCalledTextedDays)
			: null;
		const see = person.seeGoal ? goalStatusInfo(person.seeGoal, stats.lastSeenDays) : null;
		if (contact?.kind === 'over') return contact.label;
		if (see?.kind === 'over') return see.label;
		if (contact?.kind === 'soon') return contact.label;
		if (see?.kind === 'soon') return see.label;
		if (contact) return contact.label;
		if (see) return see.label;
		if (person.contactGoal || person.seeGoal) return 'On track';
		return 'Not set';
	}

	type PersonConnectedGoal = {
		id: string;
		title?: string;
		name?: string;
		deadline?: string;
		done?: boolean;
		wontDo?: boolean;
	};

	function personConnectedGoals(personId: string): PersonConnectedGoal[] {
		return (
			(appState.goals || []) as Array<{
				id: string;
				title?: string;
				name?: string;
				deadline?: string;
				done?: boolean;
				wontDo?: boolean;
				peopleTagged?: string[];
				personTags?: string[];
			}>
		)
			.filter((g) => (g.peopleTagged || g.personTags || []).includes(personId))
			.map((g) => ({
				id: g.id,
				title: g.title,
				name: g.name,
				deadline: g.deadline || (g as { dueDate?: string; targetDate?: string }).dueDate ||
					(g as { targetDate?: string }).targetDate ||
					'',
				done: g.done,
				wontDo: g.wontDo
			}));
	}

	function personGoalStatusChip(
		goal: Pick<PersonConnectedGoal, 'deadline' | 'done' | 'wontDo'>
	): { label: string; tone: 'due' | 'done' | 'muted' } | null {
		if (goal.wontDo) return { label: "Won't do", tone: 'muted' };
		const deadline = (goal.deadline || '').trim();
		if (deadline) {
			const d = new Date(`${deadline}T12:00:00`);
			if (!Number.isNaN(d.getTime())) {
				return {
					label: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
					tone: 'due'
				};
			}
		}
		if (goal.done) return { label: 'Done', tone: 'muted' };
		return null;
	}

	type PersonAboutRow = { label: string; value: string };

	function buildPersonAboutRows(person: LegacyPerson): PersonAboutRow[] {
		const p = person as any;
		const rows: PersonAboutRow[] = [];
		if (p.occupation && p.company) rows.push({ label: 'Occupation', value: `${p.occupation} at ${p.company}` });
		else if (p.occupation) rows.push({ label: 'Occupation', value: p.occupation });
		else if (p.company) rows.push({ label: 'Occupation', value: `Works at ${p.company}` });
		if (p.hometown) rows.push({ label: 'Hometown', value: p.hometown });
		if (p.city && p.city !== p.hometown) rows.push({ label: 'City', value: p.city });
		else if (p.city && !p.hometown) rows.push({ label: 'City', value: p.city });
		if (p.college) rows.push({ label: 'College', value: p.college });
		if (p.birthOrder || p.siblings) {
			const fParts: string[] = [];
			if (p.birthOrder)
				fParts.push(
					p.birthOrder.charAt(0).toUpperCase() + p.birthOrder.slice(1) + ' child'
				);
			if (p.siblings) fParts.push('Siblings: ' + p.siblings);
			rows.push({ label: 'Family', value: fParts.join(' · ') });
		}
		if (p.likes) rows.push({ label: 'Likes', value: p.likes });
		if (p.activities) rows.push({ label: 'Into', value: p.activities });
		if (p.dislikes) rows.push({ label: 'Dislikes', value: p.dislikes });
		if (p.vibe) {
			const vibe = vibeChipLabel(p.vibe);
			if (vibe) rows.push({ label: 'Vibe', value: vibe });
		}
		return rows;
	}

	function buildUserProfileAboutRows(profile: {
		occupation?: string;
		company?: string;
		hometown?: string;
		city?: string;
		college?: string;
		birthOrder?: string;
		siblings?: string;
		likes?: string;
		activities?: string;
		dislikes?: string;
		vibe?: string;
		loveLang?: string;
		mbti?: string;
		enneagram?: string;
	}): PersonAboutRow[] {
		const rows = buildPersonAboutRows(profile as LegacyPerson);
		const langMap: Record<string, string> = {
			words: 'Words of affirmation',
			acts: 'Acts of service',
			gifts: 'Receiving gifts',
			time: 'Quality time',
			touch: 'Physical touch'
		};
		if (profile.loveLang) {
			rows.push({
				label: 'Love language',
				value: langMap[profile.loveLang] || profile.loveLang
			});
		}
		if (profile.mbti) rows.push({ label: 'MBTI', value: profile.mbti.toUpperCase() });
		const ennea = (profile.enneagram || '').trim();
		if (ennea) rows.push({ label: 'Enneagram', value: ennea });
		return rows;
	}

	function letterTypeLabel(type: string | undefined): string {
		if (!type) return '';
		const labels: Record<string, string> = {
			handwritten: 'Handwritten',
			card: 'Card',
			text: 'Text',
			email: 'Email',
			other: 'Other'
		};
		return labels[type] || type.charAt(0).toUpperCase() + type.slice(1);
	}

	function personBirthYear(person: LegacyPerson): number | null {
		const birthday = person.birthday || '';
		if (!birthday || (person as { birthdayYearUnknown?: boolean }).birthdayYearUnknown) return null;
		const y = birthday.split('-')[0];
		const n = y ? parseInt(y, 10) : 0;
		return n >= 1900 ? n : null;
	}

	function personAgeFromBirthday(person: LegacyPerson): number | null {
		const birthYear = personBirthYear(person);
		const birthday = person.birthday || '';
		if (!birthYear || !birthday) return null;
		const parts = birthday.split('-');
		const m = parseInt(parts[1] || '1', 10);
		const d = parseInt(parts[2] || '1', 10);
		const now = new Date();
		const bdayThis = new Date(now.getFullYear(), m - 1, d);
		return now >= bdayThis ? now.getFullYear() - birthYear : now.getFullYear() - birthYear - 1;
	}

	function buildPersonAboutBlurb(person: LegacyPerson): string {
		const p = person as any;
		const parts: string[] = [];
		if (p.occupation && p.company) parts.push(`${p.occupation} at ${p.company}`);
		else if (p.occupation) parts.push(p.occupation);
		else if (p.company) parts.push(`Works at ${p.company}`);
		if (p.hometown && p.city && p.hometown !== p.city)
			parts.push(`From ${p.hometown}, now in ${p.city}`);
		else if (p.hometown) parts.push(`From ${p.hometown}`);
		else if (p.city) parts.push(`Lives in ${p.city}`);
		if (p.college) parts.push(`Went to ${p.college}`);
		if (p.birthOrder || p.siblings) {
			const fParts: string[] = [];
			if (p.birthOrder)
				fParts.push(
					p.birthOrder.charAt(0).toUpperCase() + p.birthOrder.slice(1) + ' child'
				);
			if (p.siblings) fParts.push('Siblings: ' + p.siblings);
			parts.push('Family: ' + fParts.join(' · '));
		}
		if (p.likes) parts.push(`Likes: ${p.likes}`);
		if (p.activities) parts.push(`Into: ${p.activities}`);
		if (p.dislikes) parts.push(`Dislikes: ${p.dislikes}`);
		return parts.join('\n');
	}

	function buildPersonPersonalityInsights(person: LegacyPerson): PersonInsightChip[] {
		const p = person as any;
		const items: PersonInsightChip[] = [];
		const firstName = person.name.split(' ')[0];
		const zodiac = p.birthday ? getZodiacSign(p.birthday) : null;
		const mbtiInfo = p.mbti ? (MBTI_TYPES[p.mbti.toUpperCase()] ?? null) : null;
		const chineseZodiac = p.birthday ? getChineseZodiac(p.birthday) : null;
		const generation = p.birthday ? getGeneration(p.birthday) : null;
		const mbtiRelational =
			p.mbti && person.relCat
				? (MBTI_RELATIONAL[p.mbti.toUpperCase()]?.[person.relCat as string] ?? null)
				: null;

		const synthesis = buildSynthesisInsightChip(
			{
				subjectName: firstName,
				relCat: person.relCat,
				mbti: p.mbti,
				enneagram: p.enneagram,
				birthday: p.birthday,
				birthdayYearUnknown: p.birthdayYearUnknown,
				birthOrder: p.birthOrder,
				siblings: p.siblings,
				vibe: p.vibe,
				loveLang: p.loveLang,
				likes: p.likes,
				activities: p.activities,
				occupation: p.occupation,
				company: p.company,
				college: p.college,
				hometown: p.hometown,
				city: p.city
			},
			p as Record<string, unknown>
		);
		if (synthesis) items.push(synthesis);

		if (mbtiInfo && p.mbti) {
			const grp = MBTI_GROUP_INFO[mbtiGroupClass(p.mbti)];
			const grpName = grp ? ` (${grp.name})` : '';
			const art =
				mbtiInfo.role.toLowerCase().startsWith('a') || mbtiInfo.role.toLowerCase().startsWith('e')
					? 'an'
					: 'a';
			const mbtiRows: { icon: string; label: string; text: string }[] = [
				{
					icon: '',
					label: `${p.mbti}${grpName}`,
					text: `${firstName} is ${art} ${mbtiInfo.role}. ${mbtiInfo.traits}. ${mbtiInfo.energy.charAt(0).toUpperCase() + mbtiInfo.energy.slice(1)}.`
				},
				{ icon: '', label: 'What this means', text: mbtiInfo.blurb }
			];
			if (grp) mbtiRows.push({ icon: '', label: grp.name, text: grp.description });
			if (mbtiInfo.shadow)
				mbtiRows.push({
					icon: '',
					label: 'Watch out for',
					text: `${firstName} ${mbtiInfo.shadow}.`
				});
			if (mbtiRelational) {
				const relLabel =
					person.relCat === 'Partner'
						? 'As a partner'
						: person.relCat === 'Family'
							? 'As family'
							: person.relCat === 'Colleague'
								? 'As colleague'
								: 'As a friend';
				mbtiRows.push({ icon: '', label: relLabel, text: mbtiRelational });
			}
			items.push({
				icon: '',
				label: 'MBTI',
				text: `${p.mbti}${grpName}`,
				group: 'mbti',
				rows: mbtiRows
			});
		}

		if (p.mbti?.trim() && p.enneagram?.trim()) {
			const comboChip = buildMbtiEnneagramComboChip(
				p.mbti,
				p.enneagram,
				firstName,
				person.relCat
			);
			if (comboChip) items.push(comboChip);
		}

		const birthRows: { icon: string; label: string; text: string }[] = [];
		if (zodiac) birthRows.push({ icon: zodiac.emoji, label: zodiac.sign, text: zodiac.traits });
		if (chineseZodiac)
			birthRows.push({
				icon: chineseZodiac.emoji,
				label: chineseZodiac.animal,
				text: chineseZodiac.traits
			});
		if (generation) birthRows.push({ icon: '', label: generation.name, text: generation.traits });
		if (birthRows.length > 0) {
			const birthLabel = [zodiac?.sign, chineseZodiac?.animal, generation?.name]
				.filter(Boolean)
				.join(' · ');
			items.push({ icon: '', label: 'Birth', text: birthLabel, group: 'astro', rows: birthRows });
		}

		if (p.enneagram?.trim()) {
			const enneaChip = buildEnneagramInsightChip(p.enneagram.trim(), firstName);
			if (enneaChip) items.push(enneaChip);
		}

		if (p.birthOrder || p.siblings) {
			const headline = p.birthOrder
				? BIRTH_ORDER_INSIGHTS[p.birthOrder]?.headline ||
					`${p.birthOrder.charAt(0).toUpperCase() + p.birthOrder.slice(1)} child`
				: '';
			const dynText = buildFamilyDynamicsText(p.birthOrder || '', p.siblings || '', firstName);
			items.push({
				icon: '',
				label: headline || 'Family',
				text: dynText || p.siblings || '',
				group: 'family'
			});
		}

		if (p.notes)
			items.push({
				icon: '',
				label: 'Notes',
				text: p.notes.slice(0, 150) + (p.notes.length > 150 ? '…' : ''),
				group: 'other'
			});

		if (p.vibe) {
			const v = VIBE_INFO[p.vibe];
			if (v)
				items.push({
					icon: v.emoji,
					label: v.label,
					text: `${firstName} has ${v.label.toLowerCase()} energy — ${v.text}`,
					group: 'other'
				});
		}

		return items;
	}

	function personInsightAtAGlance(person: LegacyPerson): {
		zodiac: ReturnType<typeof getZodiacSign> | null;
		mbtiInfo: (typeof MBTI_TYPES)[string] | null;
		age: number | null;
		chineseZodiac: ReturnType<typeof getChineseZodiac> | null;
		generation: ReturnType<typeof getGeneration> | null;
		enneagram: string;
		mbti: string;
		vibe: string;
	} {
		const p = person as any;
		return {
			zodiac: p.birthday ? getZodiacSign(p.birthday) : null,
			mbtiInfo: p.mbti ? (MBTI_TYPES[p.mbti.toUpperCase()] ?? null) : null,
			age: personAgeFromBirthday(person),
			chineseZodiac: p.birthday ? getChineseZodiac(p.birthday) : null,
			generation: p.birthday ? getGeneration(p.birthday) : null,
			enneagram: p.enneagram?.trim() || '',
			mbti: p.mbti || '',
			vibe: p.vibe || ''
		};
	}

	function openPersonDetail(person: LegacyPerson): void {
		viewingPersonId = person.id;
		personDetailTab = 'profile';
		personDetailBlurbOpen = true;
		personDetailNarrativeOpen = true;
		const insights = buildPersonPersonalityInsights(person);
		personDetailActiveChip = insights[0]?.label ?? null;
		editorOpen = false;
		setSocialSubtab('people');
	}

	function closePersonDetail(): void {
		viewingPersonId = null;
	}

	function logMeetupFromDetail(personId: string): void {
		interactionForm = {
			...createEmptyInteractionForm(todayKey()),
			personIds: [personId],
			type: 'saw'
		};
		logComposerMode = 'individual';
		setSocialSubtab('log');
	}

	function mbtiGroupClass(mbti: string): string {
		const t = mbti.toUpperCase();
		if (['INTJ', 'INTP', 'ENTJ', 'ENTP'].includes(t)) return 'analyst';
		if (['INFJ', 'INFP', 'ENFJ', 'ENFP'].includes(t)) return 'diplomat';
		if (['ISTJ', 'ISFJ', 'ESTJ', 'ESFJ'].includes(t)) return 'sentinel';
		if (['ISTP', 'ISFP', 'ESTP', 'ESFP'].includes(t)) return 'explorer';
		return 'analyst';
	}

	const MBTI_BLURBS: Record<string, string> = {
		INTJ: 'The Architect — strategic, independent, determined',
		INTP: 'The Logician — analytical, inventive, private',
		ENTJ: 'The Commander — bold, strategic, natural leader',
		ENTP: 'The Debater — clever, curious, challenge-lover',
		INFJ: 'The Advocate — insightful, principled, compassionate',
		INFP: 'The Mediator — idealistic, empathetic, creative',
		ENFJ: 'The Protagonist — charismatic, inspiring, altruistic',
		ENFP: 'The Campaigner — enthusiastic, creative, sociable',
		ISTJ: 'The Logistician — practical, fact-minded, reliable',
		ISFJ: 'The Defender — warm, dedicated, protective',
		ESTJ: 'The Executive — organized, loyal, principled',
		ESFJ: 'The Consul — caring, sociable, traditional',
		ISTP: 'The Virtuoso — bold, practical, experimental',
		ISFP: 'The Adventurer — flexible, charming, artistic',
		ESTP: 'The Entrepreneur — smart, energetic, perceptive',
		ESFP: 'The Entertainer — spontaneous, energetic, fun-loving'
	};

	const MBTI_GROUP_INFO: Record<string, { name: string; description: string }> = {
		analyst: {
			name: 'Analyst',
			description:
				'Analysts value rationality and logic, thrive with complex problems, and love intellectual exploration.'
		},
		diplomat: {
			name: 'Diplomat',
			description:
				'Diplomats value empathy and cooperation, seek harmony, and are driven by idealism and helping others grow.'
		},
		sentinel: {
			name: 'Sentinel',
			description:
				'Sentinels value stability and order, are practical and reliable, and excel at maintaining structure.'
		},
		explorer: {
			name: 'Explorer',
			description:
				'Explorers value freedom and flexibility, are hands-on and spontaneous, and love new experiences.'
		}
	};

	const VIBE_INFO: Record<string, { emoji: string; label: string; text: string }> = {
		'sun-cat': {
			emoji: '☀️🐱',
			label: 'Sun cat',
			text: 'warm and bright but independent, playful on their own terms, and drawn to sunshine and open spaces.'
		},
		'sun-dog': {
			emoji: '☀️🐶',
			label: 'Sun dog',
			text: 'warm, loyal, and energetic. They light up a room and make everyone feel included and welcome.'
		},
		'moon-cat': {
			emoji: '🌙🐱',
			label: 'Moon cat',
			text: 'mysterious and quietly observant. They come alive at night and prefer depth over breadth in relationships.'
		},
		'moon-dog': {
			emoji: '🌙🐶',
			label: 'Moon dog',
			text: 'gentle, devoted, and calm. A steady late-night presence who is always there when you need them.'
		}
	};

	function vibeChipLabel(vibe: string | null | undefined): string | null {
		if (!vibe) return null;
		const meta = VIBE_INFO[vibe];
		return meta ? `${meta.emoji} ${meta.label}` : `✨ ${vibe}`;
	}

	/** Enneagram core types — concise motivation / stress / support lens (not clinical). */
	const ENNEAGRAM_TYPE_INFO: Record<
		number,
		{ name: string; motivation: string; stress: string; support: string }
	> = {
		1: {
			name: 'Reformer',
			motivation: 'integrity, improvement, and doing things well',
			stress: 'become critical, rigid, or fixated on what is wrong',
			support: 'acknowledge effort, invite imperfection, and keep feedback specific'
		},
		2: {
			name: 'Helper',
			motivation: 'feeling needed and connected through care',
			stress: 'over-give, blur boundaries, or quietly keep score',
			support: 'offer appreciation before asking for help, and check what they need too'
		},
		3: {
			name: 'Achiever',
			motivation: 'success, competence, and being seen as capable',
			stress: 'chase image, speed past feelings, or tie worth to output',
			support: 'value the person beyond wins, and celebrate effort as well as results'
		},
		4: {
			name: 'Individualist',
			motivation: 'authenticity, depth, and emotional resonance',
			stress: 'compare, withdraw, or amplify mood when feeling unseen',
			support: 'give specific appreciation, creative freedom, and low-pressure check-ins'
		},
		5: {
			name: 'Investigator',
			motivation: 'understanding, competence, and enough space to think',
			stress: 'withdraw, hoard energy, or seem distant when overloaded',
			support: 'respect alone time, share context upfront, and avoid surprise demands'
		},
		6: {
			name: 'Loyalist',
			motivation: 'security, trust, and a reliable team',
			stress: 'doubt, scan for risk, or seek reassurance under pressure',
			support: 'be consistent, answer worries plainly, and do not rush big decisions'
		},
		7: {
			name: 'Enthusiast',
			motivation: 'freedom, stimulation, and a hopeful path forward',
			stress: 'scatter, avoid hard feelings, or overcommit when restless',
			support: 'keep things light but follow through, and help narrow to one next step'
		},
		8: {
			name: 'Challenger',
			motivation: 'control, honesty, and protection for what matters',
			stress: 'push hard, confront quickly, or mask vulnerability',
			support: 'be direct, stand your ground respectfully, and do not play games'
		},
		9: {
			name: 'Peacemaker',
			motivation: 'harmony, comfort, and a sense of belonging',
			stress: 'go along to keep peace, stall, or numb out conflict',
			support: 'invite their view gently, keep tone calm, and make low-pressure asks'
		}
	};

	function parseEnneagramType(
		raw: string
	): { core: number; wing: number | null; display: string; label: string } | null {
		const s = raw.trim().replace(/^type\s*/i, '').toLowerCase();
		if (!s) return null;
		const wingMatch = s.match(/^(\d)\s*w\s*(\d)$/);
		if (wingMatch) {
			const core = parseInt(wingMatch[1], 10);
			const wing = parseInt(wingMatch[2], 10);
			if (core >= 1 && core <= 9 && wing >= 1 && wing <= 9) {
				return {
					core,
					wing,
					display: `${core}w${wing}`,
					label: `TYPE ${core}W${wing}`
				};
			}
		}
		const coreMatch = s.match(/^(\d)$/);
		if (coreMatch) {
			const core = parseInt(coreMatch[1], 10);
			if (core >= 1 && core <= 9) {
				return { core, wing: null, display: String(core), label: `TYPE ${core}` };
			}
		}
		return { core: 0, wing: null, display: s, label: `TYPE ${s.toUpperCase()}` };
	}

	function buildEnneagramInsightChip(
		enneaRaw: string,
		subjectName: string
	): PersonInsightChip | null {
		const parsed = parseEnneagramType(enneaRaw);
		if (!parsed) return null;
		const info = parsed.core ? ENNEAGRAM_TYPE_INFO[parsed.core] : null;
		const rows: { icon: string; label: string; text: string }[] = [];
		let typeIntro = info
			? `${info.name} — ${info.motivation}.`
			: `A shorthand lens on motivation and stress — ask rather than assume.`;
		if (parsed.wing && ENNEAGRAM_TYPE_INFO[parsed.wing]) {
			const wingInfo = ENNEAGRAM_TYPE_INFO[parsed.wing];
			typeIntro += ` The ${parsed.wing} wing can add ${wingInfo.motivation}.`;
		}
		rows.push({ icon: '', label: parsed.label, text: typeIntro });
		if (info) {
			rows.push({ icon: '', label: 'Motivation / focus', text: info.motivation });
			rows.push({ icon: '', label: 'Watch out', text: info.stress });
			rows.push({
				icon: '',
				label: 'Best support',
				text: info.support.replace(/\{name\}/g, subjectName)
			});
		}
		return {
			icon: '',
			label: 'Enneagram',
			text: parsed.label,
			group: 'enneagram',
			rows
		};
	}

	function buildMbtiEnneagramComboChip(
		mbti: string,
		enneaRaw: string,
		subjectName: string,
		relCat?: string
	): PersonInsightChip | null {
		const mbtiKey = mbti.trim().toUpperCase();
		const mbtiInfo = MBTI_TYPES[mbtiKey];
		const parsed = parseEnneagramType(enneaRaw);
		if (!mbtiInfo || !parsed || !parsed.core) return null;
		const enneaInfo = ENNEAGRAM_TYPE_INFO[parsed.core];
		if (!enneaInfo) return null;

		const isYou = subjectName === 'You';
		const verb = isYou ? 'are' : 'is';

		let synthesis = `${mbtiKey} + ${parsed.display} can mean someone who ${mbtiInfo.energy}`;
		synthesis += ` while caring about ${enneaInfo.motivation}`;
		if (parsed.wing && ENNEAGRAM_TYPE_INFO[parsed.wing]) {
			const wingInfo = ENNEAGRAM_TYPE_INFO[parsed.wing];
			synthesis += `, with a ${parsed.wing}-wing emphasis on ${wingInfo.motivation}`;
		}
		synthesis += '.';

		const showUp = `${subjectName} ${verb} likely ${mbtiInfo.traits}, and ${enneaInfo.name.toLowerCase()} patterns may show up when ${subjectName} cares deeply or feels stressed.`;

		const need = `${mbtiInfo.energy.charAt(0).toUpperCase() + mbtiInfo.energy.slice(1)}. Under pressure, ${subjectName} may ${enneaInfo.stress}.`;

		let connect = enneaInfo.support;
		if (relCat && MBTI_RELATIONAL[mbtiKey]?.[relCat]) {
			connect += ` ${MBTI_RELATIONAL[mbtiKey][relCat]}`;
		}

		return {
			icon: '',
			label: 'MBTI + Enneagram',
			text: `${mbtiKey} + ${parsed.display}`,
			group: 'synthesis',
			rows: [
				{ icon: '', label: `${mbtiKey} + ${parsed.display}`, text: synthesis },
				{ icon: '', label: 'How they may show up', text: showUp },
				{ icon: '', label: 'What they may need', text: need },
				{ icon: '', label: 'Best way to connect', text: connect }
			]
		};
	}

	/** Family dynamics interpretation for jur0 */
	const BIRTH_ORDER_INSIGHTS: Record<string, { headline: string; detail: string }> = {
		only: {
			headline: 'Only child',
			detail:
				'Only children tend to be highly responsible, self-reliant, and comfortable as the center of adult attention. They often prefer one-on-one conversations over group settings, and can be perfectionistic because they had no siblings to compare themselves with.'
		},
		eldest: {
			headline: 'Eldest child',
			detail:
				'Eldest children are typically natural leaders who take charge and feel responsible for those around them. They often carry a sense of duty, may be hard on themselves, and deeply value being respected and consulted.'
		},
		middle: {
			headline: 'Middle child',
			detail:
				'Middle children are skilled mediators and diplomats — they grew up navigating between older and younger siblings. They value fairness, are often flexible and easy-going, but may have a quiet need for recognition that is easy to overlook.'
		},
		youngest: {
			headline: 'Youngest child',
			detail:
				'Youngest children tend to be charming, creative, and free-spirited. They often benefited from a more relaxed parenting style and are comfortable taking social risks. They may seek autonomy and resist being told what to do.'
		}
	};

	function buildFamilyDynamicsText(
		birthOrder: string,
		siblings: string,
		firstName: string
	): string {
		const bo = BIRTH_ORDER_INSIGHTS[birthOrder];
		const lines: string[] = [];
		if (bo) {
			lines.push(`${bo.detail}`);
		}
		if (siblings) {
			const parsed = parseSiblingsString(siblings);
			const total = parsed.sisters + parsed.brothers + parsed.half;
			lines.push(`Siblings: ${siblings}.`);
			// Use actual sibling counts and gender composition for contextual insight
			if (birthOrder === 'only' || total === 0) {
				lines.push(
					`Without siblings, ${firstName} learned to entertain themselves and may prefer depth over breadth in relationships.`
				);
			} else if (birthOrder === 'eldest') {
				if (parsed.sisters > 0 && parsed.brothers === 0) {
					lines.push(
						`As the eldest with ${parsed.sisters === 1 ? 'a younger sister' : `${parsed.sisters} younger sisters`}, ${firstName} may feel a protective instinct and act as a role model — worth being aware of if you need to disagree with them.`
					);
				} else if (parsed.brothers > 0 && parsed.sisters === 0) {
					lines.push(
						`Growing up as the eldest with ${parsed.brothers === 1 ? 'a younger brother' : `${parsed.brothers} younger brothers`}, ${firstName} may have a strong sense of authority and feel responsible for guiding others.`
					);
				} else if (parsed.sisters > 0 && parsed.brothers > 0) {
					lines.push(
						`As the eldest of a mixed-gender sibling group (${siblings}), ${firstName} likely developed strong leadership and mediation skills early on.`
					);
				}
			} else if (birthOrder === 'youngest') {
				if (parsed.sisters > 0 && parsed.brothers === 0) {
					lines.push(
						`As the youngest among ${parsed.sisters === 1 ? 'a sister' : `${parsed.sisters} sisters`}, ${firstName} likely grew up with strong female influences and may be comfortable with emotional openness.`
					);
				} else if (parsed.brothers > 0 && parsed.sisters === 0) {
					lines.push(
						`As the youngest with ${parsed.brothers === 1 ? 'an older brother' : `${parsed.brothers} older brothers`}, ${firstName} may have a competitive streak balanced with admiration for their siblings' lead.`
					);
				} else if (parsed.sisters > 0 && parsed.brothers > 0) {
					lines.push(
						`As the youngest of ${total} siblings (${siblings}), ${firstName} likely grew up navigating different personalities and is skilled at reading people.`
					);
				}
			} else if (birthOrder === 'middle') {
				lines.push(
					`Navigating between ${total} sibling${total !== 1 ? 's' : ''} (${siblings}), ${firstName} likely developed strong diplomatic and compromise skills.`
				);
			}
			if (parsed.half > 0) {
				lines.push(
					`Having ${parsed.half} half-sibling${parsed.half !== 1 ? 's' : ''} may have added nuance to ${firstName}'s sense of family identity and belonging.`
				);
			}
		}
		return lines.join(' ');
	}

	/** Parse a siblings string like "2 sisters, 1 brother" into structured counts (w6o0) */
	function parseSiblingsString(s: string): { sisters: number; brothers: number; half: number } {
		const lower = s.toLowerCase();
		const halfMatch = lower.match(/(\d+)\s*half/);
		const sisterMatch = lower.match(/(\d+)\s*sister/);
		const brotherMatch = lower.match(/(\d+)\s*brother/);
		return {
			sisters: sisterMatch ? parseInt(sisterMatch[1], 10) : 0,
			brothers: brotherMatch ? parseInt(brotherMatch[1], 10) : 0,
			half: halfMatch ? parseInt(halfMatch[1], 10) : 0
		};
	}

	/** Compose structured sibling counts back into a readable string (w6o0) */
	function composeSiblingsString(sisters: number, brothers: number, half: number): string {
		const parts: string[] = [];
		if (sisters > 0) parts.push(`${sisters} sister${sisters !== 1 ? 's' : ''}`);
		if (brothers > 0) parts.push(`${brothers} brother${brothers !== 1 ? 's' : ''}`);
		if (half > 0) parts.push(`${half} half-sibling${half !== 1 ? 's' : ''}`);
		return parts.join(', ');
	}

	/** Live draft for My Profile Insights — mirrors form + sibling steppers before save */
	const myProfileInsightsDraft = $derived.by(() => ({
		...myProfileForm,
		siblings: composeSiblingsString(
			myProfileSibSisters,
			myProfileSibBrothers,
			myProfileSibHalf
		)
	}));

	function derivePersonExtraStats(personId: string): {
		rSum: number;
		rCount: number;
		noteCount: number;
		activeDays: number;
	} {
		const social = appState.social as unknown as Record<string, LegacySocialEntry[]>;
		let rSum = 0,
			rCount = 0,
			noteCount = 0;
		const days: Record<string, boolean> = {};
		for (const [date, entries] of Object.entries(social)) {
			if (!Array.isArray(entries)) continue;
			for (const entry of entries) {
				if (entry.personId !== personId) continue;
				days[date] = true;
				if (entry.rating && entry.rating > 0) {
					rSum += entry.rating;
					rCount++;
				}
				if (entry.note?.trim()) noteCount++;
			}
		}
		return { rSum, rCount, noteCount, activeDays: Object.keys(days).length };
	}

	function moodTaggedCount(personId: string): number {
		const mood = appState.mood;
		if (!Array.isArray(mood)) return 0;
		return mood.filter((m: any) => Array.isArray(m.people) && m.people.includes(personId)).length;
	}

	// Upcoming important dates (birthdays, anniversaries)
	interface UpcomingDate {
		personId: string;
		name: string;
		event: string;
		eventKey: 'birthday' | 'anniversary';
		dateKey: string;
		date: Date;
		age: number | null;
	}

	function nextDateOccurrence(dateStr: string, baseDate: Date): Date | null {
		let normalized = dateStr;
		if (isMonthDayKey(dateStr)) normalized = `${baseDate.getFullYear()}-${dateStr}`;
		// f7k8: also handle 0000-MM-DD format (year-unknown stored without stripping)
		else if (/^0000-\d{2}-\d{2}$/.test(dateStr))
			normalized = `${baseDate.getFullYear()}-${dateStr.slice(5)}`;
		if (!isDateKey(normalized)) return null;
		const d = new Date(`${normalized}T12:00:00`);
		if (isNaN(d.getTime())) return null;
		const month = d.getMonth();
		const day = d.getDate();
		let y = baseDate.getFullYear();
		const lastDay = new Date(y, month + 1, 0).getDate();
		let next = new Date(y, month, Math.min(day, lastDay), 12, 0, 0, 0);
		if (next < baseDate) {
			y++;
			const ld = new Date(y, month + 1, 0).getDate();
			next = new Date(y, month, Math.min(day, ld), 12, 0, 0, 0);
		}
		return next;
	}

	function ordinal(n: number): string {
		const s = ['th', 'st', 'nd', 'rd'];
		const v = n % 100;
		return n + (s[(v - 20) % 10] || s[v] || s[0]);
	}

	const upcomingDates = $derived.by((): UpcomingDate[] => {
		const now = new Date();
		now.setHours(0, 0, 0, 0);
		const end = new Date(now);
		end.setDate(end.getDate() + 30);
		const startKey = now.toISOString().slice(0, 10);
		const endKey = end.toISOString().slice(0, 10);
		const out: UpcomingDate[] = [];
		for (const p of people) {
			if (p.birthday) {
				const next = nextDateOccurrence(p.birthday, now);
				if (next) {
					const key = next.toISOString().slice(0, 10);
					if (key >= startKey && key <= endKey) {
						const bd = new Date(`${p.birthday}T12:00:00`);
						const age =
							!p.birthdayYearUnknown && bd.getFullYear() >= 1900
								? next.getFullYear() - bd.getFullYear()
								: null;
						out.push({
							personId: p.id,
							name: p.name,
							event: 'Birthday',
							eventKey: 'birthday',
							dateKey: key,
							date: next,
							age
						});
					}
				}
			}
			if (p.relCat === 'Partner' && (p as any).anniversary) {
				const next = nextDateOccurrence((p as any).anniversary, now);
				if (next) {
					const key = next.toISOString().slice(0, 10);
					if (key >= startKey && key <= endKey) {
						out.push({
							personId: p.id,
							name: p.name,
							event: 'Anniversary',
							eventKey: 'anniversary',
							dateKey: key,
							date: next,
							age: null
						});
					}
				}
			}
		}
		out.sort((a, b) => a.dateKey.localeCompare(b.dateKey));
		return out;
	});

	// All people view helpers
	function toggleOverdueSection(): void {
		overdueOpen = !overdueOpen;
	}

	function quickLogOverduePerson(personId: string): void {
		setSocialSubtab('log');
		logComposerMode = 'individual';
		interactionForm.personIds = [personId];
		interactionForm.type = 'saw';
		interactionForm.rating = 0;
		interactionForm.note = '';
		interactionForm.place = '';
		interactionForm.placeCategory = '';
	}

	function openLettersForPerson(personId: string): void {
		goto(`/journal?subtab=letters&person=${personId}`);
	}

	function deletePerson(personId: string): void {
		requestDelete(personId);
	}

	function toggleCategorySection(catName: string): void {
		categoryOpen[catName] = !categoryOpen[catName];
	}

	function expandAllCategories(): void {
		for (const option of RELATIONSHIP_OPTIONS) {
			categoryOpen[option] = true;
		}
		categoryOpen['Other'] = true;
	}

	function collapseAllCategories(): void {
		categoryOpen = {};
	}

	function filterPeopleBySearch(person: LegacyPerson, query: string): boolean {
		if (!query) return true;
		const q = query.toLowerCase().trim();
		const name = (person.name || '').toLowerCase();
		const relCat = (person.relCat || '').toLowerCase();
		const relation = (person.relation || '').toLowerCase();
		const tags = (person.tags || '').toLowerCase();
		const mbti = (person.mbti || '').toLowerCase();
		const college = ((person as any).college || '').toLowerCase();
		const hometown = ((person as any).hometown || '').toLowerCase();
		const city = ((person as any).city || '').toLowerCase();
		return (
			name.includes(q) ||
			relCat.includes(q) ||
			relation.includes(q) ||
			tags.includes(q) ||
			mbti.includes(q) ||
			college.includes(q) ||
			hometown.includes(q) ||
			city.includes(q)
		);
	}

	function getOverduePeople(): LegacyPerson[] {
		return people.filter((person) => {
			const stats = deriveInteractionStats(person.id);
			const contactOverdue = isGoalOverdue(person.contactGoal, stats.lastCalledTextedDays);
			const seeOverdue = isGoalOverdue(person.seeGoal, stats.lastSeenDays);
			return contactOverdue || seeOverdue;
		});
	}

	function groupPeopleByRelCat(): Record<string, LegacyPerson[]> {
		const grouped: Record<string, LegacyPerson[]> = {};
		for (const option of RELATIONSHIP_OPTIONS) {
			grouped[option] = [];
		}
		grouped['Other'] = [];

		for (const person of people) {
			const rc = (person.relCat || '').trim();
			const match = RELATIONSHIP_OPTIONS.find((o) => o.toLowerCase() === rc.toLowerCase());
			const cat = match || 'Other';
			if (!grouped[cat]) grouped[cat] = [];
			grouped[cat].push(person);
		}

		// Sort within each category
		for (const cat in grouped) {
			grouped[cat].sort((a, b) => (a.name || '').localeCompare(b.name || ''));
		}

		return grouped;
	}

	function getNudgePeople(): Array<{
		person: LegacyPerson;
		lastContactDays: number | null;
		overdueDays: number | null;
	}> {
		if (selectedDate !== todayKey()) return [];
		const todayEntryIds = new Set(selectedDateRows.map((r) => r.entry.personId));
		// Overdue: have a goal and it's exceeded (or never contacted)
		const overdueNudge = people
			.filter(
				(p) =>
					!todayEntryIds.has(p.id) &&
					(isGoalOverdue(p.contactGoal, deriveInteractionStats(p.id).lastCalledTextedDays) ||
						isGoalOverdue(p.seeGoal, deriveInteractionStats(p.id).lastSeenDays))
			)
			.map((p) => {
				const stats = deriveInteractionStats(p.id);
				return {
					person: p,
					lastContactDays: stats.lastContactDays,
					overdueDays: stats.lastContactDays ?? 999
				};
			})
			.sort((a, b) => (a.person.name || '').localeCompare(b.person.name || ''));
		// Quiet: not overdue but last contact ≥ 21 days ago
		const quietNudge = people
			.filter((p) => {
				if (todayEntryIds.has(p.id)) return false;
				const stats = deriveInteractionStats(p.id);
				if (
					isGoalOverdue(p.contactGoal, stats.lastCalledTextedDays) ||
					isGoalOverdue(p.seeGoal, stats.lastSeenDays)
				)
					return false;
				if (stats.lastContactDays === null) return false;
				return stats.lastContactDays >= 21;
			})
			.map((p) => {
				const stats = deriveInteractionStats(p.id);
				return { person: p, lastContactDays: stats.lastContactDays, overdueDays: null };
			})
			.sort((a, b) => (a.person.name || '').localeCompare(b.person.name || ''));
		return [...overdueNudge, ...quietNudge].slice(0, 5);
	}

	function formatLastContact(days: number | null): string {
		if (days === null) return 'never logged';
		if (days < 0) return 'never logged';
		if (days === 0) return 'today';
		if (days === 1) return 'yesterday';
		return `${days}d ago`;
	}

	// ─── Social inbox: overdue contacts + text inbox (hpdv, l8kr) ────────────────

	/** Full inbox: overdue + pending contacts who have logged interactions. */
	const socialInboxItems = $derived.by<InboxItem[]>(() => {
		const ppl = appState.people ?? [];
		const social = appState.social ?? {};
		if (!ppl.length) return [];

		// Build last-session index (same O(m) approach as extractInboxItems)
		const lastSession = new Map<string, { date: string; type: string }>();
		for (const [date, sessions] of Object.entries(social)) {
			if (!date || !Array.isArray(sessions)) continue;
			for (const session of sessions as any[]) {
				if (!session?.people) continue;
				for (const pid of session.people) {
					if (!pid) continue;
					const existing = lastSession.get(pid);
					if (!existing || date > existing.date) {
						lastSession.set(pid, { date, type: session.type });
					}
				}
			}
		}

		const today = new Date();
		const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
		const MS_PER_DAY = 86400000;
		const OVERDUE_DAYS = 3;
		const RESPONSE_NEEDED = new Set(['texted', 'called']);

		type Status = 'overdue' | 'pending';
		const items: (InboxItem & { _sort: number })[] = [];

		for (const person of ppl) {
			if (!person?.id) continue;
			const entry = lastSession.get(person.id);

			// Skip people with no interactions logged (59iz)
			if (!entry) continue;

			const d = new Date(`${entry.date}T12:00:00`);
			const t = new Date(`${todayStr}T12:00:00`);
			const days = Math.max(0, Math.floor((t.getTime() - d.getTime()) / MS_PER_DAY));

			if (!RESPONSE_NEEDED.has(entry.type)) continue; // saw/online — no action
			let status: Status;
			let sortRank: number;
			if (days > OVERDUE_DAYS) {
				status = 'overdue';
				sortRank = 0;
			} else if (days >= 1) {
				status = 'pending';
				sortRank = 1;
			} else continue; // same-day — no action

			items.push({
				personId: person.id,
				personName: person.name ?? '(unknown)',
				lastInteractionType: entry.type as any,
				lastInteractionDate: entry.date,
				daysSince: days,
				status: status as any,
				contactGoal: person.contactGoal ?? '',
				_sort: sortRank
			});
		}

		// Sort: overdue first (oldest first), then pending
		return items.sort((a, b) => {
			if (a._sort !== b._sort) return a._sort - b._sort;
			const aDays = a.daysSince ?? 9999;
			const bDays = b.daysSince ?? 9999;
			return bDays - aDays;
		}) as InboxItem[];
	});

	const textInbox = $derived(((appState as any).textInbox as TextEntry[]) ?? []);
	const unrepliedTexts = $derived(textInbox.filter((t: TextEntry) => !t.replied));
	const overdueTexts = $derived(
		unrepliedTexts.filter((t: TextEntry) => {
			if (!t.receivedAt) return false; // Not overdue if no time recorded
			const received = new Date(t.receivedAt).getTime();
			return Date.now() - received > 24 * 60 * 60 * 1000;
		})
	);

	let textInboxOpen = $state(false);
	let newTextPersonName = $state('');
	let newTextNote = $state('');
	let newTextDate = $state('');
	let newTextTime = $state('');
	let showTextAddForm = $state(false);
	let editingTextId = $state<string | null>(null);
	let editTextNote = $state('');
	let editTextDate = $state('');
	let editTextTime = $state('');
	// jmgh / phza / mllp: edit form now uses a search-and-chip widget like
	// the quick-add path, with a multi-select array. On save, a single
	// person updates the original entry, while multi-select fans the
	// entry out into one entry per person (matching how the quick-add
	// form persists multi-people texts).
	let editTextPersonIds = $state<string[]>([]);
	let editTextPersonSearch = $state('');
	let textPersonSearch = $state('');
	let newTextPersonIds = $state<string[]>([]);
	let selectedTextIds = $state<Set<string>>(new Set());

	function logIncomingText(): void {
		let receivedAt: string | undefined;
		// ors4: date-only entries (date provided, no time) should persist
		// without a clock value — formatTextTime renders date-only when
		// noTime is true. Previously we filled in the user's *current*
		// time of day, which read as if they'd actually noted the time.
		let noTime = false;
		if (newTextDate) {
			// User provided a date
			if (newTextTime) {
				// User provided both date and time - use them
				const [hh, mm] = newTextTime.split(':').map(Number);
				const d = new Date(newTextDate + 'T00:00:00');
				d.setHours(hh, mm, 0, 0);
				receivedAt = d.toISOString();
			} else {
				// Date only — anchor at noon so timezone math is stable
				// and flag noTime so the label is "Apr 27" not "Apr 27 · 3:42 PM".
				const d = new Date(newTextDate + 'T12:00:00');
				receivedAt = d.toISOString();
				noTime = true;
			}
		} else if (newTextTime) {
			// User provided time but no date - use today at that time
			const [hh, mm] = newTextTime.split(':').map(Number);
			const d = new Date();
			d.setHours(hh, mm, 0, 0);
			receivedAt = d.toISOString();
		}
		// Neither date nor time provided — leave receivedAt undefined ("no time logged")
		const note = newTextNote.trim() || undefined;
		const selectedIds = newTextPersonIds.filter((personId) => !!peopleById[personId]);
		const freeformName =
			selectedIds.length === 0
				? newTextPersonName.trim() || textPersonSearch.trim() || 'Unknown'
				: '';
		const entries: TextEntry[] = selectedIds.length
			? selectedIds.map((personId, index) => ({
					id: `tx${Date.now().toString(36)}-${index}`,
					personId,
					receivedAt,
					noTime,
					note,
					replied: false
				}))
			: [
					{
						id: 'tx' + Date.now().toString(36),
						personId: '',
						personName: freeformName,
						receivedAt,
						noTime,
						note,
						replied: false
					}
				];
		if (!(appState as any).textInbox) (appState as any).textInbox = [];
		(appState as any).textInbox = [(appState as any).textInbox, entries].flat();
		newTextPersonIds = [];
		newTextPersonName = '';
		newTextNote = '';
		newTextDate = '';
		newTextTime = '';
		textPersonSearch = '';
		textInboxOpen = false;
		showTextAddForm = false;
	}

	function markTextReplied(id: string): void {
		const entry = (((appState as any).textInbox as TextEntry[]) ?? []).find(
			(t: TextEntry) => t.id === id
		);
		(appState as any).textInbox = (((appState as any).textInbox as TextEntry[]) ?? []).map(
			(t: TextEntry) =>
				t.id === id ? { ...t, replied: true, repliedAt: new Date().toISOString() } : t
		);
		// Auto-create a social log entry for the text reply
		if (entry?.personId) {
			const date = todayKey();
			const bucket = ensureSocialBucket(date);
			bucket.push({
				personId: entry.personId,
				type: 'texted',
				rating: 0,
				note: entry.note ? `Replied to: ${entry.note}` : 'Replied to text',
				place: undefined,
				placeCategory: undefined,
				venueKind: undefined
			});
			const person = peopleById[entry.personId];
			if (person) updatePersonInteractionDates(person, date, 'texted');
		}
	}

	function deleteTextEntry(id: string): void {
		(appState as any).textInbox = (((appState as any).textInbox as TextEntry[]) ?? []).filter(
			(t: TextEntry) => t.id !== id
		);
	}

	function markSelectedReplied(): void {
		for (const id of selectedTextIds) markTextReplied(id);
		selectedTextIds = new Set();
	}

	function toggleTextSelect(id: string): void {
		const next = new Set(selectedTextIds);
		if (next.has(id)) next.delete(id);
		else next.add(id);
		selectedTextIds = next;
	}

	function selectAllTexts(): void {
		selectedTextIds = new Set(unrepliedTexts.map((t: TextEntry) => t.id));
	}

	function clearTextSelection(): void {
		selectedTextIds = new Set();
	}

	function addTextPersonSelection(personId: string): void {
		if (!peopleById[personId] || newTextPersonIds.includes(personId)) return;
		newTextPersonIds = [...newTextPersonIds, personId];
		newTextPersonName = '';
		textPersonSearch = '';
	}

	function removeTextPersonSelection(personId: string): void {
		newTextPersonIds = newTextPersonIds.filter((id) => id !== personId);
	}

	function undoTextReply(id: string): void {
		(appState as any).textInbox = (((appState as any).textInbox as TextEntry[]) ?? []).map(
			(t: TextEntry) => (t.id === id ? { ...t, replied: false, repliedAt: undefined } : t)
		);
	}

	function startEditText(t: TextEntry): void {
		editingTextId = t.id;
		editTextNote = t.note ?? '';
		// jmgh / phza: seed the multi-select with the entry's current person
		// (if any) so the chip is visible at first paint. mllp: search field
		// starts empty.
		editTextPersonIds = t.personId ? [t.personId] : [];
		editTextPersonSearch = '';
		const d = t.receivedAt ? new Date(t.receivedAt) : null;
		editTextDate = d ? d.toISOString().slice(0, 10) : '';
		// ytfb: respect noTime on load so the time input stays empty (the
		// placeholder reads "Time (optional)") instead of forcing a value.
		editTextTime = d && !t.noTime
			? `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
			: '';
	}

	function commitEditText(): void {
		if (!editingTextId) return;
		const eid = editingTextId;
		const note = editTextNote.trim() || undefined;
		let newDate: string | undefined;
		// ytfb: when editTextTime is empty, treat this as "date only" by
		// flagging noTime so formatTextTime skips the clock portion. The
		// stored timestamp uses noon local time as a stable, timezone-safe
		// anchor for the date itself.
		const noTime = editTextDate ? !editTextTime : false;
		if (editTextDate) {
			const [hh, mm] = (editTextTime || '12:00').split(':').map(Number);
			const d = new Date(editTextDate + 'T12:00:00');
			d.setHours(hh ?? 12, mm ?? 0, 0, 0);
			newDate = d.toISOString();
		}
		const inbox = ((appState as any).textInbox as TextEntry[]) ?? [];
		const original = inbox.find((t) => t.id === eid);
		const personIds = editTextPersonIds.length > 0 ? editTextPersonIds : [''];
		// jmgh / phza: when editing produces 2+ people, replace the original
		// entry with one entry per person (mirrors quick-add's fan-out). A
		// single person updates the original entry in place. Removing all
		// people preserves the original personId — the entry stays as-is
		// with whatever it had before.
		if (personIds.length === 1) {
			const onlyPid = personIds[0];
			(appState as any).textInbox = inbox.map((t) =>
				t.id === eid
					? {
							...t,
							note,
							personId: onlyPid || t.personId,
							...(newDate ? { receivedAt: newDate } : {}),
							noTime: editTextDate ? noTime : t.noTime
						}
					: t
			);
		} else {
			const idBase = `${original?.id || 'tx'}-${Date.now().toString(36)}`;
			const fanned: TextEntry[] = personIds.map((pid, i) => ({
				...(original ?? ({} as TextEntry)),
				id: i === 0 ? eid : `${idBase}-${i}`,
				personId: pid,
				note,
				...(newDate ? { receivedAt: newDate } : {}),
				noTime: editTextDate ? noTime : original?.noTime
			}));
			(appState as any).textInbox = inbox.flatMap((t) =>
				t.id === eid ? fanned : [t]
			);
		}
		editingTextId = null;
		editTextNote = '';
		editTextDate = '';
		editTextTime = '';
		editTextPersonIds = [];
		editTextPersonSearch = '';
	}

	const editTextPersonSuggestions = $derived.by(() => {
		const q = editTextPersonSearch.trim().toLowerCase();
		return people
			.filter((p) => !editTextPersonIds.includes(p.id))
			.filter((p) => !q || (p.name || '').toLowerCase().includes(q))
			.sort((a, b) => (a.name || '').localeCompare(b.name || ''))
			.slice(0, 8);
	});

	function addEditTextPerson(personId: string): void {
		if (!editTextPersonIds.includes(personId)) {
			editTextPersonIds = [...editTextPersonIds, personId];
		}
		editTextPersonSearch = '';
	}

	function removeEditTextPerson(personId: string): void {
		editTextPersonIds = editTextPersonIds.filter((id) => id !== personId);
	}

	const selectedTextPeople = $derived(
		newTextPersonIds
			.map((personId) => peopleById[personId])
			.filter((person): person is LegacyPerson => !!person)
	);

	const filteredTextPeople = $derived.by(() => {
		const q = textPersonSearch.trim().toLowerCase();
		return people
			.filter((person) => !newTextPersonIds.includes(person.id))
			.filter((person) => !q || (person.name || '').toLowerCase().includes(q))
			.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
	});

	function textPersonName(t: TextEntry): string {
		if (t.personId) {
			const p = people.find((x) => x.id === t.personId);
			return p?.name || t.personName || 'Unknown';
		}
		return t.personName || 'Unknown';
	}

	function textPersonColor(t: TextEntry): string {
		if (t.personId) {
			const p = people.find((x) => x.id === t.personId);
			if (p) return relColor(p.relCat);
		}
		return '#999';
	}

	function formatTextTime(iso: string | undefined, noTime = false): string {
		if (!iso) return 'no time logged';
		const d = new Date(iso);
		const now = new Date();
		const diffMs = now.getTime() - d.getTime();
		// ytfb: when the user explicitly cleared the time, omit the clock
		// portion from every label so the entry reads as date-only.
		const time = noTime ? '' : d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
		const sep = time ? ` · ${time}` : '';
		if (diffMs < 0) return time || d.toLocaleDateString([], { month: 'short', day: 'numeric' });
		const diffH = Math.floor(diffMs / 3600000);
		const diffM = Math.floor(diffMs / 60000);
		const diffD = Math.floor(diffMs / 86400000);
		if (diffM < 60) return `${diffM}m ago${sep}`;
		if (diffH < 24) return `${diffH}h ago${sep}`;
		if (diffD < 30) {
			return diffD === 1 ? `Yesterday${sep}` : `${diffD}d ago${sep}`;
		}
		const dateStr = d.toLocaleDateString([], { month: 'short', day: 'numeric' });
		return `${dateStr}${sep}`;
	}
</script>

<svelte:head>
	<title>Ritual — Social</title>
</svelte:head>

<div class="social-shell">
	<!-- ─── Phase 7: People hero ─── -->
	<div class="pe-header">
		<div class="pe-header-left">
			<SectionLabel>PEOPLE</SectionLabel>
			<h1 class="pe-h1" style:font-family="var(--sf)">
				Relationships, kept warm<span class="pe-period">.</span>
			</h1>
			<p class="pe-sub" style:font-family="var(--sf)">Cadences for the people who matter. Not a CRM.</p>
		</div>
		<div class="pe-header-right">
			<Button kind="secondary" onclick={triggerVCardImport}>Import</Button>
			<Button kind="primary" onclick={openNewPerson}>+ Add person</Button>
			<input bind:this={importFileInput} type="file" accept=".vcf,text/vcard,text/x-vcard" style="display:none" onchange={ciOnFileChosen} />
		</div>
	</div>


	{#if importNotice}
		<div class="card social-banner">{importNotice}</div>
	{/if}

	{#if contactsImport?.open}
		{@const ci = contactsImport}
		{@const cand = ci.candidates ?? []}
		{@const inc = ci.included ?? []}
		{@const sum = ci.candidates
			? buildPreflightSummary(ci.candidates, ci.included ?? [], ci.limits)
			: null}
		{@const dupIndices = ciDuplicateIndices()}
		<div
			class="modal-overlay"
			role="dialog"
			aria-modal="true"
			aria-label="Import contacts from vCard"
		>
			<div class="modal-content vcard-wizard">
				<!-- Header -->
				<div class="vcard-wizard-head">
					<div>
						<h3>Import contacts from vCard</h3>
						{#if ci.step < 6}
							<div class="ci-step-indicator">Step {Math.min(ci.step, 5)} of 5</div>
						{/if}
					</div>
					<button type="button" class="ibtn" onclick={ciCancel} aria-label="Close">✕</button>
				</div>

				<!-- Step 1: Upload file -->
				{#if ci.step === 1}
					<div class="card ci-card">
						<div class="sec-label">Upload file</div>
						<p class="ci-privacy-note">
							Your contact file is read <strong>on this device only</strong>. It is
							<strong>not uploaded</strong>.
						</p>
						<p class="ci-hint">
							Imports use <strong>exact names</strong> (after normalizing spaces and letter case).
							People with the same display name may be treated as the same person — choose
							<strong>Create new</strong>
							or <strong>Update</strong> in the duplicate step.
						</p>
						<p class="ci-hint" style="margin-bottom:12px">
							Max file size 12 MB. Large exports may read only the first 8,000 cards.
						</p>
						<details class="contacts-import-howto">
							<summary>How to get a file from Apple Contacts</summary>
							<div class="contacts-import-howto__body">
								<p>
									Ritual can't open the Contacts app for you in the browser — export a <strong
										>.vcf</strong
									> first, then choose it below.
								</p>
								<p>
									<strong>Mac:</strong> Open Contacts, select the people you want, then
									<strong>File → Export → Export vCard…</strong> and save the file.
								</p>
								<p style="margin:0">
									<strong>iPhone or iPad:</strong> Contacts → <strong>Select</strong> people →
									<strong>Share</strong>
									→ <strong>Save to Files</strong> (or share to this device). If the file is on another
									device, AirDrop or sync it here first.
								</p>
							</div>
						</details>
						<label class="field" style="margin-top:12px">
							<span class="sec-label">Choose your exported .vcf file</span>
							<button
								type="button"
								class="btns"
								style="margin-top:var(--space-1-5)"
								onclick={ciPickFile}
								disabled={ci.parseBusy}>Choose .vcf file…</button
							>
						</label>
						{#if ci.parseBusy}
							<div class="ci-loading" aria-live="polite">Reading contacts…</div>
						{/if}
						{#if ci.parseError}
							<div class="ci-error" role="alert">{ci.parseError}</div>
						{/if}
						{#if sum && cand.length}
							<div class="ci-parse-summary">
								Found {cand.length} card(s). Importable: {sum.importableCount ?? '—'}. Skipped (file
								or limits): {sum.skippedParseCount ?? '—'}.
							</div>
						{/if}
						{#if ci.limits?.cardsTruncated}
							<div class="ci-warn">
								Only the first 8,000 cards were read. Export a smaller group or split the file.
							</div>
						{/if}
					</div>
				{/if}

				<!-- Step 2: Select contacts -->
				{#if ci.step === 2}
					<div class="card ci-card ci-card--scroll">
						{#if !cand.length}
							<p class="ci-hint">No contacts found in this file. Try another export.</p>
						{:else}
							<div class="sec-label">What should we import?</div>
							<label class="ci-toggle-row">
								<input
									type="checkbox"
									checked={ci.toggles.importNames}
									onchange={(e) => {
										if (contactsImport)
											contactsImport.toggles.importNames = (
												e.currentTarget as HTMLInputElement
											).checked;
									}}
								/>
								Import names
							</label>
							<div class="ci-toggle-hint">Used for each person's name in People.</div>
							<label class="ci-toggle-row" style="margin-top:var(--space-2-5)">
								<input
									type="checkbox"
									checked={ci.toggles.importBirthdays}
									onchange={(e) => {
										if (contactsImport)
											contactsImport.toggles.importBirthdays = (
												e.currentTarget as HTMLInputElement
											).checked;
									}}
								/>
								Import birthdays
							</label>
							<div class="ci-toggle-hint">Saved to the Birthday field when valid.</div>
							<label class="ci-toggle-row" style="margin-top:var(--space-2-5)">
								<input
									type="checkbox"
									checked={ci.toggles.importOrgTags}
									onchange={(e) => {
										if (contactsImport)
											contactsImport.toggles.importOrgTags = (
												e.currentTarget as HTMLInputElement
											).checked;
									}}
								/>
								Import organization as tags
							</label>
							<div class="ci-toggle-hint">Company/org text is added as tags (deduped).</div>

							<div class="sec-label" style="margin-top:var(--space-3-5)">
								Who should we include?
							</div>
							<div class="ci-select-btns">
								<button
									type="button"
									class="btns"
									onclick={() => {
										if (contactsImport?.included)
											contactsImport.included =
												contactsImport.candidates?.map((c) => !!c.importable) ?? [];
									}}>Select all</button
								>
								<button
									type="button"
									class="btns"
									onclick={() => {
										if (contactsImport?.included)
											contactsImport.included = contactsImport.candidates?.map(() => false) ?? [];
									}}>Select none</button
								>
							</div>
							<p class="ci-hint" style="margin:0 0 var(--space-2)">
								Uncheck anyone you don't want in this import.
							</p>
							<div class="ci-candidate-list">
								{#each cand as c, j (j)}
									<label class="ci-candidate-row" style="opacity:{c.importable ? 1 : 0.55}">
										<input
											type="checkbox"
											checked={inc[j] !== false}
											disabled={!c.importable}
											onchange={(e) => {
												if (contactsImport?.included)
													contactsImport.included[j] = (
														e.currentTarget as HTMLInputElement
													).checked;
											}}
										/>
										<span>
											<strong>{c.displayName || '(no name)'}</strong>{c.org ? ` · ${c.org}` : ''}
											{#if !c.importable && c.reasons?.includes('name_required')}<span
													class="ci-muted"
												>
													(missing name)</span
												>{/if}
											{#if c.importable && c.birthdayReasons?.includes('birthday_year_required')}<span
													class="ci-muted"
												>
													(birthday skipped — year missing in vCard)</span
												>{/if}
										</span>
									</label>
								{/each}
							</div>
							<p class="ci-impact">{ciStep2ImpactLine()}</p>
						{/if}
					</div>
				{/if}

				<!-- Step 3: Set defaults for new contacts -->
				{#if ci.step === 3}
					{@const selectedNew = cand.filter((c, i) => inc[i] !== false && c.importable).length}
					<div class="card ci-card">
						<div class="sec-label">Set defaults for new contacts</div>
						<p class="ci-toggle-hint" style="margin-bottom:var(--space-3)">
							These values are applied only to the {selectedNew} newly created contact{selectedNew !==
							1
								? 's'
								: ''} (not updates to existing people). Leave blank to skip a field.
						</p>
						<div class="ci-bulk-row">
							<label class="ci-bulk-label" for="ci-bulk-rel">Relationship</label>
							<select id="ci-bulk-rel" class="ci-bulk-select" bind:value={ci.bulkDefaults.relCat}>
								<option value="">Not set</option>
								{#each ['Partner', 'Close Friend', 'Family', 'Friend', 'Coworker', 'Mentor', 'Acquaintance'] as opt (opt)}
									<option value={opt}>{opt}</option>
								{/each}
							</select>
						</div>
						<div class="ci-bulk-row">
							<label class="ci-bulk-label" for="ci-bulk-hometown">Hometown</label>
							<input
								id="ci-bulk-hometown"
								class="ci-bulk-input"
								type="text"
								placeholder="e.g. Seattle, WA"
								bind:value={ci.bulkDefaults.hometown}
							/>
						</div>
						<div class="ci-bulk-row">
							<label class="ci-bulk-label" for="ci-bulk-city">Current city</label>
							<input
								id="ci-bulk-city"
								class="ci-bulk-input"
								type="text"
								placeholder="e.g. NYC"
								bind:value={ci.bulkDefaults.city}
							/>
						</div>
						<div class="ci-bulk-row">
							<label class="ci-bulk-label" for="ci-bulk-college">College</label>
							<input
								id="ci-bulk-college"
								class="ci-bulk-input"
								type="text"
								placeholder="e.g. NYU, Stanford"
								bind:value={ci.bulkDefaults.college}
							/>
						</div>
					</div>
				{/if}

				<!-- Step 4: Duplicates -->
				{#if ci.step === 4}
					{@const newCount = cand.filter(
						(c, i) => inc[i] !== false && c.importable && !dupIndices.includes(i)
					).length}
					<div class="card ci-card ci-card--scroll">
						<div class="ci-badge-row">
							<span class="ci-badge">New contacts: {newCount}</span>
							<span class="ci-badge">Same name in People: {dupIndices.length}</span>
							<span class="ci-badge">Skipped (file or limits): {sum?.skippedParseCount ?? 0}</span>
						</div>
						<div class="sec-label">Default action for duplicates</div>
						<div class="ci-radio-group" style="margin:var(--space-2) 0 var(--space-3-5)">
							<label
								><input
									type="radio"
									name="ci-dup-bulk"
									checked={ci.duplicateBulk === 'create'}
									onchange={() => {
										if (contactsImport) contactsImport.duplicateBulk = 'create';
									}}
								/> Create as new person</label
							>
							<label
								><input
									type="radio"
									name="ci-dup-bulk"
									checked={ci.duplicateBulk === 'update'}
									onchange={() => {
										if (contactsImport) contactsImport.duplicateBulk = 'update';
									}}
								/> Update existing person</label
							>
							<label
								><input
									type="radio"
									name="ci-dup-bulk"
									checked={ci.duplicateBulk === 'skip'}
									onchange={() => {
										if (contactsImport) contactsImport.duplicateBulk = 'skip';
									}}
								/> Skip this contact</label
							>
						</div>
						{#each dupIndices as idx (idx)}
							{@const dc = cand[idx]}
							{@const dmatch = findDuplicateMatch(
								appState.people as any[],
								canonicalizeName(dc.displayName),
								dc.birthday
							)}
							{@const localAction = ci.rowAction[idx]?.action ?? ci.duplicateBulk}
							<div class="card ci-dup-card">
								<div class="ci-dup-title">
									Imported: {dc.displayName} — same name: {dmatch?.name ?? ''}
								</div>
								<div class="ci-muted" style="margin-bottom:var(--space-2)">This contact action</div>
								<div class="ci-radio-group" style="margin-bottom:var(--space-2)">
									<label
										><input
											type="radio"
											name="ci-row-{idx}"
											checked={localAction === 'create'}
											onchange={() => {
												if (contactsImport) contactsImport.rowAction[idx] = { action: 'create' };
											}}
										/> Create as new person</label
									>
									<label
										><input
											type="radio"
											name="ci-row-{idx}"
											checked={localAction === 'update'}
											onchange={() => {
												if (contactsImport) contactsImport.rowAction[idx] = { action: 'update' };
											}}
										/> Update existing person</label
									>
									<label
										><input
											type="radio"
											name="ci-row-{idx}"
											checked={localAction === 'skip'}
											onchange={() => {
												if (contactsImport) contactsImport.rowAction[idx] = { action: 'skip' };
											}}
										/> Skip this contact</label
									>
								</div>
								{#if dc.birthday && dmatch?.birthday && dc.birthday !== dmatch.birthday}
									<div class="ci-muted">Birthday differs — pick Update carefully.</div>
								{/if}
							</div>
						{/each}
						{#if !dupIndices.length}
							<p class="ci-muted">No duplicate names found. Continue to confirm.</p>
						{/if}
					</div>
				{/if}

				<!-- Step 5: Confirm -->
				{#if ci.step === 5}
					{@const dec = ciBuildDecisions() as any}
					{@const plan = buildImportPlan(cand, appState.people as any[], inc, ci.toggles, dec)}
					{@const ops = plan.operations}
					{@const cr = ops.filter((o) => o.type === 'create').length}
					{@const up = ops.filter((o) => o.type === 'update').length}
					{@const sk = ops.filter((o) => o.type === 'skip').length}
					{@const nameChanges =
						ci.toggles.importNames !== false
							? ops.filter((o) => {
									if (o.type !== 'update' || !o.targetId || !o.candidate) return false;
									const ep = (appState.people as any[]).find((p: any) => p.id === o.targetId);
									return (
										ep &&
										ep.name &&
										o.candidate.displayName.trim() &&
										ep.name.trim() !== o.candidate.displayName.trim()
									);
								})
							: []}
					<div class="card ci-card">
						{#if ci.autoSkippedDupStep}
							<div class="ci-muted" aria-live="polite" style="margin-bottom:var(--space-2-5)">
								No duplicate names in People — confirm below.
							</div>
						{/if}
						<div class="sec-label">Confirm import</div>
						<p class="ci-hint" style="margin:var(--space-2-5) 0">
							Names and birthdays from the file overwrite existing fields when you choose Update.
							Tags from organization are <strong>appended</strong> and deduped (case-insensitive).
						</p>
						{#if nameChanges.length > 0}
							<div class="ci-warn" role="alert" style="margin-bottom:var(--space-2-5)">
								⚠ {nameChanges.length} contact{nameChanges.length > 1 ? 's' : ''} will have {nameChanges.length >
								1
									? 'their names'
									: 'their name'} replaced — the file has different names than what's currently saved.
								Go back to toggle off <strong>Update names</strong> to keep existing names.
							</div>
						{/if}
						<ul class="ci-summary-list">
							<li>New people: {cr}</li>
							<li>Updates: {up}</li>
							<li>Skipped (duplicates): {sk}</li>
							<li>Not selected by you: {sum?.notSelectedCount ?? 0}</li>
							<li>Skipped (file or limits): {sum?.skippedParseCount ?? 0}</li>
						</ul>
						{#if ci.bulkDefaults.relCat || ci.bulkDefaults.hometown || ci.bulkDefaults.city || ci.bulkDefaults.college}
							<div class="ci-defaults-preview">
								<div class="sec-label" style="margin-top:var(--space-2-5)">
									Defaults for new contacts
								</div>
								<ul class="ci-summary-list">
									{#if ci.bulkDefaults.relCat}<li>Relationship: {ci.bulkDefaults.relCat}</li>{/if}
									{#if ci.bulkDefaults.hometown}<li>Hometown: {ci.bulkDefaults.hometown}</li>{/if}
									{#if ci.bulkDefaults.city}<li>Current city: {ci.bulkDefaults.city}</li>{/if}
									{#if ci.bulkDefaults.college}<li>College: {ci.bulkDefaults.college}</li>{/if}
								</ul>
							</div>
						{/if}
						{#if ci.applyError}
							<div class="ci-error" role="alert">{ci.applyError}</div>
						{/if}
					</div>
				{/if}

				<!-- Step 6: Success -->
				{#if ci.step === 6 && ci.successStats}
					<div class="card ci-card" aria-live="polite">
						<div class="sec-label">Import complete</div>
						<p style="font-size:var(--text-sm-md);margin:var(--space-2) 0">
							Created {ci.successStats.created}, updated {ci.successStats.updated}, skipped {ci
								.successStats.skipped}.
						</p>
					</div>
				{/if}

				<!-- Footer -->
				{#if ci.step < 6}
					<div class="ci-footer">
						<div>
							{#if ci.step > 1}
								<button type="button" class="btns" onclick={ciBack} disabled={ci.applying}
									>Back</button
								>
							{/if}
						</div>
						<div class="ci-footer-right">
							<button type="button" class="btns" onclick={ciCancel} disabled={ci.applying}
								>Cancel</button
							>
							{#if ci.step === 1 && cand.length && !ci.parseBusy}
								<button type="button" class="btnp" onclick={ciGoToStep2}
									>Continue to field &amp; people choices</button
								>
							{/if}
							{#if ci.step === 2}
								<button type="button" class="btnp" onclick={ciGoToStep3} disabled={ci.applying}
									>Set defaults</button
								>
							{/if}
							{#if ci.step === 3}
								<button type="button" class="btnp" onclick={ciGoToStep4} disabled={ci.applying}
									>Review duplicates</button
								>
							{/if}
							{#if ci.step === 4}
								<button type="button" class="btnp" onclick={ciGoToStep5} disabled={ci.applying}
									>Continue to confirm</button
								>
							{/if}
							{#if ci.step === 5}
								<button type="button" class="btnp" onclick={ciApply} disabled={ci.applying}>
									{ci.applying ? 'Importing…' : 'Confirm import'}
								</button>
							{/if}
						</div>
					</div>
				{:else}
					<div class="ci-footer">
						<div></div>
						<div class="ci-footer-right">
							<button type="button" class="btnp" onclick={ciCancel}>Done</button>
						</div>
					</div>
				{/if}
			</div>
		</div>
	{/if}

	<div class="subtabs" role="tablist">
		<button type="button" class="stab" class:on={currentSubtab === 'log' || currentSubtab === 'inbox'} onclick={() => setSocialSubtab('log')}>Log</button>
		<button type="button" class="stab" class:on={currentSubtab === 'calendar'} onclick={() => setSocialSubtab('calendar')}>Calendar</button>
		<button type="button" class="stab" class:on={currentSubtab === 'people'} onclick={() => setSocialSubtab('people')}>All people{#if people.length} <span class="tab-count">{people.length}</span>{/if}</button>
		<button type="button" class="stab" class:on={currentSubtab === 'analytics'} onclick={() => setSocialSubtab('analytics')}>Analytics</button>
	</div>

	{#if currentSubtab === 'log'}
		{#if !people.length}
			<div class="card social-empty-state">
				<span class="social-empty-icon" aria-hidden="true">👤</span>
				<div>No people added yet.</div>
				<button type="button" class="text-link" onclick={openNewPerson}>+ New person</button>
			</div>
		{:else}
			<div class="subtabs social-log-mode-tabs">
				<button
					type="button"
					class="stab"
					class:on={socialLogMode === 'log'}
					onclick={() => setSocialSubtab('log')}>Interactions</button
				>
				<button
					type="button"
					class="stab"
					class:on={socialLogMode === 'inbox'}
					onclick={() => setSocialSubtab('inbox')}>Text inbox</button
				>
			</div>
			<div class="social-log-layout">
				<section class="log-composer" id="log-composer-anchor">
					<div class="social-log-day-nav">
						<h2 class="day-nav-title">{selectedDateHeading()}</h2>
						<div class="social-log-day-nav-controls">
							{#if selectedDate !== todayKey()}
								<button
									class="btns soc-log-today-btn"
									type="button"
									onclick={() => setSelectedDate(todayKey())}>Today</button
								>
							{/if}
							<button
								class="btns day-arrow"
								type="button"
								onclick={() => shiftSelectedDate(-1)}
								aria-label="Previous day">‹</button
							>
							<div class="soc-log-day-center">
								<input
									value={selectedDate}
									type="date"
									class="input-date input-date-compact"
									onchange={(event) =>
										setSelectedDate((event.currentTarget as HTMLInputElement).value)}
								/>
							</div>
							<button
								class="btns day-arrow"
								type="button"
								onclick={() => shiftSelectedDate(1)}
								aria-label="Next day">›</button
							>
						</div>
					</div>

					<div class="card calendar-review-card">
						<div class="calendar-review-head">
							<div>
								<div class="social-log-cal-title">Calendar suggestions</div>
								<p class="social-log-cal-status">
									{uiState.calendarStatus === 'connected'
										? `Connected${uiState.calendarConnectedAccount ? `: ${uiState.calendarConnectedAccount}` : ''}.`
										: 'Check Calendar status to continue.'}
								</p>
								{#if uiState.calendarStatus !== 'connected'}
									{#if uiState.calendarPreviewError}
										<p class="social-log-cal-error">{uiState.calendarPreviewError}</p>
									{/if}
									<div class="social-log-cal-actions">
										<button class="btns" type="button" onclick={checkCalendarStatus}
											>Retry fetch</button
										>
										<button class="btns" type="button" onclick={checkCalendarStatus}
											>Re-check status</button
										>
									</div>
								{/if}
							</div>
							<div class="calendar-review-actions">
								<button class="btns" type="button" onclick={checkCalendarStatus}
									>Check status</button
								>
								{#if uiState.calendarStatus === 'connected'}
									<button
										class="btnp"
										type="button"
										onclick={() => fetchCalendarPreview(false)}
										disabled={uiState.calendarPreviewLoading}
										>{uiState.calendarPreviewLoading ? 'Loading…' : 'Fetch events'}</button
									>
									<button class="btns" type="button" onclick={disconnectCalendar}>Disconnect</button
									>
								{:else}
									<button class="btnp" type="button" onclick={connectCalendar}>Connect</button>
								{/if}
							</div>
						</div>
						{#if uiState.calendarPreviewRangeLabel}
							<div class="calendar-review-window-hint">
								Fetched window: {uiState.calendarPreviewRangeLabel}
							</div>
						{/if}
						{#if uiState.calendarStatus === 'connected' || uiState.calendarPreviewLoading || uiState.calendarPreviewEvents.length > 0}
							<div
								class="calendar-review-list-slot"
								class:calendar-review-list-slot--loading={uiState.calendarPreviewLoading}
							>
								{#if uiState.calendarPreviewLoading}
									<div class="calendar-review-loading-msg loading-pulse">
										{uiState.calendarPreviewEvents.length
											? 'Loading more calendar events…'
											: 'Loading suggestions…'}
									</div>
								{:else if uiState.calendarStatus === 'connected' && !uiState.calendarPreviewEvents.length}
									<div class="calendar-review-empty calendar-review-empty--soft">
										Tap <strong>Fetch events</strong> above to load this week around the day you picked.
									</div>
								{:else if calendarEventsForSelectedDay.length === 0 && uiState.calendarPreviewEvents.length > 0}
									<div class="calendar-review-empty">
										<p style="margin: 0 0 var(--space-2);">
											No calendar events on {selectedDateHeading()} ({selectedDate}) inside
											the fetched window.
										</p>
										<button
											type="button"
											class="btns"
											onclick={() => fetchCalendarPreview(false)}
											disabled={uiState.calendarPreviewLoading}
										>
											{uiState.calendarPreviewLoading ? 'Refreshing…' : 'Refresh window'}
										</button>
									</div>
								{:else if calendarEventsWithParsedNamesForSelectedDay.length > 0}
									{#each calendarEventsWithParsedNamesForSelectedDay as row (row.ev.id)}
										<!-- Calendar suggestions render fully expanded so the user
										     can act on them in one glance — collapsed-by-default
										     hid the "+ Add as session" CTA and made some events
										     (like 4gc7's "Dinner w/ Friend A, Friend B, Friend C, Friend D")
										     un-clickable when their id collided. (4gc7 / 5izg) -->
										<div class="calendar-review-event calendar-review-event--expanded">
											<div class="calendar-review-event-head calendar-review-event-head--static">
												<div class="calendar-review-event-title">
													{row.ev.summary || '(No title)'}
												</div>
												<div class="calendar-review-event-when">{formatCalendarWhen(row.ev)}</div>
											</div>
												{#if row.ev.calendarSummary || row.ev.sourceCalendarId}
													<div class="calendar-review-event-cal">
														{row.ev.calendarSummary || row.ev.sourceCalendarId}
													</div>
												{/if}
												{#if row.ev.location}<div class="calendar-review-event-cal">
														{row.ev.location}
													</div>{/if}
												{#if row.chips.length}
													{@const _loggedChips = row.chips.filter(
														(c: any) => c.id && loggedPersonIdsForDay.has(c.id)
													)}
													{@const _unloggedChips = row.chips.filter(
														(c: any) => !c.id || !loggedPersonIdsForDay.has(c.id)
													)}
													{@const _matchedUnlogged = _unloggedChips.filter((c: any) => c.id)}
													{@const _evSelected =
														calendarEventSelectedPeople[row.ev.id] ??
														new Set(_matchedUnlogged.map((c: any) => c.id))}
													{@const _selectedIds = [..._evSelected]}
													{#if _loggedChips.length || _unloggedChips.length}
														<div class="calendar-review-name-chips">
															{#each _loggedChips as chip (`${row.ev.id}:logged:${chip.name}`)}
																<span class="pchip sel" title={chip.name}
																	><span
																		class="pchip-ini"
																		style="--social-av-bg:{relColor(chip.relCat)}"
																		>{initials(chip.name)}</span
																	>{chip.name.split(' ')[0]} ✓</span
																>
															{/each}
															{#each _unloggedChips as chip (`${row.ev.id}:unlogged:${chip.name}`)}
																{#if chip.id}
																	<button
																		type="button"
																		class="pchip"
																		class:pchip--checked={_evSelected.has(chip.id)}
																		title="Toggle {chip.name}"
																		onclick={() => {
																			const cur =
																				calendarEventSelectedPeople[row.ev.id] ??
																				new Set(_matchedUnlogged.map((c: any) => c.id));
																			const next = new Set(cur);
																			if (next.has(chip.id!)) next.delete(chip.id!);
																			else next.add(chip.id!);
																			calendarEventSelectedPeople = {
																				...calendarEventSelectedPeople,
																				[row.ev.id]: next
																			};
																		}}
																		><span
																			class="pchip-ini"
																			style="--social-av-bg:{relColor(chip.relCat)}"
																			>{initials(chip.name)}</span
																		>{chip.name.split(' ')[0]}{#if _evSelected.has(chip.id)}
																			✓{/if}</button
																	>
																{:else}
																	<button
																		type="button"
																		class="pchip pchip--unmatched"
																		title="Not in your people list — click to add"
																		onclick={() =>
																			openNewPersonFromChip(chip.name, row.ev.summary || '')}
																		>+ {chip.name.split(' ')[0]}</button
																	>
																{/if}
															{/each}
														</div>
														{#if _selectedIds.length}
															<button
																type="button"
																class="btns calendar-review-add-session"
																onclick={() => {
																	interactionForm = {
																		...createEmptyInteractionForm(selectedDate),
																		personIds: _selectedIds,
																		note: row.ev.summary || ''
																	};
																	// 0okg: keep calendar-import flow in group composer
																	// even for one selected person so user can quickly
																	// add more people before saving the session.
																	logComposerMode = 'group';
																	tick().then(() => {
																		const target =
																			document.getElementById('session-logging-anchor') ??
																			document.getElementById('log-composer-anchor');
																		target?.scrollIntoView({
																			behavior: 'smooth',
																			block: 'start'
																		});
																	});
																}}>+ Add as session ({_selectedIds.length})</button
															>
														{/if}
													{/if}
												{/if}
										</div>
									{/each}
								{/if}
								{#if uiState.calendarStatus === 'connected' && uiState.calendarNextPageToken}
									<div class="calendar-review-load-more">
										<button
											type="button"
											class="btns"
											onclick={fetchCalendarPreviewMore}
											disabled={uiState.calendarPreviewLoading}
											>{uiState.calendarPreviewLoading
												? 'Loading…'
												: 'Load more from Google'}</button
										>
									</div>
								{/if}
							</div>
						{/if}
					</div>

					<div class="social-log-start-actions">
						<button type="button" class="btnp" onclick={startGroupComposer}>+ Log session</button>
					</div>

					{#if logComposerMode === 'none'}
						{@const loggedPeople = people.filter((p) => loggedPersonIdsForDay.has(p.id)).sort((a, b) => { const ai = REL_CAT_BUBBLE_ORDER.indexOf(a.relCat ?? ''); const bi = REL_CAT_BUBBLE_ORDER.indexOf(b.relCat ?? ''); const ar = ai >= 0 ? ai : REL_CAT_BUBBLE_ORDER.length; const br = bi >= 0 ? bi : REL_CAT_BUBBLE_ORDER.length; return ar !== br ? ar - br : (a.name ?? '').localeCompare(b.name ?? ''); })}
						{#if loggedPeople.length}
							<div class="social-log-pchip-row">
								{#each loggedPeople as person (`pchip:${person.id}`)}
									<button
										type="button"
										class="pchip sel"
										onclick={() => {
											interactionForm.personIds = [person.id];
											logComposerMode = 'group';
										}}
									>
										<span
											class="social-log-session-pill-av"
											style={`--social-av-bg:${relColor(person.relCat)}`}
											>{initials(person.name)}</span
										>
										{person.name.split(' ')[0]} ✓
									</button>
								{/each}
							</div>
						{/if}
						<!-- fq50 (follow-up to h945): the reach-out card and the day
						     card now sit side-by-side in a 2-column grid on wide
						     viewports — logged sessions on the left, reach-out
						     prompts on the right, both aligned at the top so the
						     first logged-session row visually matches the reach-out
						     card. On narrow viewports we collapse to a single
						     column with reach-out first (it leads as the CTA). -->
						{@const nudgePeopleTop = getNudgePeople()}
						<div class="social-day-grid">
						<div class="card social-reach-out-card social-day-grid-side">
							<div class="social-reach-out-header">
								<h3>💬 Who could use a hello?</h3>
								<p class="social-reach-out-sub">A quick text or call makes someone's day.</p>
							</div>
							{#each nudgePeopleTop as nudge (nudge.person.id)}
									<div class="social-reach-out-row">
										<button
											type="button"
											class="social-reach-out-profile-btn"
											onclick={() => openPersonDetail(nudge.person)}
											title="View {nudge.person.name}'s profile"
										>
											<span class="pa-av" style={`--social-av-bg:${relColor(nudge.person.relCat)}`}
												>{initials(nudge.person.name)}</span
											>
										</button>
										<div class="social-reach-out-info">
											<button
												type="button"
												class="social-reach-out-name-link"
												onclick={() => openPersonDetail(nudge.person)}
												title="View {nudge.person.name}'s profile"
											>
												{nudge.person.name}
											</button>
											<div class="social-reach-out-meta">
												{#if nudge.person.relCat}<span
														class="social-log-rel-pill"
														style={`--social-rel-bg:${relColor(nudge.person.relCat)}22;--social-rel-fg:${relColor(nudge.person.relCat)}`}
														>{nudge.person.relCat}</span
													>{/if}
												{#if nudge.overdueDays !== null}
													<small class="social-reach-out-overdue"
														>⚠ Overdue · {formatLastContact(nudge.lastContactDays)}</small
													>
												{:else}
													<small>{formatLastContact(nudge.lastContactDays)}</small>
												{/if}
											</div>
										</div>
										<div class="social-reach-out-actions">
											<button
												type="button"
												class="social-reach-out-action-btn"
												onclick={() => {
													const twoWeeksOut = new Date();
													twoWeeksOut.setDate(twoWeeksOut.getDate() + 14);
													const deadlineStr = twoWeeksOut.toISOString().slice(0, 10);
													goto(
														`/goals?edit=new&title=${encodeURIComponent('Contact ' + nudge.person.name.split(' ')[0])}&person=${encodeURIComponent(nudge.person.id)}&category=${encodeURIComponent('Social Life')}&deadline=${encodeURIComponent(deadlineStr)}`
													);
												}}
												title="Create goal to contact {nudge.person.name}"
												aria-label="Create goal for {nudge.person.name}"
												><span class="social-reach-out-btn-emoji" aria-hidden="true">🎯</span
												><span class="social-reach-out-btn-label">Goal</span></button
											>
											<button
												type="button"
												class="social-reach-out-action-btn"
												onclick={() => {
													interactionForm.personIds = [nudge.person.id];
													interactionForm.type = 'texted';
													logComposerMode = 'individual';
												}}
												title="Log a text with {nudge.person.name}"
												aria-label="Log interaction with {nudge.person.name}"
												><span class="social-reach-out-btn-emoji" aria-hidden="true">📝</span
												><span class="social-reach-out-btn-label">Log</span></button
											>
										</div>
									</div>
								{/each}
							{#if nudgePeopleTop.length === 0}
								<p class="social-reach-out-empty">You're all caught up! 🎉</p>
							{/if}
						</div>
						<div
							class={selectedDateRows.length ? 'card social-log-day-card' : 'social-log-day-card'}
						>
							<section class="social-history">
								{#if !selectedDateRows.length}
									<p class="social-log-day-empty">Nothing logged for this day yet.</p>
								{:else}
									{#each groupedDateRows as group (group.sessionId ?? `solo:${group.rows[0].index}:${group.rows[0].entry.personId}`)}
										{#if group.isGroup}
											{@const firstRow = group.rows[0]}
											<article class="social-log-session-box">
												<div class="social-log-session-head">
													<div class="social-log-session-head-main">
														{#each group.rows as r (r.entry.personId)}
															<PersonChip name={r.person?.name ?? '?'} color={relColor(r.person?.relCat)} size="md" />
														{/each}
													</div>
													<div class="social-log-row-tools">
														<button
															class="ibtn ui-shrink-0"
															type="button"
															onclick={() =>
																requestInteractionDelete(
																	firstRow.date,
																	firstRow.index,
																	group.sessionId
																)}
															title="Remove log">✕</button
														>
													</div>
												</div>
												<button
													type="button"
													class="social-log-session-body-btn"
													onclick={() => beginEditInteraction(firstRow.date, firstRow.index)}
												>
													<div class="social-log-session-meta-line">
														Group session · {group.rows.length} people · {INTERACTION_LABELS[
															firstRow.entry.type
														]}{#if firstRow.entry.rating > 0 && firstRow.entry.type !== 'texted'}
															· {firstRow.entry.rating}/5{/if}
													</div>
													{#if (firstRow.entry.note || '').trim()}
														<div class="social-log-session-note">
															{(firstRow.entry.note || '').trim().length > 100
																? (firstRow.entry.note || '').trim().slice(0, 97) + '…'
																: (firstRow.entry.note || '').trim()}
														</div>
													{/if}
													{#if firstRow.entry.place || firstRow.entry.placeCategory}
														{@const catLabel =
															PLACE_OPTIONS.find((o) => o.value === firstRow.entry.placeCategory)
																?.label || ''}
														{@const placeName = firstRow.entry.place || ''}
														<div
															class="social-log-session-meta-line social-log-session-meta-line--tight"
														>
															{[catLabel, placeName].filter(Boolean).join(' · ')}
														</div>
													{/if}
												</button>
											</article>
										{:else}
											{@const row = group.rows[0]}
											<article class="social-log-session-box">
												<div class="social-log-session-head">
													<button
														type="button"
														class="social-log-session-head-btn social-log-session-head-main"
														onclick={() => beginEditInteraction(row.date, row.index)}
													>
														<PersonChip name={row.person?.name ?? '?'} color={relColor(row.person?.relCat)} size="md" />
													</button>
													<div class="social-log-row-tools">
														<button
															class="ibtn ui-shrink-0"
															type="button"
															onclick={() => requestInteractionDelete(row.date, row.index)}
															title="Remove log">✕</button
														>
													</div>
												</div>
												<button
													type="button"
													class="social-log-session-body-btn"
													onclick={() => beginEditInteraction(row.date, row.index)}
												>
													<div class="social-log-session-meta-line">
														Individual session · {INTERACTION_LABELS[
															row.entry.type
														]}{#if row.entry.rating > 0 && row.entry.type !== 'texted'}
															· {row.entry.rating}/5{/if}
													</div>
													{#if (row.entry.note || '').trim()}
														<div class="social-log-session-note">
															{(row.entry.note || '').trim().length > 100
																? (row.entry.note || '').trim().slice(0, 97) + '…'
																: (row.entry.note || '').trim()}
														</div>
													{/if}
													{#if row.entry.place || row.entry.placeCategory}
														{@const catLabel =
															PLACE_OPTIONS.find((o) => o.value === row.entry.placeCategory)
																?.label || ''}
														{@const placeName = row.entry.place || ''}
														<div
															class="social-log-session-meta-line social-log-session-meta-line--tight"
														>
															{[catLabel, placeName].filter(Boolean).join(' · ')}
														</div>
													{/if}
												</button>
											</article>
										{/if}
									{/each}
								{/if}
							</section>
						</div>
						</div>

					{:else if logComposerMode === 'group'}
						<div
							id="session-logging-anchor"
							class="card social-log-session-box social-log-session-box--group-composer"
						>
							<div class="social-log-session-head">
								<div class="social-log-session-head-main">
									<strong
										>{interactionForm.personIds.length > 1
											? 'Group session'
											: 'Log session'}</strong
									>
								</div>
								<div class="social-log-row-tools">
									<button class="btns" type="button" onclick={cancelComposer}>Cancel</button>
									<button
										class="btnp"
										type="button"
										onclick={saveInteraction}
										disabled={interactionForm.personIds.length < 1}
										>{dupeWarning ? 'Log anyway' : 'Save'}</button
									>
								</div>
							</div>
							{#if dupeWarning}
								<div class="social-log-dupe-warn">
									<span class="social-log-dupe-warn-icon">⚠</span>
									<span class="social-log-dupe-warn-text"
										>{dupeWarning.names} already {dupeWarning.names.includes(',') ? 'have' : 'has'} a
										"{dupeWarning.type}" log for {dupeWarning.date}.</span
									>
									<button
										type="button"
										class="btns"
										onclick={() => {
											dupeWarning = null;
										}}>Dismiss</button
									>
								</div>
							{/if}

							<div class="social-log-group-2col">
								<!-- People search + list (date comes from the day nav above) -->
								<div class="social-log-group-people-col social-log-group-people-col--full">
									<div class="social-log-field-label">
										People{interactionForm.personIds.length
											? ` · ${interactionForm.personIds.length} selected`
											: ''}
									</div>
									{#if interactionForm.personIds.filter((pid) => peopleById[pid]).length}
										<div class="social-log-selected-pills">
											{#each interactionForm.personIds as pid (pid)}
												{@const person = peopleById[pid]}
												{#if person}
													<span class="social-log-selected-pill">
														<span
															class="social-log-session-pill-av"
															style={`--social-av-bg:${relColor(person.relCat)}`}
															>{initials(person.name)}</span
														>
														{firstName(person.name)}
														<button
															type="button"
															class="social-log-pill-remove"
															onclick={() => toggleInteractionPerson(pid)}
															aria-label={`Remove ${person.name}`}>×</button
														>
													</span>
												{/if}
											{/each}
										</div>
									{/if}
									<input
										class="social-log-input"
										bind:value={peopleSearch}
										placeholder="Search by name or role — tap to add or remove"
										onfocus={() => (peopleSearchFocused = true)}
										onblur={() => setTimeout(() => (peopleSearchFocused = false), 150)}
									/>
									{#if peopleSearchFocused || peopleSearch.trim().length > 0}
										<div class="social-log-people-scroll">
											{#if peopleSearch.trim().length > 0}
												{#each filteredPeopleForLog().filter((p) => !interactionForm.personIds.includes(p.id)) as person (person.id)}
													<button
														type="button"
														class="social-log-pick-btn"
														onclick={() => toggleInteractionPerson(person.id)}
													>
														<span
															class="social-log-session-pill-av"
															style={`--social-av-bg:${relColor(person.relCat)}`}
															>{initials(person.name)}</span
														>
														<span class="social-log-pick-name">{person.name}</span>
														{#if person.relCat}
															<span
																class="social-log-rel-pill"
																style={`--social-rel-bg:${relColor(person.relCat)}22;--social-rel-fg:${relColor(person.relCat)}`}
																>{person.relCat}</span
															>
														{/if}
													</button>
												{:else}
													<div class="social-log-scroll-empty">No match.</div>
												{/each}
											{:else}
												{#each REL_CAT_BUBBLE_ORDER.filter( (cat) => filteredPeopleForLog().some((p) => p.relCat === cat && !interactionForm.personIds.includes(p.id)) ) as cat (cat)}
													{@const catPeople = filteredPeopleForLog().filter(
														(p) => p.relCat === cat && !interactionForm.personIds.includes(p.id)
													)}
													<div class="social-log-pick-section-head">
														<span
															>{cat}
															<span class="social-log-pick-section-count">{catPeople.length}</span
															></span
														>
														<button
															type="button"
															class="social-log-pick-select-all"
															onclick={() => {
																for (const p of catPeople)
																	if (!interactionForm.personIds.includes(p.id))
																		interactionForm.personIds = [
																			...interactionForm.personIds,
																			p.id
																		];
															}}>Select all</button
														>
													</div>
													{#each catPeople as person (person.id)}
														<button
															type="button"
															class="social-log-pick-btn"
															onclick={() => toggleInteractionPerson(person.id)}
														>
															<span
																class="social-log-session-pill-av"
																style={`--social-av-bg:${relColor(person.relCat)}`}
																>{initials(person.name)}</span
															>
															<span class="social-log-pick-name">{person.name}</span>
														</button>
													{/each}
												{/each}
												{@const uncatPeople = filteredPeopleForLog().filter(
													(p) =>
														!REL_CAT_BUBBLE_ORDER.includes(p.relCat) &&
														!interactionForm.personIds.includes(p.id)
												)}
												{#if uncatPeople.length}
													<div class="social-log-pick-section-head">
														<span
															>Other <span class="social-log-pick-section-count"
																>{uncatPeople.length}</span
															></span
														>
														<button
															type="button"
															class="social-log-pick-select-all"
															onclick={() => {
																for (const p of uncatPeople)
																	if (!interactionForm.personIds.includes(p.id))
																		interactionForm.personIds = [
																			...interactionForm.personIds,
																			p.id
																		];
															}}>Select all</button
														>
													</div>
													{#each uncatPeople as person (person.id)}
														<button
															type="button"
															class="social-log-pick-btn"
															onclick={() => toggleInteractionPerson(person.id)}
														>
															<span
																class="social-log-session-pill-av"
																style={`--social-av-bg:${relColor(person.relCat)}`}
																>{initials(person.name)}</span
															>
															<span class="social-log-pick-name">{person.name}</span>
														</button>
													{/each}
												{/if}
											{/if}
										</div>
									{/if}
								</div>
							</div>

							<div class="social-log-grid-2">
								<div>
									<div class="social-log-field-label">METHOD</div>
									<div class="chip-row">
										{#each ['saw', 'called', 'texted'] as SocialInteractionType[] as type (type)}
											<button
												type="button"
												class="comm-chip"
												class:sel={interactionForm.type === type}
												onclick={() => (interactionForm.type = type)}
											>
												{INTERACTION_LABELS[type]}
											</button>
										{/each}
									</div>
								</div>
								<div>
									{#if interactionForm.date <= todayKey()}
										<div class="social-log-field-label">RATING</div>
										{#if interactionForm.type === 'texted'}
											<div class="social-log-rating-hint">
												Texts use your note as context — we don't use 1–5 for this channel.
											</div>
										{:else}
											<div class="chip-row">
												{#each [1, 2, 3, 4, 5] as r (r)}
													<button
														type="button"
														class="mrating-btn"
														class:on={interactionForm.rating === r}
														onclick={() => (interactionForm.rating = r)}>{r}</button
													>
												{/each}
											</div>
										{/if}
									{/if}
								</div>
							</div>

							<div class="social-log-row-title-note">
								{#if interactionForm.personIds.length > 1}
									<div class="social-log-inline-field">
										<label class="social-log-field-label" for="grp-title">Title</label>
										<input
											id="grp-title"
											class="social-log-input social-log-input--scroll-x"
											bind:value={interactionForm.groupName}
											placeholder="e.g. Dinner at a friend's place"
										/>
									</div>
								{/if}
								<div class="social-log-inline-field">
									<label class="social-log-field-label" for="grp-note">Note</label>
									<input
										id="grp-note"
										class="social-log-input social-log-input--scroll-x"
										bind:value={interactionForm.note}
										placeholder="Optional"
									/>
								</div>
							</div>

							{#if interactionForm.type === 'saw'}
								<div class="social-log-place-row">
									<span class="social-log-field-label">Place</span>
									{#each PLACE_OPTIONS as option (option.value)}
										<button
											type="button"
											class="comm-chip comm-chip--compact"
											class:sel={interactionForm.placeCategory === option.value}
											onclick={() =>
												(interactionForm.placeCategory =
													interactionForm.placeCategory === option.value ? '' : option.value)}
										>
											{option.label}
										</button>
									{/each}
									<span class="social-log-field-label social-log-place-name-lbl">Name</span>
									<input
										class="social-log-input social-log-place-name-input"
										bind:value={interactionForm.place}
									/>
								</div>
							{/if}
						</div>
					{:else}
						<div
							id="session-logging-anchor"
							class="card social-log-session-box social-log-session-box--individual-composer"
						>
							<div class="social-log-session-head">
								<div class="social-log-session-head-main">
									<strong>{editingInteractionRef ? 'Edit 1:1' : 'Individual session'}</strong>
								</div>
								<div class="social-log-row-tools">
									<button class="btns" type="button" onclick={cancelComposer}>Cancel</button>
									<button
										class="btnp"
										type="button"
										onclick={saveInteraction}
										disabled={!interactionForm.personIds.length}
										>{dupeWarning ? 'Log anyway' : 'Save'}</button
									>
								</div>
							</div>
							{#if dupeWarning}
								<div class="social-log-dupe-warn">
									<span class="social-log-dupe-warn-icon">⚠</span>
									<span class="social-log-dupe-warn-text"
										>{dupeWarning.names} already {dupeWarning.names.includes(',') ? 'have' : 'has'} a
										"{dupeWarning.type}" log for {dupeWarning.date}.</span
									>
									<button
										type="button"
										class="btns"
										onclick={() => {
											dupeWarning = null;
										}}>Dismiss</button
									>
								</div>
							{/if}

							<div class="social-log-field-label">WHO</div>
							{#if interactionForm.personIds.length === 1 && peopleById[interactionForm.personIds[0]]}
								{@const picked = peopleById[interactionForm.personIds[0]]}
								<div class="indiv-picked-person">
									<span
										class="social-log-session-pill-av"
										style={`--social-av-bg:${relColor(picked.relCat)}`}
										>{initials(picked.name)}</span
									>
									<span class="indiv-picked-name">{picked.name}</span>
									{#if picked.relCat}<span
											class="social-log-rel-pill"
											style={`--social-rel-bg:${relColor(picked.relCat)}22;--social-rel-fg:${relColor(picked.relCat)}`}
											>{picked.relCat}</span
										>{/if}
									<button
										type="button"
										class="btns indiv-picked-change"
										onclick={() => {
											interactionForm.personIds = [];
											peopleSearch = '';
										}}>Change</button
									>
								</div>
							{:else}
								<input
									class="social-log-input"
									bind:value={peopleSearch}
									placeholder="Search by name or role…"
									onkeydown={(e: KeyboardEvent) => {
										if (e.key === 'Enter') {
											const matches = filteredPeopleForLog();
											if (matches.length > 0) {
												interactionForm.personIds = [matches[0].id];
												peopleSearch = '';
											}
										}
									}}
									onfocus={() => (peopleSearchFocused = true)}
									onblur={() => setTimeout(() => (peopleSearchFocused = false), 150)}
								/>
								{#if peopleSearchFocused || peopleSearch.trim().length > 0}
									<div class="indiv-person-scroll">
										{#each filteredPeopleForLog() as person (person.id)}
											<button
												type="button"
												class="social-log-pick-btn"
												onclick={() => {
													interactionForm.personIds = [person.id];
													peopleSearch = '';
												}}
											>
												<span
													class="social-log-session-pill-av"
													style={`--social-av-bg:${relColor(person.relCat)}`}
													>{initials(person.name)}</span
												>
												{person.name}
												{#if person.relCat}<span
														class="social-log-rel-pill"
														style={`--social-rel-bg:${relColor(person.relCat)}22;--social-rel-fg:${relColor(person.relCat)}`}
														>{person.relCat}</span
													>{/if}
											</button>
										{/each}
									</div>
								{/if}
							{/if}

							<div class="social-log-grid-2">
								<div>
									<div class="social-log-field-label">METHOD</div>
									<div class="chip-row">
										{#each ['saw', 'called', 'texted'] as SocialInteractionType[] as type (type)}
											<button
												type="button"
												class="comm-chip"
												class:sel={interactionForm.type === type}
												onclick={() => (interactionForm.type = type)}
											>
												{INTERACTION_LABELS[type]}
											</button>
										{/each}
									</div>
								</div>
								<div>
									{#if interactionForm.type !== 'texted' && interactionForm.date <= todayKey()}
										<div class="social-log-field-label">RATING</div>
										<div class="chip-row">
											{#each [1, 2, 3, 4, 5] as r (r)}
												<button
													type="button"
													class="mrating-btn"
													class:on={interactionForm.rating === r}
													onclick={() => (interactionForm.rating = r)}>{r}</button
												>
											{/each}
										</div>
									{:else if interactionForm.type === 'texted'}
										<div class="social-log-field-label">RATING</div>
										<small class="social-log-hint"
											>Texts use your note as context — we don't use 1–5 for this channel.</small
										>
									{:else}
										<div class="social-log-field-label">RATING</div>
										<small class="social-log-hint">You can rate how it went after this day.</small>
									{/if}
								</div>
							</div>

							<div class="social-log-note-row">
								<div class="social-log-field-label">Note</div>
								<input
									class="social-log-input"
									bind:value={interactionForm.note}
									placeholder="Optional"
								/>
							</div>

							{#if interactionForm.type === 'saw'}
								<div class="social-log-place-row">
									<span class="social-log-field-label">Place</span>
									{#each PLACE_OPTIONS as option (option.value)}
										<button
											type="button"
											class="comm-chip comm-chip--compact"
											class:sel={interactionForm.placeCategory === option.value}
											onclick={() =>
												(interactionForm.placeCategory =
													interactionForm.placeCategory === option.value ? '' : option.value)}
										>
											{option.label}
										</button>
									{/each}
									<span class="social-log-field-label social-log-place-name-lbl">Name</span>
									<input
										class="social-log-input social-log-place-name-input"
										bind:value={interactionForm.place}
									/>
								</div>
							{/if}
						</div>
					{/if}
				</section>
			</div>
		{/if}
	{:else if currentSubtab === 'calendar'}
		{#if !people.length}
			<div class="card social-empty-state">
				<span class="social-empty-icon" aria-hidden="true">👤</span>
				<div>No people added yet.</div>
				<button type="button" class="text-link" onclick={openNewPerson}>+ New person</button>
			</div>
		{:else}
			<div class="subtabs soc-history-subtabs" id="soc-history-subtabs-anchor">
				<button
					class="stab"
					class:on={socialHistorySubtab === 'calendar'}
					type="button"
					onclick={() => {
						socialHistorySubtab = 'calendar';
						document
							.getElementById('soc-history-subtabs-anchor')
							?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
					}}>Month view</button
				>
				<button
					class="stab"
					class:on={socialHistorySubtab === 'log'}
					type="button"
					onclick={() => {
						socialHistorySubtab = 'log';
						document
							.getElementById('soc-history-subtabs-anchor')
							?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
					}}>Timeline</button
				>
			</div>
			{#if socialHistorySubtab === 'calendar'}
				<section class="card soc-cal-card">
					<div class="soc-cal-toolbar">
						<div class="soc-cal-toolbar-head">
							<h2>Social Calendar</h2>
							<div class="pa-toolbar pa-toolbar--inline">
								<span class="pa-range-lbl">View</span>
								<div class="pa-range-chips">
									<button
										type="button"
										class="rbtn social-cal-rbtn"
										class:on={!calendarYearView}
										onclick={() => (calendarYearView = false)}>Month</button
									>
									<button
										type="button"
										class="rbtn social-cal-rbtn"
										class:on={calendarYearView}
										onclick={() => {
											calendarYearView = true;
											calendarYear = Number(calendarMonth.slice(0, 4));
										}}>Full year</button
									>
								</div>
							</div>
						</div>
						<div class="chip-row chip-row--filters">
							<span class="label" style="align-self:center">Show</span>
							{#each [['all', 'All types'], ['saw', 'In person'], ['called', 'Calls'], ['texted', 'Texts']] as [value, label] (value)}
								<button
									type="button"
									class="rbtn social-cal-rbtn social-cal-rbtn--{value}"
									class:on={calendarTypeFilter === value}
									onclick={() => (calendarTypeFilter = value as 'all' | SocialInteractionType)}
									>{label}</button
								>
							{/each}
							{#if people.length}
								<span class="label" style="align-self:center; margin-left: var(--space-3)"
									>People</span
								>
								<div class="pa-range-chips soc-cal-person-toolbar">
									<button
										type="button"
										class="rbtn social-cal-rbtn social-cal-rbtn--everyone"
										class:on={calendarPersonFilter.length === 0}
										onclick={() => {
											calendarPersonFilter = [];
											calendarPersonPickerOpen = false;
											calendarPersonQuery = '';
										}}>Everyone</button
									>
									<button
										type="button"
										class="rbtn social-cal-rbtn"
										class:on={calendarPersonFilter.length > 0 || calendarPersonPickerOpen}
										onclick={() => {
											calendarPersonPickerOpen = !calendarPersonPickerOpen;
											if (!calendarPersonPickerOpen) calendarPersonQuery = '';
										}}>Choose people ▾</button
									>
								</div>
							{/if}
						</div>
					</div>

					{#if calendarPersonPickerOpen}
						<div class="soc-cal-person-panel">
							<div class="soc-cal-person-panel-hint">
								Calendar counts only touchpoints with the people you turn on. Everyone = whole
								roster.
							</div>
							<input
								type="text"
								class="inp social-cal-people-search"
								bind:value={calendarPersonQuery}
								placeholder="Search people…"
								autocomplete="off"
							/>
							<div class="soc-cal-person-panel-chips">
								{#each calendarPeopleFiltered as person (person.id)}
									<button
										type="button"
										class="pchip"
										class:sel={calendarPersonFilter.length === 0 ||
											calendarPersonFilter.includes(person.id)}
										onclick={() => {
											if (calendarPersonFilter.includes(person.id)) {
												calendarPersonFilter = calendarPersonFilter.filter(
													(id) => id !== person.id
												);
											} else {
												calendarPersonFilter = [...calendarPersonFilter, person.id];
											}
										}}
										><span
											class="social-log-session-pill-av"
											style={`--social-av-bg:${relColor(person.relCat)}`}
											>{initials(person.name)}</span
										>{firstName(person.name)}</button
									>
								{/each}
								{#if calendarPersonFilter.length > 0 && !calendarPersonQuery.trim()}
									<div class="soc-cal-person-panel-hint soc-cal-person-panel-hint--selected">
										{calendarPersonFilter.length} selected — tap again to deselect, or type to search
										more
									</div>
								{/if}
								{#if calendarPersonQuery.trim() && calendarPeopleFiltered.length === 0}
									<div class="social-cal-people-hint">
										No people match "{calendarPersonQuery.trim()}"
									</div>
								{/if}
							</div>
							<div class="soc-cal-person-panel-foot">
								<button
									type="button"
									class="btns social-cal-picker-done"
									onclick={() => {
										calendarPersonPickerOpen = false;
										calendarPersonQuery = '';
									}}>Done</button
								>
							</div>
						</div>
					{/if}

					<div class="soc-cal-wrap">
						{#if !calendarYearView}
							<div class="soc-cal-nav">
								<button
									class="btns mood-cal-nav-btn"
									type="button"
									onclick={() => (calendarMonth = previousMonth(calendarMonth))}>← Prev</button
								>
								<div class="soc-cal-nav-center">
									<button
										class="soc-cal-nav-title-btn soc-cal-nav-title"
										type="button"
										onclick={() => (calendarYearView = !calendarYearView)}
										title="Click to jump to month/year picker"
									>
										{new Date(`${calendarMonth}-01T12:00:00`).toLocaleDateString('en-US', {
											month: 'long',
											year: 'numeric'
										})}
									</button>
									<button
										class="btnp soc-cal-today-btn"
										type="button"
										onclick={() => {
											calendarMonth = todayKey().slice(0, 7);
										}}>Today</button
									>
								</div>
								<button
									class="btns mood-cal-nav-btn"
									type="button"
									onclick={() => (calendarMonth = nextMonth(calendarMonth))}>Next →</button
								>
							</div>

							<div class="soc-cal-grid soc-cal-int soc-cal-int--{calendarTypeFilter}">
								{#each ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as dow (dow)}
									<div class="soc-cal-dow">{dow}</div>
								{/each}
								{#each calendarCells as cell, i (cell.pad ? `pad-${i}` : cell.date)}
									{#if cell.pad}
										<div class="soc-cal-cell soc-cal-cell--pad"></div>
									{:else}
										<button
											type="button"
											class="soc-cal-cell soc-cal-cell--{cell.heat === 0 ? '0' : `l${cell.heat}`}"
											class:soc-cal-cell--int-skip={cell.intSkip}
											class:soc-cal-cell--today={cell.isToday}
											class:soc-cal-cell--future={cell.isFuture}
											onclick={() => openCalendarDay(cell.date)}
											title="{cell.date} — {cell.count} session{cell.count !== 1 ? 's' : ''}"
										>
											<span class="soc-cal-cell-n">{cell.dayNumber}</span>
										</button>
									{/if}
								{/each}
							</div>
						{:else}
							<div class="soc-cal-nav">
								<button
									class="btns mood-cal-nav-btn"
									type="button"
									onclick={() => (calendarYear -= 1)}>← {calendarYear - 1}</button
								>
								<div class="soc-cal-nav-center">
									<strong class="soc-cal-nav-title">{calendarYear}</strong>
								</div>
								<button
									class="btns mood-cal-nav-btn"
									type="button"
									onclick={() => (calendarYear += 1)}>{calendarYear + 1} →</button
								>
							</div>
							<div class="soc-cal-year-jump">
								<button
									class="btnp soc-cal-today-btn"
									type="button"
									onclick={() => {
										calendarYearView = false;
										calendarMonth = todayKey().slice(0, 7);
									}}>Jump to current month</button
								>
							</div>
							<div class="soc-cal-year-grid">
								{#each calendarYearCells as mb (mb.month)}
									<div class="soc-cal-month-block">
										<div class="soc-cal-month-name">{mb.label}</div>
										<div
											class="soc-cal-grid soc-cal-grid--mini soc-cal-int soc-cal-int--{calendarTypeFilter}"
										>
											{#each ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as dow, di (`${mb.month}-dow-${di}`)}
												<div class="soc-cal-dow soc-cal-dow--mini">{dow}</div>
											{/each}
											{#each mb.cells as cell, i (cell.pad ? `${mb.month}-pad-${i}` : cell.date)}
												{#if cell.pad}
													<div class="soc-cal-cell soc-cal-cell--pad soc-cal-cell--mini"></div>
												{:else}
													<button
														type="button"
														class="soc-cal-cell soc-cal-cell--mini soc-cal-cell--{cell.heat === 0
															? '0'
															: `l${cell.heat}`}"
														class:soc-cal-cell--int-skip={cell.intSkip}
														class:soc-cal-cell--today={cell.isToday}
														class:soc-cal-cell--future={cell.isFuture}
														onclick={() => openCalendarDay(cell.date)}
														title="{cell.date} — {cell.count} interaction{cell.count !== 1
															? 's'
															: ''}"
													>
														<span class="soc-cal-cell-n">{cell.dayNumber}</span>
													</button>
												{/if}
											{/each}
										</div>
									</div>
								{/each}
							</div>
						{/if}

						<div
							class="soc-cal-leg soc-cal-int soc-cal-int--{calendarTypeFilter} soc-cal-leg--people-cal"
						>
							<span class="soc-cal-leg-split">
								<span class="soc-cal-leg-split-lbl">Less</span>
								<span class="soc-cal-leg-sq soc-cal-cell--l1"></span>
								<span class="soc-cal-leg-sq soc-cal-cell--l2"></span>
								<span class="soc-cal-leg-sq soc-cal-cell--l3"></span>
								<span class="soc-cal-leg-sq soc-cal-cell--l4"></span>
								<span class="soc-cal-leg-split-lbl">More</span>
							</span>
						</div>
					</div>
				</section>
			{:else if socialHistorySubtab === 'log'}
				{@const histLogDates = (() => {
					const dateMap = new Map<
						string,
						Array<{ entry: LegacySocialEntry; person: LegacyPerson | null }>
					>();
					for (const row of chronologicalInteractions) {
						if (!dateMap.has(row.date)) dateMap.set(row.date, []);
						dateMap.get(row.date)!.push({ entry: row.entry, person: row.person });
					}
					return Array.from(dateMap.entries()).sort((a, b) => b[0].localeCompare(a[0]));
				})()}
				{#if !chronologicalInteractions.length}
					<div class="card social-empty-state">
						<span class="social-empty-icon" aria-hidden="true">📋</span>
						<div>No interactions logged yet.</div>
						<button type="button" class="text-link" onclick={() => setSocialSubtab('log')}
							>Log an interaction</button
						>
					</div>
				{:else}
					<div class="soc-hist-log">
						{#each histLogDates as [date, entries] (date)}
							{@const d = new Date(`${date}T12:00:00`)}
							{@const headingDate = d.toLocaleDateString('en-US', {
								weekday: 'short',
								month: 'short',
								day: 'numeric',
								year: 'numeric'
							})}
							{@const sessionMap = (() => {
								const sm = new Map<string | undefined, typeof entries>();
								for (const e of entries) {
									const sid = e.entry.sessionId ?? undefined;
									if (!sm.has(sid)) sm.set(sid, []);
									sm.get(sid)!.push(e);
								}
								return sm;
							})()}
							{@const _sawCount = entries.filter((e) => e.entry.type === 'saw').length}
							{@const _calledCount = entries.filter((e) => e.entry.type === 'called').length}
							{@const _textedCount = entries.filter((e) => e.entry.type === 'texted').length}
							<div class="soc-hist-date-section">
								<div class="soc-hist-date-head">
									{headingDate}
									<span class="soc-hist-date-counts">
										{entries.length}
										{entries.length === 1 ? 'session' : 'sessions'}{#if _sawCount}
											· {_sawCount} in person{/if}{#if _calledCount}
											· {_calledCount}
											{_calledCount === 1 ? 'call' : 'calls'}{/if}{#if _textedCount}
											· {_textedCount} {_textedCount === 1 ? 'text' : 'texts'}{/if}
									</span>
								</div>
								{#each Array.from(sessionMap.entries()) as [sid, rows] (sid ?? rows[0].entry.personId)}
									{@const isGroup = !!sid && rows.length > 1}
									<div class="soc-hist-session" class:soc-hist-session--group={isGroup}>
										{#if isGroup}
											<div class="soc-hist-group-name">
												{rows[0].entry.groupName || rows[0].entry.sessionLabel || 'Group session'}
											</div>
										{/if}
										{#each rows as row, ri (`${row.entry.personId}:${row.entry.type ?? ''}:${ri}`)}
											{@const typeLabel =
												row.entry.type === 'saw'
													? '👀'
													: row.entry.type === 'called'
														? '📞'
														: row.entry.type === 'texted'
															? '💬'
															: '•'}
											<div class="soc-hist-row">
												<span class="soc-hist-type">{typeLabel}</span>
												<span class="soc-hist-name">{row.person?.name ?? row.entry.personId}</span>
												{#if row.entry.rating > 0}
													<span class="soc-hist-rating"
														>{'★'.repeat(row.entry.rating)}{'☆'.repeat(5 - row.entry.rating)}</span
													>
												{/if}
												{#if (row.entry.note || '').trim()}
													<span class="soc-hist-note">— {row.entry.note}</span>
												{/if}
											</div>
										{/each}
									</div>
								{/each}
							</div>
						{/each}
					</div>
				{/if}
			{/if}
		{/if}
	{:else if currentSubtab === 'analytics'}
		{#if !people.length}
			<div class="card social-empty-state">
				<span class="social-empty-icon" aria-hidden="true">👤</span>
				<div>No people added yet.</div>
				<button type="button" class="text-link" onclick={openNewPerson}>+ New person</button>
			</div>
		{:else}
			<div class="card people-analytics-card">
				<div class="pa-head">
					<div class="pa-head-top">
						<div class="pa-title">Social analytics</div>
						<div class="pa-toolbar pa-toolbar--inline">
							<span class="pa-range-lbl">Range</span>
							<div class="pa-range-chips">
								{#each [['week', 'This week'], ['month', 'This month'], ['year', 'This year'], ['custom', 'Custom']] as [val, label] (val)}
									<button
										type="button"
										class="rbtn social-cal-rbtn"
										class:on={analyticsRange === val}
										onclick={() => {
											analyticsRange = val as 'week' | 'month' | 'year' | 'custom';
										}}>{label}</button
									>
								{/each}
							</div>
							{#if analyticsRange === 'custom'}
								<div class="pa-custom-range-row">
									<label class="pa-custom-range-lbl"
										>From<input
											type="date"
											class="pa-custom-range-input"
											bind:value={analyticsCustomStart}
											max={todayKey()}
										/></label
									>
									<span class="pa-custom-range-sep">–</span>
									<label class="pa-custom-range-lbl"
										>To<input
											type="date"
											class="pa-custom-range-input"
											bind:value={analyticsCustomEnd}
											max={todayKey()}
										/></label
									>
								</div>
							{/if}
						</div>
					</div>
					<!-- 3nnr: show the actual date range being analyzed -->
					{#if analyticsRange !== 'custom'}
						{@const _rangeStartD = (() => {
							const d = new Date(`${todayKey()}T12:00:00`);
							if (analyticsRange === 'week') d.setDate(d.getDate() - 6);
							else if (analyticsRange === 'month') d.setDate(1);
							else {
								d.setMonth(0);
								d.setDate(1);
							}
							return d;
						})()}
						<div class="pa-date-range-label">
							{_rangeStartD.toLocaleDateString('en-US', {
								month: 'short',
								day: 'numeric',
								year: 'numeric'
							})} – {new Date(`${todayKey()}T12:00:00`).toLocaleDateString('en-US', {
								month: 'short',
								day: 'numeric',
								year: 'numeric'
							})}
						</div>
					{:else if analyticsCustomStart && analyticsCustomEnd}
						<div class="pa-date-range-label">
							{new Date(analyticsCustomStart + 'T12:00:00').toLocaleDateString('en-US', {
								month: 'short',
								day: 'numeric',
								year: 'numeric'
							})} – {new Date(analyticsCustomEnd + 'T12:00:00').toLocaleDateString('en-US', {
								month: 'short',
								day: 'numeric',
								year: 'numeric'
							})}
						</div>
					{/if}
					<div class="subtabs pa-subtabs" role="tablist">
						{#each [['summary', 'Summary'], ['people', 'People'], ['patterns', 'Patterns']] as [val, label] (val)}
							<button
								class="stab"
								class:on={analyticsTab === val}
								role="tab"
								aria-selected={analyticsTab === val}
								type="button"
								onclick={() => {
									analyticsTab = val as 'summary' | 'people' | 'patterns';
								}}>{label}</button
							>
						{/each}
					</div>
				</div>

				{#if analyticsTab === 'summary'}
					<div class="pa-kpi-grid">
						<div class="pa-kpi">
							<div class="pa-kpi-val">{analyticsDashboard.totalInteractions}</div>
							<div class="pa-kpi-lbl">Interactions</div>
							<div class="pa-kpi-sub">
								{analyticsDashboard.uniquePeople
									? `${analyticsDashboard.uniquePeople} people · `
									: ''}{analyticsDashboard.rangeDays} days
							</div>
						</div>
						<div class="pa-kpi pa-kpi--rate">
							<div
								class="pa-kpi-val"
								class:pa-kpi-val--t600={analyticsDashboard.avgRating !== null}
								class:pa-kpi-val--tx3={analyticsDashboard.avgRating === null}
							>
								{analyticsDashboard.avgRating !== null ? `${analyticsDashboard.avgRating}/5` : '—'}
							</div>
							<div class="pa-kpi-lbl">Avg rating</div>
							<div class="pa-kpi-sub">
								{analyticsDashboard.ratingCount
									? `${analyticsDashboard.ratingCount} · in-person & calls`
									: 'no ratings'}{analyticsDashboard.notesRate
									? `, ${analyticsDashboard.notesRate}% w/ notes`
									: ''}
							</div>
						</div>
						<div class="pa-kpi pa-kpi--sess">
							<div class="pa-kpi-val">{analyticsDashboard.groupSessionCount}</div>
							<div class="pa-kpi-lbl">Group sessions</div>
							<div class="pa-kpi-sub">
								{analyticsDashboard.avgGroupSize !== null
									? `avg ${analyticsDashboard.avgGroupSize} people`
									: '—'}
							</div>
						</div>
						<div class="pa-kpi pa-kpi--health">
							<div
								class="pa-kpi-val"
								class:pa-kpi-val--tx2={analyticsDashboard.healthPct === null}
								class:pa-kpi-val--g600={analyticsDashboard.healthPct !== null &&
									analyticsDashboard.healthPct >= 80}
								class:pa-kpi-val--a600={(analyticsDashboard.healthPct ?? 0) >= 50 &&
									(analyticsDashboard.healthPct ?? 0) < 80}
								class:pa-kpi-val--r600={analyticsDashboard.healthPct !== null &&
									analyticsDashboard.healthPct < 50}
							>
								{analyticsDashboard.healthPct !== null ? `${analyticsDashboard.healthPct}%` : '—'}
							</div>
							<div class="pa-kpi-lbl">Goal health</div>
							<div class="pa-kpi-sub">
								{analyticsDashboard.healthTotal
									? `${analyticsDashboard.healthOnTrack}/${analyticsDashboard.healthTotal} on track`
									: 'no see/contact goals'}
							</div>
							<div class="pa-kpi-foot">All-time · not range-filtered</div>
						</div>
					</div>

					<!-- Quiet people (shown regardless of whether there are interactions in range) -->
					{#if analyticsDashboard.quietPeople.length > 0}
						<div class="pa-section pa-quiet">
							<div class="pa-sec-h pa-sec-h--primary">Quiet this {analyticsRange}</div>
							<div class="pa-quiet-grid">
								{#each analyticsDashboard.quietPeople.slice(0, showAllQuietPeople ? analyticsDashboard.quietPeople.length : 8) as qp (qp.person.id)}
									<div class="pa-quiet-chip" class:pa-quiet-chip--over={qp.over}>
										<button
											type="button"
											class="pa-quiet-chip-main pa-quiet-chip-main--link"
											onclick={() => openPersonDetail(qp.person)}
										>
											<span
												class="pa-av pa-av--sm pa-av--tint"
												style={`--pa-av-bg:${relColor(qp.person.relCat)}`}
												>{initials(qp.person.name)}</span
											>
											<span class="pa-quiet-chip-body">
												<span class="pa-quiet-chip-name">{qp.person.name}</span>
												<span class="pa-quiet-chip-meta"
													>{qp.over ? 'goal overdue · ' : ''}{qp.lastDays !== null &&
													qp.lastDays >= 0
														? `${qp.lastDays}d ago`
														: 'new'}</span
												>
											</span>
										</button>
										<div class="pa-quiet-chip-actions">
											<button
												type="button"
												class="pa-quiet-action"
												onclick={() => {
													// igcg: navigate to create a goal pre-filled with "Contact [name]" and person tagged, Social Life category
													goto(
														`/goals?edit=new&title=${encodeURIComponent('Contact ' + qp.person.name.split(' ')[0])}&person=${encodeURIComponent(qp.person.id)}&category=${encodeURIComponent('Social Life')}`
													);
												}}>{qp.hasGoal ? '⚙ goal' : 'goal'}</button
											>
											<button
												type="button"
												class="pa-quiet-action pa-quiet-action--log"
												onclick={() => {
													setSocialSubtab('log');
													interactionForm.personIds = [qp.person.id];
													logComposerMode = 'individual';
												}}>log</button
											>
										</div>
									</div>
								{/each}
							</div>
							{#if analyticsDashboard.quietPeople.length > 8}
								<div class="pa-split-footer">
									<button
										type="button"
										class="pa-split-toggle"
										onclick={() => {
											showAllQuietPeople = !showAllQuietPeople;
										}}
									>
										{showAllQuietPeople
											? 'Show fewer'
											: `All ${analyticsDashboard.quietPeople.length}`}
									</button>
								</div>
							{/if}
							{#if analyticsDashboard.quietUncategorized > 0}
								<div class="pa-rel-hint" style="margin-top:var(--space-1-5)">
									+{analyticsDashboard.quietUncategorized} uncategorized not shown
								</div>
							{/if}
						</div>
					{:else if people.length > 0 && analyticsDashboard.totalInteractions > 1}
						<div class="pa-section pa-quiet">
							<div class="pa-insight" style="color:var(--g600)">
								You reached everyone in your roster this period ✓
							</div>
						</div>
					{/if}

					{#if analyticsDashboard.totalInteractions === 0}
						<div class="social-empty-state">
							<span class="social-empty-icon" aria-hidden="true">👥</span>
							<p>No connections logged in this range yet.</p>
							<button class="text-link" type="button" onclick={() => setSocialSubtab('log')}
								>Log a connection →</button
							>
						</div>
					{:else}
						<!-- Relationship mix -->
						{#if analyticsDashboard.relMix.length > 0}
							<div class="pa-section">
								<div class="pa-sec-h pa-sec-h--primary">Relationship mix</div>
								<div class="pa-rel-hint">Log entries per category (not unique people).</div>
								{#each analyticsDashboard.relMix as bar (bar)}
									<div class="pa-bar-row">
										<span class="pa-bar-name">{bar.cat}</span>
										<div class="pa-bar-track">
											<div class="pa-bar-fill" style="width:{bar.barPct}%"></div>
										</div>
										<span class="pa-bar-n">{bar.count}</span>
										<span class="pa-bar-pct">({bar.pct}%)</span>
									</div>
								{/each}
								{#each analyticsDashboard.relAlerts as alert (alert)}
									<div class="pa-insight pa-insight--compact pa-insight--warn">{alert}</div>
								{/each}
							</div>
						{/if}

						<!-- Activity sparkline -->
						{#if analyticsDashboard.sparkPoints.length > 1}
							<div class="pa-section">
								<div class="pa-sec-h pa-sec-h--sm">Activity</div>
								<div class="pa-spark-wrap">
									<div class="pa-spark-bars">
										{#each analyticsDashboard.sparkPoints as pt (pt.label)}
											{@const h = pt.count
												? Math.max(4, Math.round((pt.count / analyticsDashboard.sparkMax) * 40))
												: 0}
											<div class="pa-spark-cell" title="{pt.label}: {pt.count}">
												<div
													class="pa-spark-bar"
													class:pa-spark-bar--none={pt.count === 0}
													style="height:{h}px"
												></div>
											</div>
										{/each}
									</div>
									{#if analyticsDashboard.sparkAvg > 0}
										{@const avgH = Math.max(
											4,
											Math.round((analyticsDashboard.sparkAvg / analyticsDashboard.sparkMax) * 40)
										)}
										<div class="pa-spark-avg-line" style="bottom:{avgH}px"></div>
									{/if}
								</div>
								<div class="pa-spark-meta">
									<span>{analyticsDashboard.sparkPoints[0]?.label ?? ''}</span><span
										>{analyticsDashboard.sparkPoints.length === 1
											? '1 day'
											: analyticsRange === 'year'
												? 'Weekly totals'
												: analyticsDashboard.sparkPoints.length + ' days'}</span
									><span
										>{analyticsDashboard.sparkPoints[analyticsDashboard.sparkPoints.length - 1]
											?.label ?? ''}</span
									>
								</div>
							</div>
						{/if}
					{/if}
				{:else if analyticsTab === 'people'}
					{#if analyticsDashboard.totalInteractions === 0}
						<div class="pa-section">
							<p class="pa-kpi-sub">Log some interactions to see people insights here.</p>
						</div>
					{:else}
						<!-- Who stood out: Highest-rated + Cadence split -->
						<div class="pa-section">
							<div class="pa-sec-h pa-sec-h--primary">Who stood out</div>
							<div class="pa-rel-hint" style="margin-bottom:var(--space-2-5)">
								Highest-rated uses people with <strong>2+</strong> rated interactions; cadence uses
								people with <strong>2+</strong> touchpoints this {analyticsRange}.
							</div>
							<div class="pa-split">
								<div class="pa-split-col">
									<div class="pa-split-head"><span class="pa-split-label">Highest-rated</span></div>
									<div class="pa-split-body">
										{#if analyticsDashboard.highestRated.length === 0}
											<p class="pa-kpi-sub pa-split-empty">
												{analyticsDashboard.ratingCount > 0
													? 'Only single ratings so far — add another rated log to see someone here.'
													: 'No rated interactions in this range.'}
											</p>
										{:else}
											{#each analyticsDashboard.highestRated as row (row.person.id)}
												<div class="pa-list-row">
													<span
														class="pa-av pa-av--tint"
														style={`--pa-av-bg:${relColor(row.person.relCat)}`}
														>{initials(row.person.name)}</span
													>
													<div class="pa-person-main">
														<div class="pa-name-strong">{row.person.name}</div>
														<div class="pa-kpi-sub">{row.avg}/5 avg · {row.count} rated</div>
													</div>
												</div>
											{/each}
										{/if}
									</div>
								</div>
								<div class="pa-split-col">
									<div class="pa-split-head"><span class="pa-split-label">Cadence</span></div>
									<div class="pa-split-body">
										{#if analyticsDashboard.cadencePeople.length === 0}
											<p class="pa-kpi-sub pa-split-empty">
												{analyticsDashboard.uniquePeople > 0
													? 'Only one touchpoint per person so far — log someone again to see cadence here.'
													: 'No touchpoints in this range.'}
											</p>
										{:else}
											{#each analyticsDashboard.cadencePeople as row (row.person.id)}
												<div class="pa-list-row">
													<span
														class="pa-av pa-av--sm pa-av--tint"
														style={`--pa-av-bg:${relColor(row.person.relCat)}`}
														>{initials(row.person.name)}</span
													>
													<div class="pa-person-main">
														<div class="pa-name-strong">{row.person.name}</div>
														<div class="pa-kpi-sub">
															{row.count}× · every ~{row.freq ?? '?'}d{row.lastDays !== null
																? ` · ${row.lastDays}d ago`
																: ''}
														</div>
													</div>
												</div>
											{/each}
										{/if}
									</div>
								</div>
							</div>
						</div>

						<!-- Full people overview -->
						<div class="pa-section" style="margin-top:var(--space-3)">
							<div class="pa-sec-h pa-sec-h--sm">Everyone</div>
							<div class="pa-everyone-search-wrap">
								<span class="pa-everyone-search-icon" aria-hidden="true">
									<svg width="13" height="13" viewBox="0 0 16 16" fill="none"
										><circle cx="7" cy="7" r="5" stroke="currentColor" stroke-width="1.5" /><line
											x1="11"
											y1="11"
											x2="14.5"
											y2="14.5"
											stroke="currentColor"
											stroke-width="1.5"
											stroke-linecap="round"
										/></svg
									>
								</span>
								<input
									type="search"
									class="pa-everyone-search"
									placeholder="Search by name or category…"
									bind:value={everyoneSearch}
									aria-label="Search people in Everyone section"
								/>
							</div>
							{#each everyoneSearch.trim() ? analyticsRows.filter((r) => (r.person.name || '')
												.toLowerCase()
												.includes(everyoneSearch.toLowerCase()) || (r.person.relCat || '')
												.toLowerCase()
												.includes(everyoneSearch.toLowerCase())) : analyticsRows.slice(0, showAllEveryonePeople ? analyticsRows.length : 8) as row (row.person.id)}
								<div class="pa-list-row pa-list-row--detailed">
									<span
										class="pa-av pa-av--sm pa-av--tint"
										style={`--pa-av-bg:${relColor(row.person.relCat)}`}
										>{initials(row.person.name)}</span
									>
									<div class="pa-person-main">
										<div class="pa-name-strong">{row.person.name}</div>
										<div class="pa-kpi-sub">{row.person.relCat || 'Other'} · {row.status}</div>
										<div class="pa-kpi-sub">
											{row.totalInteractions} interaction{row.totalInteractions !== 1 ? 's' : ''} · {row.thisMonth}
											this month
										</div>
									</div>
									<div class="analytics-flags">
										{#if row.contactOverdue}<span class="tag-chip warning">Contact overdue</span
											>{/if}
										{#if row.seeOverdue}<span class="tag-chip warning">See overdue</span>{/if}
										{#if !row.contactOverdue && !row.seeOverdue}<span class="tag-chip ok"
												>On track</span
											>{/if}
									</div>
								</div>
							{/each}
							{#if !everyoneSearch.trim() && analyticsRows.length > 8}
								<button
									type="button"
									class="pa-split-toggle"
									onclick={() => (showAllEveryonePeople = !showAllEveryonePeople)}
								>
									{showAllEveryonePeople ? 'Show fewer' : `All ${analyticsRows.length}`}
								</button>
							{/if}
						</div>
					{/if}
				{:else}
					<!-- Patterns tab -->
					<div class="pa-section">
						<div class="pa-sec-h pa-sec-h--primary">Interaction patterns</div>
						{#if analyticsDashboard.totalInteractions === 0}
							<p class="pa-kpi-sub">Log some interactions to see patterns.</p>
						{:else}
							<!-- Channel mix stacked bar -->
							<div class="pa-section" style="margin-top:0">
								<div class="pa-sec-h pa-sec-h--sm">Channels</div>
								{#if analyticsDashboard.totalInteractions > 0}
									<div class="pa-mix">
										{#if analyticsDashboard.sawPct}<div
												class="pa-mix-s pa-mix-s--saw"
												style="width:{analyticsDashboard.sawPct}%"
											></div>{/if}
										{#if analyticsDashboard.calledPct}<div
												class="pa-mix-s pa-mix-s--call"
												style="width:{analyticsDashboard.calledPct}%"
											></div>{/if}
										{#if analyticsDashboard.textedPct}<div
												class="pa-mix-s pa-mix-s--text"
												style="width:{analyticsDashboard.textedPct}%"
											></div>{/if}
									</div>
									<div class="pa-mix-leg">
										<span
											><span class="pa-mix-dot pa-mix-dot--saw"></span>In-person {analyticsDashboard.sawCount}
											({analyticsDashboard.sawPct}%)</span
										>
										<span
											><span class="pa-mix-dot pa-mix-dot--called"></span>Calls {analyticsDashboard.calledCount}
											({analyticsDashboard.calledPct}%)</span
										>
										<span
											><span class="pa-mix-dot pa-mix-dot--texted"></span>Texts {analyticsDashboard.textedCount}
											({analyticsDashboard.textedPct}%)</span
										>
									</div>
								{/if}

								<!-- Three communication cards -->
								<div class="pa-comm-cards">
									<div
										class="pa-comm-card"
										class:pa-comm-card--empty={analyticsDashboard.sawCount === 0}
									>
										<div class="pa-comm-card-ic">👁️</div>
										<div class="pa-comm-card-n">{analyticsDashboard.sawCount}</div>
										<div class="pa-comm-card-lbl">In-person</div>
										{#if analyticsDashboard.sawRatingAvg !== null}
											<div class="pa-comm-card-sub">avg {analyticsDashboard.sawRatingAvg}/5</div>
											<div class="pa-mini-bar">
												<div
													class="pa-mini-bar__fill"
													style="width:{Math.round((analyticsDashboard.sawRatingAvg / 5) * 100)}%"
												></div>
											</div>
										{/if}
									</div>
									<div
										class="pa-comm-card"
										class:pa-comm-card--empty={analyticsDashboard.calledCount === 0}
									>
										<div class="pa-comm-card-ic">📞</div>
										<div class="pa-comm-card-n">{analyticsDashboard.calledCount}</div>
										<div class="pa-comm-card-lbl">Calls</div>
										{#if analyticsDashboard.calledRatingAvg !== null}
											<div class="pa-comm-card-sub">avg {analyticsDashboard.calledRatingAvg}/5</div>
											<div class="pa-mini-bar">
												<div
													class="pa-mini-bar__fill"
													style="width:{Math.round(
														(analyticsDashboard.calledRatingAvg / 5) * 100
													)}%"
												></div>
											</div>
										{/if}
									</div>
									<div
										class="pa-comm-card"
										class:pa-comm-card--empty={analyticsDashboard.textedCount === 0}
									>
										<div class="pa-comm-card-ic">💬</div>
										<div class="pa-comm-card-n">{analyticsDashboard.textedCount}</div>
										<div class="pa-comm-card-lbl">Texts</div>
										{#if analyticsDashboard.textedCount > 0}
											<div class="pa-comm-card-sub">
												{analyticsDashboard.textedNotePct}% with notes
											</div>
											<div class="pa-mini-bar">
												<div
													class="pa-mini-bar__fill"
													style="width:{analyticsDashboard.textedNotePct}%"
												></div>
											</div>
										{/if}
									</div>
								</div>

								<!-- Channel insight -->
								{#if analyticsDashboard.totalInteractions > 0}
									<div class="pa-insight pa-insight--compact">
										{#if analyticsDashboard.sawPct >= 60 && analyticsDashboard.textedPct < 15}
											In-person heavy — {analyticsDashboard.sawPct}% of interactions are
											face-to-face. Consider mixing in more texts to stay connected between meetups.
										{:else if analyticsDashboard.textedPct >= 60}
											Text-heavy — {analyticsDashboard.textedPct}% texts. Try scheduling more
											in-person time for deeper connection.
										{:else if !analyticsDashboard.sawCount}
											No in-person time logged. Even brief coffee chats count — try logging your
											next meetup.
										{:else}
											{analyticsDashboard.sawPct}% in-person, {analyticsDashboard.calledPct}% calls, {analyticsDashboard.textedPct}%
											texts — {analyticsDashboard.sawPct >= 40 && analyticsDashboard.textedPct >= 15
												? 'balance looks healthy'
												: 'keep diversifying your channels'}.
										{/if}
									</div>
								{/if}
							</div>

							<!-- Locations & food -->
							{#if analyticsDashboard.placedOutings >= 2 || analyticsDashboard.topPlaces.length >= 2}
								<div class="pa-section pa-section--locations">
									<div class="pa-sec-h pa-sec-h--sm">Locations &amp; food</div>
									<div class="pa-kpi-grid pa-kpi-grid--2">
										<div class="pa-kpi">
											<div class="pa-kpi-val">{analyticsDashboard.foodVenueOutings}</div>
											<div class="pa-kpi-lbl">Food outings</div>
										</div>
										<div class="pa-kpi">
											<div class="pa-kpi-val">{analyticsDashboard.placedOutings}</div>
											<div class="pa-kpi-lbl">Named locations</div>
										</div>
									</div>
									{#if analyticsDashboard.topPlaces.length >= 2}
										<div class="pa-places-list">
											{#each analyticsDashboard.topPlaces as place (place.name)}
												<div class="pa-place-row">
													<span class="pa-place-name">{place.name}</span>
													<span class="pa-place-meta">Logged {place.count}×</span>
												</div>
											{/each}
										</div>
									{/if}
								</div>
							{/if}

							<!-- Notes rate & unique people KPIs -->
							<div class="pa-kpi-grid pa-kpi-grid--2">
								<div class="pa-kpi">
									<div class="pa-kpi-val">{analyticsDashboard.notesRate}%</div>
									<div class="pa-kpi-lbl">Notes rate</div>
									<div class="pa-kpi-sub">of interactions have notes</div>
								</div>
								<div class="pa-kpi">
									<div class="pa-kpi-val">{analyticsDashboard.uniquePeople}</div>
									<div class="pa-kpi-lbl">Unique people</div>
									<div class="pa-kpi-sub">connected with this period</div>
								</div>
							</div>
						{/if}
					</div>
				{/if}
			</div>
		{/if}
	{:else if currentSubtab === 'inbox'}
		<!-- ─── Inbox: text inbox + overdue contacts (l8kr) ────────────── -->
		<div class="subtabs social-log-mode-tabs">
			<button
				type="button"
				class="stab"
				class:on={socialLogMode === 'log'}
				onclick={() => setSocialSubtab('log')}>Interactions</button
			>
			<button
				type="button"
				class="stab"
				class:on={socialLogMode === 'inbox'}
				onclick={() => setSocialSubtab('inbox')}>Text inbox</button
			>
		</div>
		<div class="text-inbox-page">
			<!-- Text inbox (moved above Reach out per 17gh) -->
			<div class="text-inbox-page-head">
				<h2 class="sec-label">Text inbox</h2>
				<p class="text-inbox-page-sub">Track texts you need to reply to.</p>
			</div>
			<!-- Log new text — toggle button + collapsible form (jkzj/bson) -->
			{#if !showTextAddForm}
				<button type="button" class="text-inbox-add-toggle" onclick={() => (showTextAddForm = true)}
					>+ New text</button
				>
			{:else}
				<div class="text-inbox-add-card">
					{#if selectedTextPeople.length > 0}
						<div class="social-log-selected-pills">
							{#each selectedTextPeople as person (person.id)}
								<span class="social-log-selected-pill text-inbox-selected-chip">
									<span class="text-inbox-chip-avatar" style={`--social-av-bg:${relColor(person.relCat)}`}
										>{initials(person.name)}</span
									>
									<span>{firstName(person.name)}</span>
									<button
										type="button"
										class="social-log-pill-remove"
										aria-label={`Remove ${firstName(person.name)}`}
										onclick={() => removeTextPersonSelection(person.id)}
									>
										×
									</button>
								</span>
							{/each}
						</div>
					{/if}
					<div class="text-inbox-form-row">
						<div class="text-inbox-search-wrap">
							<input
								type="text"
								class="text-inbox-search-input"
								placeholder={newTextPersonIds.length > 0 ? "+ Add another person" : "Who texted you?"}
								bind:value={textPersonSearch}
							/>
							{#if textPersonSearch.trim()}
								<ul class="text-inbox-search-results">
									{#each filteredTextPeople.slice(0, 6) as p (p.id)}
										<li>
											<button
												type="button"
												class="text-inbox-search-result-btn"
												onclick={() => addTextPersonSelection(p.id)}
											>
												{p.name}
											</button>
										</li>
									{/each}
									{#if filteredTextPeople.length === 0}
										<li class="text-inbox-search-no-match">
											No match — name will be saved as typed
										</li>
									{/if}
								</ul>
							{/if}
						</div>
					</div>
					<input
						type="text"
						class="text-inbox-note-input"
						placeholder="What about? (optional)"
						bind:value={newTextNote}
					/>
					<div class="text-inbox-edit-row">
						<input
							type="date"
							class="text-inbox-date-input"
							bind:value={newTextDate}
							title="When did they text? (defaults to now)"
						/>
						<input
							type="time"
							class="text-inbox-edit-time"
							bind:value={newTextTime}
							title="What time? (defaults to current time if date is set)"
						/>
					</div>
					<div class="text-inbox-form-actions">
						<button
							type="button"
							class="text-inbox-log-btn"
							onclick={() => {
								if (newTextPersonIds.length === 0 && textPersonSearch.trim()) {
									newTextPersonName = textPersonSearch.trim();
								}
								logIncomingText();
							}}
							disabled={newTextPersonIds.length === 0 && !textPersonSearch.trim()}
						>
							+ Log
						</button>
						<button
							type="button"
							class="text-inbox-cancel-btn"
							onclick={() => {
								showTextAddForm = false;
								textPersonSearch = '';
								newTextPersonIds = [];
								newTextPersonName = '';
								newTextNote = '';
								newTextDate = '';
								newTextTime = '';
							}}
						>
							Cancel
						</button>
					</div>
				</div>
			{/if}
			<!-- Unreplied list -->
			{#if unrepliedTexts.length > 0}
				<!-- Bulk action bar (8hbd) -->
				{#if unrepliedTexts.length > 1}
					<div class="text-inbox-bulk-bar">
						<label class="text-inbox-bulk-check">
							<input
								type="checkbox"
								checked={selectedTextIds.size === unrepliedTexts.length}
								indeterminate={selectedTextIds.size > 0 &&
									selectedTextIds.size < unrepliedTexts.length}
								onchange={(e) => {
									if ((e.target as HTMLInputElement).checked) selectAllTexts();
									else clearTextSelection();
								}}
							/>
							<span class="text-inbox-bulk-label">
								{#if selectedTextIds.size > 0}{selectedTextIds.size} selected{:else}Select all{/if}
							</span>
						</label>
						{#if selectedTextIds.size > 0}
							<button type="button" class="text-inbox-bulk-reply-btn" onclick={markSelectedReplied}>
								✓ Mark {selectedTextIds.size} replied
							</button>
						{/if}
					</div>
				{/if}
				<div class="text-inbox-list">
					{#each unrepliedTexts as t (t.id)}
						{@const overdue = t.receivedAt && (Date.now() - new Date(t.receivedAt).getTime() > 24 * 3600 * 1000)}
					{@const overdueHrs = t.receivedAt ? Math.floor((Date.now() - new Date(t.receivedAt).getTime()) / 3600000) : 0}
						<div
							class="text-inbox-entry"
							class:overdue
							class:text-inbox-entry--selected={selectedTextIds.has(t.id)}
						>
							{#if unrepliedTexts.length > 1}
								<label class="text-inbox-entry-check" title="Select">
									<input
										type="checkbox"
										checked={selectedTextIds.has(t.id)}
										onchange={() => toggleTextSelect(t.id)}
									/>
								</label>
							{/if}
							<div
								class="text-inbox-entry-main"
								role="button"
								tabindex="0"
								onclick={() => { if (editingTextId !== t.id) startEditText(t); }}
								onkeydown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && editingTextId !== t.id) { e.preventDefault(); startEditText(t); } }}
							>
								<span class="pa-av pa-av--sm text-inbox-entry-avatar"
									style={`--social-av-bg:${textPersonColor(t)}`}
									>{initials(textPersonName(t))}</span
								>
								<div class="text-inbox-entry-left">
									<!-- uxi9: hide the standalone name row while editing this
									     entry. The Person field below is the source of truth
									     for who this text is from, so the duplicated name at
									     the top read as a redundant header. -->
									{#if editingTextId !== t.id}
										<span class="text-inbox-entry-name">{textPersonName(t)}</span>
									{/if}
									{#if editingTextId === t.id}
										<!-- uxi9 / owni / mllp / jmgh / phza: edit panel is now a
										     full-width vertical stack with Person first (search
										     + chips, multi-select), Note second, and Date/Time
										     third. This matches how the quick-add form composes
										     a new text and lets a single edit fan out into
										     multiple people if the original was a group text. -->
										<div class="text-inbox-edit-panel">
											<label class="text-inbox-edit-field">
												<span class="text-inbox-edit-field-lbl">Person{editTextPersonIds.length > 1 ? 's' : ''}</span>
												{#if editTextPersonIds.length > 0}
													<div class="text-inbox-edit-person-chips">
														{#each editTextPersonIds as pid (pid)}
															{@const p = peopleById[pid]}
															{#if p}
																<button
																	type="button"
																	class="text-inbox-edit-person-chip"
																	onclick={() => removeEditTextPerson(pid)}
																	title="Remove {p.name}"
																>
																	<span
																		class="text-inbox-edit-person-chip-av"
																		style={`--social-av-bg:${relColor(p.relCat)}`}
																	>{initials(p.name)}</span>
																	{firstName(p.name)}
																	<span aria-hidden="true">✕</span>
																</button>
															{/if}
														{/each}
													</div>
												{/if}
												<input
													type="text"
													class="text-inbox-edit-input"
													bind:value={editTextPersonSearch}
													placeholder={editTextPersonIds.length > 0 ? 'Add another person…' : 'Search for a person…'}
													onkeydown={(e) => {
														if (e.key === 'Enter' && editTextPersonSuggestions.length > 0) {
															e.preventDefault();
															addEditTextPerson(editTextPersonSuggestions[0].id);
														} else if (e.key === 'Escape') {
															editingTextId = null;
														}
													}}
												/>
												{#if editTextPersonSearch.trim() && editTextPersonSuggestions.length > 0}
													<div class="text-inbox-edit-person-results">
														{#each editTextPersonSuggestions as p (p.id)}
															<button
																type="button"
																class="text-inbox-edit-person-result"
																onclick={() => addEditTextPerson(p.id)}
															>
																<span
																	class="text-inbox-edit-person-chip-av"
																	style={`--social-av-bg:${relColor(p.relCat)}`}
																>{initials(p.name)}</span>
																{p.name}
															</button>
														{/each}
													</div>
												{/if}
											</label>
											<label class="text-inbox-edit-field">
												<span class="text-inbox-edit-field-lbl">Note</span>
												<!-- svelte-ignore a11y_autofocus -->
												<input
													type="text"
													class="text-inbox-edit-input"
													bind:value={editTextNote}
													placeholder="What did they say?"
													onkeydown={(e) => {
														if (e.key === 'Enter') commitEditText();
														if (e.key === 'Escape') {
															editingTextId = null;
														}
													}}
												/>
											</label>
											<div class="text-inbox-edit-field-row">
												<label class="text-inbox-edit-field text-inbox-edit-field--half">
													<span class="text-inbox-edit-field-lbl">Date</span>
													<input
														type="date"
														class="text-inbox-edit-date"
														bind:value={editTextDate}
														title="Change received date"
													/>
												</label>
												<label class="text-inbox-edit-field text-inbox-edit-field--half">
													<span class="text-inbox-edit-field-lbl">Time (optional)</span>
													<!-- ytfb: explicit "no time" affordance — clear button
													     wipes editTextTime to the empty string so the entry
													     persists with no clock-time component. -->
													<span class="text-inbox-edit-time-wrap">
														<input
															type="time"
															class="text-inbox-edit-time"
															bind:value={editTextTime}
															title="Change received time"
														/>
														{#if editTextTime}
															<button
																type="button"
																class="text-inbox-edit-time-clear"
																onclick={() => (editTextTime = '')}
																title="Remove the time — keep the date only"
																aria-label="Clear time">✕</button
															>
														{/if}
													</span>
												</label>
											</div>
											<div class="text-inbox-edit-actions-row">
												<button
													type="button"
													class="text-inbox-edit-cancel"
													onclick={(e) => {
														e.stopPropagation();
														editingTextId = null;
														editTextPersonIds = [];
														editTextPersonSearch = '';
														editTextNote = '';
														editTextDate = '';
														editTextTime = '';
													}}>Cancel</button
												>
												<button
													type="button"
													class="text-inbox-edit-save"
													onclick={(e) => {
														e.stopPropagation();
														commitEditText();
													}}
													>Save</button
												>
											</div>
										</div>
									{:else if t.note}<button
											type="button"
											class="text-inbox-entry-note"
											onclick={() => startEditText(t)}
											title="Click to edit">"{t.note}"</button
										>{:else}<button
											type="button"
											class="text-inbox-entry-add-note"
											onclick={() => startEditText(t)}
											title="Add a note">+ note</button
										>{/if}
									{#if editingTextId !== t.id}
										<button
											type="button"
											class="text-inbox-entry-time"
											class:overdue
											onclick={() => startEditText(t)}
											title="Click to edit date"
											>{formatTextTime(t.receivedAt, t.noTime)}</button
										>
									{/if}
								</div>
							</div>
							<div class="text-inbox-entry-actions">
								<button
									type="button"
									class="text-inbox-reply-btn"
									onclick={() => markTextReplied(t.id)}>✓ Replied</button
								>
								<button
									type="button"
									class="text-inbox-del-btn"
									onclick={() => deleteTextEntry(t.id)}>✕</button
								>
							</div>
						</div>
					{/each}
				</div>
			{:else}
				<div class="social-log-overdue-empty">All caught up! 🎉 No unreplied texts.</div>
			{/if}
			<!-- Replied history (last 5) -->
			{#if textInbox.filter((t: TextEntry) => t.replied).length > 0}
				<details class="text-inbox-history">
					<summary class="text-inbox-history-toggle"
						>Recent replies ({textInbox.filter((t: TextEntry) => t.replied).length})</summary
					>
					<div class="text-inbox-list" style="margin-top:var(--space-2)">
						{#each textInbox
							.filter((t: TextEntry) => t.replied)
							.slice(-5)
							.reverse() as t (t.id)}
							<div class="text-inbox-entry text-inbox-entry--replied">
								<div class="text-inbox-entry-main">
									<span class="pa-av pa-av--sm text-inbox-entry-avatar"
										style={`--social-av-bg:${textPersonColor(t)}`}
										>{initials(textPersonName(t))}</span
									>
									<div class="text-inbox-entry-left">
										<span class="text-inbox-entry-name">{textPersonName(t)}</span>
										{#if t.note}<span class="text-inbox-entry-note">"{t.note}"</span>{/if}
										<span class="text-inbox-entry-time"
											>replied {formatTextTime(t.repliedAt ?? t.receivedAt)}</span
										>
									</div>
								</div>
								<button
									type="button"
									class="text-inbox-undo-btn"
									title="Undo reply"
									onclick={() => undoTextReply(t.id)}>↩</button
								>
								<button
									type="button"
									class="text-inbox-del-btn"
									onclick={() => deleteTextEntry(t.id)}>✕</button
								>
							</div>
						{/each}
					</div>
				</details>
			{/if}

			<hr class="inbox-divider" />

			<!-- Reach out section (moved below Text inbox per 17gh) -->
			{#if socialInboxItems.length > 0}
				<section class="inbox-overdue-section" aria-label="Contacts needing a response">
					<h2 class="sec-label">Reach out</h2>
					<p class="text-inbox-page-sub">People you haven't connected with recently.</p>
					<ul class="inbox-overdue-list">
						{#each socialInboxItems as item (item.personId)}
							{@const person = people.find((p) => p.id === item.personId)}
							<li class="inbox-overdue-row inbox-overdue-row--{item.status}">
								<span class="pa-av" style={`--social-av-bg:${relColor(person?.relCat)}`}
									>{initials(item.personName)}</span
								>
								<div class="inbox-overdue-body">
									<span class="inbox-overdue-name">{item.personName}</span>
									{#if person?.relCat}<span
											class="social-log-rel-pill"
											style={`--social-rel-bg:${relColor(person.relCat)}22;--social-rel-fg:${relColor(person.relCat)}`}
											>{person.relCat}</span
										>{/if}
									<span class="inbox-overdue-meta">
										{#if item.lastInteractionType}
											{item.lastInteractionType} · {item.daysSince === 0
												? 'today'
												: item.daysSince === 1
													? 'yesterday'
													: `${item.daysSince}d ago`}
										{:else}
											no interactions logged
										{/if}
									</span>
								</div>
								<span class="inbox-overdue-badge inbox-overdue-badge--{item.status}">
									{item.status === 'overdue'
										? '⚠ Overdue'
										: item.status === 'pending'
											? 'Pending'
											: 'New'}
								</span>
								<button
									type="button"
									class="social-reach-out-log-btn"
									onclick={() => {
										interactionForm.personIds = [item.personId];
										interactionForm.type = 'texted';
										logComposerMode = 'individual';
									}}
									title="Log a text with {item.personName}">📱 Log text</button
								>
							</li>
						{/each}
					</ul>
				</section>
			{:else}
				<section class="inbox-overdue-section" aria-label="Contacts inbox">
					<h2 class="sec-label">Reach out</h2>
					<p class="inbox-caught-up">✅ All caught up — no overdue contacts!</p>
				</section>
			{/if}
		</div>
	{:else if !people.length}
		<div class="card social-empty-state">
			<span class="social-empty-icon" aria-hidden="true">👤</span>
			<div>No people added yet.</div>
			<button type="button" class="text-link" onclick={openNewPerson}>+ New person</button>
		</div>
	{:else}
		{@const searchQuery = allPeopleSearch.trim().toLowerCase()}
		{@const overduePeople = getOverduePeople().filter((p) => filterPeopleBySearch(p, searchQuery))}
		{@const peopleByCategory = groupPeopleByRelCat()}

		<!-- Upcoming important dates -->
		{#if upcomingDates.length > 0}
			<div class="card social-upcoming-dates-card">
				<div class="social-upcoming-title">Coming up in the next 30 days</div>
				{#each upcomingDates as ud (ud.personId + ud.eventKey)}
					{@const person = peopleById[ud.personId]}
					{@const daysUntil = Math.floor(
						(ud.date.getTime() - new Date(new Date().setHours(0, 0, 0, 0)).getTime()) / 86400000
					)}
					{@const daysStr =
						daysUntil === 0 ? 'Today!' : daysUntil === 1 ? 'Tomorrow' : `${daysUntil} days`}
					{@const isUrgent = daysUntil <= 3}
					{@const bdYear = ud.dateKey.split('-')[0]}
					{@const bdFlag = `${ud.personId}:birthday:${bdYear}`}
					{@const hasBirthdayGoal =
						ud.eventKey === 'birthday' &&
						(appState.goals || []).some((g: any) => g.importantDateKey === bdFlag)}
					<div
						class="social-upcoming-row{isUrgent
							? ' social-upcoming-row--urgent'
							: ''} social-upcoming-row--link"
						role="button"
						tabindex="0"
						onclick={() => {
							if (!person) return;
							if (ud.eventKey === 'birthday') {
								if (hasBirthdayGoal) {
									const bdGoal = (appState.goals || []).find(
										(g: any) => g.importantDateKey === bdFlag
									);
									goto(bdGoal ? `/goals?highlight=${bdGoal.id}` : '/goals');
								} else {
									birthdayGoalConfirm = {
										personId: ud.personId,
										name: ud.name,
										dateKey: ud.dateKey
									};
								}
							} else {
								const personGoals = (appState.goals || []).filter((g: any) =>
									(g.peopleTagged || g.personTags || []).includes(person.id)
								);
								if (personGoals.length) goto(`/goals?highlight=${personGoals[0].id}`);
								else goto('/goals');
							}
						}}
						onkeydown={(e) => {
							if (e.key === 'Enter' || e.key === ' ') {
								if (!person) return;
								if (ud.eventKey === 'birthday') {
									if (hasBirthdayGoal) {
										const bdGoal = (appState.goals || []).find(
											(g: any) => g.importantDateKey === bdFlag
										);
										goto(bdGoal ? `/goals?highlight=${bdGoal.id}` : '/goals');
									} else {
										birthdayGoalConfirm = {
											personId: ud.personId,
											name: ud.name,
											dateKey: ud.dateKey
										};
									}
								}
							}
						}}
					>
						{#if person}
							<button
								type="button"
								class="pa-av pa-av--sm social-upcoming-av-btn"
								style={`--social-av-bg:${relColor(person.relCat)}`}
								onclick={(e) => {
									e.stopPropagation();
									openPersonDetail(person);
								}}
								aria-label="Open {person.name}'s profile">{initials(person.name)}</button
							>
						{/if}
						<div class="social-upcoming-info">
							<button
								type="button"
								class="social-upcoming-who social-upcoming-name-btn"
								onclick={(e) => {
									e.stopPropagation();
									if (person) openPersonDetail(person);
								}}>{ud.name}</button
							>
							<div class="social-upcoming-when">
								{ud.date.toLocaleDateString('en-US', {
									weekday: 'short',
									month: 'short',
									day: 'numeric'
								})} · {ud.event}{#if ud.age !== null}
									· turning {ordinal(ud.age)}{/if}
							</div>
						</div>
						<span
							class="social-upcoming-days-pill{isUrgent
								? ' social-upcoming-days-pill--urgent'
								: ''}">{daysStr}</span
						>
					</div>
				{/each}
			</div>
		{/if}

		{#if birthdayGoalConfirm}
			{@const bgc = birthdayGoalConfirm}
			<div class="modal-bg" role="presentation" onclick={() => (birthdayGoalConfirm = null)}>
				<div
					class="modal-box modal-box--sm"
					role="dialog"
					aria-modal="true"
					tabindex="-1"
					onclick={(e) => e.stopPropagation()}
					onkeydown={(e) => e.stopPropagation()}
				>
					<div style="font-size:var(--text-md);font-weight:600;margin-bottom:var(--space-2)">
						Create a birthday goal for {bgc.name}?
					</div>
					<div style="font-size:var(--text-sm-md);color:var(--tx2);margin-bottom:18px">
						No birthday goal exists yet. Create one now so Ritual can track and remind you.
					</div>
					<div style="display:flex;gap:var(--space-2);justify-content:flex-end">
						<button type="button" class="btns" onclick={() => (birthdayGoalConfirm = null)}
							>Not now</button
						>
						<button
							type="button"
							class="btnp"
							onclick={() => {
								recreateBirthdayGoal(bgc.personId, bgc.dateKey);
								birthdayGoalConfirm = null;
							}}>Create goal</button
						>
					</div>
				</div>
			</div>
		{/if}

		{#if myProfileModalOpen}
			<div class="modal-bg" role="presentation" onclick={cancelMyProfile}>
				<div
					class="modal-box modal-box--wide my-profile-modal"
					role="dialog"
					aria-modal="true"
					tabindex="-1"
					onclick={(e) => e.stopPropagation()}
					onkeydown={(e) => {
						if (e.key === 'Escape') cancelMyProfile();
						e.stopPropagation();
					}}
				>
					<div class="my-profile-modal-header">
						<div style="font-size:var(--text-md);font-weight:600;margin-bottom:var(--space-2)">
							My Profile
						</div>
						<!-- Profile | Insights tab bar -->
						<div class="subtabs person-editor-view-tabs" style="margin-bottom:0">
							<button
								type="button"
								class="stab"
								class:on={myProfileSection === 'profile'}
								onclick={() => (myProfileSection = 'profile')}>Profile</button
							>
							<button
								type="button"
								class="stab"
								class:on={myProfileSection === 'insights'}
								onclick={() => (myProfileSection = 'insights')}>Insights</button
							>
						</div>
					</div>
					<div class="my-profile-modal-body">
						{#if myProfileSection === 'profile'}
							<div style="font-size:var(--text-sm);color:var(--tx2);margin-bottom:var(--space-3)">
								This helps Ritual personalize letters, AI suggestions, and context about you.
							</div>
							<div class="my-profile-fields">
								<label class="field">
									<span>Name</span>
									<input
										type="text"
										class="inp"
										bind:value={myProfileForm.name}
										placeholder="Your name"
									/>
								</label>
								<label class="field">
									<span>Birthday</span>
									<input type="date" class="inp" bind:value={myProfileForm.birthday} />
								</label>
								<label class="field">
									<span>MBTI</span>
									<input
										type="text"
										class="inp"
										bind:value={myProfileForm.mbti}
										placeholder="e.g. ENFP"
										maxlength="4"
									/>
								</label>
								<label class="field">
									<span>Enneagram</span>
									<input
										type="text"
										class="inp"
										bind:value={(myProfileForm as any).enneagram}
										placeholder="e.g. 7w8"
										maxlength="12"
									/>
								</label>
								<label class="field">
									<span>Occupation</span>
									<input
										type="text"
										class="inp"
										bind:value={myProfileForm.occupation}
										placeholder="e.g. Designer"
									/>
								</label>
								<label class="field">
									<span>Company / org</span>
									<input
										type="text"
										class="inp"
										bind:value={myProfileForm.company}
										placeholder="e.g. Acme Co"
									/>
								</label>
								<label class="field">
									<span>Hometown</span>
									<input
										type="text"
										class="inp"
										bind:value={myProfileForm.hometown}
										placeholder="e.g. Chicago"
									/>
								</label>
								<label class="field">
									<span>Current city</span>
									<input
										type="text"
										class="inp"
										bind:value={myProfileForm.city}
										placeholder="e.g. Austin"
									/>
								</label>
								<label class="field">
									<span>College / university</span>
									<input
										type="text"
										class="inp"
										bind:value={myProfileForm.college}
										placeholder="e.g. State University"
									/>
								</label>
								<label class="field">
									<span>Likes / interests</span>
									<input
										type="text"
										class="inp"
										bind:value={myProfileForm.likes}
										placeholder="e.g. hiking, cooking, photography"
									/>
								</label>
								<label class="field">
									<span>Activities / hobbies</span>
									<input
										type="text"
										class="inp"
										bind:value={myProfileForm.activities}
										placeholder="e.g. running, cooking, reading"
									/>
								</label>
								<label class="field">
									<span>Dislikes</span>
									<input
										type="text"
										class="inp"
										bind:value={myProfileForm.dislikes}
										placeholder="e.g. loud noises, small talk"
									/>
								</label>
								<div class="my-profile-family-row">
									<label class="field my-profile-birth-order-field">
										<span>Birth order</span>
										<select class="inp" bind:value={myProfileForm.birthOrder}>
											<option value="">—</option>
											<option value="eldest">Eldest child</option>
											<option value="middle">Middle child</option>
											<option value="youngest">Youngest child</option>
											<option value="only">Only child</option>
										</select>
									</label>
									<div class="field my-profile-siblings-field">
										<span>Siblings</span>
										<div class="siblings-editor my-profile-siblings-editor">
											<div class="siblings-count-row">
												<div class="siblings-count-group">
													<div class="siblings-stepper-row">
														<button
															type="button"
															class="siblings-stepper"
															onclick={() => {
																if (myProfileSibSisters > 0) myProfileSibSisters--;
															}}
															aria-label="Remove sister">−</button
														>
														<span class="siblings-count-val">{myProfileSibSisters}</span>
														<button
															type="button"
															class="siblings-stepper"
															onclick={() => myProfileSibSisters++}
															aria-label="Add sister">+</button
														>
													</div>
													<span class="siblings-type-label">sisters</span>
												</div>
												<div class="siblings-count-group">
													<div class="siblings-stepper-row">
														<button
															type="button"
															class="siblings-stepper"
															onclick={() => {
																if (myProfileSibBrothers > 0) myProfileSibBrothers--;
															}}
															aria-label="Remove brother">−</button
														>
														<span class="siblings-count-val">{myProfileSibBrothers}</span>
														<button
															type="button"
															class="siblings-stepper"
															onclick={() => myProfileSibBrothers++}
															aria-label="Add brother">+</button
														>
													</div>
													<span class="siblings-type-label">brothers</span>
												</div>
												<div class="siblings-count-group">
													<div class="siblings-stepper-row">
														<button
															type="button"
															class="siblings-stepper"
															onclick={() => {
																if (myProfileSibHalf > 0) myProfileSibHalf--;
															}}
															aria-label="Remove half-sibling">−</button
														>
														<span class="siblings-count-val">{myProfileSibHalf}</span>
														<button
															type="button"
															class="siblings-stepper"
															onclick={() => myProfileSibHalf++}
															aria-label="Add half-sibling">+</button
														>
													</div>
													<span class="siblings-type-label">half-sibs</span>
												</div>
											</div>
										</div>
									</div>
								</div>
								<label class="field">
									<span>Love language</span>
									<select class="inp" bind:value={myProfileForm.loveLang}>
										<option value="">—</option>
										<option value="words">Words of affirmation</option>
										<option value="acts">Acts of service</option>
										<option value="gifts">Receiving gifts</option>
										<option value="time">Quality time</option>
										<option value="touch">Physical touch</option>
									</select>
								</label>
								<label class="field">
									<span>Vibe</span>
									<select class="inp" bind:value={(myProfileForm as any).vibe}>
										<option value="">—</option>
										<option value="sun-cat">☀️🐱 Sun cat</option>
										<option value="sun-dog">☀️🐶 Sun dog</option>
										<option value="moon-cat">🌙🐱 Moon cat</option>
										<option value="moon-dog">🌙🐶 Moon dog</option>
									</select>
								</label>
								<label class="field my-profile-field--full">
									<span>About me (free text)</span>
									<textarea
										class="inp my-profile-ta"
										bind:value={myProfileForm.notes}
										placeholder="Anything else Ritual should know about you — values, goals, personality, communication style…"
										rows="4"
									></textarea>
								</label>
							</div>
						{:else}
							{@const _up = myProfileInsightsDraft as any}
							{@const myZodiac = _up?.birthday ? getZodiacSign(_up.birthday) : null}
							{@const myMbtiInfo = _up?.mbti
								? (MBTI_TYPES[(_up.mbti as string).toUpperCase()] ?? null)
								: null}
							{@const myBirthYear = (() => {
								if (!_up?.birthday || (_up as any).birthdayYearUnknown) return null;
								const y = (_up.birthday as string).split('-')[0];
								const n = y ? parseInt(y, 10) : 0;
								return n >= 1900 ? n : null;
							})()}
							{@const myAge = (() => {
								if (!myBirthYear || !_up?.birthday) return null;
								const parts = (_up.birthday as string).split('-');
								const m = parseInt(parts[1] || '1', 10);
								const d = parseInt(parts[2] || '1', 10);
								const now = new Date();
								const bdayThis = new Date(now.getFullYear(), m - 1, d);
								return now >= bdayThis
									? now.getFullYear() - myBirthYear
									: now.getFullYear() - myBirthYear - 1;
							})()}
							{@const myChineseZodiac = _up?.birthday ? getChineseZodiac(_up.birthday) : null}
							{@const myGeneration = _up?.birthday ? getGeneration(_up.birthday) : null}
							{@const myFirstName = (_up?.name || 'You').split(' ')[0]}
							{@const myInsights = (() => {
								const items: {
									icon: string;
									label: string;
									text: string;
									group: string;
									rows?: { icon: string; label: string; text: string }[];
								}[] = [];
								// Synthesis first (matches other person's order)
								const synthesis = buildSynthesisInsightChip(
									{
										subjectName: myFirstName,
										mbti: _up?.mbti,
										enneagram: (_up?.enneagram as string | undefined) ?? '',
										birthday: _up?.birthday,
										birthdayYearUnknown: (_up as any).birthdayYearUnknown,
										birthOrder: _up?.birthOrder,
										siblings: _up?.siblings,
										vibe: _up?.vibe,
										loveLang: _up?.loveLang,
										likes: _up?.likes,
										activities: _up?.activities,
										occupation: _up?.occupation,
										company: _up?.company,
										college: _up?.college,
										hometown: _up?.hometown,
										city: _up?.city
									},
									_up as Record<string, unknown>
								);
								if (synthesis) items.push(synthesis);
								// MBTI — single chip with sub-rows
								if (myMbtiInfo) {
									const grp = _up?.mbti ? MBTI_GROUP_INFO[mbtiGroupClass(_up.mbti)] : null;
									const grpName = grp ? ` (${grp.name})` : '';
									const art =
										myMbtiInfo.role.toLowerCase().startsWith('a') ||
										myMbtiInfo.role.toLowerCase().startsWith('e')
											? 'an'
											: 'a';
									const mbtiRows: { icon: string; label: string; text: string }[] = [
										{
											icon: '🧠',
											label: `${_up.mbti}${grpName}`,
											text: `${myFirstName} ${myFirstName === 'You' ? 'are' : 'is'} ${art} ${myMbtiInfo.role}. ${myMbtiInfo.traits}. ${myMbtiInfo.energy.charAt(0).toUpperCase() + myMbtiInfo.energy.slice(1)}.`
										},
										{ icon: '💡', label: 'What this means', text: myMbtiInfo.blurb }
									];
									if (grp) mbtiRows.push({ icon: '👥', label: grp.name, text: grp.description });
									if (myMbtiInfo.shadow)
										mbtiRows.push({
											icon: '⚠️',
											label: 'Watch out for',
											text: `${myFirstName} ${myMbtiInfo.shadow}.`
										});
									items.push({
										icon: '🧠',
										label: 'MBTI',
										text: `${_up.mbti}${grpName}`,
										group: 'mbti',
										rows: mbtiRows
									});
								}
								if (_up?.mbti?.trim() && (_up?.enneagram as string | undefined)?.trim()) {
									const comboChip = buildMbtiEnneagramComboChip(
										_up.mbti as string,
										(_up.enneagram as string).trim(),
										myFirstName
									);
									if (comboChip) items.push(comboChip);
								}
								// Birth — single chip with zodiac/chinese/generation rows
								{
									const birthRows: { icon: string; label: string; text: string }[] = [];
									if (myZodiac)
										birthRows.push({
											icon: myZodiac.emoji,
											label: myZodiac.sign,
											text: myZodiac.traits
										});
									if (myChineseZodiac)
										birthRows.push({
											icon: myChineseZodiac.emoji,
											label: myChineseZodiac.animal,
											text: myChineseZodiac.traits
										});
									if (myGeneration)
										birthRows.push({
											icon: '🗓️',
											label: myGeneration.name,
											text: myGeneration.traits
										});
									if (birthRows.length > 0) {
										const birthLabel = [myZodiac?.sign, myChineseZodiac?.animal, myGeneration?.name]
											.filter(Boolean)
											.join(' · ');
										items.push({
											icon: '🌟',
											label: 'Birth',
											text: birthLabel,
											group: 'astro',
											rows: birthRows
										});
									}
								}
								// Family dynamics
								if (_up?.birthOrder || _up?.siblings) {
									const boKey = (_up.birthOrder as string) || '';
									const bo = BIRTH_ORDER_INSIGHTS[boKey];
									const familyDetail = buildFamilyDynamicsText(
										boKey,
										(_up.siblings as string) || '',
										myFirstName
									);
									const fHeadline =
										bo?.headline ||
										(boKey
											? `${boKey.charAt(0).toUpperCase() + boKey.slice(1)} child`
											: 'Family dynamics');
									const fSummary = [
										bo?.headline,
										_up.siblings ? `Siblings: ${_up.siblings}` : ''
									]
										.filter(Boolean)
										.join(' · ');
									items.push({
										icon: '👨‍👩‍👧‍👦',
										label: 'Family dynamics',
										text: fSummary || fHeadline,
										group: 'family',
										rows: familyDetail
											? [{ icon: '👨‍👩‍👧‍👦', label: fHeadline, text: familyDetail }]
											: bo
												? [{ icon: '👨‍👩‍👧‍👦', label: fHeadline, text: bo.detail }]
												: []
									});
								}
								if ((_up?.enneagram as string | undefined)?.trim()) {
									const enneaChip = buildEnneagramInsightChip(
										(_up.enneagram as string).trim(),
										myFirstName
									);
									if (enneaChip) items.push(enneaChip);
								}
								return items;
							})()}
							{@const myAboutRows = buildUserProfileAboutRows(myProfileInsightsDraft)}
							<div class="person-insights my-profile-insights">
								{#if !myAboutRows.length && !myInsights?.length && !myZodiac && !myMbtiInfo}
									<div class="person-insights-empty">
										Fill in your Profile to see insights here — MBTI, birthday, occupation, and
										more.
									</div>
								{/if}
								{#if myZodiac || myMbtiInfo || myAge || myChineseZodiac || myGeneration || _up?.vibe || (_up?.enneagram as string | undefined)?.trim()}
									<div class="person-insights-trait-row">
										{#if myMbtiInfo}
											<span
												class="person-insights-trait-chip person-insights-trait-chip--mbti person-insights-trait-chip--{mbtiGroupClass(
													_up.mbti
												)}">🧠 {_up.mbti}</span
											>
										{/if}
										{#if (_up?.enneagram as string | undefined)?.trim()}
											<span class="person-insights-trait-chip"
												>🔢 {(_up.enneagram as string).trim()}</span
											>
										{/if}
										{#if myZodiac}
											<span class="person-insights-trait-chip"
												>{myZodiac.emoji} {myZodiac.sign}</span
											>
										{/if}
										{#if myChineseZodiac}
											<span class="person-insights-trait-chip"
												>{myChineseZodiac.emoji} {myChineseZodiac.animal}</span
											>
										{/if}
										{#if myGeneration}
											<span class="person-insights-trait-chip">🗓️ {myGeneration.name}</span>
										{/if}
										{#if myAge}
											<span class="person-insights-trait-chip">{myAge} yrs old</span>
										{/if}
										{#if _up?.vibe}
											<span class="person-insights-trait-chip">{vibeChipLabel(_up.vibe)}</span>
										{/if}
									</div>
								{/if}
								{#if myAboutRows.length}
									<section class="person-detail-card my-profile-about-card">
										<button
											type="button"
											class="person-insights-disclosure my-profile-about-disclosure"
											onclick={() => (myProfileAboutOpen = !myProfileAboutOpen)}
											aria-expanded={myProfileAboutOpen}
										>
											<span class="person-insights-disclosure-icon"
												>{myProfileAboutOpen ? '▾' : '▸'}</span
											>
											<span class="person-insights-disclosure-label">About</span>
										</button>
										{#if myProfileAboutOpen}
											<div class="person-insights-blurb my-profile-about-rows">
												{#each myAboutRows as row (row.label)}
													<div class="person-insights-about-item person-detail-about-row">
														<span class="person-detail-about-label">{row.label}</span>
														<span class="person-insights-about-text">{row.value}</span>
													</div>
												{/each}
											</div>
										{/if}
									</section>
								{/if}
								{#if myInsights.length > 0}
									<button
										type="button"
										class="person-insights-disclosure"
										onclick={() => (myProfileNarrativeOpen = !myProfileNarrativeOpen)}
										aria-expanded={myProfileNarrativeOpen}
									>
										<span class="person-insights-disclosure-icon"
											>{myProfileNarrativeOpen ? '▾' : '▸'}</span
										>
										<span class="person-insights-disclosure-label">Personality</span>
									</button>
									{#if myProfileNarrativeOpen}
										<div class="person-insights-narrative">
											<div class="personality-chip-row">
												{#each myInsights as item, idx}
													{@const prevGroup = idx > 0 ? myInsights[idx - 1].group : item.group}
													{#if idx > 0 && item.group !== prevGroup}
														<span class="personality-chip-divider" aria-hidden="true">·</span>
													{/if}
													<button
														type="button"
														class="personality-chip"
														class:personality-chip--synthesis={item.group === 'synthesis'}
														class:personality-chip--active={myActivePersonalityChip === item.label}
														onclick={() =>
															(myActivePersonalityChip =
																myActivePersonalityChip === item.label ? null : item.label)}
														title={item.label}
													>
														<span>{item.icon}</span>
														<span>{item.label}</span>
													</button>
												{/each}
											</div>
											{#if myActivePersonalityChip}
												{@const activeItem = myInsights.find(
													(i) => i.label === myActivePersonalityChip
												)}
												{#if activeItem}
													<div class="personality-chip-detail">
														{#if activeItem.rows && activeItem.rows.length > 0}
															{#each activeItem.rows as row}
																<div class="personality-chip-detail-row">
																	<div class="personality-chip-detail-head">
																		<span>{row.icon}</span>
																		<strong>{row.label}</strong>
																	</div>
																	<p class="personality-chip-detail-text">{row.text}</p>
																</div>
															{/each}
														{:else}
															<div class="personality-chip-detail-head">
																<span>{activeItem.icon}</span>
																<strong>{activeItem.label}</strong>
															</div>
															<p class="personality-chip-detail-text">{activeItem.text}</p>
														{/if}
													</div>
												{/if}
											{/if}
										</div>
									{/if}
								{/if}
							</div>
						{/if}
					</div>
					<div class="my-profile-modal-footer">
						{#if myProfileSection === 'profile'}
							<button type="button" class="btns" onclick={cancelMyProfile}>Cancel</button>
							<button type="button" class="btnp" onclick={saveMyProfile}>Save profile</button>
						{:else}
							<button type="button" class="btns" onclick={cancelMyProfile}>Close</button>
						{/if}
					</div>
				</div>
			</div>
		{/if}

		{#if metThroughAddModalOpen}
			<div class="modal-bg" role="presentation" onclick={cancelMetThroughQuickAdd}>
				<div
					class="modal-box modal-box--sm"
					role="dialog"
					aria-modal="true"
					tabindex="-1"
					onclick={(e) => e.stopPropagation()}
					onkeydown={(e) => {
						if (e.key === 'Escape') cancelMetThroughQuickAdd();
						e.stopPropagation();
					}}
				>
					<div style="font-size:var(--text-md);font-weight:600;margin-bottom:var(--space-1)">
						Add new person
					</div>
					<div style="font-size:var(--text-sm-md);color:var(--tx2);margin-bottom:var(--space-3)">
						A new person will be created with only their name filled in. You can complete their
						profile later.
					</div>
					<label class="field" style="margin-bottom:var(--space-4)">
						<span>Name</span>
						<input
							type="text"
							class="inp"
							bind:value={metThroughQuickAddName}
							placeholder="e.g. a friend's name"
							use:focusOnMount
							onkeydown={(e) => {
								if (e.key === 'Enter') {
									e.preventDefault();
									confirmMetThroughQuickAdd();
								}
							}}
						/>
					</label>
					<div
						style="display:flex;gap:var(--space-3);justify-content:flex-end;margin-top:var(--space-2)"
					>
						<button type="button" class="btns" onclick={cancelMetThroughQuickAdd}>Cancel</button>
						<button
							type="button"
							class="btnp"
							onclick={confirmMetThroughQuickAdd}
							disabled={!metThroughQuickAddName.trim()}>Create person</button
						>
					</div>
				</div>
			</div>
		{/if}

		{#if viewingPersonId}
			{@const vp = people.find((p) => p.id === viewingPersonId)}
			{#if vp}
				{@const vpStats = deriveInteractionStats(vp.id)}
				{@const vpColor = relColor(vp.relCat)}
				{@const vpTags = personTagsArray(vp)}
				{@const vpGoals = personConnectedGoals(vp.id)}
				{@const vpLetters = personLetters(vp)}
				{@const vpHistory = chronologicalInteractions
					.filter((r) => r.entry.personId === vp.id)
					.slice(0, 12)}
				{@const vpGlance = personInsightAtAGlance(vp)}
				{@const vpAboutRows = buildPersonAboutRows(vp)}
				{@const vpInsights = buildPersonPersonalityInsights(vp)}
				<div class="person-detail">
					<span
						role="button"
						tabindex="0"
						class="person-detail-back"
						onclick={closePersonDetail}
						onkeydown={(e) => {
							if (e.key === 'Enter' || e.key === ' ') {
								e.preventDefault();
								closePersonDetail();
							}
						}}><span class="person-detail-back-arrow" aria-hidden="true">←</span> Back to roster</span
					>

					<section class="person-detail-hero card">
						<div class="person-detail-hero-top">
							<Avatar name={vp.name} color={vpColor} size={96} />
							<div class="person-detail-hero-main">
								<div class="person-detail-hero-titleline">
									<h2 class="person-detail-name">{vp.name}</h2>
									{#if vp.relCat}
										<span
											class="person-detail-relcat"
											style="background:{vpColor}22;color:{vpColor}">{vp.relCat}</span
										>
									{/if}
									{#if vp.mbti}
										<span
											class="person-card-mbti-badge person-card-mbti-badge--{mbtiGroupClass(vp.mbti)}"
											>{vp.mbti}</span
										>
									{/if}
								</div>
								{#if vp.relation?.trim()}
									<div class="person-detail-relation">{vp.relation}</div>
								{/if}
								{#if vpTags.length}
									<div class="person-detail-tags">
										{#each vpTags as tag}
											<span class="person-detail-tag">{tag}</span>
										{/each}
									</div>
								{/if}
							</div>
							<div class="person-detail-hero-actions">
								<span
									role="button"
									tabindex="0"
									class="person-detail-btn person-detail-btn--edit"
									onclick={() => openEditPerson(vp)}
									onkeydown={(e) => {
										if (e.key === 'Enter' || e.key === ' ') {
											e.preventDefault();
											openEditPerson(vp);
										}
									}}>Edit</span
								>
								<span
									role="button"
									tabindex="0"
									class="person-detail-btn person-detail-btn--secondary"
									onclick={() => logMeetupFromDetail(vp.id)}
									onkeydown={(e) => {
										if (e.key === 'Enter' || e.key === ' ') {
											e.preventDefault();
											logMeetupFromDetail(vp.id);
										}
									}}>Log meet-up</span
								>
								<span
									role="button"
									tabindex="0"
									class="person-detail-delete"
									onclick={() => deletePerson(vp.id)}
									onkeydown={(e) => {
										if (e.key === 'Enter' || e.key === ' ') {
											e.preventDefault();
											deletePerson(vp.id);
										}
									}}
									aria-label="Remove {vp.name}"
									><svg
										class="person-detail-delete-icon"
										width="16"
										height="16"
										viewBox="0 0 16 16"
										fill="none"
										xmlns="http://www.w3.org/2000/svg"
										aria-hidden="true"
										><path
											d="M2.5 4.5h11M6 4.5V3.25A.75.75 0 0 1 6.75 2.5h2.5a.75.75 0 0 1 .75.75V4.5m1.75 0v8.25a.75.75 0 0 1-.75.75H5.5a.75.75 0 0 1-.75-.75V4.5h7.5Z"
											stroke="currentColor"
											stroke-width="1.25"
											stroke-linecap="round"
											stroke-linejoin="round"
										/></svg
									></span
								>
							</div>
						</div>
						<div class="person-detail-stat-strip">
							<div class="person-detail-stat">
								<span class="person-detail-stat-label">Last interaction</span>
								<span class="person-detail-stat-value"
									>{formatPersonLastInteraction(vpStats)}</span
								>
							</div>
							<div class="person-detail-stat">
								<span class="person-detail-stat-label">Next follow-up</span>
								<span class="person-detail-stat-value"
									>{personNextFollowUpLabel(vp, vpStats)}</span
								>
							</div>
							<div class="person-detail-stat">
								<span class="person-detail-stat-label">Contact cadence</span>
								<span class="person-detail-stat-value"
									>{formatPersonCadence(vp.contactGoal || '')}</span
								>
							</div>
							<div class="person-detail-stat">
								<span class="person-detail-stat-label">See cadence</span>
								<span class="person-detail-stat-value">{formatPersonCadence(vp.seeGoal || '')}</span>
							</div>
						</div>
					</section>

					<div class="subtabs person-detail-tabs">
						<button
							type="button"
							class="stab"
							class:on={personDetailTab === 'profile'}
							onclick={() => (personDetailTab = 'profile')}>Profile</button
						>
						<button
							type="button"
							class="stab"
							class:on={personDetailTab === 'insights'}
							onclick={() => {
								personDetailTab = 'insights';
								if (vpInsights.length && !personDetailActiveChip) {
									personDetailActiveChip = vpInsights[0]?.label ?? null;
								}
							}}>Insights</button
						>
					</div>

					{#if personDetailTab === 'profile'}
						<div class="person-detail-grid">
							<div class="person-detail-main">
								<section class="person-detail-card card">
									<h3 class="person-detail-card-title">Basics</h3>
									<dl class="person-detail-dl">
										{#if vp.email?.trim()}<div>
												<dt>Email</dt>
												<dd>{vp.email}</dd>
											</div>{/if}
										{#if (vp as any).occupation?.trim()}<div>
												<dt>Occupation</dt>
												<dd>{(vp as any).occupation}</dd>
											</div>{/if}
										{#if (vp as any).company?.trim()}<div>
												<dt>Company</dt>
												<dd>{(vp as any).company}</dd>
											</div>{/if}
										{#if (vp as any).college?.trim()}<div>
												<dt>College</dt>
												<dd>{(vp as any).college}</dd>
											</div>{/if}
										{#if (vp as any).hometown?.trim()}<div>
												<dt>Hometown</dt>
												<dd>{(vp as any).hometown}</dd>
											</div>{/if}
										{#if (vp as any).city?.trim()}<div>
												<dt>City</dt>
												<dd>{(vp as any).city}</dd>
											</div>{/if}
										{#if vp.metThrough}
											{@const intro = people.find(
												(x) =>
													x.id === vp.metThrough || x.id === normalizeMetThrough(vp.metThrough)
											)}
											<div>
												<dt>Met through</dt>
												<dd>{intro?.name || vp.metThrough}</dd>
											</div>
										{/if}
									</dl>
									{#if !vp.email?.trim() && !(vp as any).occupation?.trim() && !(vp as any).company?.trim() && !(vp as any).college?.trim() && !(vp as any).hometown?.trim() && !(vp as any).city?.trim() && !vp.metThrough}
										<p class="person-detail-empty">No basics saved yet.</p>
									{/if}
								</section>

								<section class="person-detail-card card">
									<h3 class="person-detail-card-title">Dates</h3>
									<dl class="person-detail-dl">
										{#if vp.birthday?.trim()}<div>
												<dt>Birthday</dt>
												<dd>{formatBirthday(vp.birthday)}</dd>
											</div>{/if}
										{#if vp.anniversary?.trim()}<div>
												<dt>Anniversary</dt>
												<dd>{formatBirthday(vp.anniversary)}</dd>
											</div>{/if}
										{#if vp.firstMet?.trim()}<div>
												<dt>First met</dt>
												<dd>{formatLongDate(vp.firstMet)}</dd>
											</div>{/if}
										{#if vp.lastSeen?.trim()}<div>
												<dt>Last seen</dt>
												<dd>{formatLongDate(vp.lastSeen)}</dd>
											</div>{/if}
										{#if vp.lastContacted?.trim()}<div>
												<dt>Last contacted</dt>
												<dd>{formatLongDate(vp.lastContacted)}</dd>
											</div>{/if}
									</dl>
									{#if !vp.birthday?.trim() && !vp.anniversary?.trim() && !vp.firstMet?.trim() && !vp.lastSeen?.trim() && !vp.lastContacted?.trim()}
										<p class="person-detail-empty">No dates saved yet.</p>
									{/if}
								</section>

								<section class="person-detail-card card">
									<h3 class="person-detail-card-title">Preferences</h3>
									<div class="person-detail-pref-rows">
										<div class="person-detail-pref-row">
											<span class="person-detail-pref-label">Likes</span>
											<span class="person-detail-pref-value"
												>{vp.likes?.trim() || 'Not set'}</span
											>
										</div>
										<div class="person-detail-pref-row">
											<span class="person-detail-pref-label">Activities / Does</span>
											<span class="person-detail-pref-value"
												>{vp.activities?.trim() || 'Not set'}</span
											>
										</div>
										<div class="person-detail-pref-row">
											<span class="person-detail-pref-label">Dislikes</span>
											<span class="person-detail-pref-value"
												>{vp.dislikes?.trim() || 'Not set'}</span
											>
										</div>
										<div class="person-detail-pref-row">
											<span class="person-detail-pref-label">Vibe</span>
											<span class="person-detail-pref-value"
												>{(vp as any).vibe
													? vibeChipLabel((vp as any).vibe)
													: 'Not set'}</span
											>
										</div>
									</div>
								</section>
							</div>

							<aside class="person-detail-side">
								<section class="person-detail-card card person-detail-card--connected-goals">
									<div class="person-detail-card-head person-detail-card-head--light">
										<h3 class="person-detail-card-title person-detail-card-title--inline">
											Connected goals
										</h3>
										<a
											class="person-detail-card-action person-detail-card-action--goal"
											href={`/goals/new?person=${vp.id}`}
											onclick={(e) => {
												e.preventDefault();
												void goto(`/goals/new?person=${vp.id}`);
											}}>+ Goal</a
										>
									</div>
									{#if vpGoals.length}
										<ul class="person-detail-side-list person-detail-side-list--goals">
											{#each vpGoals as goal (goal.id)}
												{@const goalChip = personGoalStatusChip(goal)}
												<li>
													<a
														class="person-detail-side-row person-detail-side-row--goal"
														href={`/goals?highlight=${goal.id}`}
														onclick={(e) => {
															e.preventDefault();
															void goto(`/goals?highlight=${goal.id}`);
														}}
													>
														<span class="person-detail-side-row-title"
															>{goal.name || goal.title || 'Goal'}</span
														>
														{#if goalChip}
															<span
																class="person-detail-side-chip"
																class:person-detail-side-chip--muted={goalChip.tone ===
																	'muted'}>{goalChip.label}</span
															>
														{/if}
													</a>
												</li>
											{/each}
										</ul>
									{:else}
										<p class="person-detail-empty">No goals linked to this person yet.</p>
									{/if}
								</section>

								<section class="person-detail-card card person-detail-card--letters">
									<h3 class="person-detail-card-title person-detail-card-title--section">Letters</h3>
									{#if vpLetters.length}
										<ul class="person-detail-side-list person-detail-side-list--letters">
											{#each vpLetters
												.slice()
												.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
												.slice(0, 5) as letter (letter.id)}
												<li>
													<a
														class="person-detail-side-row person-detail-side-row--letter"
														href={`/journal?subtab=letters&person=${vp.id}&letter=${letter.id}`}
														onclick={(e) => {
															e.preventDefault();
															void goto(
																`/journal?subtab=letters&person=${vp.id}&letter=${letter.id}`
															);
														}}
													>
														<span class="person-detail-side-row-title"
															>{letter.occasion?.trim() || 'Letter'}</span
														>
														<span class="person-detail-side-row-meta">
															<span class="person-detail-side-date"
																>{letter.date || 'Undated'}</span
															>
															{#if letter.type}
																<span
																	class="person-detail-side-chip person-detail-side-chip--type"
																	>{letterTypeLabel(letter.type)}</span
																>
															{/if}
														</span>
													</a>
												</li>
											{/each}
										</ul>
										<a
											class="person-detail-card-action person-detail-card-action--more"
											href={`/journal?subtab=letters&person=${vp.id}`}
											onclick={(e) => {
												e.preventDefault();
												void goto(`/journal?subtab=letters&person=${vp.id}`);
											}}>View all letters</a
										>
									{:else}
										<p class="person-detail-empty">No saved letters yet.</p>
									{/if}
								</section>

								<section class="person-detail-card card">
									<h3 class="person-detail-card-title">Interaction history</h3>
									{#if vpHistory.length}
										<div class="person-insights-recent person-detail-history">
											{#each vpHistory as row (`${row.date}:${row.index}`)}
												<div class="person-insights-recent-row">
													<span class="person-insights-recent-icon"
														>{interactionTypeLabel(row.entry.type)}</span
													>
													<span class="person-insights-recent-date"
														>{new Date(`${row.date}T12:00:00`).toLocaleDateString('en-US', {
															month: 'short',
															day: 'numeric'
														})}</span
													>
													{#if row.entry.rating > 0}<span
															class="person-insights-recent-rating"
															>{row.entry.rating}/5</span
														>{/if}
													{#if (row.entry.note || '').trim()}<span
															class="person-insights-recent-note">{row.entry.note}</span
														>{/if}
												</div>
											{/each}
										</div>
									{:else}
										<p class="person-detail-empty">No interactions logged yet.</p>
									{/if}
								</section>
							</aside>
						</div>
					{:else}
						{@const insightRows = chronologicalInteractions
							.filter((r) => r.entry.personId === vp.id)
							.slice(0, 20)}
						{@const sawCount = insightRows.filter((r) => r.entry.type === 'saw').length}
						{@const calledCount = insightRows.filter((r) => r.entry.type === 'called').length}
						{@const textedCount = insightRows.filter((r) => r.entry.type === 'texted').length}
						{@const ratedRows = insightRows.filter((r) => r.entry.rating > 0)}
						{@const avgRating = ratedRows.length
							? (ratedRows.reduce((s, r) => s + r.entry.rating, 0) / ratedRows.length).toFixed(1)
							: null}
						<div class="person-detail-grid person-detail-grid--insights">
							<div class="person-detail-main">
								<div class="person-insights person-detail-insights">
									{#if vpGlance.zodiac || vpGlance.mbtiInfo || vpGlance.age || vpGlance.chineseZodiac || vpGlance.generation || vpGlance.vibe || vpGlance.enneagram}
										<div class="person-insights-trait-row">
											<span class="person-detail-glance-label">At a glance</span>
											{#if vpGlance.mbtiInfo}
												<span
													class="person-insights-trait-chip person-insights-trait-chip--mbti person-insights-trait-chip--{mbtiGroupClass(
														vpGlance.mbti
													)}">{vpGlance.mbti}</span
												>
											{/if}
											{#if vpGlance.zodiac}
												<span class="person-insights-trait-chip"
													>{vpGlance.zodiac.emoji} {vpGlance.zodiac.sign}</span
												>
											{/if}
											{#if vpGlance.chineseZodiac}
												<span class="person-insights-trait-chip"
													>{vpGlance.chineseZodiac.emoji}
													{vpGlance.chineseZodiac.animal}</span
												>
											{/if}
											{#if vpGlance.generation}
												<span class="person-insights-trait-chip"
													>{vpGlance.generation.name}</span
												>
											{/if}
											{#if vpGlance.age}
												<span class="person-insights-trait-chip">{vpGlance.age} yrs old</span>
											{/if}
											{#if vpGlance.vibe}
												<span class="person-insights-trait-chip"
													>{vibeChipLabel(vpGlance.vibe)}</span
												>
											{/if}
											{#if vpGlance.enneagram}
												<span class="person-insights-trait-chip"
													>Enneagram {vpGlance.enneagram}</span
												>
											{/if}
										</div>
									{/if}

									{#if vpAboutRows.length}
										<details
											class="person-detail-card card person-detail-insight-card person-detail-disclosure"
											bind:open={personDetailBlurbOpen}
										>
											<summary class="person-insights-disclosure">
												<span class="person-insights-disclosure-label">About</span>
											</summary>
											<div class="person-insights-blurb">
												{#each vpAboutRows as row (row.label)}
													<div class="person-insights-about-item person-detail-about-row">
														<span class="person-detail-about-label">{row.label}</span>
														<span class="person-insights-about-text">{row.value}</span>
													</div>
												{/each}
											</div>
										</details>
									{/if}

									{#if vpInsights.length > 0}
										<details
											class="person-detail-card card person-detail-insight-card person-detail-disclosure"
											bind:open={personDetailNarrativeOpen}
											ontoggle={(e) => {
												const el = e.currentTarget as HTMLDetailsElement;
												if (!el.open) {
													personDetailActiveChip = null;
												} else if (!personDetailActiveChip) {
													personDetailActiveChip = vpInsights[0]?.label ?? null;
												}
											}}
										>
											<summary class="person-insights-disclosure">
												<span class="person-insights-disclosure-label">Personality</span>
											</summary>
											<div class="person-insights-narrative">
												<div class="personality-chip-row">
													{#each vpInsights as item, idx}
														{@const prevGroup =
															idx > 0 ? vpInsights[idx - 1].group : item.group}
														{#if idx > 0 && item.group !== prevGroup}
															<span class="personality-chip-divider" aria-hidden="true"
																>·</span
															>
														{/if}
														<span
															role="button"
															tabindex="0"
															class="personality-chip"
															class:personality-chip--synthesis={item.group === 'synthesis'}
															class:personality-chip--active={personDetailActiveChip ===
																item.label}
															title={item.label}
															onclick={() =>
																(personDetailActiveChip =
																	personDetailActiveChip === item.label
																		? null
																		: item.label)}
															onkeydown={(e) => {
																if (e.key === 'Enter' || e.key === ' ') {
																	e.preventDefault();
																	personDetailActiveChip =
																		personDetailActiveChip === item.label
																			? null
																			: item.label;
																}
															}}
														>
															{#if item.icon}<span>{item.icon}</span>{/if}
															<span>{item.label}</span>
														</span>
													{/each}
												</div>
												{#if personDetailActiveChip}
													{@const activeItem = vpInsights.find(
														(i) => i.label === personDetailActiveChip
													)}
													{#if activeItem}
														<div class="personality-chip-detail">
															{#if activeItem.rows && activeItem.rows.length > 0}
																{#each activeItem.rows as row}
																	<div class="personality-chip-detail-row">
																		<div class="personality-chip-detail-head">
																			{#if row.icon}<span>{row.icon}</span>{/if}
																			<strong>{row.label}</strong>
																		</div>
																		<p class="personality-chip-detail-text">{row.text}</p>
																	</div>
																{/each}
															{:else}
																<div class="personality-chip-detail-head">
																	{#if activeItem.icon}<span>{activeItem.icon}</span>{/if}
																	<strong>{activeItem.label}</strong>
																</div>
																<p class="personality-chip-detail-text">{activeItem.text}</p>
															{/if}
														</div>
													{/if}
												{/if}
											</div>
										</details>
									{/if}
								</div>
							</div>

							<aside class="person-detail-side">
								{#if vpStats.totalInteractions > 0}
									<section class="person-detail-card card">
										<h3 class="person-detail-card-title">Interaction stats</h3>
										<div class="person-insights-stats-row">
											<div class="person-insights-stat">
												<span class="person-insights-stat-val">{vpStats.totalInteractions}</span>
												<span class="person-insights-stat-lbl">Total</span>
											</div>
											{#if sawCount}<div class="person-insights-stat">
													<span class="person-insights-stat-val">{sawCount}</span>
													<span class="person-insights-stat-lbl">In person</span>
												</div>{/if}
											{#if calledCount}<div class="person-insights-stat">
													<span class="person-insights-stat-val">{calledCount}</span>
													<span class="person-insights-stat-lbl">Calls</span>
												</div>{/if}
											{#if textedCount}<div class="person-insights-stat">
													<span class="person-insights-stat-val">{textedCount}</span>
													<span class="person-insights-stat-lbl">Texts</span>
												</div>{/if}
											{#if avgRating}<div class="person-insights-stat">
													<span class="person-insights-stat-val">{avgRating}</span>
													<span class="person-insights-stat-lbl">Avg rating</span>
												</div>{/if}
										</div>
									</section>
								{/if}

								{#if insightRows.length}
									<section class="person-detail-card card">
										<h3 class="person-detail-card-title">Recent interactions</h3>
										<div class="person-insights-recent person-detail-history">
											{#each insightRows.slice(0, 8) as row (`${row.date}:${row.entry.personId}:${row.index}`)}
												<div class="person-insights-recent-row">
													<span class="person-insights-recent-icon"
														>{interactionTypeLabel(row.entry.type)}</span
													>
													<span class="person-insights-recent-date"
														>{new Date(`${row.date}T12:00:00`).toLocaleDateString('en-US', {
															month: 'short',
															day: 'numeric'
														})}</span
													>
													{#if row.entry.rating > 0}<span
															class="person-insights-recent-rating"
															>{row.entry.rating}/5</span
														>{/if}
													{#if (row.entry.note || '').trim()}<span
															class="person-insights-recent-note">{row.entry.note}</span
														>{/if}
												</div>
											{/each}
										</div>
									</section>
								{/if}
							</aside>
						</div>
					{/if}
				</div>
			{:else}
				<span
					role="button"
					tabindex="0"
					class="person-detail-back"
					onclick={closePersonDetail}
					onkeydown={(e) => {
						if (e.key === 'Enter' || e.key === ' ') {
							e.preventDefault();
							closePersonDetail();
						}
					}}><span class="person-detail-back-arrow" aria-hidden="true">←</span> Back to roster</span
				>
			{/if}
		{:else}
		<div class="people-list-panel">
			<!-- All people secondary view filters -->
			<div class="people-view-filters">
				<button
					type="button"
					class="people-view-filter-btn{peopleViewMode === 'list'
						? ' people-view-filter-btn--on'
						: ''}"
					onclick={() => (peopleViewMode = 'list')}>All people</button
				>
				<button
					type="button"
					class="people-view-filter-btn{peopleViewMode === 'met-history'
						? ' people-view-filter-btn--on'
						: ''}"
					onclick={() => (peopleViewMode = 'met-history')}>Met history</button
				>
				<button
					type="button"
					class="people-view-filter-btn{peopleViewMode === 'met-network'
						? ' people-view-filter-btn--on'
						: ''}"
					onclick={() => (peopleViewMode = 'met-network')}>Met network</button
				>
				<button
					type="button"
					class="people-view-filter-btn{peopleViewMode === 'letters'
						? ' people-view-filter-btn--on'
						: ''}"
					onclick={() => goto('/journal?subtab=letters')}>Letter archive</button
				>
			</div>

			<!-- Search bar -->
			<div class="social-log-people-search-wrap">
				<span class="social-log-people-search-icon" aria-hidden="true">
					<svg width="14" height="14" viewBox="0 0 16 16" fill="none">
						<circle cx="7" cy="7" r="5" stroke="currentColor" stroke-width="1.5" />
						<line
							x1="11"
							y1="11"
							x2="14.5"
							y2="14.5"
							stroke="currentColor"
							stroke-width="1.5"
							stroke-linecap="round"
						/>
					</svg>
				</span>
				<div class="field">
					{#if peopleViewMode === 'letters'}
						<input
							type="text"
							bind:value={socialLettersQuery}
							placeholder="Search letters by person, occasion, or text..."
							class="social-log-people-search-input"
						/>
					{:else}
						<input
							type="text"
							bind:value={allPeopleSearch}
							placeholder="Search by name, role, tags, or category…"
							class="social-log-people-search-input"
						/>
					{/if}
				</div>
				{#if peopleViewMode === 'letters' ? socialLettersQuery : allPeopleSearch}
					<button
						type="button"
						class="social-log-people-search-clear"
						onclick={() => {
							if (peopleViewMode === 'letters') socialLettersQuery = '';
							else allPeopleSearch = '';
						}}
						aria-label="Clear search">✕</button
					>
				{/if}
			</div>

			<!-- Person cards will go here -->

			<!-- Overdue section -->
			{#if getOverduePeople().length > 0}
				{@const overdueAll = getOverduePeople()}
				{#if overduePeople.length === 0 && searchQuery}
					<div class="sec-label social-log-sec-mt">Overdue</div>
					<div class="social-log-overdue-empty">No overdue people match your search.</div>
				{:else if overduePeople.length > 0}
					<button
						type="button"
						class="people-cat-head people-overdue-head people-overdue-head--mt"
						onclick={toggleOverdueSection}
						aria-expanded={overdueOpen}
					>
						<span class="people-cat-chev" aria-hidden="true">{overdueOpen ? '▼' : '▶'}</span>
						<span>Overdue</span>
						<span class="people-cat-n">({overduePeople.length})</span>
					</button>
					{#if overdueOpen}
						<div class="people-overdue-list people-overdue-list--flush pe-grid-overdue">
							{#each overduePeople as person (person.id)}
								{@const stats = deriveInteractionStats(person.id)}
								{@const contactOD = isGoalOverdue(person.contactGoal, stats.lastCalledTextedDays)}
								{@const seeOD = isGoalOverdue(person.seeGoal, stats.lastSeenDays)}
								{@const col = relColor(person.relCat)}
								<div class="people-overdue-row">
									<button
										type="button"
										class="person-card-edit-hit people-overdue-edit-hit"
										onclick={() => openPersonDetail(person)}
										aria-label="View {person.name}"
									>
										<div class="people-overdue-av" style="background:{col}">
											{initials(person.name)}
										</div>
										<div class="people-overdue-main">
											<span class="people-overdue-name">{person.name}</span>
											{#if person.relCat}<span
													class="people-overdue-relcat"
													style="background:{col}22;color:{col}">{person.relCat}</span
												>{/if}
											<span class="people-overdue-meta">
												{#if seeOD}
													<span class="people-overdue-flag">See</span>
													{#if goalStatusInfo(person.seeGoal || '', stats.lastSeenDays)}
														<span>
															{goalStatusInfo(person.seeGoal || '', stats.lastSeenDays)
																?.label}</span
														>
													{/if}
												{/if}
												{#if seeOD && contactOD}
													·
												{/if}
												{#if contactOD}
													<span class="people-overdue-flag">Contact</span>
													{#if goalStatusInfo(person.contactGoal || '', stats.lastCalledTextedDays)}
														<span>
															{goalStatusInfo(person.contactGoal || '', stats.lastCalledTextedDays)
																?.label}</span
														>
													{/if}
												{/if}
											</span>
										</div>
									</button>
									<div class="people-card-actions people-overdue-row-actions">
										<button
											type="button"
											class="btnp btns-compact people-card-log-btn"
											onclick={() => quickLogOverduePerson(person.id)}>Log</button
										>
										<button
											type="button"
											class="ibtn"
											onclick={() => deletePerson(person.id)}
											aria-label="Remove person">✕</button
										>
									</div>
								</div>
							{/each}
						</div>
					{:else}
						<div class="social-log-spacer-mb10"></div>
					{/if}
				{/if}
			{:else}
				<div class="sec-label social-log-sec-mt">Overdue</div>
				<div class="social-log-overdue-empty">No one is overdue on see or contact goals.</div>
			{/if}

			{#if peopleViewMode === 'list'}
				<!-- All people header with bulk actions -->
				<div class="sec-label social-log-sec-mt">All people</div>
				<div class="people-cat-bulk">
					<button type="button" class="btns people-my-profile-btn" onclick={openMyProfile}
						>👤&ensp;My Profile</button
					>
					<button type="button" class="btnp people-cat-bulk-primary" onclick={expandAllCategories}
						>Expand all</button
					>
					<button type="button" class="people-cat-bulk-secondary" onclick={collapseAllCategories}
						>Collapse all</button
					>
					<button
						type="button"
						class="btns bulk-select-toggle"
						onclick={() => {
							bulkSelectMode = !bulkSelectMode;
							if (!bulkSelectMode) {
								bulkSelected = new Set();
								bulkEditField = '';
								bulkEditValue = '';
							}
						}}>{bulkSelectMode ? 'Cancel select' : 'Select'}</button
					>
					<button
						type="button"
						class="btns btns--danger-outline people-cat-bulk-clear"
						onclick={clearAllPeople}>Clear all people</button
					>
				</div>
				{#if bulkSelectMode && bulkSelected.size > 0}
					<div class="bulk-edit-bar bulk-edit-bar--below">
						<span class="bulk-edit-count">{bulkSelected.size} selected</span>
						{#if bulkEdits.length > 0}
							<div class="bulk-edit-queued">
								{#each bulkEdits as e, i (e.field)}
									<span class="bulk-edit-queued-tag"
										>{e.field}: {e.value}<button
											type="button"
											class="bulk-edit-queued-rm"
											onclick={() => (bulkEdits = bulkEdits.filter((_, j) => j !== i))}>×</button
										></span
									>
								{/each}
							</div>
						{/if}
						<select class="inp bulk-edit-field" bind:value={bulkEditField}>
							<option value="">+ Add field…</option>
							<option value="relCat">Relationship category</option>
							<option value="hometown">Hometown</option>
							<option value="city">Current city</option>
							<option value="college">College</option>
							<option value="company">Company</option>
							<option value="occupation">Occupation</option>
							<option value="tags">Tags</option>
						</select>
						{#if bulkEditField}
							{#if bulkEditField === 'relCat'}
								<select class="inp bulk-edit-input" bind:value={bulkEditValue}>
									<option value="">Choose category…</option>
									{#each RELATIONSHIP_OPTIONS as opt (opt)}<option value={opt}>{opt}</option>{/each}
								</select>
							{:else}
								<input
									class="inp bulk-edit-input"
									bind:value={bulkEditValue}
									placeholder="Value…"
								/>
							{/if}
							<button
								type="button"
								class="btns"
								onclick={addBulkEditField}
								disabled={!bulkEditValue.trim()}>+ Add</button
							>
						{/if}
						<button
							type="button"
							class="btnp"
							onclick={applyBulkEdit}
							disabled={bulkEdits.length === 0 && (!bulkEditField || !bulkEditValue.trim())}
							>Apply to {bulkSelected.size}</button
						>
					</div>
				{/if}

				<!-- Category sections -->
				{@const allCategories = [...REL_CAT_BUBBLE_ORDER]}
				{@const otherCount = (peopleByCategory['Other'] || []).length}
				{#each allCategories as category (category)}
					{@const peopleInCat = peopleByCategory[category] || []}
					{@const matchingPeople = peopleInCat.filter((p) => filterPeopleBySearch(p, searchQuery))}
					{#if searchQuery && matchingPeople.length === 0}
						<!-- Skip categories with no matches during search -->
					{:else if peopleInCat.length === 0}
						<!-- Skip empty categories -->
					{:else}
						{@const isOpen = searchQuery ? true : !!categoryOpen[category]}
						{@const countLabel = searchQuery
							? `${matchingPeople.length} match${matchingPeople.length !== 1 ? 'es' : ''}`
							: String(peopleInCat.length)}
						<div class="people-cat-head-row">
							{#if bulkSelectMode && matchingPeople.length > 0}
								<button
									type="button"
									class="people-cat-select-all-btn"
									onclick={(e) => {
										e.stopPropagation();
										selectAllInCategory(matchingPeople);
									}}
									title="Select all {category}">Select all</button
								>
							{/if}
							<button
								type="button"
								class="people-cat-head"
								onclick={() => toggleCategorySection(category)}
								aria-expanded={isOpen}
							>
								<span class="people-cat-chev" aria-hidden="true">{isOpen ? '▼' : '▶'}</span>
								<span
									class="people-cat-dot"
									style="background:{relColor(category)}"
									aria-hidden="true"
								></span>
								<span>{category}</span>
								<span class="people-cat-n">({countLabel})</span>
							</button>
						</div>

						{#if isOpen}
							<div class="pe-grid-ontrack">
							{#each matchingPeople as person (person.id)}
								{@const stats = deriveInteractionStats(person.id)}
								{@const extra = derivePersonExtraStats(person.id)}
								{@const avgRating = extra.rCount
									? Math.round((extra.rSum / extra.rCount) * 10) / 10
									: null}
								{@const moodN = moodTaggedCount(person.id)}
								{@const cardColor = relColor(person.relCat)}
								{@const seeOverdue = isGoalOverdue(person.seeGoal, stats.lastSeenDays)}
								{@const contactOverdue = isGoalOverdue(
									person.contactGoal,
									stats.lastCalledTextedDays
								)}
								{@const seeStatus = goalStatusInfo(person.seeGoal || '', stats.lastSeenDays)}
								{@const contactStatus = goalStatusInfo(
									person.contactGoal || '',
									stats.lastCalledTextedDays
								)}
								{@const sawStr =
									stats.lastSeenDays === null
										? ''
										: stats.lastSeenDays === 0
											? '👀 today'
											: stats.lastSeenDays === 1
												? '👀 yesterday'
												: `👀 ${stats.lastSeenDays}d`}
								{@const commStr = (() => {
									const c = stats.lastCalledDays;
									const t = stats.lastTextedDays;
									const cd =
										c !== null
											? c === 0
												? '📞 today'
												: c === 1
													? '📞 yesterday'
													: `📞 ${c}d`
											: null;
									const td =
										t !== null
											? t === 0
												? '💬 today'
												: t === 1
													? '💬 yesterday'
													: `💬 ${t}d`
											: null;
									return cd ?? td ?? '';
								})()}
								{@const noInteractions = !sawStr && !commStr}
								<article
									class="person-card"
									class:person-card--overdue={seeOverdue || contactOverdue}
									class:person-card--bulk={bulkSelectMode}
								>
									{#if bulkSelectMode}
										<label class="bulk-checkbox"
											><input
												type="checkbox"
												checked={bulkSelected.has(person.id)}
												onchange={() => toggleBulkSelect(person.id)}
											/></label
										>
									{/if}
									<div class="person-card-mainrow">
										<button
											type="button"
											class="person-card-edit-hit"
											onclick={() => openPersonDetail(person)}
											aria-label="View {person.name}"
										>
											<Avatar name={person.name} color={cardColor} size={48} />
											<div class="person-card-body">
												<div class="person-card-titleline">
													<span class="person-card-name">{person.name}</span>
													{#if person.relCat}
														<span
															class="person-card-relcat"
															style="background:{cardColor}22;color:{cardColor}"
															>{person.relCat}</span
														>
													{/if}
													{#if person.mbti}
														<span
															class="person-card-mbti-badge person-card-mbti-badge--{mbtiGroupClass(
																person.mbti
															)}">{person.mbti}</span
														>
													{/if}
												</div>
												{#if person.relation?.trim()}
													<div class="person-card-relation">{person.relation}</div>
												{/if}
												{#if noInteractions}
													<div class="person-card-touch person-card-touch--empty">
														No interactions logged
													</div>
												{:else}
													<div class="person-card-touch">
														{#if sawStr}<span
																>{sawStr}{#if seeOverdue}
																	<span class="people-touch-warning">⚠</span>{/if}</span
															>{/if}{#if commStr}<span
																>{commStr}{#if contactOverdue}
																	<span class="people-touch-warning">⚠</span>{/if}</span
															>{/if}
													</div>
												{/if}
												{#if avgRating !== null || extra.noteCount || extra.activeDays || moodN}
													<div class="person-card-extra">
														{[
															avgRating !== null ? `avg ${avgRating}/5` : '',
															extra.noteCount
																? `${extra.noteCount} note${extra.noteCount !== 1 ? 's' : ''}`
																: '',
															extra.activeDays
																? `${extra.activeDays} active day${extra.activeDays !== 1 ? 's' : ''}`
																: '',
															moodN ? `on mood log ${moodN}×` : ''
														]
															.filter(Boolean)
															.join(' · ')}
													</div>
												{/if}
												{#if person.likes?.trim() || person.activities?.trim()}
													<div class="person-card-signals">
														{#if person.likes?.trim()}
															<div class="person-card-signal">
																<span class="person-card-signal-label">Likes</span>{person.likes}
															</div>
														{/if}
														{#if person.activities?.trim()}
															<div class="person-card-signal">
																<span class="person-card-signal-label">Does</span
																>{person.activities}
															</div>
														{/if}
													</div>
												{/if}
												{#if person.giftIdeas?.trim()}
													<div class="person-card-gift">
														<span class="person-card-gift-icon">🎁</span>{person.giftIdeas}
													</div>
												{/if}
												{#if seeStatus || contactStatus}
													<div class="person-card-goal-chips">
														{#if seeStatus}
															<span class="people-goal-chip people-goal-chip--{seeStatus.kind}"
																>See: {seeStatus.label}</span
															>
														{/if}
														{#if contactStatus}
															<span class="people-goal-chip people-goal-chip--{contactStatus.kind}"
																>Contact: {contactStatus.label}</span
															>
														{/if}
													</div>
												{/if}
											</div>
										</button>
										<div class="people-card-actions">
											<button
												type="button"
												class="btnp btns-compact people-card-log-btn"
												onclick={() => goto(`/social?subtab=log`)}>Log</button
											>
											<button
												type="button"
												class="btns btns-compact people-card-letter-btn"
												onclick={() => goto(`/journal?subtab=letters&person=${person.id}`)}
												>Letters</button
											>
											<button
												type="button"
												onclick={() => requestDelete(person.id)}
												class="ibtn"
												aria-label="Remove person">✕</button
											>
										</div>
									</div>
								</article>
							{/each}
							</div>
						{/if}
					{/if}
				{/each}

				{#if otherCount > 0}
					{@const otherPeople = peopleByCategory['Other'] || []}
					{@const otherMatchingPeople = searchQuery
						? otherPeople.filter((p) => filterPeopleBySearch(p, searchQuery))
						: otherPeople}
					{#if !searchQuery || otherMatchingPeople.length > 0}
						{@const isOtherOpen = searchQuery ? true : !!categoryOpen['Other']}
						{@const otherCountLabel = searchQuery
							? `${otherMatchingPeople.length} match${otherMatchingPeople.length !== 1 ? 'es' : ''}`
							: String(otherCount)}
						<div class="people-cat-head-row">
							{#if bulkSelectMode && otherMatchingPeople.length > 0}
								<button
									type="button"
									class="people-cat-select-all-btn"
									onclick={(e) => {
										e.stopPropagation();
										selectAllInCategory(otherMatchingPeople);
									}}
									title="Select all Other">Select all</button
								>
							{/if}
							<button
								type="button"
								class="people-cat-head"
								onclick={() => toggleCategorySection('Other')}
								aria-expanded={isOtherOpen}
							>
								<span class="people-cat-chev" aria-hidden="true">{isOtherOpen ? '▼' : '▶'}</span>
								<span
									class="people-cat-dot"
									style="background:{relColor('Other')}"
									aria-hidden="true"
								></span>
								<span>Other</span>
								<span class="people-cat-n">({otherCountLabel})</span>
							</button>
						</div>

						{#if isOtherOpen}
							<div class="pe-grid-ontrack">
							{#each otherMatchingPeople as person (person.id)}
								{@const stats = deriveInteractionStats(person.id)}
								{@const extra = derivePersonExtraStats(person.id)}
								{@const avgRating = extra.rCount
									? Math.round((extra.rSum / extra.rCount) * 10) / 10
									: null}
								{@const moodN = moodTaggedCount(person.id)}
								{@const cardColor = relColor(person.relCat)}
								{@const seeOverdue = isGoalOverdue(person.seeGoal, stats.lastSeenDays)}
								{@const contactOverdue = isGoalOverdue(
									person.contactGoal,
									stats.lastCalledTextedDays
								)}
								{@const seeStatus = goalStatusInfo(person.seeGoal || '', stats.lastSeenDays)}
								{@const contactStatus = goalStatusInfo(
									person.contactGoal || '',
									stats.lastCalledTextedDays
								)}
								{@const sawStr =
									stats.lastSeenDays === null
										? ''
										: stats.lastSeenDays === 0
											? '👀 today'
											: stats.lastSeenDays === 1
												? '👀 yesterday'
												: `👀 ${stats.lastSeenDays}d`}
								{@const commStr = (() => {
									const c = stats.lastCalledDays;
									const t = stats.lastTextedDays;
									const cd =
										c !== null
											? c === 0
												? '📞 today'
												: c === 1
													? '📞 yesterday'
													: `📞 ${c}d`
											: null;
									const td =
										t !== null
											? t === 0
												? '💬 today'
												: t === 1
													? '💬 yesterday'
													: `💬 ${t}d`
											: null;
									return cd ?? td ?? '';
								})()}
								{@const noInteractions = !sawStr && !commStr}
								<article
									class="person-card"
									class:person-card--overdue={seeOverdue || contactOverdue}
									class:person-card--bulk={bulkSelectMode}
								>
									{#if bulkSelectMode}
										<label class="bulk-checkbox"
											><input
												type="checkbox"
												checked={bulkSelected.has(person.id)}
												onchange={() => toggleBulkSelect(person.id)}
											/></label
										>
									{/if}
									<div class="person-card-mainrow">
										<button
											type="button"
											class="person-card-edit-hit"
											onclick={() => openPersonDetail(person)}
											aria-label="View {person.name}"
										>
											<Avatar name={person.name} color={cardColor} size={48} />
											<div class="person-card-body">
												<div class="person-card-titleline">
													<span class="person-card-name">{person.name}</span>
													{#if person.relCat}
														<span
															class="person-card-relcat"
															style="background:{cardColor}22;color:{cardColor}"
															>{person.relCat}</span
														>
													{/if}
												</div>
												{#if person.relation?.trim()}
													<div class="person-card-relation">{person.relation}</div>
												{/if}
												{#if noInteractions}
													<div class="person-card-touch person-card-touch--empty">
														No interactions logged
													</div>
												{:else}
													<div class="person-card-touch">
														{#if sawStr}<span
																>{sawStr}{#if seeOverdue}
																	<span class="people-touch-warning">⚠</span>{/if}</span
															>{/if}{#if commStr}<span
																>{commStr}{#if contactOverdue}
																	<span class="people-touch-warning">⚠</span>{/if}</span
															>{/if}
													</div>
												{/if}
												{#if avgRating !== null || extra.noteCount || extra.activeDays || moodN}
													<div class="person-card-extra">
														{[
															avgRating !== null ? `avg ${avgRating}/5` : '',
															extra.noteCount
																? `${extra.noteCount} note${extra.noteCount !== 1 ? 's' : ''}`
																: '',
															extra.activeDays
																? `${extra.activeDays} active day${extra.activeDays !== 1 ? 's' : ''}`
																: '',
															moodN ? `on mood log ${moodN}×` : ''
														]
															.filter(Boolean)
															.join(' · ')}
													</div>
												{/if}
												{#if seeStatus || contactStatus}
													<div class="person-card-goal-chips">
														{#if seeStatus}<span
																class="people-goal-chip people-goal-chip--{seeStatus.kind}"
																>See: {seeStatus.label}</span
															>{/if}
														{#if contactStatus}<span
																class="people-goal-chip people-goal-chip--{contactStatus.kind}"
																>Contact: {contactStatus.label}</span
															>{/if}
													</div>
												{/if}
											</div>
										</button>
										<div class="people-card-actions">
											<button
												type="button"
												class="btnp btns-compact people-card-log-btn"
												onclick={() => goto(`/social?subtab=log`)}>Log</button
											>
											<button
												type="button"
												class="btns btns-compact people-card-letter-btn"
												onclick={() => goto(`/journal?subtab=letters&person=${person.id}`)}
												>Letters</button
											>
											<button
												type="button"
												onclick={() => requestDelete(person.id)}
												class="ibtn"
												aria-label="Remove person">✕</button
											>
										</div>
									</div>
								</article>
							{/each}
							</div>
						{/if}
					{/if}
				{/if}

				{#if searchQuery && [...allCategories, 'Other'].every((cat) => (peopleByCategory[cat] || []).filter( (p) => filterPeopleBySearch(p, searchQuery) ).length === 0)}
					<div class="social-log-no-match">No people match your search.</div>
				{/if}
			{:else if peopleViewMode === 'met-history'}
				<!-- Met history view (72zb: compact rows + filters like mood history) -->
				{@const metCats = [
					...new Set(people.filter((p) => p.firstMet && p.relCat).map((p) => p.relCat))
				].sort()}
				{@const filteredMetHistory = people
					.filter((p) => {
						if (!p.firstMet) return false;
						if (metHistoryCatFilter && p.relCat !== metHistoryCatFilter) return false;
						if (metHistorySearch.trim()) {
							const q = metHistorySearch.trim().toLowerCase();
							return (
								(p.name || '').toLowerCase().includes(q) ||
								(p.firstMet || '').includes(q) ||
								(p.relCat || '').toLowerCase().includes(q)
							);
						}
						return true;
					})
					.slice()
					.sort((a, b) => {
						const aDate = a.firstMet || '9999-12-31';
						const bDate = b.firstMet || '9999-12-31';
						const cmp =
							aDate < bDate ? -1 : aDate > bDate ? 1 : (a.name || '').localeCompare(b.name || '');
						return metHistorySort === 'oldest' ? cmp : -cmp;
					})}
				<div class="met-hist-filter-bar">
					<div class="met-hist-filter-group">
						<span class="met-hist-filter-label">Sort</span>
						<button
							type="button"
							class="met-hist-filter-btn{metHistorySort === 'oldest'
								? ' met-hist-filter-btn--on'
								: ''}"
							onclick={() => (metHistorySort = 'oldest')}>Oldest first</button
						>
						<button
							type="button"
							class="met-hist-filter-btn{metHistorySort === 'newest'
								? ' met-hist-filter-btn--on'
								: ''}"
							onclick={() => (metHistorySort = 'newest')}>Newest first</button
						>
					</div>
					{#if metCats.length > 0}
						<div class="met-hist-filter-group">
							<span class="met-hist-filter-label">Category</span>
							<button
								type="button"
								class="met-hist-filter-btn{metHistoryCatFilter === ''
									? ' met-hist-filter-btn--on'
									: ''}"
								onclick={() => (metHistoryCatFilter = '')}>All</button
							>
							{#each metCats as cat}
								<button
									type="button"
									class="met-hist-filter-btn{metHistoryCatFilter === cat
										? ' met-hist-filter-btn--on'
										: ''}"
									onclick={() => (metHistoryCatFilter = cat)}>{cat}</button
								>
							{/each}
						</div>
					{/if}
				</div>
				<div class="met-hist-search-row">
					<input
						type="search"
						class="met-hist-search"
						placeholder="Search by name, date, or category…"
						bind:value={metHistorySearch}
					/>
					{#if metHistorySearch}<button
							type="button"
							class="met-hist-search-clear"
							onclick={() => (metHistorySearch = '')}>✕</button
						>{/if}
				</div>
				<div class="met-hist-list-hint">
					{filteredMetHistory.length}
					{filteredMetHistory.length === 1 ? 'person' : 'people'} with a "first met" date.
				</div>
				{#if filteredMetHistory.length === 0}
					<div class="social-log-overdue-empty">
						{metHistorySearch.trim()
							? `No people match "${metHistorySearch}".`
							: 'No people with a first met date yet.'}
					</div>
				{:else}
					<div class="met-hist-list" role="list" aria-label="Met history log">
						{#each filteredMetHistory as p (p.id)}
							<button
								type="button"
								class="met-hist-row{filteredMetHistory.indexOf(p) < filteredMetHistory.length - 1
									? ' met-hist-row--bordered'
									: ''}"
								onclick={() => openPersonDetail(p)}
								aria-label="View {p.name || 'person'} profile"
							>
								<span class="met-hist-date">{p.firstMet}</span>
								<span class="pa-av pa-av--xs" style="--social-av-bg:{relColor(p.relCat)}"
									>{initials(p.name)}</span
								>
								<span class="met-hist-name">{p.name || 'Unnamed'}</span>
								{#if p.relCat}<span class="met-hist-cat">{p.relCat}</span>{/if}
								{#if p.metThrough}
									{@const intro = people.find(
										(x) => x.id === p.metThrough || x.id === normalizeMetThrough(p.metThrough)
									)}
									{#if intro}<span class="met-hist-via">via {firstName(intro.name)}</span>{/if}
								{/if}
							</button>
						{/each}
					</div>
				{/if}
			{:else if peopleViewMode === 'met-network'}
				<!-- Met network view -->
				<div class="sec-label social-log-sec-mt">How we are all connected</div>
				{@const metTree = buildMetTree()}
				{#if !metTree.children.length}
					<div class="social-log-overdue-empty">No connections to show yet.</div>
				{:else}
					<div class="met-tree-container" role="tree" aria-label="Met network tree">
						{@html renderMetTreeHtml(metTree)}
					</div>
				{/if}
			{:else if peopleViewMode === 'letters'}
				<div class="sec-label social-log-sec-mt">All saved letters</div>
				{#if !peopleLettersRows.length}
					<div class="social-log-overdue-empty">No saved letters yet.</div>
				{:else}
					<div class="people-letters-archive">
						{#each peopleLettersRows as row (`${row.person.id}:${row.letter.id}`)}
							<article class="people-letters-archive-item">
								<button
									type="button"
									class="people-letters-archive-person-bubble"
									onclick={() => openLettersForPerson(row.person.id)}
									aria-label="Open {row.person.name || 'Person'} letters"
								>
									{initials(row.person.name || 'Person')}
								</button>
								<button
									type="button"
									class="people-letters-archive-card"
									onclick={() =>
										goto(`/journal?subtab=letters&person=${row.person.id}&letter=${row.letter.id}`)}
									aria-label="Open full letter from {row.person.name || 'Person'}"
								>
									<div class="people-letters-archive-meta">
										<span class="people-letters-archive-person">{row.person.name || 'Unknown'}</span
										>
										{#if row.person.relCat}<span> · {row.person.relCat}</span>{/if}
										{#if row.letter.date}<span> · {row.letter.date}</span>{/if}
										{#if row.letter.occasion}<span> · {row.letter.occasion}</span>{/if}
									</div>
									<div class="people-letters-archive-preview">
										{letterPreviewText(row.letter.text || '')}
									</div>
								</button>
							</article>
						{/each}
					</div>
				{/if}
			{/if}
		</div>
		<!-- /.people-list-panel -->
		{/if}
	{/if}

	{#if editorOpen}
		<div class="modal-scrim" role="presentation">
			<section class="people-editor card">
				<div class="people-editor-header">
					{#if editingPersonId}
						{@const ep = people.find((p) => p.id === editingPersonId)}
						{#if ep}
							<Avatar name={ep.name} size={56} />
						{/if}
					{/if}
					<div>
						<h2 style:font-family="var(--sf)">{editingPersonId ? 'Edit person' : 'Add person'}</h2>
						<p>Capture the essentials now. Journal letters and social logs will reuse this roster.</p>
					</div>
				</div>

				<div class="person-form-editorial">
					<div class="people-editor-top-pills" role="tablist" aria-label="Person editor sections">
							<button
								type="button"
								class="people-editor-top-pill"
								class:people-editor-top-pill--on={personFormSections.basics}
								onclick={() => jumpToPersonFormSection('basics')}>Basics</button
							>
							<button
								type="button"
								class="people-editor-top-pill"
								class:people-editor-top-pill--on={personFormSections.dates}
								onclick={() => jumpToPersonFormSection('dates')}>Dates &amp; history</button
							>
							<button
								type="button"
								class="people-editor-top-pill"
								class:people-editor-top-pill--on={personFormSections.preferences}
								onclick={() => jumpToPersonFormSection('preferences')}
								>Personality &amp; preferences</button
							>
							<button
								type="button"
								class="people-editor-top-pill"
								class:people-editor-top-pill--on={personFormSections.letters}
								onclick={() => jumpToPersonFormSection('letters')}>Letter vault</button
							>
						</div>
					<section class="person-form-section" class:is-open={personFormSections.basics}>
							<button
								type="button"
								class="person-form-section-head"
								onclick={() => togglePersonFormSection('basics')}
								aria-expanded={personFormSections.basics}
							>
								<span class="person-form-section-title">Basics</span>
								<span class="person-form-section-meta"
									>Who they are and how you want to stay in touch</span
								>
								<span class="person-form-section-chev">{personFormSections.basics ? '−' : '+'}</span
								>
							</button>
							{#if personFormSections.basics}
								<div class="person-form-section-body">
									<label class="field"
										><span>Name</span><input
											bind:value={personForm.name}
											placeholder="a friend's name, Mom, a nickname..."
										/></label
									>
									<div class="field-grid-3">
										<label class="field"
											><span>Occupation</span><input
												bind:value={personForm.occupation}
												placeholder="e.g. Designer"
											/></label
										>
										<label class="field"
											><span>Company</span><input
												bind:value={personForm.company}
												placeholder="e.g. Google, NYU"
											/></label
										>
										<label class="field"
											><span>Email</span><input
												bind:value={personForm.email}
												type="email"
												placeholder="For calendar matching"
											/></label
										>
									</div>
									<div class="field-grid-3">
										<label class="field"
											><span>Hometown</span><input
												bind:value={personForm.hometown}
												placeholder="e.g. Seattle, WA"
											/></label
										>
										<label class="field"
											><span>Current city</span><input
												bind:value={personForm.city}
												placeholder="e.g. NYC"
											/></label
										>
										<label class="field"
											><span>College</span><input
												bind:value={personForm.college}
												placeholder="e.g. NYU, Stanford"
											/></label
										>
									</div>
									<label class="field"
										><span>Relationship category</span>
										<div class="inline-pill-row person-editor-relcat-row">
											{#each RELATIONSHIP_OPTIONS as cat (cat)}<button
													type="button"
													class="relcat-btn"
													class:on={personForm.relCat === cat}
													onclick={() => {
														personForm.relCat = cat;
														// qpww: do not force a default relationship-status value.
													}}>{cat}</button
												>{/each}
										</div></label
									>
									<div class="field-grid-2">
										<label class="field"
											><span
												>Contact goal{#if goalSuggestion && !personForm.contactGoal}
													<span class="goal-suggestion"
														><i
															>{GOAL_LABELS[goalSuggestion.contactGoal] ??
																goalSuggestion.contactGoal}</i
														></span
													>
													<button
														type="button"
														class="btns ui-btn-compact"
														onclick={() => {
															personForm.contactGoal = goalSuggestion?.contactGoal ?? '';
														}}>+</button
													>{/if}</span
											><select bind:value={personForm.contactGoal}
												><option value="">Not set</option><option value="weekly">Weekly</option
												><option value="biweekly">Every 2 weeks</option><option value="monthly"
													>Monthly</option
												><option value="quarterly">Quarterly</option><option value="space_1m"
													>Give space (1 month+)</option
												></select
											></label
										>
										<label class="field"
											><span
												>See them goal{#if goalSuggestion && !personForm.seeGoal}
													<span class="goal-suggestion"
														><i>{GOAL_LABELS[goalSuggestion.seeGoal] ?? goalSuggestion.seeGoal}</i
														></span
													>
													<button
														type="button"
														class="btns ui-btn-compact"
														onclick={() => {
															personForm.seeGoal = goalSuggestion?.seeGoal ?? '';
														}}>+</button
													>{/if}</span
											><select bind:value={personForm.seeGoal}
												><option value="">Not set</option><option value="weekly">Weekly</option
												><option value="biweekly">Every 2 weeks</option><option value="monthly"
													>Monthly</option
												><option value="quarterly">Quarterly</option><option value="space_1m"
													>Give space (1 month+)</option
												></select
											></label
										>
									</div>
									<div class="field-grid-2">
										<label class="field"
											><span>Tags</span><input
												bind:value={personForm.tags}
												placeholder="e.g. Gym crew, Tokyo, college friend"
											/></label
										>
										<label class="field"
											><span>Notes</span><input
												bind:value={personForm.relation}
												placeholder="Short context: best friend, former manager..."
											/></label
										>
									</div>
								</div>
							{/if}
						</section>
						<section class="person-form-section" class:is-open={personFormSections.dates}>
							<button
								type="button"
								class="person-form-section-head"
								onclick={() => togglePersonFormSection('dates')}
								aria-expanded={personFormSections.dates}
							>
								<span class="person-form-section-title">Dates & history</span>
								<span class="person-form-section-meta">Memory scaffolding where it helps</span>
								<span class="person-form-section-chev">{personFormSections.dates ? '−' : '+'}</span>
							</button>
							{#if personFormSections.dates}
								<div class="person-form-section-body">
									<div class="field-grid-2">
										<div class="field">
											<span class="birthday-field-label-row">
												<span>Birthday</span>
												<button
													type="button"
													class="bday-year-toggle{personForm.birthdayYearUnknown
														? ' bday-year-toggle--on'
														: ''}"
													onclick={() => {
														personForm.birthdayYearUnknown = !personForm.birthdayYearUnknown;
														if (!personForm.birthdayYearUnknown) {
															birthdayMDText = '';
															personForm.birthday = '';
														} else {
															personForm.birthday = '';
														}
													}}>{personForm.birthdayYearUnknown ? 'add year' : 'year unknown?'}</button
												>
											</span>
											{#if personForm.birthdayYearUnknown}
												<input
													type="text"
													class="inp"
													placeholder="e.g. Apr 15 or 04/15"
													value={birthdayMDText}
													oninput={(e) =>
														syncBirthdayFromMDText((e.target as HTMLInputElement).value)}
													onblur={(e) =>
														syncBirthdayFromMDText((e.target as HTMLInputElement).value)}
												/>
											{:else}
												<input bind:value={personForm.birthday} type="date" max={todayKey()} />
											{/if}
										</div>
										{#if personForm.relCat === 'Partner'}
											<label class="field"
												><span>Anniversary</span><input
													bind:value={personForm.anniversary}
													type="date"
													max={todayKey()}
												/></label
											>
										{/if}
									</div>
									<div class="field-grid-2">
										<label class="field"
											><span>Met on</span><input
												bind:value={personForm.firstMet}
												type="date"
												max={todayKey()}
											/></label
										>
										<div class="field" style="position:relative">
											<span>Met through</span>
											<div class="met-through-container">
												<input
													type="text"
													class="inp input-met-through"
													bind:value={metThroughSearch}
													placeholder={'Search people or type "self"...'}
													autocomplete="off"
													onfocus={() => {
														metThroughDropdownOpen = true;
													}}
													onblur={() => {
														setTimeout(() => {
															metThroughDropdownOpen = false;
														}, 200);
													}}
													oninput={() => {
														metThroughDropdownOpen = true;
														if (
															metThroughSearch.trim().toLowerCase() === 'self' ||
															metThroughSearch.trim().toLowerCase() === 'on my own'
														) {
															personForm.metThrough = '';
														}
													}}
												/>
												<button
													type="button"
													class="btns ui-btn-dense"
													onclick={openMetThroughQuickAdd}>+ New person</button
												>
											</div>
											{#if metThroughDropdownOpen && metThroughSuggestions.length > 0}
												<div class="met-through-dropdown">
													<button
														type="button"
														class="met-through-option"
														class:sel={!personForm.metThrough}
														onmousedown={() => {
															personForm.metThrough = '';
															metThroughSearch = 'On my own';
															metThroughDropdownOpen = false;
														}}>On my own</button
													>
													{#each metThroughSuggestions.slice(0, 10) as person (person.id)}
														<button
															type="button"
															class="met-through-option"
															class:sel={personForm.metThrough === person.id}
															onmousedown={() => selectMetThrough(person.id)}>{person.name}</button
														>
													{/each}
												</div>
											{/if}
										</div>
									</div>
									<div class="field-grid-2">
										<label class="field"
											><span>Last seen</span><input
												bind:value={personForm.lastSeen}
												type="date"
												max={todayKey()}
												onchange={() => {
													if (personForm.lastSeen && !personForm.lastContacted)
														personForm.lastContacted = personForm.lastSeen;
												}}
											/></label
										>
										<label class="field"
											><span>Last contacted</span><input
												bind:value={personForm.lastContacted}
												type="date"
												max={todayKey()}
											/></label
										>
									</div>
								</div>
							{/if}
						</section>
						<section class="person-form-section" class:is-open={personFormSections.preferences}>
							<button
								type="button"
								class="person-form-section-head"
								onclick={() => togglePersonFormSection('preferences')}
								aria-expanded={personFormSections.preferences}
							>
								<span class="person-form-section-title">Personality & preferences</span>
								<span class="person-form-section-meta"
									>Better raw material for thoughtful gifting</span
								>
								<span class="person-form-section-chev"
									>{personFormSections.preferences ? '−' : '+'}</span
								>
							</button>
							{#if personFormSections.preferences}
								<div class="person-form-section-body">
									<!-- MBTI — always visible first -->
									<div class="field-grid-2">
										<label class="field"
											><span>MBTI type</span>
											<div class="mbti-search-wrap">
												<input
													value={mbtiQuery || personForm.mbti}
													placeholder="e.g. INFP"
													maxlength="6"
													autocomplete="off"
													class="mbti-search-input"
													oninput={(e) => {
														const v = (e.target as HTMLInputElement).value.toUpperCase();
														mbtiQuery = v;
														mbtiDropdownOpen = true;
														if (MBTI_BLURBS[v]) {
															personForm.mbti = v;
															mbtiQuery = '';
															mbtiDropdownOpen = false;
														}
													}}
													onfocus={() => {
														mbtiDropdownOpen = true;
														mbtiQuery = personForm.mbti || '';
													}}
													onblur={() =>
														setTimeout(() => {
															mbtiDropdownOpen = false;
															mbtiQuery = '';
														}, 150)}
												/>
												{#if mbtiDropdownOpen}
													{@const mq = mbtiQuery.toUpperCase()}
													{@const filtered = Object.keys(MBTI_BLURBS).filter(
														(t) =>
															!mq ||
															t.startsWith(mq) ||
															MBTI_BLURBS[t].toLowerCase().includes(mq.toLowerCase())
													)}
													{#if filtered.length}
														<div class="mbti-dropdown" role="listbox">
															{#each filtered as t (t)}
																<button
																	type="button"
																	class="mbti-dropdown-item"
																	class:selected={personForm.mbti === t}
																	role="option"
																	aria-selected={personForm.mbti === t}
																	onmousedown={() => {
																		personForm.mbti = t;
																		mbtiQuery = '';
																		mbtiDropdownOpen = false;
																	}}
																>
																	<span class="mbti-dropdown-type">{t}</span>
																	<span class="mbti-dropdown-blurb">{MBTI_BLURBS[t]}</span>
																</button>
															{/each}
														</div>
													{/if}
												{/if}
											</div>
										</label>
										{#if MBTI_BLURBS[personForm.mbti.toUpperCase()]}
											<div
												class="person-mbti-blurb person-card-mbti-badge--{mbtiGroupClass(
													personForm.mbti
												)}"
											>
												{MBTI_BLURBS[personForm.mbti.toUpperCase()]}
											</div>
										{/if}
										<label class="field"
											><span>Enneagram</span>
											<input
												bind:value={personForm.enneagram}
												placeholder="e.g. 4w5"
												maxlength="8"
											/></label
										>
									</div>
									<!-- More details are now always visible (no collapse) -->
									<!-- Relationship status row -->
									<div class="field-grid-2">
										<label class="field"
											><span>Relationship status</span>
											<select class="inp" bind:value={personForm.relStatus}>
												<option value="">Not specified</option>
												<option value="single">Single</option>
												<option value="dating">Dating</option>
												<option value="engaged">Engaged</option>
												<option value="married">Married</option>
												<option value="complicated">It's complicated</option>
												<option value="divorced">Divorced</option>
												<option value="widowed">Widowed</option>
											</select>
										</label>
										{#if personForm.relStatus === 'dating' || personForm.relStatus === 'engaged' || personForm.relStatus === 'married'}
											<div class="field" style="position:relative">
												<span>Partner's name</span>
												<div class="met-through-container">
													<input
														type="text"
														class="inp input-met-through"
														bind:value={partnerSearch}
														placeholder="Search people…"
														autocomplete="off"
														onfocus={() => {
															partnerDropdownOpen = true;
														}}
														onblur={() => {
															setTimeout(() => {
																partnerDropdownOpen = false;
															}, 200);
														}}
														oninput={() => {
															partnerDropdownOpen = true;
														}}
													/>
													{#if personForm.partnerId}
														<button
															type="button"
															class="text-link"
															style="font-size:var(--text-2xs);margin-left:var(--space-1)"
															onclick={() => {
																personForm.partnerId = '';
																partnerSearch = '';
															}}>clear</button
														>
													{/if}
													<button
														type="button"
														class="btns ui-btn-dense"
														onclick={openPartnerQuickAdd}>+ New person</button
													>
												</div>
												{#if partnerDropdownOpen}
													{@const partnerSuggestions = people
														.filter((p) => {
															const q = partnerSearch.trim().toLowerCase();
															return !q || (p.name || '').toLowerCase().includes(q);
														})
														.slice(0, 10)}
													{#if partnerSuggestions.length > 0}
														<div class="met-through-dropdown">
															{#each partnerSuggestions as person (person.id)}
																<button
																	type="button"
																	class="met-through-option"
																	class:sel={personForm.partnerId === person.id}
																	onmousedown={() => {
																		personForm.partnerId = person.id;
																		partnerSearch = person.name;
																		partnerDropdownOpen = false;
																	}}>{person.name}</button
																>
															{/each}
														</div>
													{/if}
												{/if}
											</div>
										{/if}
									</div>
									<label class="field"
										><span>Things they like</span><input
											bind:value={personForm.likes}
											placeholder="e.g. ceramics, matcha, bookstores, stationery"
										/></label
									>
									<div class="field-grid-2">
										<label class="field"
											><span>Birth order</span>
											<select class="inp" bind:value={personForm.birthOrder}>
												<option value="">Not specified</option>
												<option value="only">Only child</option>
												<option value="eldest">Eldest child</option>
												<option value="middle">Middle child</option>
												<option value="youngest">Youngest child</option>
											</select>
										</label>
										<label class="field siblings-compact-field"
											><span>Siblings</span>
											<div
												class="siblings-compact"
												role="group"
												aria-label="Sibling counts"
											>
												<div class="siblings-compact-row">
													<span class="siblings-compact-label">Sisters</span>
													<div class="siblings-compact-stepper">
														<button
															type="button"
															class="siblings-stepper"
															onclick={() => {
																if (personSibSisters > 0) personSibSisters--;
															}}
															aria-label="Remove sister">−</button
														>
														<span class="siblings-count-val">{personSibSisters}</span>
														<button
															type="button"
															class="siblings-stepper"
															onclick={() => personSibSisters++}
															aria-label="Add sister">+</button
														>
													</div>
												</div>
												<div class="siblings-compact-row">
													<span class="siblings-compact-label">Brothers</span>
													<div class="siblings-compact-stepper">
														<button
															type="button"
															class="siblings-stepper"
															onclick={() => {
																if (personSibBrothers > 0) personSibBrothers--;
															}}
															aria-label="Remove brother">−</button
														>
														<span class="siblings-count-val">{personSibBrothers}</span>
														<button
															type="button"
															class="siblings-stepper"
															onclick={() => personSibBrothers++}
															aria-label="Add brother">+</button
														>
													</div>
												</div>
												<div class="siblings-compact-row">
													<span class="siblings-compact-label">Half-sibs</span>
													<div class="siblings-compact-stepper">
														<button
															type="button"
															class="siblings-stepper"
															onclick={() => {
																if (personSibHalf > 0) personSibHalf--;
															}}
															aria-label="Remove half-sibling">−</button
														>
														<span class="siblings-count-val">{personSibHalf}</span>
														<button
															type="button"
															class="siblings-stepper"
															onclick={() => personSibHalf++}
															aria-label="Add half-sibling">+</button
														>
													</div>
												</div>
											</div>
										</label>
									</div>
									<label class="field"
										><span>Vibe</span>
										<select class="inp" bind:value={personForm.vibe}>
											<option value="">Not specified</option>
											<option value="sun-cat">☀️🐱 Sun cat — warm, independent, playful</option>
											<option value="sun-dog">☀️🐶 Sun dog — warm, loyal, energetic</option>
											<option value="moon-cat">🌙🐱 Moon cat — mysterious, quiet, observant</option>
											<option value="moon-dog">🌙🐶 Moon dog — gentle, devoted, calm</option>
										</select>
									</label>
									<div class="field-grid-2">
										<label class="field"
											><span>Avoid / dislike</span><input
												bind:value={personForm.dislikes}
												placeholder="e.g. clutter, scented items"
											/></label
										>
									</div>
								</div>
							{/if}
						</section>
						<section class="person-form-section" class:is-open={personFormSections.letters}>
							<button
								type="button"
								class="person-form-section-head"
								onclick={() => togglePersonFormSection('letters')}
								aria-expanded={personFormSections.letters}
							>
								<span class="person-form-section-title">Letter vault</span>
								<span class="person-form-section-meta"
									>Save what you wrote so future letters stay fresh and specific</span
								>
								<span class="person-form-section-chev"
									>{personFormSections.letters ? '−' : '+'}</span
								>
							</button>
							{#if personFormSections.letters}
								<div class="person-form-section-body">
									{#if editingPersonId}
										{@const editingPerson = people.find((p) => p.id === editingPersonId)}

										<div class="person-letter-vault">
											<div class="person-letter-compose-head">
												<div>
													<div class="person-letter-compose-title">New letter entry</div>
													<div class="person-letter-compose-copy">
														Before saving, click Review wording to check overlap against this
														person, same-priority people, and close-circle contacts.
													</div>
												</div>
												<button
													type="button"
													class="btns"
													onclick={() => {
														letterGuidanceRequested = true;
													}}>Review wording</button
												>
											</div>
											{#if letterGuidanceRequested}
												<div class="person-letter-guidance">
													{#if (personLetterDraft.text || '').trim().length < 10}
														<div class="person-letter-guidance-empty">
															Add a bit more letter text, then click Review wording again.
														</div>
													{:else}
														{@const draftWords = (personLetterDraft.text || '')
															.toLowerCase()
															.split(/\s+/)}
														{@const existingLetters = editingPerson
															? (editingPerson.letters || []).filter((l: any) =>
																	(l.text || '').trim()
																)
															: []}
														{#if existingLetters.length === 0}
															<div class="person-letter-guidance-ok">
																✓ No prior letters to compare — this is your first entry for {editingPerson?.name ||
																	'this person'}.
															</div>
														{:else}
															<div class="person-letter-guidance-ok">
																✓ Compared against {existingLetters.length} prior letter{existingLetters.length >
																1
																	? 's'
																	: ''} for {editingPerson?.name || 'this person'}. Looks good!
															</div>
														{/if}
													{/if}
												</div>
											{/if}

											<div class="field-grid-2">
												<label class="field"
													><span>Date</span><input
														type="date"
														bind:value={personLetterDraft.date}
														max={todayKey()}
													/></label
												>
												<label class="field"
													><span>Occasion</span><input
														bind:value={personLetterDraft.occasion}
														placeholder="e.g. Birthday, Thank-you, Check-in"
													/></label
												>
											</div>
											<div class="field-grid-2">
												<label class="field">
													<span>Type</span>
													<select bind:value={personLetterDraft.type}>
														<option value="">Select type</option>
														<option value="handwritten">Handwritten</option>
														<option value="card">Card</option>
														<option value="text">Text</option>
														<option value="email">Email</option>
														<option value="other">Other</option>
													</select>
												</label>
												<label class="field"
													><span>Note</span><input
														bind:value={personLetterDraft.typeNote}
														placeholder="e.g. birthday text, follow-up"
													/></label
												>
											</div>
											<div class="field">
												<span>Letter text</span>
												<textarea
													bind:value={personLetterDraft.text}
													placeholder="Paste your final letter, or draft it here..."
													rows="4"
												></textarea>
											</div>
											<div class="person-letter-compose-actions">
												<button
													type="button"
													class="btnp"
													onclick={addLetterToVault}
													disabled={!personLetterDraft.text.trim()}>Save to vault</button
												>
											</div>

											{#if editingPerson && personLetters(editingPerson).length > 0}
												<div class="person-letter-history-head">
													Saved letters ({personLetters(editingPerson).length})
												</div>
												<div class="person-letter-history">
													{#each personLetters(editingPerson)
														.slice()
														.sort( (a, b) => String(b.date || '').localeCompare(String(a.date || '')) ) as letter (letter.id)}
														<details class="person-letter-entry">
															<summary class="person-letter-summary">
																<div class="person-letter-entry-meta">
																	<span>{letter.date || 'Undated'}</span>
																	{#if letter.occasion}<span> · {letter.occasion}</span>{/if}
																	{#if letter.type}<span> · {letter.type}</span>{/if}
																	{#if letter.typeNote}<span> · {letter.typeNote}</span>{/if}
																</div>
																<div class="person-letter-preview">
																	{String(letter.text || '')
																		.trim()
																		.slice(0, 117)}{String(letter.text || '').trim().length > 117
																		? '…'
																		: ''}
																</div>
																<div class="person-letter-summary-hint">Expand</div>
															</summary>
															<div class="person-letter-entry-text">{letter.text}</div>
															<div class="person-letter-entry-actions">
																<button
																	type="button"
																	class="btns btns-compact"
																	onclick={() =>
																		goto(
																			`/journal?subtab=letters&person=${editingPersonId}&letter=${letter.id}`
																		)}>Open in Journal</button
																>
																<button
																	type="button"
																	class="btns btns-compact person-letter-delete"
																	onclick={() => deleteLetterFromVault(letter.id)}>Delete</button
																>
															</div>
														</details>
													{/each}
												</div>
											{:else if editingPerson}
												<div class="person-letter-empty">No saved letters for this person yet.</div>
											{/if}
										</div>
									{:else}
										<div class="person-letter-empty">
											Save this person first to start their letter vault.
										</div>
									{/if}
								</div>
							{/if}
						</section>

				</div>

				<div class="editor-actions">
					<button class="btns" type="button" onclick={closeEditor}>Cancel</button>
					<button
						class="btnp"
						type="button"
						onclick={savePerson}
						disabled={!personForm.name.trim()}
					>
						{editingPersonId ? 'Save changes' : 'Save person'}
					</button>
				</div>
			</section>
		</div>
	{/if}

	{#if chipQuickAddModalOpen}
		<div class="modal-bg" role="presentation" onclick={cancelChipQuickAdd}>
			<div
				class="modal-box modal-box--sm"
				role="dialog"
				aria-modal="true"
				tabindex="-1"
				onclick={(e) => e.stopPropagation()}
				onkeydown={(e) => {
					if (e.key === 'Escape') cancelChipQuickAdd();
					e.stopPropagation();
				}}
			>
				<div style="font-size:var(--text-md);font-weight:600;margin-bottom:var(--space-1)">
					Add to your people
				</div>
				<div style="font-size:var(--text-sm-md);color:var(--tx2);margin-bottom:var(--space-3)">
					A new person will be created. You can complete their profile later from People → All
					people.
				</div>
				<label class="field" style="margin-bottom:var(--space-4)">
					<span>Name</span>
					<input
						type="text"
						class="inp"
						bind:value={chipQuickAddName}
						placeholder="e.g. a friend's name"
						use:focusOnMount
						onkeydown={(e) => {
							if (e.key === 'Enter') {
								e.preventDefault();
								confirmChipQuickAdd();
							}
						}}
					/>
				</label>
				<div
					style="display:flex;gap:var(--space-3);justify-content:flex-end;margin-top:var(--space-2)"
				>
					<button type="button" class="btns" onclick={cancelChipQuickAdd}>Cancel</button>
					<button
						type="button"
						class="btnp"
						onclick={confirmChipQuickAdd}
						disabled={!chipQuickAddName.trim()}>Add person</button
					>
				</div>
			</div>
		</div>
	{/if}

	{#if deleteCandidateId}
		<div class="modal-scrim" role="presentation">
			<div
				class="card confirm-modal"
				role="dialog"
				aria-modal="true"
				aria-labelledby="delete-person-title"
			>
				<h2 id="delete-person-title">Delete person?</h2>
				<p>
					This removes them from the roster and clears any “met through” references pointing at
					them.
				</p>
				<div class="composer-actions">
					<button class="btns" type="button" onclick={cancelDelete}>Keep person</button>
					<button class="btns danger" type="button" onclick={confirmDelete}>Delete</button>
				</div>
			</div>
		</div>
	{/if}

	{#if deleteInteractionRef}
		<div class="modal-scrim" role="presentation">
			<div class="card confirm-modal" role="dialog" aria-modal="true">
				<h2>Delete this interaction?</h2>
				<div class="composer-actions">
					<button class="btns" type="button" onclick={() => (deleteInteractionRef = null)}
						>Keep it</button
					>
					<button class="btns danger" type="button" onclick={confirmInteractionDelete}
						>Delete</button
					>
				</div>
			</div>
		</div>
	{/if}
</div>

<style>
	.birthday-field-label-row {
		display: flex;
		align-items: baseline;
		gap: var(--space-1-5);
		font-size: var(--text-xs);
		font-weight: 500;
		letter-spacing: 0.4px;
		color: var(--tx2);
		margin-bottom: var(--space-1);
		text-transform: uppercase;
	}

	.people-list-panel {
		display: flex;
		flex-direction: column;
		gap: 0;
		width: 100%;
		min-width: 0;
	}

	.social-shell,
	.social-log-layout,
	.log-composer,
	.social-history,
	.soc-cal-card,
	.analytics-grid,
	.analytics-card,
	.people-roster,
	.people-editor,
	.people-cards,
	.editor-fields,
	.history-feed,
	.history-feed-card {
		display: grid;
		gap: var(--space-4);
	}

	.social-header,
	.people-roster-header,
	.people-editor-header,
	.section-head,
	.entry-head,
	.composer-actions,
	.social-actions,
	.editor-actions {
		display: flex;
		justify-content: space-between;
		gap: var(--space-4);
		align-items: flex-start;
		flex-wrap: wrap;
	}

	.social-kicker {
		margin: 0 0 var(--space-1);
		font-size: var(--text-xs);
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--tx2);
	}

	.social-subtitle {
		margin-top: var(--space-2);
		max-width: 60ch;
		color: var(--tx2);
		font-size: var(--text-sm);
	}

	.analytics-summary-card,
	.analytics-card,
	.people-editor {
		padding: var(--space-4);
	}

	/* subtab styling handled by global .subtabs / .stab rules */

	.chip-row button,
	.person-picker-grid button,
	.history-feed-row {
		border: 0.5px solid var(--bd);
		background: var(--bg3);
		color: var(--tx);
	}

	.chip-row button {
		padding: var(--space-2) var(--space-4);
		border-radius: var(--radius-pill);
		font-family: var(--ss);
		font-size: var(--text-sm);
		cursor: pointer;
		transition:
			background 0.12s,
			border-color 0.12s;
	}

	.chip-row button:hover {
		background: var(--bg2);
	}

	.social-subtabs button.on,
	.chip-row button.selected,
	.person-picker-grid button.selected {
		background: color-mix(in srgb, var(--g400) 18%, transparent);
		border-color: color-mix(in srgb, var(--g400) 50%, transparent);
	}

	.social-subtabs .stab.on {
		background: var(--bg3);
		border-color: var(--bd);
		color: var(--tx);
	}

	.people-layout {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(320px, 0.95fr);
		gap: var(--space-4);
		align-items: start;
	}

	.social-log-layout {
		display: grid;
		grid-template-columns: 1fr;
		gap: var(--space-4);
	}

	.person-card-grid,
	.analytics-stats {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--space-2);
	}

	.person-card-grid {
		gap: var(--space-3);
		grid-template-columns: 1fr;
	}

	.log-composer label {
		display: grid;
		gap: var(--space-1);
	}

	.log-composer input {
		width: 100%;
		padding: var(--space-2) var(--space-3);
		border-radius: var(--radius-lg);
		border: 0.5px solid var(--bd2);
		background: var(--bg3);
		color: var(--tx);
		font-family: var(--ss);
		font-size: var(--text-sm);
		box-sizing: border-box;
	}

	.log-composer input:focus {
		outline: none;
		border-color: var(--g400);
		box-shadow: var(--shadow-focus);
	}

	.person-picker-grid {
		grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
	}

	.person-picker-grid button {
		padding: var(--space-2) var(--space-3);
		border-radius: var(--surface-radius);
		text-align: left;
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		column-gap: var(--space-2);
		row-gap: 2px;
		align-items: center;
		cursor: pointer;
		transition:
			background 0.12s,
			border-color 0.12s;
	}

	.person-picker-grid button:hover {
		background: var(--bg2);
	}

	.chip-row {
		display: flex;
		gap: var(--space-2);
		flex-wrap: wrap;
	}

	.interaction-card,
	.analytics-card,
	.history-feed-card {
		display: grid;
		gap: var(--space-3);
	}

	.person-card {
		border-radius: var(--surface-radius);
		margin-bottom: 0;
		background: var(--bg3);
		border: 0.5px solid var(--bd);
		padding: var(--space-4);
		transition:
			border-color 0.15s ease,
			box-shadow 0.15s ease;
	}
	.person-card:hover {
		border-color: var(--bd2);
		box-shadow: 0 1px 4px rgba(0, 0, 0, 0.04);
	}
	.person-card--overdue {
		border-color: var(--r400);
	}
	.person-card-mainrow {
		display: flex;
		align-items: flex-start;
		gap: var(--space-3);
	}
	.person-card-edit-hit {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: flex-start;
		gap: var(--space-3);
		border: 0;
		background: transparent;
		padding: 0;
		margin: 0;
		font: inherit;
		color: inherit;
		text-align: left;
		cursor: pointer;
		border-radius: var(--radius-lg);
		-webkit-tap-highlight-color: transparent;
		user-select: none;
	}
	.person-card-edit-hit:hover,
	.person-card-edit-hit:active {
		background: transparent;
	}
	.person-card-edit-hit:focus {
		outline: none;
	}
	.person-card-edit-hit:focus-visible {
		outline: 2px solid var(--b400);
		outline-offset: 2px;
	}
	.person-av--card {
		margin-top: 2px;
	}
	.person-card-body {
		flex: 1;
		min-width: 0;
	}
	.person-card-titleline {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		flex-wrap: wrap;
	}
	.person-card-name {
		font-size: var(--text-md);
		font-weight: 600;
	}
	.person-card-relcat {
		font-size: var(--text-xs);
		padding: 2px 7px;
		border-radius: 4px;
		font-weight: 600;
	}
	.person-card-relation {
		font-size: var(--text-sm);
		color: var(--tx2);
		margin-top: var(--space-1);
	}
	.person-card-touch {
		font-size: var(--text-2xs);
		color: var(--tx3);
		margin-top: var(--space-1);
		line-height: 1.5;
		display: flex;
		gap: var(--space-1-5);
		flex-wrap: wrap;
	}
	.person-card-extra {
		font-size: var(--text-2xs);
		color: var(--tx3);
		margin-top: var(--space-1);
	}
	.person-card-mbti-badge {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		font-size: var(--text-xs);
		font-weight: 700;
		letter-spacing: 0.08em;
		padding: 2px 7px;
		border-radius: 5px;
		line-height: 1.5;
		white-space: nowrap;
	}
	.person-card-mbti-badge::before {
		content: '';
		display: inline-block;
		width: 6px;
		height: 6px;
		border-radius: 50%;
		flex-shrink: 0;
	}
	.person-card-mbti-badge--analyst {
		background: rgba(124, 58, 237, 0.11);
		color: #6d28d9;
	}
	.person-card-mbti-badge--analyst::before {
		background: #7c3aed;
	}
	.person-card-mbti-badge--diplomat {
		background: rgba(16, 185, 129, 0.11);
		color: #0d9460;
	}
	.person-card-mbti-badge--diplomat::before {
		background: #10b981;
	}
	.person-card-mbti-badge--sentinel {
		background: rgba(8, 145, 178, 0.12);
		color: #0e7490;
	}
	.person-card-mbti-badge--sentinel::before {
		background: #0891b2;
	}
	.person-card-mbti-badge--explorer {
		background: rgba(245, 158, 11, 0.13);
		color: #b45309;
	}
	.person-card-mbti-badge--explorer::before {
		background: #f59e0b;
	}
	.person-mbti-blurb {
		font-size: var(--text-xs);
		padding: var(--space-1) var(--space-2);
		border-radius: var(--radius-md);
		align-self: center;
	}
	.person-editor-relcat-row :global(.relcat-btn) {
		padding: 5px 9px;
		font-size: var(--text-xs);
	}
	.person-card-signals {
		display: flex;
		flex-direction: column;
		gap: 2px;
		margin-top: var(--space-2);
		padding-top: var(--space-2);
		border-top: 0.5px solid var(--bd2);
		width: 100%;
	}
	.person-card-signal {
		display: flex;
		align-items: baseline;
		gap: var(--space-1-5);
		font-size: var(--text-xs);
		line-height: 1.45;
		color: var(--tx2);
		padding: 0;
		border-radius: 0;
		background: transparent;
		border: none;
		word-break: break-word;
	}
	.person-card-signal-label {
		display: inline-block;
		flex-shrink: 0;
		margin-right: 0;
		min-width: 2.75rem;
		font-size: var(--text-2xs);
		font-weight: 700;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--tx3);
	}
	.person-card-gift {
		font-size: var(--text-2xs);
		color: var(--tx3);
		margin-top: var(--space-1);
		display: flex;
		align-items: baseline;
		gap: 3px;
	}
	.person-card-gift-icon {
		font-size: var(--text-2xs);
	}
	.person-card-goal-chips {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		margin-top: var(--space-2);
	}
	.people-touch-warning {
		font-size: var(--text-2xs);
		color: var(--r600);
		margin-left: 5px;
	}
	.people-goal-chip {
		font-size: var(--text-xs);
		padding: 2px 7px;
		border-radius: 4px;
		border: 0.5px solid;
		white-space: nowrap;
	}
	.people-goal-chip--over {
		border-color: var(--r600);
		color: var(--r600);
	}
	.people-goal-chip--soon {
		border-color: var(--a600);
		color: var(--a600);
	}
	.people-goal-chip--ok {
		border-color: var(--g600);
		color: var(--g600);
	}
	.people-card-actions {
		display: flex;
		align-items: center;
		gap: var(--space-1);
		flex-shrink: 0;
		flex-wrap: wrap;
		justify-content: flex-end;
	}
	.people-card-actions .people-card-log-btn,
	.people-card-actions .people-card-letter-btn {
		font-size: var(--text-2xs);
		padding: var(--space-1) 9px;
		margin-right: 0;
		white-space: nowrap;
	}

	/* Overdue compact rows */
	.people-overdue-row {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		padding: 5px var(--space-2);
		border-radius: var(--radius-sm);
		border: 0.5px solid var(--r400);
		background: var(--bg3);
		margin-bottom: 3px;
	}
	.people-overdue-edit-hit {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		flex: 1;
		min-width: 0;
		cursor: pointer;
		background: none;
		border: none;
		padding: 0;
		text-align: left;
		font: inherit;
		color: inherit;
	}
	.people-overdue-av {
		width: 24px;
		height: 24px;
		border-radius: 50%;
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 8px;
		font-weight: 600;
		color: var(--bg3);
		flex-shrink: 0;
	}
	.people-overdue-main {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: var(--space-1-5);
		flex-wrap: wrap;
		line-height: 1.25;
	}
	.people-overdue-name {
		font-size: var(--text-sm-md);
		font-weight: 500;
	}
	.people-overdue-relcat {
		font-size: var(--text-xs);
		padding: 1px 5px;
		border-radius: 4px;
		font-weight: 600;
	}
	.people-overdue-meta {
		font-size: var(--text-2xs);
		color: var(--tx3);
	}
	.people-overdue-flag {
		color: var(--r600);
		font-weight: 600;
	}
	.people-overdue-row .people-overdue-row-actions {
		gap: 3px;
	}
	.people-view-filter-btn--primary {
		border-color: color-mix(in srgb, var(--g400) 55%, var(--bd));
		background: color-mix(in srgb, var(--g400) 10%, var(--bg3));
		color: var(--g700, var(--g600));
		font-weight: 600;
	}
	/* fl3o: tab bar is now a flex-shrink:0 sibling above person-form-editorial (no longer scrolls away) */
	.person-editor-view-tabs {
		margin-bottom: var(--space-1);
	}
	.person-form-hero .form-intro {
		margin-bottom: var(--space-2);
	}
	.people-editor-top-pills {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1-5);
		padding: var(--space-2) var(--space-3) var(--space-1-5);
		position: sticky;
		top: 0;
		z-index: 2;
		background: var(--bg);
	}
	.people-editor-top-pill {
		border: 0.5px solid var(--bd2);
		background: transparent;
		color: var(--tx2);
		border-radius: var(--radius-pill);
		padding: var(--space-2) var(--space-3);
		font-size: var(--text-2xs);
		font-weight: 600;
		cursor: pointer;
	}
	.people-editor-top-pill--on {
		border-color: color-mix(in srgb, var(--b400) 48%, var(--bd));
		background: color-mix(in srgb, var(--b50) 92%, transparent);
		color: var(--b700);
	}
	.field--inline-check {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
	}
	.btns-compact {
		font-size: var(--text-2xs) !important;
		padding: var(--space-1) 9px !important;
	}

	.interaction-meta-row,
	.analytics-flags,
	.tag-chip,
	.label {
		display: flex;
		gap: var(--space-2);
		flex-wrap: wrap;
	}

	.label {
		display: block;
		font-size: var(--text-xs);
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: var(--tx2);
		margin-bottom: var(--space-1);
	}

	.tag-chip,
	.interaction-meta-row span {
		border-radius: var(--radius-pill);
		padding: var(--space-1) var(--space-2);
		background: var(--bg2);
		font-size: var(--text-sm);
		color: var(--tx2);
	}

	.tag-chip.warning {
		background: color-mix(in srgb, var(--a400) 16%, transparent);
		color: var(--a400);
	}

	.tag-chip.ok {
		background: color-mix(in srgb, var(--t400) 18%, transparent);
		color: var(--t400);
	}

	.entry-body {
		white-space: pre-wrap;
		line-height: var(--lh-relaxed);
		color: var(--tx);
	}

	/* Heatmap calendar */
	.soc-cal-card {
		gap: var(--space-3);
		padding: 0;
		overflow: visible;
		border-radius: 14px;
	}

	.soc-cal-toolbar h2 {
		margin: 0;
		font-family: var(--sf);
		font-size: 1.42rem;
		letter-spacing: -0.035em;
		line-height: 1.15;
		font-weight: 600;
	}

	.chip-row--filters {
		flex-wrap: wrap;
		align-items: center;
	}

	.social-cal-people-picker {
		padding: var(--space-2) 0;
		display: grid;
		gap: var(--space-2);
	}

	.social-cal-people-search {
		width: 100%;
		max-width: 100%;
		padding: var(--space-2) var(--space-3);
		font-family: var(--ss);
		font-size: var(--text-sm);
		border: 0.5px solid var(--bd2);
		border-radius: var(--radius-lg);
		background: var(--bg3);
		color: var(--tx);
		outline: none;
		box-sizing: border-box;
	}
	.social-cal-people-search:focus {
		border-color: var(--g400);
		box-shadow: var(--shadow-focus);
	}

	.social-cal-people-chip-row {
		max-height: 140px;
		overflow: auto;
		align-items: flex-start;
	}

	.social-cal-people-hint {
		font-size: var(--text-sm);
		color: var(--tx3);
		padding: 2px var(--space-1);
	}

	.soc-cal-nav {
		display: flex;
		justify-content: center;
		align-items: center;
		gap: var(--space-3);
		flex-wrap: wrap;
		margin-bottom: var(--space-1);
	}

	.soc-cal-nav-center {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-2);
		flex-wrap: wrap;
	}

	.soc-cal-nav-title-btn.soc-cal-nav-title {
		appearance: none;
		background: transparent;
		border: none;
		padding: var(--space-1) var(--space-2);
		margin: 0;
		font-size: var(--text-lg);
		font-weight: 700;
		color: var(--tx);
		letter-spacing: -0.02em;
		line-height: 1.2;
		cursor: pointer;
		border-radius: var(--radius-sm);
		transition: background 0.12s ease;
	}

	.soc-cal-nav-title-btn.soc-cal-nav-title:hover {
		background: color-mix(in srgb, var(--bd1) 40%, transparent);
		color: var(--tx);
	}

	.soc-cal-nav-title {
		font-size: var(--text-lg);
		font-weight: 700;
		color: var(--tx);
		letter-spacing: -0.02em;
	}

	.soc-cal-today-btn {
		font-size: var(--text-xs);
		padding: var(--space-1) var(--space-2-5);
	}

	.soc-cal-grid {
		display: grid;
		grid-template-columns: repeat(7, minmax(0, 1fr));
		gap: var(--space-2-5);
	}

	.soc-cal-dow {
		font-size: var(--text-2xs);
		font-weight: 700;
		color: var(--tx3);
		text-align: center;
		padding: var(--space-1-5) 2px;
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	.soc-cal-cell {
		min-height: 76px;
		display: flex;
		align-items: flex-start;
		justify-content: flex-end;
		padding: var(--space-2-5) var(--space-3);
		border-radius: var(--radius-lg);
		border: 0.5px solid var(--bd2);
		background: var(--bg3);
		cursor: pointer;
		font-family: var(--ss);
		font-size: var(--text-sm);
		color: var(--tx);
		box-sizing: border-box;
		transition:
			transform 0.12s ease,
			box-shadow 0.12s ease;
	}

	.soc-cal-cell:hover:not(.soc-cal-cell--pad) {
		transform: translateY(-2px);
		box-shadow: 0 6px 18px rgba(0, 0, 0, 0.1);
	}

	.soc-cal-cell--pad {
		min-height: 76px;
		background: transparent;
		border: none;
		cursor: default;
		pointer-events: none;
		padding: 0;
	}

	.soc-cal-cell--0 {
		background: var(--bg2);
		border-color: var(--bd);
	}

	.soc-cal-cell--l1 {
		background: rgba(127, 119, 221, 0.12);
		border-color: rgba(127, 119, 221, 0.28);
	}

	.soc-cal-cell--l2 {
		background: rgba(127, 119, 221, 0.45);
		border-color: rgba(127, 119, 221, 0.52);
	}

	.soc-cal-cell--l3 {
		background: rgba(127, 119, 221, 0.72);
		border-color: rgba(100, 90, 200, 0.68);
	}

	.soc-cal-cell--l4 {
		background: rgba(95, 85, 195, 0.94);
		border-color: rgba(75, 65, 165, 0.92);
		color: #fff;
	}

	.soc-cal-cell--today {
		box-shadow:
			0 0 0 2px var(--p400, #7f77dd),
			0 2px 8px rgba(127, 119, 221, 0.28);
	}

	/* Match legacy People calendar hues by selected Show filter */
	.soc-cal-int--all .soc-cal-cell--today {
		box-shadow:
			0 0 0 2px var(--p400),
			0 2px 8px rgba(127, 119, 221, 0.28);
	}
	.soc-cal-int--saw .soc-cal-cell--today {
		box-shadow:
			0 0 0 2px var(--g400),
			var(--shadow-accent-glow);
	}
	.soc-cal-int--called .soc-cal-cell--today {
		box-shadow:
			0 0 0 2px var(--b400),
			0 2px 8px rgba(55, 138, 221, 0.28);
	}
	.soc-cal-int--texted .soc-cal-cell--today {
		box-shadow:
			0 0 0 2px var(--pk400),
			0 2px 8px rgba(212, 83, 126, 0.28);
	}

	.soc-cal-int--all .soc-cal-cell--l1 {
		background: rgba(127, 119, 221, 0.12);
		border-color: rgba(127, 119, 221, 0.28);
	}
	.soc-cal-int--all .soc-cal-cell--l2 {
		background: rgba(127, 119, 221, 0.45);
		border-color: rgba(127, 119, 221, 0.52);
	}
	.soc-cal-int--all .soc-cal-cell--l3 {
		background: rgba(127, 119, 221, 0.72);
		border-color: rgba(100, 90, 200, 0.68);
	}
	.soc-cal-int--all .soc-cal-cell--l4 {
		background: rgba(95, 85, 195, 0.94);
		border-color: rgba(75, 65, 165, 0.92);
	}

	.soc-cal-int--saw .soc-cal-cell--l1 {
		background: color-mix(in srgb, var(--g400) 12%, transparent);
		border-color: color-mix(in srgb, var(--g400) 28%, transparent);
	}
	.soc-cal-int--saw .soc-cal-cell--l2 {
		background: color-mix(in srgb, var(--g400) 45%, transparent);
		border-color: color-mix(in srgb, var(--g400) 50%, transparent);
	}
	.soc-cal-int--saw .soc-cal-cell--l3 {
		background: color-mix(in srgb, var(--g400) 72%, transparent);
		border-color: color-mix(in srgb, var(--g400) 65%, transparent);
	}
	.soc-cal-int--saw .soc-cal-cell--l4 {
		background: color-mix(in srgb, var(--g400) 94%, transparent);
		border-color: color-mix(in srgb, var(--g600) 88%, transparent);
	}

	.soc-cal-int--called .soc-cal-cell--l1 {
		background: rgba(55, 138, 221, 0.12);
		border-color: rgba(55, 138, 221, 0.28);
	}
	.soc-cal-int--called .soc-cal-cell--l2 {
		background: rgba(55, 138, 221, 0.45);
		border-color: rgba(55, 138, 221, 0.52);
	}
	.soc-cal-int--called .soc-cal-cell--l3 {
		background: rgba(45, 115, 195, 0.75);
		border-color: rgba(40, 100, 175, 0.72);
	}
	.soc-cal-int--called .soc-cal-cell--l4 {
		background: rgba(32, 95, 175, 0.94);
		border-color: rgba(24, 80, 155, 0.92);
	}

	.soc-cal-int--texted .soc-cal-cell--l1 {
		background: rgba(212, 83, 126, 0.11);
		border-color: rgba(212, 83, 126, 0.28);
	}
	.soc-cal-int--texted .soc-cal-cell--l2 {
		background: rgba(212, 83, 126, 0.42);
		border-color: rgba(212, 83, 126, 0.52);
	}
	.soc-cal-int--texted .soc-cal-cell--l3 {
		background: rgba(195, 65, 110, 0.78);
		border-color: rgba(175, 55, 95, 0.75);
	}
	.soc-cal-int--texted .soc-cal-cell--l4 {
		background: rgba(175, 50, 95, 0.94);
		border-color: rgba(150, 40, 82, 0.92);
	}

	/* Filter pill colors match heatmap color when active */
	.social-cal-rbtn--all.on {
		background: rgba(127, 119, 221, 0.14);
		border-color: rgba(127, 119, 221, 0.42);
		color: #7f77dd;
	}
	.social-cal-rbtn--saw.on {
		background: color-mix(in srgb, var(--g400) 14%, transparent);
		border-color: color-mix(in srgb, var(--g400) 36%, transparent);
		color: var(--g600);
	}
	.social-cal-rbtn--called.on {
		background: rgba(55, 138, 221, 0.13);
		border-color: rgba(55, 138, 221, 0.4);
		color: #3789dd;
	}
	.social-cal-rbtn--texted.on {
		background: rgba(212, 83, 126, 0.12);
		border-color: rgba(212, 83, 126, 0.38);
		color: #c0446e;
	}
	.social-cal-rbtn--everyone.on {
		background: rgba(24, 151, 111, 0.12);
		border-color: rgba(24, 151, 111, 0.38);
		color: var(--t400);
	}

	.soc-cal-int .soc-cal-cell--l3 .soc-cal-cell-n,
	.soc-cal-int .soc-cal-cell--l4 .soc-cal-cell-n {
		color: #fff;
		text-shadow: 0 1px 2px rgba(0, 0, 0, 0.22);
	}

	.soc-cal-int .soc-cal-cell--0 {
		background: var(--bg2);
		border-color: var(--bd);
	}
	.soc-cal-int .soc-cal-cell--0 .soc-cal-cell-n {
		color: var(--tx3);
		opacity: 0.78;
	}
	.soc-cal-int .soc-cal-cell--int-skip {
		background: var(--bg3);
		border-color: var(--bd);
	}
	.soc-cal-int .soc-cal-cell--int-skip .soc-cal-cell-n {
		color: var(--tx);
		opacity: 1;
	}

	.soc-cal-cell-n {
		font-size: 1.25rem;
		font-weight: 600;
		line-height: 1;
		font-variant-numeric: tabular-nums;
	}
	.soc-cal-cell-types {
		display: flex;
		gap: 3px;
		line-height: 1;
		margin-top: 2px;
		justify-content: center;
	}
	.soc-cal-type-dot {
		width: 6px;
		height: 6px;
		border-radius: 50%;
	}
	.soc-cal-type-dot--saw {
		background: #4e9a6e;
	}
	.soc-cal-type-dot--call {
		background: #5b85c5;
	}
	.soc-cal-type-dot--text {
		background: #c4953a;
	}

	.soc-cal-leg {
		display: flex;
		align-items: center;
		gap: var(--space-3) var(--space-4);
		font-size: var(--text-2xs);
		color: var(--tx2);
		flex-wrap: wrap;
		justify-content: flex-start;
	}

	.soc-cal-leg-box {
		display: inline-block;
		width: 14px;
		height: 14px;
		border-radius: 2px;
		border: 0.5px solid var(--bd);
	}

	.soc-cal-leg--0 {
		background: var(--bg3);
	}

	.soc-cal-leg--l1 {
		background: rgba(127, 119, 221, 0.12);
	}

	.soc-cal-leg--l2 {
		background: rgba(127, 119, 221, 0.45);
	}

	.soc-cal-leg--l3 {
		background: rgba(127, 119, 221, 0.72);
	}

	.soc-cal-leg--l4 {
		background: rgba(95, 85, 195, 0.94);
	}

	.soc-cal-leg-sq {
		display: inline-block;
		width: 16px;
		height: 16px;
		border-radius: 4px;
		vertical-align: middle;
		border: 0.5px solid var(--bd2);
		flex-shrink: 0;
	}
	.soc-cal-leg--people-cal {
		gap: var(--space-3) var(--space-4);
	}
	.soc-cal-leg-split {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1-5);
		flex-wrap: wrap;
	}
	.soc-cal-leg-split-lbl {
		font-size: var(--text-2xs);
		font-weight: 600;
		color: var(--tx2);
	}

	/* Year view */
	.soc-cal-year-jump {
		text-align: center;
		margin: var(--space-2) 0 var(--space-3);
	}
	.soc-cal-year-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(272px, 1fr));
		gap: var(--space-5) 18px;
		margin-top: var(--space-1);
	}
	@media (max-width: 520px) {
		.soc-cal-year-grid {
			grid-template-columns: 1fr;
		}
	}
	.soc-cal-month-block {
		border: 0.5px solid var(--bd);
		border-radius: 14px;
		padding: var(--space-3-5) var(--space-3) var(--space-3);
		background: var(--bg3);
	}
	.soc-cal-month-name {
		font-size: var(--text-sm-md);
		font-weight: 600;
		color: var(--tx2);
		margin-bottom: var(--space-2-5);
		letter-spacing: 0.02em;
	}
	.soc-cal-grid--mini {
		gap: 2px;
	}
	.soc-cal-dow--mini {
		font-size: var(--text-xs);
		padding: 2px 0;
	}
	.soc-cal-cell--mini {
		min-height: 28px;
		padding: var(--space-1) 2px;
		border-radius: 6px;
		justify-content: center;
		align-items: center;
	}
	.soc-cal-cell--mini .soc-cal-cell-n {
		font-size: var(--text-2xs);
	}
	.soc-cal-cell--mini.soc-cal-cell--pad {
		min-height: 28px;
	}

	.history-feed-row {
		padding: var(--space-3);
		border-radius: var(--surface-radius);
		text-align: left;
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: var(--space-4);
		cursor: pointer;
		transition: background 0.12s;
	}

	.history-feed-row:hover {
		background: var(--bg2);
	}

	.people-group {
		display: grid;
		gap: var(--space-4);
	}

	.people-group-header {
		display: flex;
		justify-content: space-between;
		align-items: center;
	}

	.people-editor {
		position: sticky;
		top: var(--space-4);
	}

	.editor-idle {
		display: grid;
		gap: var(--space-3);
	}

	.danger {
		border-color: color-mix(in srgb, var(--r400) 45%, transparent);
		color: var(--r400);
	}

	.modal-scrim {
		position: fixed;
		inset: 0;
		background: rgba(0, 0, 0, 0.55);
		display: grid;
		place-items: center;
		padding: var(--space-4);
		z-index: 200;
		overflow-y: auto;
	}

	.modal-scrim > .people-editor {
		max-height: 90vh;
		overflow: hidden;
		position: static;
		display: flex;
		flex-direction: column;
		width: min(540px, 92vw);
		max-width: 540px;
	}

	.modal-scrim > .people-editor .people-editor-header {
		flex-shrink: 0;
	}

	.modal-scrim > .people-editor .person-form-editorial {
		flex: 1;
		overflow-y: auto;
		min-height: 0;
	}

	.modal-scrim > .people-editor .editor-actions {
		flex-shrink: 0;
		border-top: 1px solid var(--bd);
		padding-top: var(--space-4);
		margin-top: 0;
	}

	.confirm-modal {
		max-width: 28rem;
		display: grid;
		gap: var(--space-4);
		background: var(--bg3);
		border: 0.5px solid var(--bd);
		border-radius: var(--chrome-radius);
		padding: var(--space-6);
		box-shadow: var(--shadow-md);
	}

	.social-empty-state {
		text-align: center;
		padding: var(--space-8) var(--space-4);
		color: var(--tx2);
	}
	.social-empty-icon {
		font-size: 48px;
		display: block;
		margin-bottom: var(--space-2);
	}

	.social-log-day-nav {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		flex-wrap: wrap;
		margin-bottom: var(--form-row-gap);
	}

	.social-log-day-nav .day-nav-title {
		font-family: var(--sf);
		font-size: var(--text-2xl);
		line-height: 1.1;
		letter-spacing: -0.03em;
		flex: 1;
		min-width: 140px;
		margin: 0;
	}

	.social-log-day-nav-controls {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		flex-shrink: 0;
	}

	.soc-log-day-center {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--space-1);
	}

	.social-log-cal-error {
		color: var(--r400);
		font-size: var(--text-sm);
		margin: var(--space-2) 0 0;
	}

	.social-log-cal-actions {
		display: flex;
		gap: var(--space-2);
		margin-top: var(--space-2);
	}

	.social-history .toolbar-card {
		display: none;
	}

	.social-log-cal-title {
		font-size: var(--text-base);
		font-weight: 700;
		margin-bottom: var(--space-1);
	}

	.calendar-review-head {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		gap: var(--space-3);
		flex-wrap: wrap;
		padding: var(--space-3) var(--space-3) var(--space-2);
	}
	.calendar-review-head > div:first-child {
		min-width: 0;
		flex: 1 1 200px;
	}
	.calendar-review-actions {
		display: flex;
		gap: var(--space-2);
		flex-shrink: 0;
		align-items: flex-start;
		flex-wrap: wrap;
	}
	.social-log-cal-status {
		font-size: var(--text-sm);
		color: var(--tx2);
		margin: 0;
		word-break: break-word;
	}

	.social-log-pchip-row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1-5);
		margin-bottom: var(--space-3);
	}

	.social-log-session-pill {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1-5);
		border: 0.5px solid var(--bd2);
		background: var(--bg3);
		border-radius: var(--radius-pill);
		padding: var(--space-1) var(--space-2-5) var(--space-1) var(--space-1);
		font-size: var(--text-2xs);
		font-weight: 600;
		color: var(--tx2);
	}

	.social-log-session-pill-av {
		--social-av-bg: #8e8b84;
		width: 22px;
		height: 22px;
		border-radius: var(--radius-pill);
		background: var(--social-av-bg);
		color: #fff;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		font-weight: 600;
		font-size: var(--text-xs);
	}

	.social-log-add-chip {
		border: 0.5px solid var(--bd2);
		background: var(--bg3);
		border-radius: var(--radius-pill);
		width: 22px;
		height: 22px;
		padding: 0;
		font-size: var(--text-base);
		line-height: 1;
	}

	.social-log-day-card {
		padding: var(--space-3);
		border-radius: var(--chrome-radius);
	}

	.social-log-row-tools {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
	}

	.social-log-edit-btn {
		padding: var(--space-1) var(--space-3);
	}

	.social-log-session-subline {
		color: var(--tx3);
		font-size: var(--text-sm);
	}

	.interaction-card {
		border-radius: var(--surface-radius);
		padding: var(--space-3);
	}

	@media (max-width: 900px) {
		.social-log-layout,
		.people-layout,
		.toolbar-grid,
		.person-card-grid,
		.analytics-stats {
			grid-template-columns: 1fr;
		}

		.people-editor {
			position: static;
		}
	}

	/* Empty day hint (no card wrapper) */
	.social-log-day-empty {
		color: var(--tx3);
		font-size: 0.92rem;
		padding: var(--space-3) 0;
	}

	/* Session box — flat row style matching mood history list */
	.social-log-session-box {
		border-radius: 0;
		padding: var(--space-2-5) var(--space-1);
		border-bottom: 0.5px solid var(--bd);
	}
	.social-log-session-box:last-child {
		border-bottom: none;
	}
	.social-log-session-head {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		gap: var(--space-2);
		margin-bottom: var(--space-1);
	}
	.social-log-session-head-main {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1-5);
		align-items: center;
	}
	.social-log-session-meta-line {
		color: var(--tx3);
		font-size: var(--text-sm);
		margin-bottom: 2px;
	}
	.social-log-session-meta-line--tight {
		font-size: var(--text-xs);
		color: var(--tx3);
	}
	.social-log-session-note {
		font-size: var(--text-sm);
		color: var(--tx2);
		margin-top: var(--space-1);
	}
	.social-log-session-title {
		font-weight: 600;
		font-size: var(--text-sm);
		margin-top: var(--space-1);
	}

	/* Individual composer (matches old layout) */
	.social-log-session-box--individual-composer,
	.social-log-session-box--group-composer {
		padding: var(--space-3);
	}
	.social-log-field-label {
		font-size: var(--text-xs);
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--tx3);
		margin: var(--space-2) 0 var(--space-1);
	}
	.social-log-input {
		width: 100%;
		padding: var(--space-1-5) var(--space-2);
		border: 1px solid var(--bd2);
		border-radius: var(--surface-radius);
		background: var(--bg2);
		font-size: var(--text-sm);
		color: var(--tx1);
	}
	.indiv-person-scroll {
		max-height: 200px;
		overflow-y: auto;
		border: 1px solid var(--bd2);
		border-radius: var(--surface-radius);
		margin-bottom: var(--space-2);
	}
	.social-log-pick-btn {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		width: 100%;
		padding: var(--space-2) var(--space-3);
		border: none;
		background: transparent;
		text-align: left;
		font-size: var(--text-sm);
		cursor: pointer;
		transition: background 0.1s;
	}
	.social-log-pick-btn:hover {
		background: var(--bg3);
	}
	.social-log-pick-btn--on {
		background: var(--g100);
		font-weight: 600;
	}

	.social-log-rel-pill {
		display: inline-block;
		padding: 1px var(--space-2);
		border-radius: var(--radius-pill);
		font-size: var(--text-xs);
		font-weight: 600;
		background: var(--social-rel-bg, var(--bg3));
		color: var(--social-rel-fg, var(--tx2));
		flex-shrink: 0;
		white-space: nowrap;
	}
	.social-log-grid-2 {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--space-3);
	}

	.social-log-note-row {
		grid-column: 1 / -1;
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
	}

	/* Rating buttons (matches old .mrating-btn) */
	.mrating-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 32px;
		height: 32px;
		border: 1px solid var(--bd2);
		border-radius: var(--surface-radius);
		background: var(--bg2);
		font-size: var(--text-sm);
		font-weight: 600;
		cursor: pointer;
		transition:
			background 0.1s,
			border-color 0.1s;
	}
	.mrating-btn:hover {
		background: var(--bg3);
	}
	.mrating-btn.on {
		background: var(--g600);
		color: #fff;
		border-color: var(--g600);
	}

	/* Method/place chips (matches old .comm-chip) */
	.comm-chip {
		display: inline-flex;
		align-items: center;
		padding: var(--space-1) var(--space-3);
		border: 1px solid var(--bd2);
		border-radius: var(--surface-radius);
		background: var(--bg2);
		font-size: var(--text-sm);
		cursor: pointer;
		transition: background 0.1s;
	}
	.comm-chip:hover {
		background: var(--bg3);
	}
	.comm-chip.sel {
		background: var(--g600);
		color: #fff;
		border-color: var(--g600);
	}

	.social-log-place-name-row {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		margin-top: var(--space-1);
	}
	.social-log-place-name-input {
		flex: 1;
	}

	/* ── Group composer layout (matches old app) ── */
	.social-log-group-2col {
		display: grid;
		grid-template-columns: 1fr;
		gap: var(--space-3);
		margin-bottom: var(--space-3);
	}
	.social-log-group-people-col {
		min-width: 0;
	}
	.social-log-search-hint {
		display: block;
		color: var(--tx3);
		font-size: var(--text-2xs);
		margin-bottom: var(--space-1);
	}
	.social-log-selected-pills {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1);
		margin-bottom: var(--space-2);
	}
	.social-log-mode-tabs {
		margin-bottom: var(--space-3);
	}
	.social-log-selected-pill {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		padding: 2px var(--space-2);
		border-radius: var(--radius-pill);
		background: var(--bg3);
		border: 1px solid var(--bd2);
		font-size: var(--text-sm);
	}
	.social-log-pill-remove {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		border: none;
		background: none;
		color: var(--tx3);
		font-size: var(--text-base);
		cursor: pointer;
		padding: 0 2px;
		line-height: 1;
	}
	.social-log-pill-remove:hover {
		color: var(--red);
	}
	.text-inbox-chip-avatar {
		width: 18px;
		height: 18px;
		border-radius: var(--radius-pill);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		font-size: var(--text-xs);
		font-weight: 700;
		line-height: 1;
		color: #fff;
		flex-shrink: 0;
		background-color: var(--social-av-bg, #999);
	}
	.text-inbox-entry-avatar {
		background-color: var(--social-av-bg, #999);
	}
	.social-log-people-scroll {
		max-height: 200px;
		overflow-y: auto;
		border: 1px solid var(--bd2);
		border-radius: var(--surface-radius);
		margin-top: var(--space-1);
	}
	.social-log-pick-row {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		width: 100%;
		padding: var(--space-1-5) var(--space-2-5);
		border: none;
		border-bottom: 1px solid var(--bd);
		background: transparent;
		text-align: left;
		font-size: var(--text-sm);
		cursor: pointer;
		transition: background 0.1s;
	}
	.social-log-pick-row:last-child {
		border-bottom: none;
	}
	.social-log-pick-row:hover {
		background: var(--bg3);
	}
	.social-log-pick-name {
		font-weight: 500;
	}
	.social-log-rel-badge {
		display: inline-block;
		padding: 1px var(--space-2);
		border-radius: var(--radius-pill);
		font-size: var(--text-xs);
		font-weight: 600;
		background: color-mix(in srgb, var(--rel-c, var(--tx3)) 15%, transparent);
		color: var(--rel-c, var(--tx3));
		margin-left: auto;
	}
	.social-log-scroll-empty {
		padding: var(--space-3);
		text-align: center;
		color: var(--tx3);
		font-size: var(--text-sm);
	}
	.social-log-row-title-note {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--space-2);
		margin: var(--space-2) 0;
	}
	.social-log-inline-field {
		display: grid;
		gap: var(--space-1);
	}
	.social-log-inline-field input {
		width: 100%;
	}
	.social-log-place-row {
		display: flex;
		align-items: center;
		gap: var(--space-1);
		margin-top: var(--space-1);
	}
	.social-log-place-name-lbl {
		margin-left: var(--space-2);
		white-space: nowrap;
	}
	.social-log-place-name-input {
		flex: 1;
		min-width: 120px;
	}
	.comm-chip--compact {
		padding: 3px var(--space-2-5);
		font-size: var(--text-sm);
	}
	.social-log-hint {
		color: var(--tx3);
		font-size: var(--text-xs);
		font-style: italic;
	}

	/* fq50: 2-column day layout — logged sessions on the left, reach-out
	   prompts on the right. Order is reversed via grid-area so the
	   reach-out card (declared first in markup) renders on the right. */
	.social-day-grid {
		display: grid;
		grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr);
		grid-template-areas: 'main side';
		gap: var(--space-3);
		align-items: start;
	}
	.social-day-grid--single {
		grid-template-columns: minmax(0, 1fr);
		grid-template-areas: 'main';
	}
	.social-day-grid > .social-log-day-card {
		grid-area: main;
		min-width: 0;
	}
	.social-day-grid-side {
		grid-area: side;
		min-width: 0;
		position: sticky;
		top: var(--space-3);
	}
	@media (max-width: 900px) {
		.social-day-grid {
			grid-template-columns: minmax(0, 1fr);
			grid-template-areas:
				'side'
				'main';
		}
		.social-day-grid-side {
			position: static;
		}
	}

	/* Who could use a hello? */
	.social-reach-out-card {
		padding: var(--space-3);
		overflow: hidden;
	}
	.social-reach-out-header {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-2);
		margin-bottom: var(--space-3);
		flex-wrap: wrap;
	}
	.social-reach-out-card h3 {
		margin: 0;
		font-size: var(--text-base);
	}
	.social-reach-out-sub {
		color: var(--tx3);
		font-size: var(--text-sm);
		margin: 0;
	}
	.social-reach-out-row {
		min-width: 0;
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		align-items: center;
		column-gap: var(--space-2);
		padding: var(--space-1-5) 0;
	}
	.social-reach-out-profile-btn {
		align-self: center;
		background: none;
		border: none;
		padding: 0;
		cursor: pointer;
		display: flex;
		align-items: center;
		justify-content: center;
		border-radius: var(--radius-pill);
		transition: opacity 0.15s;
	}
	.social-reach-out-row + .social-reach-out-row {
		border-top: 1px solid var(--bd1);
	}
	.pa-av {
		--social-av-bg: #8e8b84;
		width: 28px;
		height: 28px;
		border-radius: var(--radius-pill);
		background: var(--social-av-bg);
		color: #fff;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		font-weight: 600;
		font-size: var(--text-xs);
		flex-shrink: 0;
		box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
	}
	.social-reach-out-name {
		font-weight: 600;
		font-size: var(--text-sm);
	}
	.social-reach-out-overdue {
		color: var(--r600, #c53030);
		font-size: var(--text-xs);
	}
	.social-reach-out-info {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 1px;
		min-width: 0;
		width: 100%;
	}
	.social-reach-out-meta {
		display: flex;
		align-items: center;
		gap: var(--space-1);
		flex-wrap: nowrap;
		min-width: 0;
		width: 100%;
		overflow: hidden;
	}
	/* app.css gives .social-log-rel-pill margin-left for inline name+pill rows;
	   reset here so the pill lines up under the name in the reach-out stack. */
	.social-reach-out-meta .social-log-rel-pill {
		margin-left: 0;
	}
	.social-reach-out-meta small {
		font-size: var(--text-xs);
		color: var(--tx3);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		min-width: 0;
	}
	.social-reach-out-name-line {
		display: flex;
		align-items: center;
		gap: var(--space-1-5);
		flex-wrap: nowrap;
		min-width: 0;
		overflow: hidden;
	}
	.social-reach-out-info small {
		font-size: var(--text-xs);
		color: var(--tx3);
	}
	.social-reach-out-actions .social-reach-out-action-btn {
		margin-left: 0;
	}
	.social-reach-out-log-btn {
		margin-left: auto;
		flex-shrink: 0;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-1-5);
		/* m6bb (vcas/no2c/btsm/wuys follow-up): rebuild the button so the
		   border definitely encloses both emoji and label.
		   - bigger vertical padding (--space-2-5) + min-height 40px gives
		     real headroom for emoji ascenders
		   - font-size --text-sm so the label is the same metric as the
		     emoji span and they sit on the same baseline
		   - line-height 1 with explicit centered flex prevents the inner
		     spans from inflating the row past the border */
		padding: var(--space-1-5) var(--space-2-5);
		min-height: 28px;
		border: 1px solid var(--bd2);
		border-radius: var(--radius-sm);
		background: transparent;
		font-size: var(--text-sm);
		line-height: 1.2;
		color: var(--tx2);
		cursor: pointer;
		white-space: nowrap;
		transition:
			background 0.15s,
			color 0.15s;
		align-self: center;
	}
	.social-reach-out-log-btn:hover {
		background: var(--bg3);
		color: var(--tx);
	}
	.social-reach-out-profile-btn:hover {
		opacity: 0.8;
	}
	.social-reach-out-profile-btn:active {
		opacity: 0.9;
	}
	.social-reach-out-name-link {
		appearance: none;
		-webkit-appearance: none;
		background: none;
		border: none;
		margin: 0;
		padding: 0;
		font-weight: 600;
		font-size: var(--text-sm);
		cursor: pointer;
		color: var(--tx);
		transition: color 0.15s;
		display: block;
		width: 100%;
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		min-width: 0;
		text-align: left;
	}
	.social-reach-out-name-link:hover {
		color: var(--g400);
	}
	.social-reach-out-actions {
		display: inline-flex;
		align-items: center;
		justify-content: flex-end;
		gap: var(--space-1);
		flex-shrink: 0;
		align-self: center;
	}
	.social-reach-out-action-btn {
		box-sizing: border-box;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 2px;
		flex: 0 0 auto;
		width: 3.5rem;
		padding: 2px var(--space-1);
		min-height: 24px;
		border: 1px solid var(--bd2);
		border-radius: var(--radius-sm);
		background: transparent;
		font-size: var(--text-xs);
		line-height: 1.2;
		color: var(--tx2);
		cursor: pointer;
		white-space: nowrap;
		transition:
			background 0.15s,
			color 0.15s;
	}
	@media (max-width: 360px) {
		.social-reach-out-row {
			grid-template-columns: auto minmax(0, 1fr);
			grid-template-areas:
				'avatar info'
				'avatar actions';
			row-gap: var(--space-1);
		}
		.social-reach-out-profile-btn {
			grid-area: avatar;
			align-self: start;
		}
		.social-reach-out-info {
			grid-area: info;
		}
		.social-reach-out-actions {
			grid-area: actions;
			width: 100%;
		}
	}
	.social-reach-out-action-btn:hover {
		background: var(--bg3);
		color: var(--tx);
	}
	/* btsm: vcas tried to fix emoji clipping with line-height/min-height,
	   but the box still looked like it surrounded only the text — emoji
	   glyphs sat below the baseline so visually they leaked under the
	   border. Wrap emoji + label in spans, give the emoji its own
	   inline-flex box and explicit line-height: 1, so both children
	   share one tight container that the border clearly encloses. */
	.social-reach-out-action-btn .social-reach-out-btn-emoji,
	.social-reach-out-log-btn .social-reach-out-btn-emoji {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		font-size: var(--text-xs);
		line-height: 1;
		height: auto;
	}
	.social-reach-out-action-btn .social-reach-out-btn-label,
	.social-reach-out-log-btn .social-reach-out-btn-label {
		display: inline-flex;
		align-items: center;
		line-height: 1.25;
		height: auto;
	}

	/* Quick-pick person chips (matches old .pchip) */
	.pchip {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1-5);
		border: 1px solid var(--bd2);
		background: var(--bg3);
		border-radius: var(--radius-pill);
		padding: var(--space-1) var(--space-3) var(--space-1) var(--space-1);
		font-size: var(--text-sm);
		font-weight: 600;
		color: var(--tx2);
		cursor: pointer;
	}
	.pchip.sel {
		border-color: var(--bd2);
		background: var(--bg3);
		opacity: 0.6;
	}
	.pchip--unmatched {
		opacity: 0.65;
		cursor: pointer;
		border-style: dashed;
	}
	.pchip--unmatched:hover {
		opacity: 1;
		background: var(--bg3);
	}
	.pchip--expand-toggle {
		padding: var(--space-1) var(--space-2-5);
		font-size: var(--text-base);
		font-weight: 700;
		color: var(--tx3);
	}

	/* Upcoming important dates */
	.social-upcoming-dates-card {
		padding: var(--space-4);
		margin-bottom: var(--space-3);
	}
	.social-upcoming-title {
		font-family: var(--sf);
		font-size: var(--text-md);
		font-weight: 500;
		letter-spacing: -0.02em;
		color: var(--tx);
		margin-bottom: var(--space-3);
	}
	.social-upcoming-row {
		display: flex;
		align-items: center;
		gap: var(--space-2-5);
		padding: var(--space-2);
		border-radius: var(--radius-md);
		margin: 0 calc(-1 * var(--space-2));
		transition: background 0.12s ease;
		cursor: pointer;
	}
	.social-upcoming-row:hover {
		background: var(--bg2);
	}
	.social-upcoming-row--urgent {
		background: color-mix(in srgb, var(--g50, #f0fdf4) 60%, transparent);
		border-left: 2px solid var(--g400, #4ade80);
		padding-left: var(--space-3);
		margin-left: calc(-1 * var(--space-3));
	}
	.social-upcoming-info {
		flex: 1;
		min-width: 0;
	}
	.social-upcoming-who {
		font-size: var(--text-sm-md);
		font-weight: 500;
		color: var(--tx);
		display: flex;
		align-items: center;
		gap: var(--space-1-5);
		flex-wrap: wrap;
	}
	.social-upcoming-event {
		font-size: var(--text-2xs);
		color: var(--tx3);
		font-weight: 400;
	}
	.social-upcoming-when {
		font-size: var(--text-2xs);
		color: var(--tx3);
		margin-top: 1px;
	}
	.social-upcoming-recreate-btn {
		display: inline-block;
		margin-top: var(--space-1);
		font-size: var(--text-2xs);
		font-weight: 600;
		color: var(--b600);
		background: var(--b50);
		border: 1px solid var(--b400);
		border-radius: var(--radius-pill);
		padding: 2px 9px;
		cursor: pointer;
		transition: background 0.1s;
	}
	.social-upcoming-recreate-btn:hover {
		background: color-mix(in srgb, var(--b50) 80%, var(--b400));
	}
	.social-upcoming-days-pill {
		display: inline-flex;
		align-items: center;
		padding: 2px 9px;
		border-radius: var(--radius-pill);
		font-size: var(--text-2xs);
		font-weight: 600;
		background: var(--bg2);
		color: var(--tx2);
		flex-shrink: 0;
	}
	.social-upcoming-days-pill--urgent {
		background: color-mix(in srgb, var(--g400, #4ade80) 14%, transparent);
		color: var(--g700, #15803d);
		border: 0.5px solid color-mix(in srgb, var(--g400, #4ade80) 40%, transparent);
	}

	/* Individual composer: selected person display */
	.indiv-picked-person {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		padding: var(--space-2) var(--space-3);
		border: 1px solid var(--bd2);
		border-radius: var(--surface-radius);
		background: var(--bg2);
		margin-bottom: var(--space-2);
	}
	.indiv-picked-name {
		font-weight: 600;
		font-size: var(--text-sm);
	}
	.indiv-picked-change {
		margin-left: auto;
		padding: 2px var(--space-2-5);
		font-size: var(--text-xs);
	}

	/* Clickable session card body */
	.social-log-session-head-btn {
		all: unset;
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1-5);
		align-items: center;
		cursor: pointer;
		flex: 1;
		min-width: 0;
	}
	.social-log-session-head-btn:hover .social-log-session-pill {
		background: var(--bg2);
	}
	.social-log-session-body-btn {
		all: unset;
		display: block;
		width: 100%;
		text-align: left;
		cursor: pointer;
		border-radius: var(--radius-sm, 4px);
	}
	.social-log-session-body-btn:hover {
		background: var(--bg2);
	}

	/* Ensure flex children can truncate */
	.person-card-body,
	.social-log-session-head-main,
	.social-upcoming-info {
		min-width: 0;
	}

	/* Truncate long names */
	.person-card-name,
	.social-log-pick-name,
	.social-reach-out-name,
	.indiv-picked-name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	/* Prevent horizontal overflow on cards */
	.person-card,
	.social-log-session-box,
	.card {
		overflow: hidden;
	}

	/* Notes/descriptions should wrap */
	.social-log-session-note,
	.person-card-touch {
		word-wrap: break-word;
		overflow-wrap: break-word;
	}

	/* All People search bar */
	.social-log-people-search-wrap {
		position: relative;
		margin-bottom: var(--space-3);
	}
	.social-log-people-search-icon {
		position: absolute;
		left: 12px;
		top: 50%;
		transform: translateY(-50%);
		color: var(--tx3);
		pointer-events: none;
		display: flex;
		align-items: center;
	}
	.social-log-people-search-input {
		width: 100%;
		padding: 9px 36px;
		border-radius: var(--radius-pill);
		border: 1px solid var(--bd2);
		background: var(--bg2);
		font-size: var(--text-sm);
		color: var(--tx);
		box-sizing: border-box;
	}
	.social-log-people-search-input:focus {
		outline: none;
		border-color: var(--g400);
		box-shadow: var(--shadow-focus);
	}
	.social-log-people-search-clear {
		position: absolute;
		right: 8px;
		top: 50%;
		transform: translateY(-50%);
		border: none;
		background: none;
		color: var(--tx3);
		cursor: pointer;
		padding: var(--space-1) var(--space-1-5);
		font-size: var(--text-base);
		line-height: 1;
		border-radius: var(--radius-pill);
	}
	.social-log-people-search-clear:hover {
		color: var(--tx);
		background: var(--bg3);
	}

	/* Small avatar variant for upcoming dates */
	.pa-av--sm {
		width: 24px;
		height: 24px;
		font-size: var(--text-xs);
		flex-shrink: 0;
	}
	.pa-av--tint {
		background: var(--pa-av-bg, #8e8b84);
	}

	/* ─── Quiet people section ─────────────────────────────────────────────── */
	.pa-quiet {
		padding-bottom: 18px;
	}
	.pa-quiet-grid {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--space-1, 4px);
		margin-top: var(--space-2, 8px);
	}
	.pa-quiet-chip {
		display: flex;
		flex-direction: row;
		align-items: center;
		justify-content: space-between;
		padding: var(--space-2, 8px) var(--space-3, 12px);
		background: var(--bg2);
		border: 0.5px solid var(--bd);
		border-radius: var(--radius-sm, 8px);
		width: 100%;
		box-sizing: border-box;
		gap: var(--space-3, 12px);
	}
	.pa-quiet-chip--over {
		border-color: rgba(226, 75, 74, 0.4);
		background: rgba(226, 75, 74, 0.05);
	}
	.pa-quiet-chip--over .pa-quiet-chip-meta {
		color: rgba(200, 60, 60, 0.8);
	}
	.pa-quiet-chip-main {
		display: flex;
		align-items: center;
		gap: var(--space-2, 8px);
		flex: 1;
		min-width: 0;
	}
	.pa-quiet-chip-body {
		display: flex;
		flex-direction: column;
		gap: 1px;
		min-width: 0;
		flex: 1;
	}
	.pa-quiet-chip-name {
		font-size: var(--text-sm, 13px);
		font-weight: 600;
		color: var(--tx);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.pa-quiet-chip-meta {
		font-size: var(--text-xs, 11px);
		color: var(--tx3);
		white-space: nowrap;
	}
	.pa-quiet-chip-actions {
		display: flex;
		gap: var(--space-2, 8px);
		flex-shrink: 0;
	}
	.pa-quiet-action {
		flex: 1;
		padding: 5px var(--space-3-5);
		font-size: var(--text-xs);
		font-weight: 500;
		font-family: var(--ss);
		color: var(--tx2);
		background: var(--bg2);
		border: 0.5px solid var(--bd2);
		border-radius: var(--radius-full, 999px);
		cursor: pointer;
		text-align: center;
		transition:
			background 0.12s,
			color 0.12s,
			border-color 0.12s;
	}
	.pa-quiet-action:hover {
		background: var(--bg2);
		color: var(--tx);
		border-color: var(--bd2);
	}
	.pa-quiet-action--log {
		color: var(--g600);
		font-weight: 600;
		background: var(--g50);
		border-color: color-mix(in srgb, var(--g400) 40%, var(--bd2));
	}
	.pa-split-toggle {
		display: block;
		width: 100%;
		max-width: 220px;
		box-sizing: border-box;
		margin: var(--space-2, 8px) auto 0;
		padding: var(--space-2) var(--space-3);
		font-family: inherit;
		font-size: var(--text-2xs);
		font-weight: 600;
		color: var(--tx);
		background: var(--bg3);
		border: 0.5px solid var(--bd2);
		border-radius: var(--radius-pill);
		cursor: pointer;
		transition:
			background 0.12s,
			border-color 0.12s,
			color 0.12s;
	}
	.pa-split-toggle:hover {
		background: var(--bg2);
		border-color: var(--g400);
		color: var(--g600);
	}
	.pa-rel-hint {
		font-size: var(--text-2xs);
		color: var(--tx3);
		line-height: 1.45;
		margin-top: -var(--space-1);
		margin-bottom: var(--space-1-5);
	}
	.pa-rel-hint--mt6 {
		margin-top: var(--space-1-5);
	}

	/* ─── Relationship mix bars ────────────────────────────────────────────── */
	.pa-bar-row {
		display: flex;
		align-items: center;
		gap: var(--space-1-5);
		margin-bottom: 5px;
	}
	.pa-bar-name {
		width: 90px;
		font-size: var(--text-2xs);
		font-weight: 500;
		text-align: right;
		flex-shrink: 0;
	}
	.pa-bar-track {
		flex: 1;
		height: 12px;
		background: var(--bg2);
		border-radius: 4px;
		overflow: hidden;
	}
	.pa-bar-fill {
		height: 100%;
		background: var(--pa-bar-bg, var(--g400, #4f7f1c));
		border-radius: 4px;
		transition: width 0.3s;
	}
	.pa-bar-n {
		width: 28px;
		font-size: var(--text-2xs);
		font-weight: 600;
		text-align: right;
	}
	.pa-bar-pct {
		width: 32px;
		font-size: var(--text-xs);
		color: var(--tx3);
	}

	/* ─── Activity sparkline ───────────────────────────────────────────────── */
	.pa-spark-wrap {
		position: relative;
		padding: var(--space-1) 0 2px;
	}
	.pa-spark-bars {
		display: flex;
		align-items: flex-end;
		gap: 1px;
		height: 44px;
	}
	.pa-spark-cell {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: flex-end;
		justify-content: center;
	}
	.pa-spark-bar {
		width: 100%;
		max-width: 10px;
		background: linear-gradient(180deg, var(--g400, #4f7f1c) 0%, var(--g600, #2f5610) 100%);
		border-radius: 2px 2px 0 0;
		transition: height 0.2s;
	}
	.pa-spark-bar--none {
		background: var(--bg2);
		height: 2px !important;
	}
	.pa-spark-avg-line {
		position: absolute;
		left: 0;
		right: 0;
		border-top: 1px dashed var(--tx3);
		opacity: 0.4;
	}
	.pa-spark-meta {
		display: flex;
		justify-content: space-between;
		font-size: var(--text-xs);
		color: var(--tx3);
		margin-top: 3px;
		text-transform: uppercase;
		letter-spacing: 0.04em;
	}

	/* ─── Channel mix (Patterns tab) ───────────────────────────────────────── */
	.pa-mix {
		display: flex;
		height: 14px;
		border-radius: 4px;
		overflow: hidden;
		margin-bottom: var(--space-1-5);
	}
	.pa-mix-s {
		min-width: 2px;
	}
	.pa-mix-s--saw {
		background: var(--g400);
	}
	.pa-mix-s--call {
		background: var(--p400);
	}
	.pa-mix-s--text {
		background: #9b59b6;
	}
	.pa-mix-leg {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2-5);
		font-size: var(--text-xs);
		color: var(--tx2);
		margin-bottom: var(--space-2-5);
	}
	.pa-mix-dot {
		display: inline-block;
		width: 8px;
		height: 8px;
		border-radius: 50%;
		margin-right: 3px;
		vertical-align: middle;
	}
	.pa-mix-dot--saw {
		background: var(--g400);
	}
	.pa-mix-dot--called {
		background: var(--p400);
	}
	.pa-mix-dot--texted {
		background: #9b59b6;
	}

	/* Communication cards */
	.pa-comm-cards {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: var(--space-2);
		margin-bottom: var(--space-2-5);
	}
	.pa-comm-card {
		background: var(--bg2);
		border-radius: var(--radius-md);
		padding: var(--space-2-5);
		text-align: center;
	}
	.pa-comm-card--empty {
		opacity: 0.5;
	}
	.pa-comm-card-ic {
		font-size: var(--text-lg);
		margin-bottom: 3px;
	}
	.pa-comm-card-n {
		font-size: 22px;
		font-weight: 700;
		font-family: var(--sf);
		line-height: 1.1;
	}
	.pa-comm-card-lbl {
		font-size: var(--text-xs);
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.2px;
		color: var(--tx2);
		margin-bottom: var(--space-1);
		font-family: var(--ss);
	}
	.pa-comm-card-sub {
		font-size: var(--text-xs);
		color: var(--tx3);
		margin-bottom: 3px;
		font-family: var(--ss);
	}
	.pa-mini-bar {
		height: 4px;
		background: var(--bg3);
		border-radius: 2px;
		overflow: hidden;
	}
	.pa-mini-bar__fill {
		height: 100%;
		background: var(--g400);
		border-radius: 2px;
	}

	/* Insight text */
	.pa-insight {
		font-size: var(--text-2xs);
		color: var(--tx2);
		line-height: 1.45;
		padding: var(--space-1-5) var(--space-2);
		border-radius: 6px;
		background: var(--bg2);
		font-family: var(--ss);
	}
	.pa-insight--compact {
		margin-bottom: var(--space-2-5);
	}
	.pa-insight--warn {
		background: var(--a50);
		color: var(--a700);
		margin-top: var(--space-1-5);
	}

	/* Places */
	.pa-places-list {
		margin-top: var(--space-1-5);
	}
	.pa-place-row {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--space-3);
		margin-bottom: var(--space-2-5);
	}
	.pa-place-row:last-child {
		margin-bottom: 0;
	}
	.pa-place-name {
		flex: 1;
		min-width: 0;
		font-size: var(--text-sm);
		font-weight: 600;
		color: var(--tx);
		line-height: 1.4;
		word-wrap: break-word;
		overflow-wrap: anywhere;
	}
	.pa-place-meta {
		flex-shrink: 0;
		font-size: var(--text-xs);
		color: var(--tx3);
		text-align: right;
		line-height: 1.4;
		max-width: min(48%, 11rem);
	}
	@media (max-width: 420px) {
		.pa-place-meta {
			max-width: 40%;
		}
	}

	/* People analytics: use inherited app font, not --ss */

	.people-analytics-card .pa-title {
		font-size: var(--text-lg);
		font-weight: 600;
		letter-spacing: 0;
		color: var(--tx);
	}

	.pa-section--locations .pa-kpi-grid {
		align-items: stretch;
	}

	.pa-section--locations .pa-kpi {
		text-align: center;
	}

	.pa-sec-h--sm {
		font-size: var(--text-xs);
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.5px;
		color: var(--tx2);
		margin-bottom: 9px;
	}

	/* Split layout for Highest-rated / Cadence */
	.pa-split {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--space-3);
	}
	.pa-split-col {
		min-width: 0;
	}
	.pa-split-body {
		margin-top: var(--space-1-5);
	}
	.pa-split-empty {
		font-size: var(--text-2xs);
		color: var(--tx3);
		padding: var(--space-2) 0;
	}

	@media (max-width: 600px) {
		.pa-comm-cards {
			grid-template-columns: 1fr;
		}
		.pa-bar-name {
			width: 70px;
		}
		.pa-split {
			grid-template-columns: 1fr;
		}
	}

	/* ─── Met-through search combobox ─────────────────────────────────────── */
	.met-through-container {
		display: flex;
		align-items: stretch;
		gap: 5px;
		flex-wrap: nowrap;
	}
	.met-through-container .text-link {
		align-self: center;
	}
	.input-met-through {
		flex: 1;
		min-width: 0;
	}
	.met-through-dropdown {
		position: absolute;
		left: 0;
		right: 0;
		top: 100%;
		background: var(--bg);
		border: 1px solid var(--bd);
		border-radius: var(--radius-sm, 8px);
		max-height: 200px;
		overflow-y: auto;
		margin-top: 2px;
		z-index: 10;
		box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
	}
	.met-through-option {
		display: block;
		width: 100%;
		padding: 7px var(--space-3);
		font-size: var(--text-sm-md);
		text-align: left;
		background: none;
		border: none;
		cursor: pointer;
		color: var(--tx);
	}
	.met-through-option:hover {
		background: var(--bg2);
	}
	.met-through-option.sel {
		background: var(--bg3);
		font-weight: 600;
	}
	.goal-suggestion {
		font-size: var(--text-2xs);
		color: var(--tx3);
	}
	.ui-btn-compact {
		padding: 1px var(--space-1-5);
		font-size: var(--text-2xs);
	}

	.person-letter-compose-head {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		gap: var(--space-3);
		flex-wrap: wrap;
	}
	.person-letter-compose-title {
		font-weight: 700;
		font-size: var(--text-base);
	}
	.person-letter-compose-copy {
		font-size: var(--text-sm);
		color: var(--tx2);
		margin-top: 2px;
	}
	.person-letter-guidance {
		padding: var(--space-3);
		border-radius: var(--radius-md);
		background: var(--bg3);
		font-size: var(--text-sm);
		margin-top: var(--space-2);
	}
	.person-letter-guidance-empty {
		color: var(--tx3);
		font-style: italic;
	}
	.person-letter-guidance-ok {
		color: var(--g600);
	}

	/* vCard import wizard */
	.modal-overlay {
		position: fixed;
		inset: 0;
		background: rgba(0, 0, 0, 0.5);
		display: flex;
		align-items: center;
		justify-content: center;
		z-index: 1000;
		padding: var(--space-4);
	}
	.modal-content {
		background: var(--bg);
		border-radius: var(--radius-lg);
		padding: var(--space-5);
		max-width: 520px;
		width: 100%;
		max-height: 80vh;
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		box-shadow: 0 20px 60px rgba(0, 0, 0, 0.2);
	}
	.vcard-wizard-head {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
	}
	.vcard-wizard-head h3 {
		margin: 0 0 2px;
		font-size: var(--text-base);
		font-weight: 700;
	}
	.ci-step-indicator {
		font-size: 11px;
		color: var(--tx2);
	}
	.ci-card {
		padding: 12px 14px;
		margin-bottom: 4px;
	}
	.ci-card--scroll {
		overflow-y: auto;
		max-height: min(340px, 45vh);
	}
	.ci-privacy-note {
		font-size: 12px;
		line-height: 1.45;
		margin: 8px 0;
	}
	.ci-hint {
		font-size: 11px;
		color: var(--tx2);
		line-height: 1.45;
		margin: 0 0 6px;
	}
	.ci-loading {
		font-size: 12px;
		color: var(--tx2);
		margin-top: 8px;
		font-style: italic;
	}
	.ci-error {
		font-size: 12px;
		color: var(--r600, #c0392b);
		margin-top: 8px;
	}
	.ci-warn {
		font-size: var(--text-sm);
		color: var(--tx);
		background: color-mix(in srgb, var(--a50, #fff8e1) 80%, transparent);
		border: 0.5px solid var(--a400, #ffa000);
		border-radius: var(--radius-sm);
		padding: var(--space-2) var(--space-3);
	}
	.ci-parse-summary {
		font-size: 12px;
		margin-top: 10px;
	}
	.contacts-import-howto {
		border: 0.5px solid var(--bd2, var(--bd));
		border-radius: 8px;
		margin: 8px 0;
		font-size: 12px;
	}
	.contacts-import-howto summary {
		padding: 8px 10px;
		cursor: pointer;
		font-weight: 600;
		list-style: none;
		user-select: none;
	}
	.contacts-import-howto summary::-webkit-details-marker {
		display: none;
	}
	.contacts-import-howto__body {
		padding: 0 10px 10px;
		color: var(--tx2);
		line-height: 1.5;
	}
	.contacts-import-howto__body p {
		margin: 0 0 6px;
	}
	.contacts-import-howto__body p:last-child {
		margin-bottom: 0;
	}
	.ci-toggle-row {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 13px;
	}
	.ci-toggle-hint {
		font-size: 11px;
		color: var(--tx2);
		margin-left: 24px;
	}
	.ci-select-btns {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
		margin: 8px 0;
	}
	.ci-candidate-list {
		overflow: auto;
		max-height: min(240px, 35vh);
		border: 0.5px solid var(--bd2, var(--bd));
		border-radius: 8px;
		padding: 8px;
	}
	.ci-candidate-row {
		display: flex;
		align-items: flex-start;
		gap: 8px;
		padding: 6px 4px;
		border-bottom: 0.5px solid var(--bd2, var(--bd));
		font-size: 12px;
	}
	.ci-candidate-row:last-child {
		border-bottom: none;
	}
	.ci-impact {
		font-size: 12px;
		margin: 10px 0 0;
	}
	.ci-badge-row {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin-bottom: 12px;
	}
	.ci-badge {
		font-size: 11px;
		padding: 4px 8px;
		border-radius: 6px;
		background: var(--bg2);
		border: 0.5px solid var(--bd);
	}
	.ci-radio-group {
		display: flex;
		flex-direction: column;
		gap: 6px;
		font-size: 13px;
	}
	.ci-dup-card {
		padding: 10px 12px;
		margin-bottom: 10px;
		background: var(--bg2);
	}
	.ci-dup-title {
		font-size: 12px;
		font-weight: 600;
		margin-bottom: 6px;
	}
	.ci-muted {
		font-size: 11px;
		color: var(--tx2);
	}
	.ci-summary-list {
		font-size: 12px;
		margin: 8px 0;
		padding-left: 18px;
		line-height: 1.5;
	}
	.ci-footer {
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding-top: 12px;
		border-top: 0.5px solid var(--bd2, var(--bd));
		gap: 8px;
		flex-wrap: wrap;
		margin-top: auto;
	}
	.ci-footer-right {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
	}
	.calendar-review-add-session {
		margin-top: var(--space-2);
		font-size: var(--text-sm);
	}
	.calendar-review-event {
		padding: var(--space-2) var(--space-3);
		border-bottom: 1px solid var(--bd);
	}
	.calendar-review-event-head {
		display: flex;
		flex-direction: column;
		gap: 2px;
		width: 100%;
		text-align: left;
		background: none;
		border: none;
		padding: 0;
		margin: 0;
		cursor: pointer;
		font-family: var(--ss);
		color: inherit;
	}
	.calendar-review-event-head:hover {
		opacity: 0.8;
	}
	.calendar-review-event-head--static {
		cursor: default;
	}
	.calendar-review-event-head--static:hover {
		opacity: 1;
	}
	.calendar-review-event-people-hint {
		font-size: var(--text-xs);
		color: var(--tx3);
		margin-top: var(--space-1);
	}
	.calendar-review-event--expanded {
		background: color-mix(in srgb, var(--b50) 30%, transparent);
		border-radius: var(--radius-sm);
	}
	.calendar-review-event-title {
		font-weight: 600;
		font-size: var(--text-base);
		word-break: break-word;
	}
	.calendar-review-event-when,
	.calendar-review-event-cal {
		font-size: var(--text-sm);
		color: var(--tx2);
		word-break: break-word;
	}
	.calendar-review-name-chips {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1);
		margin-top: var(--space-1);
	}
	.calendar-review-name-chips .pchip {
		font-weight: 400;
		font-size: var(--text-xs);
		padding: 3px var(--space-2);
		border: 1px solid var(--bd2);
		background: var(--bg2);
		color: var(--tx2);
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
	}
	.pchip-ini {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 18px;
		height: 18px;
		border-radius: 50%;
		background: var(--social-av-bg, var(--bd2));
		color: #fff;
		font-size: 9px;
		font-weight: 600;
		font-family: var(--ss);
		flex-shrink: 0;
		line-height: 1;
	}
	.calendar-review-name-chips .pchip.sel {
		opacity: 0.55;
		text-decoration: line-through;
	}
	.calendar-review-name-chips .pchip--checked {
		border-color: var(--b400);
		background: color-mix(in srgb, var(--b50) 60%, transparent);
		color: var(--b700);
	}
	.calendar-review-empty {
		font-size: var(--text-sm);
		color: var(--tx2);
		padding: var(--space-2) var(--space-3);
	}
	.calendar-review-loading-msg {
		font-size: var(--text-sm);
		color: var(--tx2);
		padding: var(--space-2) var(--space-3);
	}
	.calendar-review-window-hint {
		font-size: var(--text-sm);
		color: var(--tx3);
		margin-bottom: var(--space-2);
		padding: 0 var(--space-3);
	}

	/* soc-history-subtabs (2c6h) — sticky so it stays accessible when scrolling past the calendar */
	.soc-history-subtabs {
		display: flex;
		gap: var(--space-1-5);
		margin-bottom: var(--space-3);
		position: -webkit-sticky;
		position: sticky;
		top: var(--shell-sidebar-sticky-top);
		z-index: 11;
		scroll-margin-top: var(--shell-sticky-scroll-margin);
		/* 6rcw/smqq/2416: solid bg prevents pointer-event issues on iOS Safari sticky elements.
	   transform:translateZ(0) removed — GPU compositing layer can break touch routing on iOS. */
		background: var(--bg);
		overflow: visible;
	}

	/* Social History Log (2c6h) */
	.soc-hist-log {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
	}
	.soc-hist-date-section {
		background: var(--card);
		border-radius: var(--radius-md);
		padding: var(--space-3);
		border: 0.5px solid var(--bd2);
	}
	.soc-hist-date-head {
		font-size: var(--text-sm);
		font-weight: 600;
		color: var(--tx2);
		margin-bottom: var(--space-2);
	}
	.soc-hist-date-counts {
		font-weight: 400;
		color: var(--tx3);
		font-size: var(--text-xs);
		margin-left: var(--space-1-5);
	}
	.soc-hist-session {
		margin-bottom: var(--space-2);
	}
	.soc-hist-session:last-child {
		margin-bottom: 0;
	}
	.soc-hist-session--group {
		background: color-mix(in srgb, var(--b50) 30%, transparent);
		border-radius: var(--radius-sm);
		padding: var(--space-2);
	}
	.soc-hist-group-name {
		font-size: var(--text-sm);
		font-weight: 600;
		color: var(--tx2);
		margin-bottom: var(--space-1);
	}
	.soc-hist-row {
		display: flex;
		align-items: flex-start;
		gap: var(--space-2);
		font-size: var(--text-sm);
		padding: var(--space-1) 0;
	}
	.soc-hist-type {
		flex-shrink: 0;
		width: var(--space-4);
		text-align: center;
	}
	.soc-hist-name {
		font-weight: 500;
		color: var(--tx1);
		flex-shrink: 0;
	}
	.soc-hist-rating {
		color: var(--b400);
		flex-shrink: 0;
		font-size: var(--text-xs);
	}
	.soc-hist-note {
		color: var(--tx3);
		font-size: var(--text-sm);
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	/* Person Insights section (pkv7) */
	.person-insights {
		padding: var(--space-1-5) var(--space-3) var(--space-3);
	}
	.person-insights-disclosure {
		display: flex;
		align-items: center;
		gap: var(--space-1-5);
		background: none;
		border: none;
		padding: var(--space-1-5) var(--space-2);
		margin-bottom: var(--space-1);
		cursor: pointer;
		font-family: var(--ss);
		font-size: var(--text-xs);
		font-weight: 600;
		color: var(--tx2);
		text-transform: uppercase;
		letter-spacing: 0.06em;
		border-radius: var(--radius-sm);
		transition: background 0.15s;
	}
	.person-insights-disclosure:hover {
		background: color-mix(in srgb, var(--bd1) 40%, transparent);
		color: var(--tx);
	}
	.person-insights-disclosure-icon {
		font-size: var(--text-2xs);
		line-height: 1;
		transition: transform 0.15s;
	}
	.person-insights-blurb {
		font-size: var(--text-sm);
		color: var(--tx2);
		background: color-mix(in srgb, var(--a50) 22%, var(--card));
		border-radius: var(--radius-md);
		padding: var(--space-3);
		margin-bottom: var(--space-3);
		line-height: 1.6;
		border: 0.5px solid color-mix(in srgb, var(--a200) 35%, var(--bd));
		border-left: 3px solid var(--a400);
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		box-shadow: var(--shadow-sm);
	}
	.person-insights-about-item {
		display: flex;
		align-items: flex-start;
		gap: var(--space-2);
	}
	.person-insights-about-icon {
		flex-shrink: 0;
		font-size: var(--text-sm);
		line-height: 1.6;
	}
	.person-insights-about-text {
		font-size: var(--text-sm);
		line-height: 1.6;
		color: var(--tx);
	}
	.person-insights-blurb-line {
		padding: var(--space-1) 0;
		border-bottom: 0.5px solid color-mix(in srgb, var(--bd2) 70%, transparent);
	}
	.person-insights-blurb-line:last-child {
		border-bottom: none;
		padding-bottom: 0;
	}
	.person-insights-narrative {
		margin-bottom: var(--space-3);
	}
	.person-insights-narrative-item {
		display: flex;
		align-items: flex-start;
		gap: var(--space-2);
		padding: var(--space-1-5) var(--space-2-5);
		background: color-mix(in srgb, var(--g50, #f0fdf4) 25%, var(--card));
		border-radius: var(--radius-pill);
		border: 0.5px solid color-mix(in srgb, var(--g200, #bbf7d0) 60%, transparent);
	}
	.person-insights-narrative-body {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: var(--space-1);
	}
	.person-insights-narrative-icon {
		font-size: var(--text-sm);
		line-height: 1.5;
		flex-shrink: 0;
	}
	.person-insights-narrative-chip {
		font-size: var(--text-xs);
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--g700, #15803d);
	}
	.person-insights-narrative-text {
		font-size: var(--text-xs);
		color: var(--tx2);
		line-height: 1.5;
	}
	/* Personality chip-bubble UI (7xc6) */
	.personality-chip-row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1-5);
		margin-bottom: var(--space-2);
	}
	.personality-chip {
		display: flex;
		align-items: center;
		gap: var(--space-1);
		font-size: var(--text-xs);
		font-weight: 600;
		padding: var(--space-1) var(--space-2-5);
		border-radius: var(--radius-pill);
		border: 1px solid var(--bd2);
		background: var(--bg3);
		color: var(--tx2);
		cursor: pointer;
		transition:
			background 0.12s,
			color 0.12s,
			border-color 0.12s;
	}
	.personality-chip:hover {
		background: var(--bg4, var(--bg2));
		border-color: var(--g400, var(--b400));
		color: var(--tx1);
	}
	.personality-chip--active {
		background: color-mix(in srgb, var(--g400) 15%, var(--card));
		border-color: var(--g400);
		color: var(--g700, #166534);
	}
	.personality-chip-detail {
		background: color-mix(in srgb, var(--g50, #f0fdf4) 30%, var(--card));
		border: 0.5px solid color-mix(in srgb, var(--g300, #86efac) 50%, transparent);
		border-radius: var(--radius-md);
		padding: var(--space-2-5) var(--space-3);
		margin-top: var(--space-1);
	}
	.personality-chip-detail-row {
		padding-top: var(--space-2);
		margin-top: var(--space-2);
		border-top: 0.5px solid color-mix(in srgb, var(--g300, #86efac) 35%, transparent);
	}
	.personality-chip-detail-row:first-child {
		padding-top: 0;
		margin-top: 0;
		border-top: none;
	}
	.personality-chip-detail-head {
		display: flex;
		align-items: center;
		gap: var(--space-1-5);
		margin-bottom: var(--space-1-5);
	}
	.personality-chip-detail-head strong {
		font-size: var(--text-xs);
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--g700, #15803d);
	}
	.personality-chip-detail-text {
		font-size: var(--text-xs);
		color: var(--tx2);
		line-height: 1.6;
		margin: 0;
	}
	.person-insights-trait-row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		margin-bottom: var(--space-3);
	}
	.person-insights-trait-chip {
		font-size: var(--text-xs);
		background: var(--bg3);
		border-radius: var(--radius-pill);
		padding: var(--space-1) var(--space-2-5);
		color: var(--tx2);
		border: 0.5px solid var(--bd);
	}
	.person-insights-trait-chip--mbti {
		font-weight: 500;
	}
	.person-insights-trait-chip--analyst {
		font-weight: 500;
	}
	.person-insights-trait-chip--diplomat {
		font-weight: 500;
	}
	.person-insights-trait-chip--sentinel {
		font-weight: 500;
	}
	.person-insights-trait-chip--explorer {
		font-weight: 500;
	}
	.person-insights-stats-row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		margin-bottom: var(--space-2);
		width: 100%;
	}
	.person-insights-stat {
		display: flex;
		flex-direction: column;
		align-items: center;
		background: var(--bg3);
		border-radius: var(--radius-sm);
		padding: var(--space-2-5) var(--space-3);
		flex: 1;
		min-width: 64px;
		border: 0.5px solid var(--bd2);
	}
	.person-insights-stat-val {
		font-size: var(--text-base);
		font-weight: 700;
		color: var(--tx1);
	}
	.person-insights-stat-lbl {
		font-size: var(--text-2xs);
		color: var(--tx3);
		margin-top: var(--space-1);
		text-transform: uppercase;
		letter-spacing: 0.04em;
	}
	.person-insights-dates {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1-5);
		margin-bottom: var(--space-3);
	}
	.person-insights-date-chip {
		font-size: var(--text-xs);
		background: var(--bg3);
		border-radius: var(--radius-pill);
		padding: var(--space-1) var(--space-2);
		color: var(--tx2);
	}
	.person-insights-month-chip {
		background: color-mix(in srgb, var(--g400) 12%, var(--bg3));
		color: var(--g700);
		border: 0.5px solid color-mix(in srgb, var(--g400) 25%, var(--bd));
	}
	.person-insights-recent-head {
		font-size: var(--text-xs);
		font-weight: 600;
		color: var(--tx3);
		text-transform: uppercase;
		letter-spacing: 0.05em;
		margin-bottom: var(--space-2);
	}
	.person-insights-recent {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.person-insights-recent-row {
		display: flex;
		align-items: flex-start;
		gap: var(--space-2);
		font-size: var(--text-sm);
		padding: var(--space-1) 0;
		border-bottom: 0.5px solid var(--bd2);
	}
	.person-insights-recent-row:last-child {
		border-bottom: none;
	}
	.person-insights-recent-icon {
		flex-shrink: 0;
		width: var(--space-4);
		text-align: center;
	}
	.person-insights-recent-date {
		color: var(--tx3);
		flex-shrink: 0;
		min-width: 52px;
	}
	.person-insights-recent-rating {
		color: var(--a500);
		flex-shrink: 0;
		font-size: var(--text-xs);
	}
	.person-insights-recent-note {
		color: var(--tx2);
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	/* Contacts import bulk defaults (vkrn) */
	.ci-bulk-defaults {
		margin-top: var(--space-3);
		border: 0.5px solid var(--bd2);
		border-radius: var(--radius-sm);
	}
	.ci-bulk-defaults-summary {
		font-size: var(--text-sm);
		font-weight: 600;
		color: var(--tx2);
		padding: var(--space-2-5) var(--space-3);
		cursor: pointer;
		list-style: none;
	}
	.ci-bulk-defaults-summary::-webkit-details-marker {
		display: none;
	}
	.ci-bulk-defaults-body {
		padding: var(--space-2-5) var(--space-3) var(--space-3);
		border-top: 0.5px solid var(--bd2);
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}
	.ci-bulk-row {
		display: flex;
		align-items: center;
		gap: var(--space-2);
	}
	.ci-bulk-label {
		font-size: var(--text-sm);
		color: var(--tx2);
		min-width: 120px;
		flex-shrink: 0;
	}
	.ci-bulk-select,
	.ci-bulk-input {
		flex: 1;
		font-size: var(--text-sm);
		border: 0.5px solid var(--bd2);
		border-radius: var(--radius-sm);
		padding: var(--space-1) var(--space-2);
		background: var(--bg1);
		color: var(--tx1);
	}
	.ci-bulk-select:focus,
	.ci-bulk-input:focus {
		outline: 2px solid var(--b400);
		outline-offset: 1px;
	}

	/* ─── Phase 7: People hero ─── */
	.pe-header {
		display: flex;
		align-items: flex-end;
		justify-content: space-between;
		margin-bottom: var(--space-4-5);
		gap: var(--space-4);
	}
	.pe-header-left { display: flex; flex-direction: column; gap: var(--space-1); }
	.pe-header-right { display: flex; gap: var(--space-2); align-items: center; flex-shrink: 0; }
	.pe-h1 {
		font-size: var(--text-display);
		font-weight: 400;
		letter-spacing: -0.025em;
		color: var(--tx);
		margin: 0;
		line-height: 1.1;
	}
	.pe-period { color: var(--g400); }
	.pe-sub { font-size: var(--text-sm); color: var(--tx2); font-style: italic; margin: 0; }
	.pe-cal-status { display: flex; align-items: center; gap: var(--space-3); }
	.pe-cal-icon-wrap {
		position: relative;
		width: 42px;
		height: 42px;
		border-radius: var(--radius-md);
		background: var(--bg2);
		color: var(--tx3);
		display: flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
	}
	.pe-cal-icon-wrap--connected { background: color-mix(in srgb, var(--g400) 14%, var(--bg)); color: var(--g400); }
	.pe-cal-dot {
		position: absolute;
		width: 12px;
		height: 12px;
		border-radius: 50%;
		background: var(--g400);
		border: 2px solid var(--bg);
		bottom: -2px;
		right: -2px;
	}
	.pe-cal-text { display: flex; flex-direction: column; gap: 2px; flex: 1; }
	.pe-cal-label { font-size: var(--text-2xs); font-weight: 600; color: var(--tx3); text-transform: uppercase; letter-spacing: 0.06em; }
	.pe-cal-acct { font-size: var(--text-sm); font-weight: 600; color: var(--tx); }
	.pe-cal-hint { font-size: var(--text-sm); color: var(--tx2); }

	/* ─── Phase 7.4: editor header with avatar ─── */
	.people-editor-header {
		display: flex;
		align-items: center;
		gap: var(--space-3);
	}

	/* ─── Phase 7B.1: tab count badge ─── */
	.tab-count {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		background: var(--bg3);
		color: var(--tx2);
		font-size: var(--text-3xs);
		font-weight: 600;
		border-radius: var(--radius-full, 999px);
		padding: 0 var(--space-1-5);
		min-width: 18px;
		height: 18px;
		margin-left: var(--space-1);
	}

	/* ─── Phase 7B.3: People grid sections ─── */
	.pe-grid-overdue {
		display: grid;
		grid-template-columns: 1fr;
		gap: var(--space-1-5);
		width: 100%;
		padding-top: var(--space-3);
	}
	.pe-grid-ontrack {
		display: grid;
		grid-template-columns: 1fr;
		gap: var(--space-1-5);
		width: 100%;
		padding-top: var(--space-3);
	}
	.person-card--overdue { border-left: 3px solid var(--a400); }

	@media (max-width: 640px) {
		.pe-header { flex-direction: column; align-items: flex-start; }
	}
	@media (max-width: 768px) {
		.pe-grid-overdue,
		.pe-grid-ontrack {
			grid-template-columns: 1fr;
		}
	}

	/* My Profile modal — warm form parity, custom select chevrons */
	:global(.my-profile-fields .field) {
		margin-bottom: 0;
	}
	:global(.my-profile-fields .field > span:first-child) {
		display: block;
		font-size: var(--text-xs);
		font-weight: 600;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		color: var(--tx2);
		margin-bottom: var(--space-1);
	}
	:global(.my-profile-fields .field input.inp),
	:global(.my-profile-fields .field select.inp),
	:global(.my-profile-fields .field textarea.inp) {
		width: 100%;
		box-sizing: border-box;
	}
	:global(.my-profile-fields .field select.inp) {
		appearance: none;
		-webkit-appearance: none;
		background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8'%3E%3Cpath d='M1 1l5 5 5-5' stroke='%23888' stroke-width='1.5' fill='none' stroke-linecap='round'/%3E%3C/svg%3E");
		background-repeat: no-repeat;
		background-position: right var(--space-3) center;
		padding-right: var(--space-7);
		cursor: pointer;
	}
	:global(html[data-theme='dark'] .my-profile-fields .field select.inp) {
		background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8'%3E%3Cpath d='M1 1l5 5 5-5' stroke='%23aaa' stroke-width='1.5' fill='none' stroke-linecap='round'/%3E%3C/svg%3E");
	}
	.my-profile-family-row {
		grid-column: 1 / -1;
		display: grid;
		grid-template-columns: minmax(160px, 220px) minmax(0, 1fr);
		gap: var(--space-3) var(--space-4);
		align-items: start;
	}
	.my-profile-siblings-field {
		margin-bottom: 0;
		min-width: 0;
	}
	.my-profile-siblings-editor {
		padding: 0;
		border: none;
		border-radius: 0;
		background: transparent;
	}
	.my-profile-siblings-editor .siblings-count-row {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: var(--space-2);
		align-items: center;
	}
	.my-profile-siblings-editor .siblings-count-group {
		flex: none;
		min-width: 0;
		flex-direction: column;
		align-items: center;
		gap: 2px;
	}
	.my-profile-siblings-editor .siblings-type-label {
		font-size: var(--text-2xs);
		color: var(--tx3);
		line-height: 1.2;
	}
	.my-profile-siblings-editor .siblings-stepper {
		width: 24px;
		height: 24px;
		font-size: var(--text-xs);
		border-color: var(--bd2);
	}
	.my-profile-siblings-editor .siblings-count-val {
		min-width: 20px;
		font-size: var(--text-xs);
	}
	.my-profile-insights.person-insights {
		padding: var(--space-2) var(--space-2-5) var(--space-3);
		background: color-mix(in srgb, var(--bg2) 55%, var(--card));
		border-radius: var(--radius-lg);
		border: 0.5px solid var(--bd2);
	}
	.my-profile-insights .person-insights-trait-row {
		margin-bottom: var(--space-2);
		gap: var(--space-1-5);
	}
	.my-profile-insights .person-insights-trait-chip {
		font-size: var(--text-2xs);
		padding: 3px var(--space-2);
		background: var(--bg3);
		border-color: var(--bd2);
		color: var(--tx);
	}
	.my-profile-insights .person-insights-blurb {
		background: transparent;
		border: none;
		border-left: none;
		box-shadow: none;
		padding: 0;
		margin: 0;
		gap: 0;
	}
	.my-profile-insights .my-profile-about-card {
		padding: var(--space-3) var(--space-4);
		background: var(--bg-soft);
		border: 0.5px solid var(--bd);
		border-radius: var(--radius-lg);
		box-shadow: var(--shadow-sm);
		margin-bottom: var(--space-2);
	}
	.my-profile-insights .my-profile-about-disclosure {
		width: 100%;
		margin-bottom: 0;
		padding: var(--space-1) var(--space-1) var(--space-1-5);
	}
	.my-profile-insights .my-profile-about-rows {
		padding: 0 var(--space-1) var(--space-1);
		margin-top: var(--space-1);
	}
	.my-profile-insights .person-insights-about-item {
		display: grid;
		grid-template-columns: 104px minmax(0, 1fr);
		gap: var(--space-3);
		align-items: baseline;
		padding: var(--space-2) 0;
		border-bottom: 0.5px solid var(--bd2);
		border-radius: 0;
		background: transparent;
		min-width: 0;
	}
	.my-profile-insights .person-detail-about-label {
		font-size: var(--text-2xs);
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: var(--tx3);
	}
	.my-profile-insights .person-insights-about-item:last-child {
		border-bottom: none;
		padding-bottom: 0;
	}
	.my-profile-insights .person-insights-about-icon {
		display: none;
	}
	.my-profile-insights .person-insights-about-text {
		font-size: var(--text-sm);
		line-height: 1.55;
		color: var(--tx);
		overflow-wrap: break-word;
		word-break: break-word;
		min-width: 0;
	}
	.my-profile-insights .personality-chip-row {
		gap: var(--space-1);
		margin-bottom: var(--space-1-5);
	}
	.my-profile-insights .personality-chip {
		border-color: var(--bd2);
		background: var(--bg3);
		color: var(--tx2);
		padding: 3px var(--space-2);
		font-size: var(--text-2xs);
	}
	.my-profile-insights .personality-chip:hover {
		border-color: var(--a300);
		background: color-mix(in srgb, var(--a50) 30%, var(--bg3));
		color: var(--tx);
	}
	.my-profile-insights .personality-chip--active {
		background: color-mix(in srgb, var(--a100) 45%, var(--card));
		border-color: var(--a300);
		color: var(--tx);
	}
	.my-profile-insights .personality-chip-detail {
		background: var(--bg3);
		border: 0.5px solid var(--bd2);
		padding: var(--space-1-5) var(--space-2);
		margin-top: var(--space-1);
	}
	.my-profile-insights .personality-chip-detail-row {
		padding-top: var(--space-1-5);
		margin-top: var(--space-1-5);
	}
	.my-profile-insights .personality-chip-detail-head {
		margin-bottom: var(--space-1);
	}
	.my-profile-insights .personality-chip-detail-head strong {
		color: var(--tx);
	}
	.my-profile-insights .personality-chip-detail-text {
		font-size: var(--text-xs);
		color: var(--tx2);
	}
	.my-profile-insights .person-insights-disclosure {
		margin-bottom: var(--space-1);
		padding: var(--space-1) var(--space-1);
	}
	.my-profile-insights .person-insights-narrative {
		margin-top: var(--space-1);
	}
	.person-insights-empty {
		font-size: var(--text-sm);
		color: var(--tx2);
		line-height: 1.55;
		padding: var(--space-3);
		border-radius: var(--radius-md);
		background: var(--bg3);
		border: 0.5px solid var(--bd2);
	}
	@media (max-width: 560px) {
		.my-profile-family-row {
			grid-template-columns: 1fr;
		}
		.my-profile-siblings-editor .siblings-count-row {
			grid-template-columns: 1fr;
		}
	}

	/* ── Person detail / profile view ── */
	.person-detail {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		width: 100%;
		max-width: none;
	}
	.person-detail-back {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		align-self: flex-start;
		margin: 0 0 var(--space-1);
		padding: var(--space-1) 0;
		font-size: var(--text-sm);
		font-weight: 500;
		color: var(--tx2);
		text-decoration: none;
		background: none;
		border: none;
		cursor: pointer;
		transition: color 0.12s ease;
	}
	.person-detail-back:hover,
	.person-detail-back:focus-visible {
		color: var(--tx);
		outline: none;
	}
	.person-detail-back:focus-visible {
		box-shadow: 0 0 0 2px var(--b400);
		border-radius: var(--radius-sm);
	}
	.person-detail-back-arrow {
		font-size: var(--text-base);
		line-height: 1;
		opacity: 0.85;
	}
	.person-detail-disclosure summary {
		list-style: none;
		cursor: pointer;
	}
	.person-detail-disclosure summary::-webkit-details-marker {
		display: none;
	}
	.person-detail-hero {
		padding: var(--space-5) var(--space-5) var(--space-4);
		background: var(--bg-soft);
		border: 0.5px solid var(--bd);
		border-radius: var(--radius-lg);
		box-shadow: var(--shadow-sm);
	}
	.person-detail-hero-top {
		display: flex;
		gap: var(--space-4);
		align-items: flex-start;
		flex-wrap: wrap;
	}
	.person-detail-hero-main {
		flex: 1 1 260px;
		min-width: 0;
	}
	.person-detail-hero-actions {
		display: flex;
		gap: var(--space-2);
		align-items: center;
		flex-wrap: wrap;
		margin-left: auto;
	}
	.person-detail-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		padding: var(--space-2) var(--space-3-5, var(--space-3));
		border-radius: var(--radius-md);
		font-size: var(--text-sm);
		font-weight: 600;
		cursor: pointer;
		min-height: 40px;
		border: 0.5px solid transparent;
		transition:
			background 0.12s ease,
			border-color 0.12s ease,
			color 0.12s ease;
	}
	.person-detail-btn--edit {
		background: var(--bg3);
		border-color: var(--bd);
		color: var(--tx);
	}
	.person-detail-btn--edit:hover {
		background: var(--bg2);
		border-color: color-mix(in srgb, var(--tx) 18%, var(--bd));
	}
	.person-detail-btn--secondary {
		background: transparent;
		border-color: var(--bd);
		color: var(--tx2);
	}
	.person-detail-btn--secondary:hover {
		color: var(--tx);
		background: var(--bg2);
	}
	.person-detail-delete {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 40px;
		height: 40px;
		padding: 0;
		border-radius: var(--radius-md);
		border: 0.5px solid var(--bd);
		background: var(--bg2);
		color: var(--tx2);
		cursor: pointer;
		transition:
			color 0.12s ease,
			border-color 0.12s ease,
			background 0.12s ease;
	}
	.person-detail-delete:hover {
		color: var(--danger);
		border-color: color-mix(in srgb, var(--danger) 35%, var(--bd));
		background: color-mix(in srgb, var(--danger) 6%, var(--bg2));
	}
	.person-detail-delete-icon {
		display: block;
	}
	.person-detail-name {
		margin: 0;
		font-size: var(--text-3xl);
		font-weight: 500;
		line-height: 1.15;
		letter-spacing: -0.02em;
		color: var(--tx);
	}
	.person-detail-hero-titleline {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
	}
	.person-detail-relcat {
		font-size: var(--text-sm);
		padding: var(--space-1) var(--space-2-5);
		border-radius: var(--radius-full, 999px);
		font-weight: 600;
		line-height: 1.3;
	}
	.person-detail-relation {
		margin-top: var(--space-2);
		font-size: var(--text-base);
		color: var(--tx2);
		line-height: 1.4;
	}
	.person-detail-tags {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1-5);
		margin-top: var(--space-2-5);
	}
	.person-detail-tag {
		font-size: var(--text-sm);
		padding: var(--space-1) var(--space-2-5);
		border-radius: var(--radius-full, 999px);
		background: var(--bg2);
		border: 0.5px solid var(--bd);
		color: var(--tx2);
		line-height: 1.3;
	}
	.person-detail-stat-strip {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: var(--space-3);
		margin-top: var(--space-5);
		padding: var(--space-4);
		background: color-mix(in srgb, var(--bg2) 55%, var(--bg-soft));
		border: 0.5px solid var(--bd2);
		border-radius: var(--radius-lg);
	}
	.person-detail-stat-label {
		display: block;
		font-size: var(--text-2xs);
		color: var(--tx3);
		text-transform: uppercase;
		letter-spacing: 0.06em;
		font-weight: 600;
		margin-bottom: var(--space-1);
	}
	.person-detail-stat-value {
		font-size: var(--text-base);
		font-weight: 600;
		color: var(--tx);
		line-height: 1.3;
	}
	.person-detail-tabs.subtabs {
		width: fit-content;
		max-width: 100%;
		margin-top: var(--space-2);
		margin-bottom: var(--space-3);
	}
	.person-detail-tabs .stab {
		flex: 0 0 auto;
		min-width: 0;
		min-height: 36px;
		padding: var(--space-1-5) var(--space-4);
	}
	.person-detail-grid {
		display: grid;
		grid-template-columns: minmax(0, 1.55fr) minmax(280px, 1fr);
		gap: var(--space-4);
		align-items: start;
	}
	.person-detail-grid--insights {
		grid-template-columns: minmax(0, 1.35fr) minmax(260px, 0.95fr);
	}
	.person-detail-main,
	.person-detail-side {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
	}
	.person-detail-card {
		padding: var(--space-4) var(--space-5);
		background: var(--bg-soft);
		border: 0.5px solid var(--bd);
		border-radius: var(--radius-lg);
		box-shadow: var(--shadow-sm);
	}
	.person-detail-card-title {
		margin: 0 0 var(--space-3);
		padding-bottom: var(--space-2);
		border-bottom: 0.5px solid var(--bd2);
		font-size: var(--text-2xs);
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: var(--tx3);
	}
	.person-detail-card-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-3);
		margin-bottom: var(--space-2);
		padding-bottom: var(--space-2);
		border-bottom: 0.5px solid var(--bd2);
	}
	.person-detail-card-title--inline {
		margin: 0;
		padding: 0;
		border-bottom: none;
	}
	.person-detail-card-head--light {
		margin-bottom: var(--space-1);
		padding-bottom: var(--space-1);
		border-bottom: none;
	}
	.person-detail-card-title--section {
		margin-bottom: var(--space-2);
		padding-bottom: 0;
		border-bottom: none;
	}
	.person-detail-card-action--goal {
		font-size: var(--text-2xs);
		font-weight: 600;
		color: var(--g700, #15803d);
		text-decoration: none;
	}
	.person-detail-card-action--goal:hover,
	.person-detail-card-action--goal:focus-visible {
		color: var(--g800, #166534);
		text-decoration: none;
	}
	.person-detail-card--connected-goals {
		padding: var(--space-3) var(--space-4);
	}
	.person-detail-card--letters {
		padding: var(--space-3) var(--space-4);
	}
	.person-detail-side-list--goals .person-detail-side-row--goal,
	.person-detail-side-list--letters .person-detail-side-row--letter {
		padding: var(--space-1-5) 0;
		border-bottom: none;
	}
	.person-detail-side-list--goals li + li .person-detail-side-row--goal,
	.person-detail-side-list--letters li + li .person-detail-side-row--letter {
		border-top: 0.5px solid color-mix(in srgb, var(--bd2) 55%, transparent);
	}
	.person-detail-card-action {
		flex-shrink: 0;
		font-size: var(--text-2xs);
		font-weight: 600;
		letter-spacing: 0.02em;
		color: var(--tx2);
		text-decoration: none;
		line-height: 1.3;
	}
	.person-detail-card-action:hover,
	.person-detail-card-action:focus-visible {
		color: var(--tx);
		text-decoration: underline;
		text-underline-offset: 2px;
		outline: none;
	}
	.person-detail-card-action--more {
		display: inline-flex;
		margin-top: var(--space-2);
	}
	.person-detail-dl {
		margin: 0;
		display: grid;
		gap: var(--space-2-5);
	}
	.person-detail-dl div {
		display: grid;
		grid-template-columns: 118px 1fr;
		gap: var(--space-3);
		font-size: var(--text-sm);
		align-items: baseline;
	}
	.person-detail-dl dt {
		margin: 0;
		color: var(--tx3);
		font-weight: 600;
		font-size: var(--text-2xs);
		text-transform: uppercase;
		letter-spacing: 0.05em;
	}
	.person-detail-dl dd {
		margin: 0;
		color: var(--tx);
		line-height: 1.45;
	}
	.person-detail-pref-rows {
		display: flex;
		flex-direction: column;
		gap: 0;
	}
	.person-detail-pref-row {
		display: grid;
		grid-template-columns: 128px 1fr;
		gap: var(--space-3);
		font-size: var(--text-sm);
		padding: var(--space-2-5) 0;
		border-bottom: 0.5px solid var(--bd2);
		align-items: baseline;
	}
	.person-detail-pref-row:last-child {
		border-bottom: none;
		padding-bottom: 0;
	}
	.person-detail-pref-label {
		color: var(--tx3);
		font-weight: 600;
		font-size: var(--text-2xs);
		text-transform: uppercase;
		letter-spacing: 0.05em;
	}
	.person-detail-pref-value {
		color: var(--tx);
		line-height: 1.5;
	}
	.person-detail-empty {
		margin: 0;
		font-size: var(--text-sm);
		color: var(--tx2);
		line-height: 1.5;
	}
	.person-detail-side-list {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.person-detail-side-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		padding: var(--space-2) 0;
		border-bottom: 0.5px solid var(--bd2);
		color: var(--tx);
		text-decoration: none;
		font-size: var(--text-sm);
		line-height: 1.45;
		transition: color 0.12s ease;
	}
	.person-detail-side-list li:last-child .person-detail-side-row {
		border-bottom: none;
		padding-bottom: 0;
	}
	.person-detail-side-row:hover,
	.person-detail-side-row:focus-visible {
		color: var(--tx);
		outline: none;
	}
	.person-detail-side-row-title {
		min-width: 0;
		font-weight: 500;
		color: var(--tx);
	}
	.person-detail-side-row-meta {
		display: inline-flex;
		align-items: center;
		justify-content: flex-end;
		gap: var(--space-2);
		flex-shrink: 0;
	}
	.person-detail-side-date {
		font-size: var(--text-2xs);
		font-weight: 600;
		color: var(--tx3);
		letter-spacing: 0.02em;
		white-space: nowrap;
	}
	.person-detail-side-chip {
		flex-shrink: 0;
		padding: 1px var(--space-2);
		border-radius: var(--radius-pill);
		font-size: var(--text-2xs);
		font-weight: 600;
		letter-spacing: 0.02em;
		color: color-mix(in srgb, var(--g700, #15803d) 88%, var(--tx));
		background: color-mix(in srgb, var(--g50, #f0fdf4) 55%, transparent);
		white-space: nowrap;
	}
	.person-detail-side-chip--muted {
		color: var(--tx3);
		background: transparent;
		font-weight: 500;
	}
	.person-detail-side-chip--type {
		color: var(--tx2);
		background: color-mix(in srgb, var(--a50) 28%, transparent);
		text-transform: capitalize;
	}
	.person-detail-row-list {
		margin: 0;
		padding: 0;
		list-style: none;
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}
	.person-detail-row-link {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto auto;
		align-items: center;
		gap: var(--space-2);
		padding: var(--space-2-5) var(--space-3);
		border-radius: var(--radius-md);
		border: 0.5px solid color-mix(in srgb, var(--bd2) 85%, transparent);
		background: color-mix(in srgb, var(--bg2) 45%, var(--card));
		color: var(--tx);
		text-decoration: none;
		font-size: var(--text-sm);
		line-height: 1.4;
		transition:
			background 0.15s ease,
			border-color 0.15s ease;
	}
	.person-detail-row-link:hover,
	.person-detail-row-link:focus-visible {
		background: color-mix(in srgb, var(--a50) 28%, var(--card));
		border-color: color-mix(in srgb, var(--a200) 45%, var(--bd2));
		outline: none;
	}
	.person-detail-row-title {
		min-width: 0;
		font-weight: 500;
		color: var(--tx);
	}
	.person-detail-letter-row {
		grid-template-columns: 72px minmax(0, 1fr) auto auto;
	}
	.person-detail-letter-date {
		font-size: var(--text-2xs);
		font-weight: 600;
		color: var(--tx3);
		letter-spacing: 0.03em;
		white-space: nowrap;
	}
	.person-detail-row-chip {
		flex-shrink: 0;
		padding: 2px var(--space-2);
		border-radius: var(--radius-pill);
		font-size: var(--text-2xs);
		font-weight: 600;
		letter-spacing: 0.02em;
		color: color-mix(in srgb, var(--g700, #15803d) 88%, var(--tx));
		background: color-mix(in srgb, var(--g50, #f0fdf4) 70%, var(--card));
		border: 0.5px solid color-mix(in srgb, var(--g200, #bbf7d0) 65%, var(--bd2));
		white-space: nowrap;
	}
	.person-detail-row-chip--done {
		color: var(--tx2);
		background: color-mix(in srgb, var(--bg3) 80%, var(--card));
		border-color: var(--bd2);
	}
	.person-detail-row-chip--muted {
		color: var(--tx3);
		background: color-mix(in srgb, var(--bg3) 65%, var(--card));
		border-color: var(--bd2);
	}
	.person-detail-row-chip--type {
		color: var(--tx2);
		background: color-mix(in srgb, var(--a50) 35%, var(--card));
		border-color: color-mix(in srgb, var(--a200) 40%, var(--bd2));
		text-transform: capitalize;
	}
	.person-detail-row-chev {
		color: var(--tx3);
		font-size: var(--text-sm);
		line-height: 1;
	}
	.person-detail-row-more {
		display: inline-flex;
		margin-top: var(--space-3);
		font-size: var(--text-sm);
		font-weight: 500;
		color: var(--a500);
		text-decoration: none;
	}
	.person-detail-row-more:hover,
	.person-detail-row-more:focus-visible {
		color: var(--a600);
		text-decoration: underline;
		outline: none;
	}
	.person-detail-glance-label {
		width: 100%;
		font-size: var(--text-2xs);
		font-weight: 600;
		color: var(--tx3);
		text-transform: uppercase;
		letter-spacing: 0.06em;
		margin-bottom: var(--space-2);
	}
	.person-detail-insights.person-insights {
		padding: 0;
		gap: var(--space-4);
	}
	.person-detail-insight-card {
		padding: 0;
		overflow: hidden;
	}
	.person-detail-disclosure .person-insights-disclosure {
		padding: var(--space-3) var(--space-4);
	}
	.person-detail-disclosure .person-insights-blurb,
	.person-detail-disclosure .person-insights-narrative {
		padding: 0 var(--space-4) var(--space-3);
		margin-bottom: 0;
	}
	.person-detail-insights .person-insights-trait-row {
		flex-wrap: wrap;
		gap: var(--space-2);
		margin-bottom: var(--space-1);
	}
	.person-detail-insights .person-insights-trait-chip {
		font-size: var(--text-sm);
		padding: var(--space-1-5) var(--space-3);
	}
	.person-detail-insights .person-insights-blurb {
		background: transparent;
		border: none;
		box-shadow: none;
		padding: 0 var(--space-5) var(--space-4);
		margin: 0;
		border-left: none;
		gap: 0;
		box-sizing: border-box;
		max-width: 100%;
	}
	.person-detail-insights .person-insights-about-item {
		display: grid;
		grid-template-columns: 104px minmax(0, 1fr);
		gap: var(--space-3);
		align-items: baseline;
		padding: var(--space-2-5) 0;
		border-bottom: 0.5px solid var(--bd2);
		min-width: 0;
	}
	.person-detail-insights .person-detail-about-label {
		font-size: var(--text-2xs);
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: var(--tx3);
	}
	.person-detail-insights .person-insights-about-item:last-child {
		border-bottom: none;
		padding-bottom: 0;
	}
	.person-detail-insights .person-insights-about-text {
		font-size: var(--text-sm);
		line-height: 1.55;
		color: var(--tx);
		overflow-wrap: break-word;
		word-break: break-word;
		min-width: 0;
	}
	.person-detail-insights .personality-chip-row {
		gap: var(--space-1-5);
		margin-bottom: var(--space-1-5);
	}
	.person-detail-insights .personality-chip {
		font-size: var(--text-xs);
		padding: var(--space-1) var(--space-2-5);
	}
	.person-detail-insights .personality-chip-detail {
		padding: var(--space-2) var(--space-2-5);
		border-radius: var(--radius-md);
		background: color-mix(in srgb, var(--bg2) 70%, var(--bg-soft));
		border: 0.5px solid var(--bd2);
		margin-top: var(--space-1);
	}
	.person-detail-insights .personality-chip-detail-row {
		padding-top: var(--space-1-5);
		margin-top: var(--space-1-5);
	}
	.person-detail-insights .personality-chip-detail-head {
		margin-bottom: var(--space-1);
	}
	.person-detail-insights .personality-chip-detail-text {
		font-size: var(--text-xs);
		line-height: 1.5;
	}
	.person-detail-card .person-insights-stats-row {
		margin-bottom: 0;
		gap: var(--space-2-5);
	}
	.person-detail-card .person-insights-stat {
		padding: var(--space-3) var(--space-3-5, var(--space-3));
		border-radius: var(--radius-md);
		min-width: 72px;
		background: color-mix(in srgb, var(--bg2) 65%, var(--bg-soft));
	}
	.person-detail-card .person-insights-stat-val {
		font-size: var(--text-lg);
	}
	.person-detail-card .person-insights-stat-lbl {
		font-size: var(--text-2xs);
		margin-top: var(--space-1);
	}
	.person-detail-history .person-insights-recent-row {
		display: grid;
		grid-template-columns: minmax(3.25rem, auto) 4.75rem auto minmax(0, 1fr);
		gap: var(--space-2) var(--space-3);
		align-items: baseline;
		padding: var(--space-2-5) 0;
		font-size: var(--text-sm);
	}
	.person-detail-history .person-insights-recent-row:last-child {
		border-bottom: none;
	}
	.person-detail-history .person-insights-recent-icon {
		font-weight: 600;
		color: var(--tx2);
		width: auto;
		text-align: left;
	}
	.person-detail-history .person-insights-recent-date {
		color: var(--tx3);
		min-width: 0;
		white-space: nowrap;
	}
	.person-detail-history .person-insights-recent-rating {
		white-space: nowrap;
	}
	.person-detail-history .person-insights-recent-note {
		color: var(--tx2);
		min-width: 0;
		white-space: normal;
		overflow: visible;
		text-overflow: unset;
		line-height: 1.45;
	}
	@media (max-width: 900px) {
		.person-detail-hero-actions {
			margin-left: 0;
			width: 100%;
		}
		.person-detail-stat-strip {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
		.person-detail-grid,
		.person-detail-grid--insights {
			grid-template-columns: 1fr;
		}
		.person-detail-dl div,
		.person-detail-pref-row {
			grid-template-columns: 1fr;
			gap: var(--space-1);
		}
		.person-detail-history .person-insights-recent-row {
			grid-template-columns: auto auto 1fr;
		}
		.person-detail-history .person-insights-recent-note {
			grid-column: 1 / -1;
		}
	}

	/* ── Siblings stepper ── */
	.siblings-editor { display: flex; flex-direction: column; gap: var(--space-2); }
	.people-editor .siblings-compact-field {
		min-width: 0;
	}
	.people-editor .siblings-compact {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
		padding: var(--space-2) var(--space-2-5);
		border: 0.5px solid var(--bd2);
		border-radius: var(--radius-md);
		background: color-mix(in srgb, var(--bg2) 35%, transparent);
	}
	.people-editor .siblings-compact-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		min-height: 28px;
	}
	.people-editor .siblings-compact-label {
		font-size: var(--text-2xs);
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: var(--tx3);
	}
	.people-editor .siblings-compact-stepper {
		display: flex;
		align-items: center;
		gap: var(--space-1);
	}
	.people-editor .siblings-compact-stepper .siblings-stepper {
		width: 26px;
		height: 26px;
		border-radius: var(--radius-sm);
		font-size: var(--text-xs);
	}
	.people-editor .siblings-compact-stepper .siblings-count-val {
		min-width: 20px;
		font-size: var(--text-sm);
	}
	.siblings-count-row { display: flex; flex-wrap: wrap; gap: var(--space-3); }
	.siblings-count-group { display: flex; flex-direction: column; align-items: center; gap: var(--space-1); }
	.siblings-stepper-row { display: flex; align-items: center; gap: var(--space-1); }
	.siblings-stepper {
		display: inline-flex; align-items: center; justify-content: center;
		width: 28px; height: 28px;
		border: 1px solid var(--bd);
		border-radius: 50%;
		background: var(--bg-soft);
		color: var(--tx);
		font-size: var(--text-sm);
		cursor: pointer;
		transition: background 0.15s;
	}
	.siblings-stepper:hover { background: var(--bg2); }
	.siblings-count-val {
		min-width: 24px; text-align: center;
		font-size: var(--text-sm); font-weight: 600; color: var(--tx);
	}
	.siblings-type-label {
		font-size: var(--text-xs); color: var(--tx2);
	}

	/* ── Reach-out empty state ── */
	.social-reach-out-empty {
		font-size: var(--text-sm); color: var(--tx2);
		padding: var(--space-3) 0;
		text-align: center;
	}
</style>
