import { describe, expect, it } from 'vitest';
import {
	daysAgo,
	getStatusFlag,
	sortInboxByUrgency,
	extractInboxItems,
	OVERDUE_THRESHOLD_DAYS
} from './inbox';
import type { InboxItem } from '$lib/types/domain';
import type { Person, SocialLog } from '$lib/types/domain';

// ─── Fixtures ─────────────────────────────────────────────────────────────────

function makePerson(overrides: Partial<Person> = {}): Person {
	return {
		id: 'p1',
		name: 'Person A',
		relCat: 'c1',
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
		contactGoal: 'weekly',
		letters: [],
		...overrides
	};
}

function makeSession(
	people: string[],
	type: 'saw' | 'called' | 'texted' | 'online' = 'texted'
) {
	return {
		sessionId: 'sid1',
		people,
		type,
		rating: 4,
		note: '',
		place: '',
		category: '',
		isGroup: false,
		sharedRating: 0
	};
}

// ─── daysAgo ─────────────────────────────────────────────────────────────────

describe('daysAgo', () => {
	it('returns 0 for today', () => {
		const today = '2026-06-15';
		expect(daysAgo('2026-06-15', today)).toBe(0);
	});

	it('returns correct days for past date', () => {
		expect(daysAgo('2026-06-10', '2026-06-15')).toBe(5);
	});

	it('returns 0 for future date (data error — clamp, not negative)', () => {
		expect(daysAgo('2026-06-20', '2026-06-15')).toBe(0);
	});

	it('returns null for null input', () => {
		expect(daysAgo(null)).toBeNull();
	});

	it('returns null for empty string', () => {
		expect(daysAgo('', '2026-06-15')).toBeNull();
	});

	it('returns null for unparseable date', () => {
		expect(daysAgo('not-a-date', '2026-06-15')).toBeNull();
	});
});

// ─── getStatusFlag ────────────────────────────────────────────────────────────

describe('getStatusFlag', () => {
	it('returns never-contacted when both args are null', () => {
		expect(getStatusFlag(null, null)).toBe('never-contacted');
	});

	it('returns never-contacted when daysSince is null', () => {
		expect(getStatusFlag(null, 'texted')).toBe('never-contacted');
	});

	it('returns seen for "saw" regardless of days', () => {
		expect(getStatusFlag(10, 'saw')).toBe('seen');
	});

	it('returns seen for "online" regardless of days', () => {
		expect(getStatusFlag(7, 'online')).toBe('seen');
	});

	it('returns overdue for texted > threshold days', () => {
		expect(getStatusFlag(OVERDUE_THRESHOLD_DAYS + 1, 'texted')).toBe('overdue');
	});

	it('returns pending for texted at exactly threshold days', () => {
		expect(getStatusFlag(OVERDUE_THRESHOLD_DAYS, 'texted')).toBe('pending');
	});

	it('returns pending for texted at 1 day', () => {
		expect(getStatusFlag(1, 'texted')).toBe('pending');
	});

	it('returns pending for called at 2 days', () => {
		expect(getStatusFlag(2, 'called')).toBe('pending');
	});

	it('returns seen for texted today (0 days — too fresh to flag)', () => {
		expect(getStatusFlag(0, 'texted')).toBe('seen');
	});

	it('returns overdue for called at 30 days', () => {
		expect(getStatusFlag(30, 'called')).toBe('overdue');
	});
});

// ─── sortInboxByUrgency ───────────────────────────────────────────────────────

describe('sortInboxByUrgency', () => {
	function makeItem(status: InboxItem['status'], daysSince: number | null, id = 'p1'): InboxItem {
		return {
			personId: id,
			personName: 'X',
			lastInteractionType: 'texted',
			lastInteractionDate: '2026-06-10',
			daysSince,
			status,
			contactGoal: ''
		};
	}

	it('sorts overdue before pending before seen', () => {
		const items = [
			makeItem('seen', 1, 'p3'),
			makeItem('pending', 2, 'p2'),
			makeItem('overdue', 10, 'p1')
		];
		const sorted = sortInboxByUrgency(items);
		expect(sorted.map((i) => i.status)).toEqual(['overdue', 'pending', 'seen']);
	});

	it('within same status, sorts by days descending (most overdue first)', () => {
		const items = [
			makeItem('overdue', 5, 'p1'),
			makeItem('overdue', 15, 'p2'),
			makeItem('overdue', 8, 'p3')
		];
		const sorted = sortInboxByUrgency(items);
		expect(sorted.map((i) => i.daysSince)).toEqual([15, 8, 5]);
	});

	it('does not mutate the input array', () => {
		const items = [makeItem('pending', 2, 'p1'), makeItem('overdue', 5, 'p2')];
		const original = [...items];
		sortInboxByUrgency(items);
		expect(items).toEqual(original);
	});

	it('handles null daysSince (placed last within tier)', () => {
		const items = [makeItem('overdue', null, 'p1'), makeItem('overdue', 5, 'p2')];
		const sorted = sortInboxByUrgency(items);
		expect(sorted[0].daysSince).toBe(5);
	});
});

// ─── extractInboxItems ────────────────────────────────────────────────────────

describe('extractInboxItems', () => {
	const TODAY = '2026-06-15';

	it('returns empty array for empty people list', () => {
		expect(extractInboxItems([], {}, TODAY)).toEqual([]);
	});

	it('returns empty array for null/undefined social', () => {
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		expect(extractInboxItems([makePerson()], null as any, TODAY)).toEqual([]);
	});

	it('skips people with no interactions (never-contacted → not shown)', () => {
		const result = extractInboxItems([makePerson()], {}, TODAY);
		expect(result).toHaveLength(0);
	});

	it('includes person with overdue texted interaction', () => {
		const social: SocialLog = {
			'2026-06-10': [makeSession(['p1'], 'texted')] // 5 days ago
		};
		const result = extractInboxItems([makePerson({ id: 'p1' })], social, TODAY);
		expect(result).toHaveLength(1);
		expect(result[0].status).toBe('overdue');
		expect(result[0].daysSince).toBe(5);
	});

	it('includes person with pending texted interaction', () => {
		const social: SocialLog = {
			'2026-06-13': [makeSession(['p1'], 'texted')] // 2 days ago
		};
		const result = extractInboxItems([makePerson({ id: 'p1' })], social, TODAY);
		expect(result).toHaveLength(1);
		expect(result[0].status).toBe('pending');
	});

	it('excludes person whose last interaction was "saw"', () => {
		const social: SocialLog = {
			'2026-06-10': [makeSession(['p1'], 'saw')]
		};
		const result = extractInboxItems([makePerson({ id: 'p1' })], social, TODAY);
		expect(result).toHaveLength(0);
	});

	it('excludes person texted today (0 days — fresh)', () => {
		const social: SocialLog = {
			[TODAY]: [makeSession(['p1'], 'texted')]
		};
		const result = extractInboxItems([makePerson({ id: 'p1' })], social, TODAY);
		expect(result).toHaveLength(0);
	});

	it('uses the most recent session when multiple dates exist for a person', () => {
		const social: SocialLog = {
			'2026-06-05': [makeSession(['p1'], 'texted')], // 10 days ago — older
			'2026-06-13': [makeSession(['p1'], 'texted')]  // 2 days ago — newer
		};
		const result = extractInboxItems([makePerson({ id: 'p1' })], social, TODAY);
		expect(result).toHaveLength(1);
		expect(result[0].daysSince).toBe(2);
		expect(result[0].status).toBe('pending');
	});

	it('latest "saw" supersedes an older "texted" — person is excluded', () => {
		const social: SocialLog = {
			'2026-06-05': [makeSession(['p1'], 'texted')],
			'2026-06-13': [makeSession(['p1'], 'saw')] // saw them more recently
		};
		const result = extractInboxItems([makePerson({ id: 'p1' })], social, TODAY);
		expect(result).toHaveLength(0);
	});

	it('handles multiple people, shows only actionable ones', () => {
		const people = [
			makePerson({ id: 'p1', name: 'Person A' }),
			makePerson({ id: 'p2', name: 'Person B' }),
			makePerson({ id: 'p3', name: 'Person C' })
		];
		const social: SocialLog = {
			'2026-06-05': [makeSession(['p1'], 'texted')], // 10d overdue
			'2026-06-13': [makeSession(['p2'], 'texted')], // 2d pending
			'2026-06-14': [makeSession(['p3'], 'saw')]      // saw — excluded
		};
		const result = extractInboxItems(people, social, TODAY);
		expect(result).toHaveLength(2);
		expect(result[0].personName).toBe('Person A'); // overdue comes first
		expect(result[1].personName).toBe('Person B');
	});

	it('group session contributes to all tagged people', () => {
		const social: SocialLog = {
			'2026-06-10': [
				{
					sessionId: 's1',
					people: ['p1', 'p2'],
					type: 'texted',
					rating: 4,
					note: '',
					place: '',
					category: '',
					isGroup: true,
					sharedRating: 0
				}
			]
		};
		const people = [
			makePerson({ id: 'p1', name: 'Person A' }),
			makePerson({ id: 'p2', name: 'Person B' })
		];
		const result = extractInboxItems(people, social, TODAY);
		expect(result).toHaveLength(2);
		expect(result.map((r) => r.personId).sort()).toEqual(['p1', 'p2']);
	});

	it('handles future interaction date gracefully (clamps to 0 → seen, not overdue)', () => {
		const social: SocialLog = {
			'2030-01-01': [makeSession(['p1'], 'texted')] // far future
		};
		const result = extractInboxItems([makePerson({ id: 'p1' })], social, TODAY);
		// 0 days → 'seen' → not shown
		expect(result).toHaveLength(0);
	});

	it('handles malformed session entries without throwing', () => {
		const social = {
			'2026-06-10': [
				null,
				{ sessionId: 's1', people: null, type: 'texted' },
				makeSession(['p1'], 'texted')
			]
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		} as any;
		expect(() => extractInboxItems([makePerson({ id: 'p1' })], social, TODAY)).not.toThrow();
	});

	it('handles person with no id — skips gracefully', () => {
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		const badPerson = { name: 'Ghost' } as any;
		expect(() => extractInboxItems([badPerson], {}, TODAY)).not.toThrow();
	});

	it('returns output already sorted overdue first, then pending', () => {
		const people = [
			makePerson({ id: 'p1', name: 'Pending' }),
			makePerson({ id: 'p2', name: 'Overdue' })
		];
		const social: SocialLog = {
			'2026-06-13': [makeSession(['p1'], 'texted')], // 2d
			'2026-06-05': [makeSession(['p2'], 'texted')]  // 10d
		};
		const result = extractInboxItems(people, social, TODAY);
		expect(result[0].status).toBe('overdue');
		expect(result[1].status).toBe('pending');
	});
});
