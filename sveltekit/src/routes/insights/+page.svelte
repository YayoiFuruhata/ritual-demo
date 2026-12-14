<script lang="ts">
	import { appState } from '$lib/stores';
	import type { Habit, MoodEntry, SocialSession } from '$lib/types/domain';
	import type { Application } from '$lib/types/career';
	import Card from '$lib/components/ui/Card.svelte';
	import CardHead from '$lib/components/ui/CardHead.svelte';
	import SectionLabel from '$lib/components/ui/SectionLabel.svelte';
	import Switch from '$lib/components/ui/Switch.svelte';
	import { CAREER_ENABLED } from '$lib/utils/feature-flags';

	const ARC_RANGE_OPTIONS = [
		{ id: '30d', label: '30d' },
		{ id: '90d', label: '90d' },
		{ id: '6mo', label: '6mo' },
		{ id: '1yr', label: '1yr' }
	];

	// ─── Date utilities ───────────────────────────────────────────────────────────
	function dk(dateObj: Date): string {
		return dateObj.toISOString().slice(0, 10);
	}

	function dateLabel(dateObj: Date): string {
		const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
		return `${months[dateObj.getMonth()]} ${dateObj.getDate()}`;
	}

	function isScheduled(habit: Habit, dateObj: Date): boolean {
		const day = dateObj.getDay();
		if (habit.archived) return false;
		if (habit.freq === 'daily') return true;
		if (habit.freq === 'weekdays') return day >= 1 && day <= 5;
		if (habit.freq === 'weekends') return day === 0 || day === 6;
		if (habit.freq === 'custom') return habit.days?.includes(day) ?? false;
		return false;
	}

	// ─── Stats utilities ──────────────────────────────────────────────────────────
	function pearson(xs: number[], ys: number[]): number | null {
		const n = xs.length;
		if (n < 2) return null;
		let mx = 0, my = 0;
		for (let i = 0; i < n; i++) { mx += xs[i]; my += ys[i]; }
		mx /= n; my /= n;
		let num = 0, dx2 = 0, dy2 = 0;
		for (let i = 0; i < n; i++) {
			const dx = xs[i] - mx, dy = ys[i] - my;
			num += dx * dy; dx2 += dx * dx; dy2 += dy * dy;
		}
		const denom = Math.sqrt(dx2 * dy2);
		return denom === 0 ? null : Math.round(num / denom * 100) / 100;
	}

	// ─── Metrics ──────────────────────────────────────────────────────────────────
	function habitCompletionRate(dateObj: Date): number | null {
		const k = dk(dateObj);
		const sched = appState.habits.filter(h => isScheduled(h, dateObj));
		if (!sched.length) return null;
		let done = 0;
		sched.forEach(h => {
			const dayLog = appState.logs[k];
			const e = dayLog && typeof dayLog === 'object' ? (dayLog as unknown as Record<string, unknown>)[h.id] : undefined;
			if (h.type === 'break') {
				if (e === 'kept') done++;
			} else if (e) done++;
		});
		return done / sched.length;
	}

	function getMoodDays(rangeDays: number): Date[] {
		const out: Date[] = [];
		const d = new Date();
		d.setHours(0, 0, 0, 0);
		for (let i = 0; i < rangeDays; i++) {
			out.push(new Date(d));
			d.setDate(d.getDate() - 1);
		}
		return out.filter(day => {
			const m = appState.mood[dk(day)] as MoodEntry | undefined;
			return m && m.overall;
		});
	}

	function getApplicationFunnel() {
		const apps = appState.applications;
		const activeApps = apps.filter(a => a.status !== 'withdrawn');
		const funnelStages = [
			{ id: 'applied', label: 'Applied' },
			{ id: 'screen', label: 'Phone Screen' },
			{ id: 'interview', label: 'Interview' },
			{ id: 'offer', label: 'Offer' }
		];
		const stageOrder: Record<string, number> = { applied: 0, phone_screen: 1, interview: 2, offer: 3, rejected: -1, withdrawn: -1, ghosted: -1 };
		const stageCounts: Record<string, number> = { applied: activeApps.length };
		funnelStages.slice(1).forEach(fs => {
			stageCounts[fs.id] = activeApps.filter(a => (stageOrder[a.status] || 0) >= (stageOrder[fs.id] || 0)).length;
		});
		return { activeApps, funnelStages, stageCounts };
	}

	// ─── Data derivation ──────────────────────────────────────────────────────────
	const moodDays = $derived(getMoodDays(90));

	// Mood vs habit completion scatter
	const scatterPts = $derived(
		moodDays
			.map(day => {
				const rate = habitCompletionRate(day);
				if (rate === null) return null;
				const mEntry = appState.mood[dk(day)] as MoodEntry;
				return { x: rate, y: mEntry.overall, d: dateLabel(day) };
			})
			.filter(p => p !== null) as Array<{ x: number; y: number; d: string }>
	);

	const scatterCorr = $derived(
		scatterPts.length >= 2
			? pearson(scatterPts.map(p => p.x), scatterPts.map(p => p.y))
			: null
	);

	const scatterCorrLabel = $derived(
		scatterCorr === null ? '' : Math.abs(scatterCorr) < 0.3 ? 'Weak' : Math.abs(scatterCorr) < 0.6 ? 'Moderate' : 'Strong'
	);

	const scatterCorrTone = $derived(
		scatterCorr === null ? 'neutral' : scatterCorr > 0 ? 'pos' : 'neg'
	);

	// Sleep vs mood scatter
	const sleepPts = $derived(
		moodDays
			.filter(day => {
				const m = appState.mood[dk(day)] as MoodEntry | undefined;
				return m && m.sleep != null && m.overall != null;
			})
			.map(day => {
				const m = appState.mood[dk(day)] as MoodEntry;
				return { x: m.sleep!, y: m.overall!, d: dateLabel(day) };
			})
	);

	const sleepCorr = $derived(
		sleepPts.length >= 2
			? pearson(sleepPts.map(p => p.x), sleepPts.map(p => p.y))
			: null
	);

	const sleepCorrLabel = $derived(
		sleepCorr === null ? '' : Math.abs(sleepCorr) < 0.3 ? 'Weak' : Math.abs(sleepCorr) < 0.6 ? 'Moderate' : 'Strong'
	);

	const sleepCorrTone = $derived(
		sleepCorr === null ? 'neutral' : sleepCorr > 0 ? 'pos' : 'neg'
	);

	const maxSleep = $derived(
		sleepPts.length ? Math.max(8, Math.max(...sleepPts.map(p => p.x))) : 8
	);

	// ─── Social × Mood correlation ────────────────────────────────────────────────
	const socialPts = $derived(
		moodDays
			.map(day => {
				const m = appState.mood[dk(day)] as MoodEntry | undefined;
				if (!m?.overall) return null;
				const sessions = ((appState.social as Record<string, SocialSession[]>)[dk(day)]) || [];
				const socialCount = sessions.length;
				return { x: socialCount, y: m.overall, d: dateLabel(day) };
			})
			.filter(p => p !== null) as Array<{ x: number; y: number; d: string }>
	);

	const socialCorr = $derived(
		socialPts.length >= 2 && socialPts.some(p => p.x > 0)
			? pearson(socialPts.map(p => p.x), socialPts.map(p => p.y))
			: null
	);

	const socialCorrLabel = $derived(
		socialCorr === null ? '' : Math.abs(socialCorr) < 0.3 ? 'Weak' : Math.abs(socialCorr) < 0.6 ? 'Moderate' : 'Strong'
	);

	const socialCorrTone = $derived(
		socialCorr === null ? 'neutral' : socialCorr > 0 ? 'pos' : 'neg'
	);

	const maxSocialSessions = $derived(
		socialPts.length ? Math.max(4, Math.max(...socialPts.map(p => p.x))) : 4
	);

	// ─── Sleep-bucketed mood (grouped bar chart data) ─────────────────────────────
	const sleepBuckets = $derived.by(() => {
		// Bucket sleep into ranges: <6h, 6-7h, 7-8h, 8+h
		const buckets: Record<string, { total: number; count: number }> = {
			'<6h': { total: 0, count: 0 },
			'6-7h': { total: 0, count: 0 },
			'7-8h': { total: 0, count: 0 },
			'8+h': { total: 0, count: 0 }
		};
		sleepPts.forEach(p => {
			const key = p.x < 6 ? '<6h' : p.x < 7 ? '6-7h' : p.x < 8 ? '7-8h' : '8+h';
			buckets[key].total += p.y;
			buckets[key].count++;
		});
		return Object.entries(buckets).map(([label, data]) => ({
			label,
			avg: data.count > 0 ? Math.round(data.total / data.count * 10) / 10 : null,
			count: data.count
		}));
	});

	// ─── Social-bucketed mood (grouped bar chart data) ────────────────────────────
	const socialBuckets = $derived.by(() => {
		// Bucket social sessions: 0, 1, 2, 3+
		const buckets: Record<string, { total: number; count: number }> = {
			'0': { total: 0, count: 0 },
			'1': { total: 0, count: 0 },
			'2': { total: 0, count: 0 },
			'3+': { total: 0, count: 0 }
		};
		socialPts.forEach(p => {
			const key = p.x === 0 ? '0' : p.x === 1 ? '1' : p.x === 2 ? '2' : '3+';
			buckets[key].total += p.y;
			buckets[key].count++;
		});
		return Object.entries(buckets).map(([label, data]) => ({
			label: label === '0' ? 'None' : label === '3+' ? '3+ sessions' : label + ' session' + (label !== '1' ? 's' : ''),
			avg: data.count > 0 ? Math.round(data.total / data.count * 10) / 10 : null,
			count: data.count
		}));
	});

	// ─── Habit completion bucketed mood ───────────────────────────────────────────
	const habitBuckets = $derived.by(() => {
		// Bucket completion: 0-25%, 25-50%, 50-75%, 75-100%
		const buckets: Record<string, { total: number; count: number }> = {
			'0-25%': { total: 0, count: 0 },
			'25-50%': { total: 0, count: 0 },
			'50-75%': { total: 0, count: 0 },
			'75-100%': { total: 0, count: 0 }
		};
		scatterPts.forEach(p => {
			const key = p.x < 0.25 ? '0-25%' : p.x < 0.5 ? '25-50%' : p.x < 0.75 ? '50-75%' : '75-100%';
			buckets[key].total += p.y;
			buckets[key].count++;
		});
		return Object.entries(buckets).map(([label, data]) => ({
			label,
			avg: data.count > 0 ? Math.round(data.total / data.count * 10) / 10 : null,
			count: data.count
		}));
	});

	// ─── Correlation summary cards data ───────────────────────────────────────────
	interface CorrelationCard {
		title: string;
		corr: number | null;
		corrLabel: string;
		tone: string;
		dataPoints: number;
		emoji: string;
		insight: string;
	}

	const correlationCards = $derived.by((): CorrelationCard[] => {
		const cards: CorrelationCard[] = [];
		
		// Sleep correlation
		cards.push({
			title: 'Sleep × Mood',
			corr: sleepCorr,
			corrLabel: sleepCorrLabel,
			tone: sleepCorrTone,
			dataPoints: sleepPts.length,
			emoji: '😴',
			insight: sleepCorr !== null && sleepCorr > 0.2 
				? 'More sleep tends to improve your mood.' 
				: sleepCorr !== null && sleepCorr < -0.2
				? 'Sleep duration shows inverse relationship with mood.'
				: 'No clear pattern between sleep and mood yet.'
		});

		// Habit completion correlation
		cards.push({
			title: 'Habits × Mood',
			corr: scatterCorr,
			corrLabel: scatterCorrLabel,
			tone: scatterCorrTone,
			dataPoints: scatterPts.length,
			emoji: '✅',
			insight: scatterCorr !== null && scatterCorr > 0.2
				? 'Completing habits boosts your mood.'
				: scatterCorr !== null && scatterCorr < -0.2
				? 'Habit completion shows unexpected pattern.'
				: 'No clear pattern between habits and mood yet.'
		});

		// Social correlation
		cards.push({
			title: 'Social × Mood',
			corr: socialCorr,
			corrLabel: socialCorrLabel,
			tone: socialCorrTone,
			dataPoints: socialPts.filter(p => p.x > 0).length,
			emoji: '👥',
			insight: socialCorr !== null && socialCorr > 0.2
				? 'Social time positively affects your mood.'
				: socialCorr !== null && socialCorr < -0.2
				? 'Interesting - social time shows inverse pattern.'
				: 'Log more social sessions to see patterns.'
		});

		return cards;
	});

	const hasEnoughCorrelationData = $derived(
		sleepPts.length >= 3 || scatterPts.length >= 3 || socialPts.filter(p => p.x > 0).length >= 3
	);

	// Application funnel
	const funnel = $derived(getApplicationFunnel());
	const funnelMaxCount = $derived(Math.max(1, funnel.stageCounts.applied || 1));
	const funnelBiggestDropoff = $derived.by(() => {
		const f = funnel;
		let biggest = -1;
		let bigIdx = 1;
		for (let k = 1; k < f.funnelStages.length; k++) {
			const prev = f.stageCounts[f.funnelStages[k - 1].id] || 0;
			const cur = f.stageCounts[f.funnelStages[k].id] || 0;
			const drop = prev - cur;
			if (drop > biggest) {
				biggest = drop;
				bigIdx = k;
			}
		}
		return { biggest, bigIdx };
	});

	// ─── Habit Streaks ───────────────────────────────────────────────────────────
	interface HabitStreak { id: string; name: string; streak: number }
	const habitStreaks = $derived.by((): HabitStreak[] => {
		const today = new Date();
		today.setHours(0, 0, 0, 0);
		const streaks: HabitStreak[] = [];
		for (const habit of appState.habits) {
			if (habit.archived) continue;
			let streak = 0;
			const cursor = new Date(today);
			for (let i = 0; i < 365; i++) {
				if (!isScheduled(habit, cursor)) { cursor.setDate(cursor.getDate() - 1); continue; }
				const k = dk(cursor);
				const dayLog = appState.logs[k];
				const e = dayLog && typeof dayLog === 'object' ? (dayLog as unknown as Record<string, unknown>)[habit.id] : undefined;
				const done = habit.type === 'break' ? e === 'kept' : !!e;
				if (!done) break;
				streak++;
				cursor.setDate(cursor.getDate() - 1);
			}
			streaks.push({ id: habit.id, name: habit.name, streak });
		}
		return streaks.sort((a, b) => b.streak - a.streak);
	});

	// ─── Mood logging streak ─────────────────────────────────────────────────────
	const moodStreak = $derived.by(() => {
		let streak = 0;
		const cursor = new Date(); cursor.setHours(0, 0, 0, 0);
		for (let i = 0; i < 365; i++) {
			const m = appState.mood[dk(cursor)] as MoodEntry | undefined;
			if (!m?.overall) break;
			streak++; cursor.setDate(cursor.getDate() - 1);
		}
		return streak;
	});

	const maxHabitStreak = $derived(Math.max(1, habitStreaks[0]?.streak ?? 1));

	function habitDoneOnDay(h: Habit, dateObj: Date): boolean {
		const k = dk(dateObj);
		const dayLog = appState.logs[k];
		const e =
			dayLog && typeof dayLog === 'object'
				? (dayLog as unknown as Record<string, unknown>)[h.id]
				: undefined;
		return h.type === 'break' ? e === 'kept' : !!e;
	}

	let arcRange = $state<'30d' | '90d' | '6mo' | '1yr'>('90d');

	function insightsLoggedDaysCount(): number {
		const ml = appState.mood ?? {};
		let n = 0;
		for (let i = 0; i < 400; i++) {
			const d = new Date();
			d.setDate(d.getDate() - i);
			const m = ml[dk(d)] as MoodEntry | undefined;
			if (m?.overall != null) n++;
		}
		return n;
	}

	const insightsHeroDaysLogged = $derived(insightsLoggedDaysCount());

	const insightsMoodAvg30d = $derived.by(() => {
		let s = 0,
			c = 0;
		for (let i = 0; i < 30; i++) {
			const d = new Date();
			d.setDate(d.getDate() - i);
			const m = appState.mood[dk(d)] as MoodEntry | undefined;
			if (m?.overall != null) {
				s += m.overall;
				c++;
			}
		}
		return c ? Math.round((s / c) * 10) / 10 : null;
	});

	const habitMoodLiftRows = $derived.by(() => {
		const habits = appState.habits.filter((h) => !h.archived && !h.quickCheckin).slice(0, 48);
		type Row = {
			id: string;
			name: string;
			lift: number;
			avgDone: number;
			avgSkip: number;
			nDone: number;
			nSkip: number;
		};
		const rows: Row[] = [];
		for (const h of habits) {
			const doneM: number[] = [];
			const skipM: number[] = [];
			for (let i = 0; i < 120; i++) {
				const d = new Date();
				d.setDate(d.getDate() - i);
				if (!isScheduled(h, d)) continue;
				const m = appState.mood[dk(d)] as MoodEntry | undefined;
				if (m?.overall == null) continue;
				if (habitDoneOnDay(h, d)) doneM.push(m.overall);
				else skipM.push(m.overall);
			}
			if (doneM.length < 3 || skipM.length < 3) continue;
			const avgDone = doneM.reduce((a, b) => a + b, 0) / doneM.length;
			const avgSkip = skipM.reduce((a, b) => a + b, 0) / skipM.length;
			rows.push({
				id: h.id,
				name: h.name,
				lift: avgDone - avgSkip,
				avgDone,
				avgSkip,
				nDone: doneM.length,
				nSkip: skipM.length
			});
		}
		return rows.sort((a, b) => b.lift - a.lift);
	});

	const insightsHeroDriver = $derived(habitMoodLiftRows[0] ?? null);

	type InsightsHeroEditorial =
		| { kind: 'completion-lift'; highAvg: number; lowAvg: number; delta: number; deltaPhrase: string }
		| { kind: 'driver'; name: string; avgDone: number; avgSkip: number }
		| { kind: 'sparse' };

	function insightsDeltaPhrase(delta: number): string {
		const rounded = Math.round(delta * 10) / 10;
		if (rounded >= 0.95 && rounded <= 1.05) return 'a full point above';
		if (rounded >= 1.45 && rounded <= 1.55) return 'one and a half points above';
		if (rounded >= 1.95 && rounded <= 2.05) return 'two full points above';
		return `${rounded} point${rounded === 1 ? '' : 's'} above`;
	}

	const insightsHeroEditorial = $derived.by((): InsightsHeroEditorial => {
		const highMoods: number[] = [];
		const lowMoods: number[] = [];
		for (const day of moodDays) {
			const rate = habitCompletionRate(day);
			if (rate === null) continue;
			const m = appState.mood[dk(day)] as MoodEntry | undefined;
			if (m?.overall == null) continue;
			if (rate >= 0.8) highMoods.push(m.overall);
			else lowMoods.push(m.overall);
		}
		if (highMoods.length >= 3 && lowMoods.length >= 3) {
			const highAvg = Math.round((highMoods.reduce((a, b) => a + b, 0) / highMoods.length) * 10) / 10;
			const lowAvg = Math.round((lowMoods.reduce((a, b) => a + b, 0) / lowMoods.length) * 10) / 10;
			const delta = Math.round((highAvg - lowAvg) * 10) / 10;
			if (delta >= 0.2) {
				return {
					kind: 'completion-lift',
					highAvg,
					lowAvg,
					delta,
					deltaPhrase: insightsDeltaPhrase(delta)
				};
			}
		}
		const r = insightsHeroDriver;
		if (r && Math.abs(r.lift) >= 0.08) {
			return { kind: 'driver', name: r.name, avgDone: r.avgDone, avgSkip: r.avgSkip };
		}
		return { kind: 'sparse' };
	});

	const insightsPageSparse = $derived(
		insightsHeroDaysLogged < 3 &&
			scatterPts.length < 3 &&
			!appState.habits.some((h) => !h.archived && !h.quickCheckin) &&
			sleepPts.length < 3 &&
			!appState.applications.some((a) => a.status !== 'withdrawn')
	);

	const insightsHeroSparse = $derived(insightsHeroDaysLogged < 3);

	const insightsHeroSub = $derived.by(() => {
		if (insightsHeroDaysLogged < 1) {
			return 'Log mood and habits to start seeing patterns — only your real entries appear here.';
		}
		if (insightsHeroDaysLogged < 3) {
			return `${insightsHeroDaysLogged} day${insightsHeroDaysLogged === 1 ? '' : 's'} logged so far. A few more entries unlock the headline insight.`;
		}
		return `${insightsHeroDaysLogged} days of logs. Correlation, not causation — but the pattern keeps showing up.`;
	});

	function insightsSparklineBinary(habitId: string): number[] {
		const h = appState.habits.find((x) => x.id === habitId);
		if (!h) return [];
		const out: number[] = [];
		for (let i = 13; i >= 0; i--) {
			const d = new Date();
			d.setDate(d.getDate() - i);
			out.push(isScheduled(h, d) && habitDoneOnDay(h, d) ? 1 : 0);
		}
		return out;
	}

	function insightsSparkPoly(vals: number[]): string {
		const w = 72,
			h = 22,
			pad = 3;
		if (vals.length < 2) return `${pad},${h / 2} ${w - pad},${h / 2}`;
		return vals
			.map((v, i) => {
				const x = pad + (i / (vals.length - 1)) * (w - pad * 2);
				const y = pad + (1 - v) * (h - pad * 2);
				return `${x},${y}`;
			})
			.join(' ');
	}

	function pctToHeatBg(pct: number): string {
		if (pct <= 0) return 'color-mix(in srgb, var(--g100) 42%, var(--bg2))';
		if (pct < 35) return `color-mix(in srgb, var(--g200) ${48 + pct * 0.9}%, var(--bg2))`;
		if (pct < 55) return `color-mix(in srgb, var(--g300) ${52 + pct * 0.55}%, var(--g100))`;
		return `color-mix(in srgb, var(--g400) ${Math.min(94, 54 + pct * 0.42)}%, var(--g300))`;
	}

	function weekdayHeatTextColor(pct: number | null): string {
		if (pct == null) return 'var(--tx3)';
		return pct >= 48 ? '#fff' : 'var(--g700)';
	}

	const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

	/** Aggregate habit completion % per weekday (Sun–Sat) for the compact heat strip. */
	const weekdayHabitCompletion = $derived.by(() => {
		const habits = appState.habits.filter((h) => !h.archived && !h.quickCheckin);
		return WEEKDAY_LABELS.map((label, dow) => {
			let sched = 0,
				done = 0;
			for (let i = 0; i < 140; i++) {
				const dt = new Date();
				dt.setDate(dt.getDate() - i);
				if (dt.getDay() !== dow) continue;
				for (const h of habits) {
					if (!isScheduled(h, dt)) continue;
					sched++;
					if (habitDoneOnDay(h, dt)) done++;
				}
			}
			const pct = sched ? Math.round((done / sched) * 100) : null;
			return { label, dow, pct, sched };
		});
	});

	const weekdayStripHasData = $derived(
		weekdayHabitCompletion.some((d) => d.pct !== null && d.sched > 0)
	);

	const trackedHabitsForHeat = $derived(
		appState.habits.filter((h) => !h.archived && !h.quickCheckin).length
	);

	const weekdayHeatSubtitle = $derived.by(() => {
		if (!weekdayStripHasData) return 'Completion heat by weekday.';
		let worstDow = -1,
			worstPct = 101;
		for (const d of weekdayHabitCompletion) {
			if (d.pct != null && d.sched > 0 && d.pct < worstPct) {
				worstPct = d.pct;
				worstDow = d.dow;
			}
		}
		if (worstDow >= 0) {
			return `Completion heat by weekday. Softest: ${WEEKDAY_LABELS[worstDow]} (${worstPct}%).`;
		}
		return 'Completion heat by weekday.';
	});

	/** Tag frequency from saved roles vs profile skills (presentation only). */
	const skillDemandRows = $derived.by(() => {
		const tagCount: Record<string, { display: string; count: number }> = {};
		for (const job of appState.interestedJobs) {
			for (const t of job.tags ?? []) {
				const trimmed = t.trim();
				if (!trimmed) continue;
				const key = trimmed.toLowerCase();
				const existing = tagCount[key];
				if (existing) existing.count++;
				else tagCount[key] = { display: trimmed, count: 1 };
			}
		}
		const sorted = Object.values(tagCount)
			.sort((a, b) => b.count - a.count)
			.slice(0, 6);
		if (!sorted.length) return [];
		const maxCount = sorted[0]?.count ?? 1;
		const userSkillNames = new Set(
			appState.careerSkills.map((s) => s.name.toLowerCase().trim()).filter(Boolean)
		);
		return sorted.map((s) => ({
			name: s.display,
			count: s.count,
			pct: Math.round((s.count / maxCount) * 100),
			hasSkill: userSkillNames.has(s.display.toLowerCase())
		}));
	});

	const liftingDrivers = $derived(habitMoodLiftRows.filter((r) => r.lift > 0.05).slice(0, 4));
	const droppingDrivers = $derived(
		[...habitMoodLiftRows].reverse().filter((r) => r.lift < -0.05).slice(0, 4)
	);

	function avgMoodInRange(startDay: number, endDay: number): number | null {
		let s = 0,
			c = 0;
		for (let i = startDay; i <= endDay; i++) {
			const d = new Date();
			d.setDate(d.getDate() - i);
			const m = appState.mood[dk(d)] as MoodEntry | undefined;
			if (m?.overall != null) {
				s += m.overall;
				c++;
			}
		}
		return c ? s / c : null;
	}

	function moodDaysInRange(startDay: number, endDay: number): number {
		let count = 0;
		for (let i = startDay; i <= endDay; i++) {
			const d = new Date();
			d.setDate(d.getDate() - i);
			const m = appState.mood[dk(d)] as MoodEntry | undefined;
			if (m?.overall != null) count++;
		}
		return count;
	}

	function habitLogDaysInRange(startDay: number, endDay: number): number {
		let count = 0;
		for (let i = startDay; i <= endDay; i++) {
			const d = new Date();
			d.setDate(d.getDate() - i);
			const k = dk(d);
			const dayLog = appState.logs[k];
			if (!dayLog || typeof dayLog !== 'object') continue;
			const sched = appState.habits.filter((h) => isScheduled(h, d) && !h.archived);
			if (!sched.length) continue;
			const logged = sched.some((h) => {
				const e = (dayLog as unknown as Record<string, unknown>)[h.id];
				if (h.type === 'break') return e === 'kept' || e === 'broke';
				return e != null && e !== false && e !== '';
			});
			if (logged) count++;
		}
		return count;
	}

	/** Hide trend arrows when comparison is sparse or a rounded zero would read as fake lift. */
	function paceTrendDelta(delta: number | null, comparable: boolean): number | null {
		if (delta == null || !comparable) return null;
		if (Math.abs(delta) < 0.05) return null;
		return delta;
	}

	const paceMetrics = $derived.by(() => {
		const weekMoodDays = moodDaysInRange(0, 6);
		const baseMoodDays = moodDaysInRange(7, 41);
		const moodComparable = weekMoodDays >= 2 && baseMoodDays >= 5;

		const week = avgMoodInRange(0, 6);
		const base = avgMoodInRange(7, 41);
		const moodDeltaRaw =
			week !== null && base !== null ? Math.round((week - base) * 10) / 10 : null;
		const moodDelta = paceTrendDelta(moodDeltaRaw, moodComparable);

		let habitsWeek = 0,
			daysWeek = 0;
		for (let i = 0; i < 7; i++) {
			const d = new Date();
			d.setDate(d.getDate() - i);
			const rate = habitCompletionRate(d);
			if (rate !== null) {
				habitsWeek += rate;
				daysWeek++;
			}
		}
		const hdWeek = daysWeek ? habitsWeek / daysWeek : null;

		let habitsBase = 0,
			daysBase = 0;
		for (let i = 7; i < 42; i++) {
			const d = new Date();
			d.setDate(d.getDate() - i);
			const rate = habitCompletionRate(d);
			if (rate !== null) {
				habitsBase += rate;
				daysBase++;
			}
		}
		const hdBase = daysBase ? habitsBase / daysBase : null;
		const weekHabitLogDays = habitLogDaysInRange(0, 6);
		const baseHabitLogDays = habitLogDaysInRange(7, 41);
		const habitsComparable = weekHabitLogDays >= 2 && baseHabitLogDays >= 5;
		const habitsDeltaRaw =
			hdWeek !== null && hdBase !== null ? Math.round((hdWeek - hdBase) * 10) / 10 : null;
		const habitsDelta = paceTrendDelta(habitsDeltaRaw, habitsComparable);

		let socWeek = 0,
			socBase = 0;
		for (let i = 0; i < 7; i++) {
			const d = new Date();
			d.setDate(d.getDate() - i);
			const sessions = ((appState.social as Record<string, SocialSession[]>)[dk(d)]) || [];
			socWeek += sessions.length;
		}
		for (let i = 7; i < 42; i++) {
			const d = new Date();
			d.setDate(d.getDate() - i);
			const sessions = ((appState.social as Record<string, SocialSession[]>)[dk(d)]) || [];
			socBase += sessions.length;
		}
		const socComparable = socWeek >= 2 && socBase >= 5;
		const socDeltaRaw =
			socWeek > 0 || socBase > 0 ? Math.round((socWeek - socBase / 5) * 10) / 10 : null;
		const socDelta = paceTrendDelta(socDeltaRaw, socComparable);

		const moodPct =
			moodComparable && week !== null && base !== null
				? Math.min(100, Math.max(0, ((week - 1) / 4) * 100))
				: null;

		const appsActive = appState.applications.filter((a) => a.status !== 'withdrawn').length;

		type PaceRow = {
			label: string;
			value: string;
			delta: number | null;
			pct: number | null;
		};
		const rows: PaceRow[] = [];

		if (week !== null && weekMoodDays >= 1) {
			rows.push({
				label: 'Mood avg',
				value: week.toFixed(1),
				delta: moodDelta,
				pct: moodPct
			});
		}

		if (hdWeek !== null && weekHabitLogDays > 0) {
			rows.push({
				label: 'Habits/day',
				value: hdWeek.toFixed(1),
				delta: habitsDelta,
				pct: habitsComparable ? Math.min(100, hdWeek * 100) : null
			});
		}

		if (appsActive > 0) {
			rows.push({
				label: 'Applications',
				value: String(appsActive),
				delta: null,
				pct: null
			});
		}

		if (socWeek > 0 || socBase > 0) {
			rows.push({
				label: 'People reached',
				value: String(Math.round(socWeek)),
				delta: socDelta,
				pct: socWeek > 0 && socComparable ? Math.min(100, socWeek * 12) : null
			});
		}

		return rows;
	});

	function arcDaySpan(): number {
		switch (arcRange) {
			case '30d':
				return 30;
			case '90d':
				return 90;
			case '6mo':
				return 182;
			case '1yr':
				return 365;
			default:
				return 90;
		}
	}

	const insightsArcSeries = $derived.by(() => {
		const span = arcDaySpan();
		const raw: (number | null)[] = [];
		for (let i = span - 1; i >= 0; i--) {
			const d = new Date();
			d.setDate(d.getDate() - i);
			const m = appState.mood[dk(d)] as MoodEntry | undefined;
			raw.push(m?.overall ?? null);
		}
		const smoothed: number[] = [];
		for (let i = 0; i < raw.length; i++) {
			const slice = raw.slice(Math.max(0, i - 3), Math.min(raw.length, i + 4));
			const nums = slice.filter((x): x is number => x != null);
			smoothed.push(nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 3);
		}
		return smoothed;
	});

	const insightsArcPoly = $derived.by(() => {
		const series = insightsArcSeries;
		if (!series.length) return '';
		const W = 800,
			H = 120,
			pl = 40,
			pr = 16,
			pt = 16,
			pb = 28,
			iw = W - pl - pr,
			ih = H - pt - pb;
		return series
			.map((y, i) => {
				const x = pl + (i / Math.max(1, series.length - 1)) * iw;
				const yy = pt + ih - ((y - 1) / 4) * ih;
				return `${x},${yy}`;
			})
			.join(' ');
	});

	// ─── Chart rendering helpers ──────────────────────────────────────────────────
	function linearRegression(xs: number[], ys: number[]) {
		const n = xs.length;
		if (n < 4) return null;
		let sx = 0, sy = 0, sxy = 0, sxx = 0;
		for (let j = 0; j < n; j++) {
			sx += xs[j];
			sy += ys[j];
			sxy += xs[j] * ys[j];
			sxx += xs[j] * xs[j];
		}
		const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx);
		const intercept = (sy - slope * sx) / n;
		let y0 = intercept, y1 = slope + intercept;
		y0 = Math.max(1, Math.min(5, y0));
		y1 = Math.max(1, Math.min(5, y1));
		return { y0, y1 };
	}
</script>

<svelte:head>
	<title>Insights — Ritual</title>
</svelte:head>

<div class="insights-page" class:insights-page--sparse={insightsPageSparse}>
<div class="insights-hero" class:insights-hero--sparse={insightsHeroSparse}>
	<SectionLabel>INSIGHTS</SectionLabel>
	<h2 class="insights-hero-headline" style:font-family="var(--sf)">
		{#if insightsHeroEditorial.kind === 'completion-lift'}
			Days you keep 80%+ of habits, your mood averages
			<span class="insights-hero-metric">{insightsHeroEditorial.highAvg}</span>
			— {insightsHeroEditorial.deltaPhrase} your low-completion days.
		{:else if insightsHeroEditorial.kind === 'driver'}
			Days you kept «{insightsHeroEditorial.name}» averaged
			<span class="insights-hero-metric">{insightsHeroEditorial.avgDone.toFixed(1)}</span>
			/ 5 mood. Scheduled days without it averaged {insightsHeroEditorial.avgSkip.toFixed(1)}.
		{:else}
			Your journal is still thin — a few more mood and habit days will sharpen the headline.
		{/if}
	</h2>
	<p class="insights-hero-sub" style:font-family="var(--sf)">{insightsHeroSub}</p>
</div>

<!-- Editorial analytics grid — explicit card order per design spec -->
<div class="insights-editorial-grid">
	<div class="insights-slot-scatter">
		<Card class="insights-chart-card" padding={14}>
			<CardHead eyebrow="CORRELATION" title="More habits kept, better days">
				{#snippet hint()}
					{#if scatterPts.length >= 3}
						<p class="insights-section-sub">x = completion rate · y = mood · 90 days</p>
					{/if}
				{/snippet}
			</CardHead>
			{#if scatterPts.length < 3}
				<div class="in-chart-area in-chart-area--empty">Log mood + habits for at least 3 days to see this chart.</div>
			{:else}
				{@const W = 680}
				{@const H = 240}
				{@const PL = 30}
				{@const PR = 10}
				{@const PT = 4}
				{@const PB = 24}
				{@const iW = W - PL - PR}
				{@const iH = H - PT - PB}
				{@const regr = linearRegression(scatterPts.map(p => p.x), scatterPts.map(p => p.y))}
				<div class="insights-scatter-chart-wrap">
					<svg viewBox="0 0 {W} {H}" class="insights-svg insights-svg--scatter" aria-hidden="true">
						{#each [1, 2, 3, 4, 5] as sc (sc)}
							{@const yp = PT + iH - (sc - 1) / 4 * iH}
							<line x1={PL} y1={yp} x2={W - PR} y2={yp} stroke="var(--bd)" stroke-width="0.5" stroke-dasharray="2 4" opacity="0.35" />
						{/each}
						<line x1={PL} y1={PT} x2={PL} y2={H - PB} stroke="var(--bd2)" stroke-width="1" />
						<line x1={PL} y1={H - PB} x2={W - PR} y2={H - PB} stroke="var(--bd2)" stroke-width="1" />
						{#each [1, 2, 3, 4, 5] as sc (sc)}
							{@const yp = PT + iH - (sc - 1) / 4 * iH}
							<text x={PL - 6} y={yp + 3.5} text-anchor="end" font-size="9" fill="var(--tx3)">{sc}</text>
						{/each}
						{#each [0, 0.5, 1] as v (v)}
							{@const xp = PL + v * iW}
							<text x={xp} y={H - PB + 14} text-anchor="middle" font-size="9" fill="var(--tx3)">{Math.floor(v * 100)}%</text>
						{/each}
						<text x={PL + iW / 2} y={H - 4} text-anchor="middle" font-size="8.5" fill="var(--tx3)" letter-spacing="0.08em">HABITS DONE</text>
						<text x="10" y={PT + iH / 2} text-anchor="middle" font-size="8.5" fill="var(--tx3)" transform="rotate(-90,10,{PT + iH / 2})">MOOD</text>
						{#if regr}
							{@const px0 = PL}
							{@const py0 = PT + iH - (regr.y0 - 1) / 4 * iH}
							{@const px1 = PL + iW}
							{@const py1 = PT + iH - (regr.y1 - 1) / 4 * iH}
							<line x1={px0} y1={py0} x2={px1} y2={py1} stroke="var(--g400)" stroke-width="1.75" stroke-dasharray="5,4" opacity="0.75" />
						{/if}
						{#each scatterPts as p (p)}
							{@const cx = PL + p.x * iW}
							{@const cy = PT + iH - (p.y - 1) / 4 * iH}
							<circle cx={cx} cy={cy} r="6" fill="var(--g400)" fill-opacity="0.55" stroke="var(--g500)" stroke-width="0.75">
								<title>{p.d}: mood {p.y}, {Math.round(p.x * 100)}% habits</title>
							</circle>
						{/each}
					</svg>
				</div>
				{#if scatterCorr !== null}
					<p class="insights-scatter-footnote insights-scatter-footnote--{scatterCorrTone}">
						{scatterCorrLabel} {scatterCorr > 0 ? 'positive' : 'negative'} correlation
						<span class="insights-scatter-footnote-r">r = {scatterCorr}</span>
					</p>
				{/if}
				{@const scatterAvgMood = Math.round(scatterPts.reduce((s, p) => s + p.y, 0) / scatterPts.length * 10) / 10}
				<p class="sr-only" aria-live="polite">
					Mood vs habit completion chart: {scatterPts.length} data point{scatterPts.length !== 1 ? 's' : ''}.
					{scatterCorr !== null ? `${scatterCorrLabel} ${scatterCorr > 0 ? 'positive' : 'negative'} correlation (r = ${scatterCorr}). Average mood: ${scatterAvgMood}.` : 'No correlation data.'}
				</p>
			{/if}
		</Card>
	</div>

	<div class="insights-slot-weekday">
		<Card class="insights-chart-card insights-weekday-card" padding={12}>
			<CardHead eyebrow="PATTERNS · BY DAY" title="When you actually do it">
				{#snippet hint()}
					<p class="insights-section-sub">{weekdayHeatSubtitle}</p>
				{/snippet}
			</CardHead>
			{#if !trackedHabitsForHeat}
				<div class="in-chart-area in-chart-area--empty insights-weekday-empty">
					Add tracked habits to see weekday completion percentages.
				</div>
			{:else if !weekdayStripHasData}
				<div class="in-chart-area in-chart-area--empty insights-weekday-empty">
					Log habits on scheduled days to build weekday completion rates.
				</div>
			{:else}
				<div class="insights-weekday-strip" role="img" aria-label="Habit completion percentage by weekday">
					{#each weekdayHabitCompletion as day (day.dow)}
						<div class="insights-weekday-tile">
							<div
								class="insights-weekday-block"
								style:background={day.pct != null ? pctToHeatBg(day.pct) : 'color-mix(in srgb, var(--g100) 38%, var(--bg2))'}
							>
								<span
									class="insights-weekday-pct"
									style:color={weekdayHeatTextColor(day.pct)}
								>
									{day.pct != null ? `${day.pct}%` : '—'}
								</span>
							</div>
							<span class="insights-weekday-label">{day.label}</span>
						</div>
					{/each}
				</div>
			{/if}
		</Card>
	</div>

	<div class="insights-slot-drivers">
	<Card class="insights-drivers-card" padding={12}>
		<CardHead eyebrow="DRIVERS" title="What's moving the needle">
			{#snippet hint()}
				{#if insightsMoodAvg30d != null}
					<p class="insights-section-sub">
						Inferred lift vs your 30-day baseline of {insightsMoodAvg30d}. Uses scheduled-day splits where mood exists.
					</p>
				{:else}
					<p class="insights-section-sub">
						Log mood on scheduled habit days to see lift vs your baseline.
					</p>
				{/if}
			{/snippet}
		</CardHead>
		<div class="insights-drivers-cols">
			<div class="insights-drivers-col">
				<div class="insights-drivers-col-header">↑ LIFTING</div>
				{#each liftingDrivers as d (d.id)}
					<div class="insights-driver-row">
						<div class="insights-driver-info">
							<span class="insights-driver-name">{d.name}</span>
							<span class="insights-driver-days">{d.nDone}+{d.nSkip} mood days</span>
						</div>
						<svg class="insights-driver-spark" viewBox="0 0 72 22" width="72" height="22" aria-hidden="true">
							<rect x="0" y="0" width="72" height="22" rx="4" fill="var(--bg3)" />
							<polyline
								points={insightsSparkPoly(insightsSparklineBinary(d.id))}
								fill="none"
								stroke="var(--g400)"
								stroke-width="1.25"
								stroke-linecap="round"
							/>
						</svg>
						<span class="insights-driver-score" style:color="var(--g400)" style:font-family="var(--sf)">+{d.lift.toFixed(1)}</span>
					</div>
				{:else}
					<p class="insights-driver-empty">No positive lifts detected yet.</p>
				{/each}
			</div>
			<div class="insights-drivers-col">
				<div class="insights-drivers-col-header">↓ DROPPING</div>
				{#each droppingDrivers as d (d.id)}
					<div class="insights-driver-row">
						<div class="insights-driver-info">
							<span class="insights-driver-name">{d.name}</span>
							<span class="insights-driver-days">{d.nDone}+{d.nSkip} mood days</span>
						</div>
						<svg class="insights-driver-spark" viewBox="0 0 72 22" width="72" height="22" aria-hidden="true">
							<rect x="0" y="0" width="72" height="22" rx="4" fill="var(--bg3)" />
							<polyline
								points={insightsSparkPoly(insightsSparklineBinary(d.id))}
								fill="none"
								stroke="var(--r600)"
								stroke-width="1.25"
								stroke-linecap="round"
							/>
						</svg>
						<span class="insights-driver-score" style:color="var(--a400)" style:font-family="var(--sf)">{d.lift.toFixed(1)}</span>
					</div>
				{:else}
					<p class="insights-driver-empty">No negative lifts detected yet.</p>
				{/each}
			</div>
		</div>
	</Card>
	</div>

	<div class="insights-slot-pace">
		<Card class="insights-pace-card" padding={12}>
			<CardHead eyebrow="THIS WEEK · VS 6-WEEK BASELINE" title="Pace check" />
			{#if paceMetrics.length}
				{#each paceMetrics as m (m.label)}
					<div class="insights-pace-row">
						<span class="insights-pace-label">{m.label}</span>
						<span class="insights-pace-val">
							{m.value}
							{#if m.delta != null}
								<span
									class="insights-pace-delta"
									style:color={m.delta >= 0 ? 'var(--g400)' : 'var(--r600)'}
								>
									{m.delta >= 0 ? '↑' : '↓'}{Math.abs(m.delta).toFixed(1)}
								</span>
							{/if}
						</span>
					</div>
					{#if m.pct != null}
						<div class="insights-pace-bar-bg">
							<div
								class="insights-pace-bar-fill"
								style:width="{m.pct}%"
								style:background="var(--g400)"
							></div>
						</div>
					{/if}
				{/each}
				<p class="insights-pace-baseline-note">| baseline · 6-week median mood window where present</p>
			{:else}
				<p class="insights-driver-empty">Not enough data for a pace check yet.</p>
			{/if}
		</Card>
	</div>

	<div class="insights-slot-arc">
		<Card class="insights-arc-card" padding={12}>
			<CardHead eyebrow="90-DAY MOOD ARC" title="The long view">
				{#snippet hint()}
					<p class="insights-section-sub">7-point smoothed rolling average across the visible span.</p>
				{/snippet}
				{#snippet action()}
					<Switch
						class="insights-arc-switch"
						options={ARC_RANGE_OPTIONS}
						value={arcRange}
						onchange={(id) => (arcRange = id as '30d' | '90d' | '6mo' | '1yr')}
					/>
				{/snippet}
			</CardHead>
			{#if insightsArcSeries.length}
				<svg class="insights-arc-svg" viewBox="0 0 800 120" aria-hidden="true">
					<line x1="40" y1="92" x2="784" y2="92" stroke="var(--bd2)" stroke-width="1" />
					<polyline points={insightsArcPoly} fill="none" stroke="var(--g400)" stroke-width="2" stroke-linecap="round" />
				</svg>
			{:else}
				<p class="insights-driver-empty">Log mood on more days to render the arc.</p>
			{/if}
		</Card>
	</div>

	{#if CAREER_ENABLED}
	<div class="insights-slot-skill">
		<Card class="insights-skill-card" padding={12}>
			<CardHead eyebrow="CAREER SIGNALS" title="Skill demand vs you">
				{#snippet hint()}
					<p class="insights-section-sub">Top skills from saved roles vs your profile.</p>
				{/snippet}
			</CardHead>
			{#if skillDemandRows.length}
				<div class="insights-skill-demand">
					{#each skillDemandRows as row (row.name)}
						<div class="insights-skill-row">
							<span class="insights-skill-name">{row.name}</span>
							<div class="insights-skill-track">
								<div
									class="insights-skill-fill"
									style:width="{row.pct}%"
									style:background={row.hasSkill ? 'var(--g400)' : 'var(--a400)'}
								></div>
							</div>
							<span class="insights-skill-count">{row.count}</span>
							{#if row.hasSkill}
								<span class="insights-skill-you">YOU</span>
							{:else}
								<span class="insights-skill-spacer" aria-hidden="true"></span>
							{/if}
						</div>
					{/each}
				</div>
				<p class="insights-skill-legend">
					<span class="insights-skill-legend-swatch insights-skill-legend-swatch--have"></span>
					In your skills
					<span class="insights-skill-legend-swatch insights-skill-legend-swatch--gap"></span>
					Gap to address
				</p>
			{:else}
				<p class="insights-driver-empty">Save roles with tags to see market demand vs your skills.</p>
			{/if}
		</Card>
	</div>
	{/if}
</div>

<!-- ═══════════════════════════════════════════════════════════════════════════════
     CORRELATIONS SECTION — Cross-tab insights
     ═══════════════════════════════════════════════════════════════════════════════ -->
<div class="insights-corr-section">
<SectionLabel>Cross-tab correlations</SectionLabel>

{#if !hasEnoughCorrelationData}
	<Card class="insights-empty-card" padding={14}>
		<div class="in-chart-area in-chart-area--empty">
		<svg class="in-empty-icon" width="32" height="28" viewBox="0 0 32 28" fill="none" aria-hidden="true"><rect x="0" y="14" width="6" height="14" rx="2" fill="currentColor" opacity=".35"/><rect x="9" y="7" width="6" height="21" rx="2" fill="currentColor" opacity=".55"/><rect x="18" y="0" width="6" height="28" rx="2" fill="currentColor" opacity=".75"/><rect x="27" y="10" width="6" height="18" rx="2" fill="currentColor" opacity=".55"/></svg>
		<p>Log more data to see correlations</p>
		<p class="insights-empty-hint">Track mood, sleep, habits, and social time for at least 3 days to reveal patterns.</p>
		</div>
	</Card>
{:else}
	<!-- Sleep vs mood — lower cross-tab section -->
	{#if sleepPts.length >= 3}
		{@const SW = 680}
		{@const SH = 168}
		{@const SPL = 36}
		{@const SPR = 12}
		{@const SPT = 12}
		{@const SPB = 28}
		{@const SIW = SW - SPL - SPR}
		{@const SIH = SH - SPT - SPB}
		<div class="insights-bar-section">
			<SectionLabel>Sleep vs mood</SectionLabel>
			<Card class="insights-chart-card insights-sleep-card" padding={12}>
				<div class="in-chart-area insights-chart-area--scatter">
					{#if sleepCorr !== null}
						<div class="insights-corr-caption insights-corr-caption--{sleepCorrTone}">
							{sleepCorrLabel} {sleepCorr > 0 ? 'positive' : 'negative'} correlation &nbsp;<span class="insights-corr-r">r = {sleepCorr}</span>
						</div>
					{/if}
					<svg viewBox="0 0 {SW} {SH}" class="insights-svg insights-svg--scatter" aria-hidden="true">
						<line x1={SPL} y1={SPT} x2={SPL} y2={SH - SPB} stroke="var(--bd2)" stroke-width="1" />
						<line x1={SPL} y1={SH - SPB} x2={SW - SPR} y2={SH - SPB} stroke="var(--bd2)" stroke-width="1" />
						{#each [1, 2, 3, 4, 5] as sc (sc)}
							{@const yp = SPT + SIH - (sc - 1) / 4 * SIH}
							<text x={SPL - 4} y={yp + 4} text-anchor="end" font-size="9" fill="var(--tx3)">{sc}</text>
						{/each}
						{#each [0, 4, 8, maxSleep].filter((v, i, a) => a.indexOf(v) === i && v <= maxSleep) as v (v)}
							{@const xp = SPL + v / maxSleep * SIW}
							<text x={xp} y={SH - SPB + 16} text-anchor="middle" font-size="9" fill="var(--tx3)">{v}h</text>
						{/each}
						<text x={SPL + SIW / 2} y={SH} text-anchor="middle" font-size="9" fill="var(--tx3)">Sleep hours</text>
						<text x="10" y={SPT + SIH / 2} text-anchor="middle" font-size="9" fill="var(--tx3)" transform="rotate(-90,10,{SPT + SIH / 2})">Mood</text>
						{#each sleepPts as p (p)}
							{@const cx = SPL + p.x / maxSleep * SIW}
							{@const cy = SPT + SIH - (p.y - 1) / 4 * SIH}
							<circle cx={cx} cy={cy} r="5" fill="var(--t400)" fill-opacity="0.65" stroke="var(--t600)" stroke-width="0.5">
								<title>{p.d}: mood {p.y}, {p.x}h sleep</title>
							</circle>
						{/each}
					</svg>
				</div>
				{@const sleepAvg = Math.round(sleepPts.reduce((s, p) => s + p.x, 0) / sleepPts.length * 10) / 10}
				<p class="sr-only" aria-live="polite">
					Sleep vs mood chart: {sleepPts.length} data point{sleepPts.length !== 1 ? 's' : ''}.
					{sleepCorr !== null ? `${sleepCorrLabel} ${sleepCorr > 0 ? 'positive' : 'negative'} correlation (r = ${sleepCorr}). Average sleep: ${sleepAvg} hours.` : 'No correlation data.'}
				</p>
			</Card>
		</div>
	{/if}
	<!-- Correlation summary cards -->
	<div class="insights-corr-grid">
		{#each correlationCards as card (card.title)}
			<Card class="insights-corr-card" padding={12}>
				<div class="insights-corr-card-header">
					<span class="insights-corr-emoji">{card.emoji}</span>
					<span class="insights-corr-title">{card.title}</span>
				</div>
				{#if card.dataPoints < 3}
					<div class="insights-corr-nodata">
						<span class="insights-corr-nodata-n">{card.dataPoints}</span> data point{card.dataPoints !== 1 ? 's' : ''}
						<span class="insights-corr-nodata-hint">Need 3+ for correlation</span>
					</div>
				{:else if card.corr !== null}
					<div class="insights-corr-stat insights-corr-stat--{card.tone}">
						<span class="insights-corr-direction">{card.corr > 0 ? '↑' : card.corr < 0 ? '↓' : '→'}</span>
						<span class="insights-corr-strength">{card.corrLabel}</span>
						<span class="insights-corr-r">r = {card.corr}</span>
					</div>
					<p class="insights-corr-insight">{card.insight}</p>
				{:else}
					<div class="insights-corr-nodata">
						<span class="insights-corr-nodata-hint">Not enough variation in data</span>
					</div>
				{/if}
			</Card>
		{/each}
	</div>

	<!-- Mood by sleep bucket bar chart -->
	{#if sleepPts.length >= 3}
		{@const BBW = 420}
		{@const BBH = 140}
		{@const BPL = 36}
		{@const BPR = 12}
		{@const BPT = 12}
		{@const BPB = 32}
		{@const BIW = BBW - BPL - BPR}
		{@const BIH = BBH - BPT - BPB}
		{@const barW = BIW / 4 * 0.65}
		{@const gap = BIW / 4 * 0.35}
		<div class="insights-bar-section">
			<SectionLabel>Mood by sleep duration</SectionLabel>
			<Card class="insights-bar-card" padding={12}>
		<div class="in-chart-area">

			<svg viewBox="0 0 {BBW} {BBH}" class="insights-svg" aria-hidden="true">
				<!-- Axes -->
				<line x1={BPL} y1={BPT} x2={BPL} y2={BBH - BPB} stroke="var(--bd2)" stroke-width="1" />
				<line x1={BPL} y1={BBH - BPB} x2={BBW - BPR} y2={BBH - BPB} stroke="var(--bd2)" stroke-width="1" />
				<!-- Y-axis labels -->
				{#each [1, 2, 3, 4, 5] as sc (sc)}
					{@const yp = BPT + BIH - (sc - 1) / 4 * BIH}
					<text x={BPL - 4} y={yp + 3} text-anchor="end" font-size="9" fill="var(--tx3)">{sc}</text>
				{/each}
				<!-- Bars -->
				{#each sleepBuckets as bucket, idx (bucket.label)}
					{@const barX = BPL + gap / 2 + idx * (barW + gap)}
					{@const barH = bucket.avg !== null ? (bucket.avg - 1) / 4 * BIH : 0}
					{@const barY = BBH - BPB - barH}
					{@const col = bucket.avg !== null ? (bucket.avg >= 4 ? 'var(--g400)' : bucket.avg >= 3 ? 'var(--a400)' : 'var(--r400)') : 'var(--bd2)'}
					{#if bucket.avg !== null}
						<rect x={barX} y={barY} width={barW} height={barH} fill={col} fill-opacity="0.7" rx="3" />
						<text x={barX + barW / 2} y={barY - 4} text-anchor="middle" font-size="10" fill="var(--tx)" font-weight="600">{bucket.avg}</text>
					{:else}
						<text x={barX + barW / 2} y={BBH - BPB - 8} text-anchor="middle" font-size="9" fill="var(--tx3)">—</text>
					{/if}
					<text x={barX + barW / 2} y={BBH - BPB + 14} text-anchor="middle" font-size="9" fill="var(--tx3)">{bucket.label}</text>
					{#if bucket.count > 0}
						<text x={barX + barW / 2} y={BBH - BPB + 24} text-anchor="middle" font-size="8" fill="var(--tx3)">n={bucket.count}</text>
					{/if}
				{/each}
				<!-- Axis title -->
				<text x={BPL - 12} y={BPT + BIH / 2} text-anchor="middle" font-size="9" fill="var(--tx3)" transform="rotate(-90,{BPL - 12},{BPT + BIH / 2})">Avg Mood</text>
			</svg>
		</div>
			</Card>
		</div>
	{/if}

	<!-- Mood by social sessions bar chart -->
	{#if socialPts.length >= 3}
		{@const SBW = 420}
		{@const SBH = 140}
		{@const SBPL = 36}
		{@const SBPR = 12}
		{@const SBPT = 12}
		{@const SBPB = 32}
		{@const SBIW = SBW - SBPL - SBPR}
		{@const SBIH = SBH - SBPT - SBPB}
		{@const sBarW = SBIW / 4 * 0.65}
		{@const sGap = SBIW / 4 * 0.35}
		<div class="insights-bar-section">
			<SectionLabel>Mood by social activity</SectionLabel>
			<Card class="insights-bar-card" padding={12}>
		<div class="in-chart-area">
			<svg viewBox="0 0 {SBW} {SBH}" class="insights-svg" aria-hidden="true">
				<!-- Axes -->
				<line x1={SBPL} y1={SBPT} x2={SBPL} y2={SBH - SBPB} stroke="var(--bd2)" stroke-width="1" />
				<line x1={SBPL} y1={SBH - SBPB} x2={SBW - SBPR} y2={SBH - SBPB} stroke="var(--bd2)" stroke-width="1" />
				<!-- Y-axis labels -->
				{#each [1, 2, 3, 4, 5] as sc (sc)}
					{@const yp = SBPT + SBIH - (sc - 1) / 4 * SBIH}
					<text x={SBPL - 4} y={yp + 3} text-anchor="end" font-size="9" fill="var(--tx3)">{sc}</text>
				{/each}
				<!-- Bars -->
				{#each socialBuckets as bucket, idx (bucket.label)}
					{@const barX = SBPL + sGap / 2 + idx * (sBarW + sGap)}
					{@const barH = bucket.avg !== null ? (bucket.avg - 1) / 4 * SBIH : 0}
					{@const barY = SBH - SBPB - barH}
					{@const col = bucket.avg !== null ? (bucket.avg >= 4 ? 'var(--g400)' : bucket.avg >= 3 ? 'var(--a400)' : 'var(--r400)') : 'var(--bd2)'}
					{#if bucket.avg !== null}
						<rect x={barX} y={barY} width={sBarW} height={barH} fill={col} fill-opacity="0.7" rx="3" />
						<text x={barX + sBarW / 2} y={barY - 4} text-anchor="middle" font-size="10" fill="var(--tx)" font-weight="600">{bucket.avg}</text>
					{:else}
						<text x={barX + sBarW / 2} y={SBH - SBPB - 8} text-anchor="middle" font-size="9" fill="var(--tx3)">—</text>
					{/if}
					<text x={barX + sBarW / 2} y={SBH - SBPB + 14} text-anchor="middle" font-size="9" fill="var(--tx3)">{bucket.label}</text>
					{#if bucket.count > 0}
						<text x={barX + sBarW / 2} y={SBH - SBPB + 24} text-anchor="middle" font-size="8" fill="var(--tx3)">n={bucket.count}</text>
					{/if}
				{/each}
				<!-- Axis title -->
				<text x={SBPL - 12} y={SBPT + SBIH / 2} text-anchor="middle" font-size="9" fill="var(--tx3)" transform="rotate(-90,{SBPL - 12},{SBPT + SBIH / 2})">Avg Mood</text>
			</svg>
		</div>
			</Card>
		</div>
	{/if}

	<!-- Mood by habit completion bar chart -->
	{#if scatterPts.length >= 3}
		{@const HBW = 420}
		{@const HBH = 140}
		{@const HBPL = 36}
		{@const HBPR = 12}
		{@const HBPT = 12}
		{@const HBPB = 32}
		{@const HBIW = HBW - HBPL - HBPR}
		{@const HBIH = HBH - HBPT - HBPB}
		{@const hBarW = HBIW / 4 * 0.65}
		{@const hGap = HBIW / 4 * 0.35}
		<div class="insights-bar-section">
			<SectionLabel>Mood by habit completion</SectionLabel>
			<Card class="insights-bar-card" padding={12}>
		<div class="in-chart-area">

			<svg viewBox="0 0 {HBW} {HBH}" class="insights-svg" aria-hidden="true">
				<!-- Axes -->
				<line x1={HBPL} y1={HBPT} x2={HBPL} y2={HBH - HBPB} stroke="var(--bd2)" stroke-width="1" />
				<line x1={HBPL} y1={HBH - HBPB} x2={HBW - HBPR} y2={HBH - HBPB} stroke="var(--bd2)" stroke-width="1" />
				<!-- Y-axis labels -->
				{#each [1, 2, 3, 4, 5] as sc (sc)}
					{@const yp = HBPT + HBIH - (sc - 1) / 4 * HBIH}
					<text x={HBPL - 4} y={yp + 3} text-anchor="end" font-size="9" fill="var(--tx3)">{sc}</text>
				{/each}
				<!-- Bars -->
				{#each habitBuckets as bucket, idx (bucket.label)}
					{@const barX = HBPL + hGap / 2 + idx * (hBarW + hGap)}
					{@const barH = bucket.avg !== null ? (bucket.avg - 1) / 4 * HBIH : 0}
					{@const barY = HBH - HBPB - barH}
					{@const col = bucket.avg !== null ? (bucket.avg >= 4 ? 'var(--g400)' : bucket.avg >= 3 ? 'var(--a400)' : 'var(--r400)') : 'var(--bd2)'}
					{#if bucket.avg !== null}
						<rect x={barX} y={barY} width={hBarW} height={barH} fill={col} fill-opacity="0.7" rx="3" />
						<text x={barX + hBarW / 2} y={barY - 4} text-anchor="middle" font-size="10" fill="var(--tx)" font-weight="600">{bucket.avg}</text>
					{:else}
						<text x={barX + hBarW / 2} y={HBH - HBPB - 8} text-anchor="middle" font-size="9" fill="var(--tx3)">—</text>
					{/if}
					<text x={barX + hBarW / 2} y={HBH - HBPB + 14} text-anchor="middle" font-size="9" fill="var(--tx3)">{bucket.label}</text>
					{#if bucket.count > 0}
						<text x={barX + hBarW / 2} y={HBH - HBPB + 24} text-anchor="middle" font-size="8" fill="var(--tx3)">n={bucket.count}</text>
					{/if}
				{/each}
				<!-- Axis title -->
				<text x={HBPL - 12} y={HBPT + HBIH / 2} text-anchor="middle" font-size="9" fill="var(--tx3)" transform="rotate(-90,{HBPL - 12},{HBPT + HBIH / 2})">Avg Mood</text>
			</svg>
		</div>
			</Card>
		</div>
	{/if}
{/if}
</div>

{#if CAREER_ENABLED && funnel.activeApps.length}
<!-- Application funnel -->
<Card class="insights-funnel-card" padding={12}>
<div class="in-chart-area">
		{#each funnel.funnelStages as fs, idx (idx)}
			{@const count = funnel.stageCounts[fs.id] || 0}
			{@const prev = idx > 0 ? funnel.stageCounts[funnel.funnelStages[idx - 1].id] : count}
			{@const pct = funnelMaxCount ? Math.round(count / funnelMaxCount * 100) : 0}
			{@const convPct = (idx > 0 && prev) ? Math.round(count / prev * 100) : null}
			{@const barPct = funnelMaxCount ? count / funnelMaxCount * 100 : 0}
			{@const stageColors = ['var(--b400)', 'var(--a400)', 'var(--p400)', 'var(--g400)']}
			{@const col = stageColors[idx] || 'var(--b400)'}

			<div class="insights-funnel-stage">
				<div class="insights-funnel-row">
					<span class="insights-funnel-label">{fs.label}</span>
					<span class="insights-funnel-meta">{count}&nbsp;<span class="insights-funnel-meta-sub">({pct}% of total{convPct !== null ? `, ${convPct}% from prior` : ''})&nbsp;</span></span>
				</div>
				<div class="prog-bar-bg"><div class="prog-bar-fill" style="width:{barPct}%;background:{col}"></div></div>
			</div>
		{/each}

		{#if funnelBiggestDropoff.biggest > 0}
			<div class="insights-dropoff">
				<div class="insights-dropoff-title">
					Biggest drop-off: {funnel.funnelStages[funnelBiggestDropoff.bigIdx - 1].label} → {funnel.funnelStages[funnelBiggestDropoff.bigIdx].label}
				</div>
				<div class="insights-dropoff-body">
					{funnelBiggestDropoff.biggest} application{funnelBiggestDropoff.biggest !== 1 ? 's' : ''} didn't advance. Focus on interview prep or follow-ups to improve conversion here.
				</div>
			</div>
		{/if}
</div>
</Card>
{/if}
</div>

<style>
	.insights-page {
		width: 100%;
		max-width: none;
		margin: 0;
		padding: 0 0 var(--space-3);
		box-sizing: border-box;
	}

	.insights-page :global(.insights-editorial-grid) {
		display: grid;
		grid-template-columns: minmax(0, 7fr) minmax(0, 5fr);
		grid-template-areas:
			'scatter weekday'
			'drivers pace'
			'arc skill';
		gap: var(--space-2);
		margin-bottom: var(--space-2);
		align-items: start;
	}

	.insights-slot-scatter {
		grid-area: scatter;
		min-width: 0;
	}
	.insights-slot-weekday {
		grid-area: weekday;
		min-width: 0;
	}
	.insights-slot-drivers {
		grid-area: drivers;
		min-width: 0;
	}
	.insights-slot-pace {
		grid-area: pace;
		min-width: 0;
	}
	.insights-slot-arc {
		grid-area: arc;
		min-width: 0;
	}
	.insights-slot-skill {
		grid-area: skill;
		min-width: 0;
	}

	.insights-page :global(.insights-chart-card.card),
	.insights-page :global(.insights-drivers-card.card),
	.insights-page :global(.insights-pace-card.card),
	.insights-page :global(.insights-arc-card.card),
	.insights-page :global(.insights-skill-card.card),
	.insights-page :global(.insights-funnel-card.card),
	.insights-page :global(.insights-corr-card.card),
	.insights-page :global(.insights-bar-card.card),
	.insights-page :global(.insights-empty-card.card) {
		background: color-mix(in srgb, var(--bg3) 82%, var(--g50));
		border: 0.5px solid color-mix(in srgb, var(--bd) 58%, transparent);
		border-radius: var(--radius-lg);
		box-shadow:
			0 1px 0 color-mix(in srgb, var(--tx) 2.5%, transparent),
			0 8px 22px color-mix(in srgb, var(--tx) 3.5%, transparent);
		margin-bottom: 0;
	}

	.insights-page :global(.card:hover),
	.insights-page :global(.insights-chart-card.card:hover),
	.insights-page :global(.insights-corr-card.card:hover),
	.insights-page :global(.insights-bar-card.card:hover) {
		transform: none;
		border-color: color-mix(in srgb, var(--bd) 58%, transparent);
		box-shadow:
			0 1px 0 color-mix(in srgb, var(--tx) 2.5%, transparent),
			0 8px 22px color-mix(in srgb, var(--tx) 3.5%, transparent);
	}

	.insights-page :global(.card-head) {
		margin-bottom: var(--space-1);
		align-items: flex-start;
	}

	.insights-page :global(.card-head__title) {
		font-size: clamp(15px, 1.12vw, 17px);
		font-weight: 600;
		line-height: 1.22;
		letter-spacing: -0.015em;
	}

	.insights-page :global(.card-head .section-label) {
		margin-bottom: var(--space-0-5);
		font-size: 0.58rem;
		letter-spacing: 0.1em;
		color: var(--tx3);
	}

	.insights-page :global(.card-head__hint) {
		margin-top: var(--space-0-5);
		font-size: 0.68rem;
		color: var(--tx3);
		line-height: 1.35;
	}

	.insights-page :global(.insights-chart-card .card-head),
	.insights-page :global(.insights-drivers-card .card-head),
	.insights-page :global(.insights-pace-card .card-head),
	.insights-page :global(.insights-arc-card .card-head),
	.insights-page :global(.insights-skill-card .card-head) {
		margin-bottom: var(--space-1);
	}

	.insights-page--sparse :global(.insights-editorial-grid) {
		gap: var(--space-2);
		margin-bottom: var(--space-3);
	}

	.in-chart-area {
		background: color-mix(in srgb, var(--bg2) 22%, transparent);
		border: 0.5px solid color-mix(in srgb, var(--bd) 48%, transparent);
		border-radius: var(--radius-sm);
		padding: var(--space-1-5) var(--space-2);
		min-height: 64px;
		display: flex;
		align-items: center;
		justify-content: center;
		margin-bottom: 0;
	}
	.in-chart-area--empty {
		color: var(--tx3);
		font-size: 0.68rem;
		flex-direction: column;
		gap: var(--space-1);
		text-align: center;
		min-height: 52px;
		padding: var(--space-1-5) var(--space-2);
		line-height: 1.35;
		background: color-mix(in srgb, var(--bg2) 18%, transparent);
		border-style: dashed;
	}
	.in-empty-icon {
		color: var(--tx3);
		opacity: 0.55;
		margin-bottom: 0;
		width: 26px;
		height: auto;
	}
	.in-chart-area:not(.in-chart-area--empty):not(.insights-chart-area--scatter) {
		align-items: flex-start;
		justify-content: flex-start;
	}

	.insights-chart-area--scatter {
		background: transparent;
		border: none;
		padding: 0;
		min-height: 0;
		display: block;
		align-items: stretch;
		justify-content: stretch;
	}

	.insights-scatter-chart-wrap {
		position: relative;
		width: 100%;
		min-height: 0;
		margin-top: var(--space-0-5);
	}

	.insights-scatter-footnote {
		margin: var(--space-1) 0 0;
		padding-top: var(--space-1);
		border-top: 0.5px dashed color-mix(in srgb, var(--bd2) 70%, transparent);
		font-size: 0.66rem;
		font-weight: 500;
		line-height: 1.35;
		color: var(--tx3);
	}

	.insights-scatter-footnote--pos {
		color: var(--g600);
	}

	.insights-scatter-footnote--neg {
		color: var(--tx2);
	}

	.insights-scatter-footnote--neutral {
		color: var(--tx3);
	}

	.insights-scatter-footnote-r {
		font-weight: 600;
		color: var(--tx3);
		margin-left: var(--space-0-5);
	}

	.insights-hero {
		background: color-mix(in srgb, var(--bg3) 86%, var(--g50));
		color: var(--tx);
		border: 0.5px solid color-mix(in srgb, var(--bd) 52%, transparent);
		box-shadow:
			0 1px 0 color-mix(in srgb, var(--tx) 2%, transparent),
			0 10px 28px color-mix(in srgb, var(--tx) 4%, transparent);
		border-radius: var(--radius-lg);
		padding: var(--space-2-5) var(--space-3) var(--space-2);
		margin-bottom: var(--space-2);
	}
	.insights-hero--sparse {
		padding: var(--space-2-5) var(--space-3);
		margin-bottom: var(--space-2);
	}
	.insights-hero :global(.section-label) {
		color: var(--tx3);
		margin-bottom: var(--space-1);
		font-size: 0.58rem;
		letter-spacing: 0.12em;
	}
	.insights-hero-headline {
		font-size: clamp(18px, 1.7vw, 26px);
		font-weight: 500;
		line-height: 1.28;
		margin: 0 0 var(--space-1) 0;
		color: var(--tx);
		max-width: 44rem;
		letter-spacing: -0.02em;
	}
	.insights-hero-metric {
		color: var(--g500);
		font-weight: 600;
	}
	.insights-hero-sub {
		font-size: 0.74rem;
		color: var(--tx2);
		margin: 0;
		line-height: 1.45;
		max-width: 36rem;
		font-style: italic;
	}
	.insights-hero--sparse .insights-hero-sub {
		margin-bottom: 0;
	}

	.insights-section-sub {
		font-size: 0.68rem;
		color: var(--tx3);
		margin: 0;
		line-height: 1.35;
	}

	:global(.insights-chart-card.card) {
		width: 100%;
		overflow-x: auto;
		overflow-y: hidden;
	}

	.insights-page :global(.insights-svg) {
		display: block;
		width: 100%;
		height: auto;
		max-height: 140px;
	}

	.insights-page :global(.insights-svg--scatter) {
		display: block;
		width: 100%;
		height: auto;
		min-height: 148px;
		max-height: none;
	}

	.insights-corr-section {
		margin-top: var(--space-2);
		margin-bottom: var(--space-1-5);
	}
	.insights-corr-section :global(.section-label) {
		margin-bottom: var(--space-1);
		font-size: 0.58rem;
	}
	.insights-bar-section {
		margin-top: var(--space-1-5);
	}
	.insights-bar-section :global(.section-label) {
		margin-bottom: var(--space-1);
		font-size: 0.58rem;
	}
	.insights-empty-card :global(.in-chart-area) {
		margin-bottom: 0;
	}
	.insights-funnel-card {
		margin-top: var(--space-1-5);
	}
	.insights-funnel-card :global(.in-chart-area) {
		margin-bottom: 0;
	}

	.insights-weekday-strip {
		display: grid;
		grid-template-columns: repeat(7, minmax(0, 1fr));
		gap: var(--space-1);
		padding: var(--space-0-5) 0 0;
	}

	.insights-weekday-tile {
		min-width: 0;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--space-0-5);
	}

	.insights-weekday-block {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 100%;
		min-height: 64px;
		padding: var(--space-1);
		border-radius: var(--radius-md);
		box-sizing: border-box;
		border: 0.5px solid color-mix(in srgb, var(--g400) 18%, var(--bd));
	}

	.insights-weekday-pct {
		font-size: clamp(13px, 1vw, 15px);
		font-weight: 700;
		line-height: 1;
		letter-spacing: -0.02em;
	}

	.insights-weekday-label {
		font-size: 0.58rem;
		font-weight: 700;
		color: var(--tx3);
		text-transform: uppercase;
		letter-spacing: 0.08em;
		line-height: 1;
		text-align: center;
	}

	.insights-weekday-empty {
		min-height: 52px;
	}

	.insights-skill-demand {
		display: flex;
		flex-direction: column;
		gap: var(--space-1-5);
	}

	.insights-skill-row {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 2fr) auto auto;
		gap: var(--space-1-5);
		align-items: center;
	}

	.insights-skill-name {
		font-size: var(--text-xs);
		font-weight: 600;
		color: var(--tx);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.insights-skill-track {
		height: 6px;
		background: var(--bg2);
		border-radius: var(--radius-sm);
		overflow: hidden;
	}

	.insights-skill-fill {
		height: 100%;
		border-radius: var(--radius-sm);
		min-width: 2px;
	}

	.insights-skill-count {
		font-size: 0.62rem;
		font-weight: 700;
		color: var(--tx3);
		min-width: 1.25rem;
		text-align: right;
	}

	.insights-skill-you {
		font-size: 0.58rem;
		font-weight: 700;
		letter-spacing: 0.06em;
		color: var(--g500);
		min-width: 1.75rem;
		text-align: center;
	}

	.insights-skill-spacer {
		min-width: 1.75rem;
	}

	.insights-skill-legend {
		font-size: 0.62rem;
		color: var(--tx3);
		margin: var(--space-1-5) 0 0;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-1) var(--space-2);
	}

	.insights-skill-legend-swatch {
		display: inline-block;
		width: 8px;
		height: 8px;
		border-radius: 2px;
		margin-right: 2px;
		vertical-align: middle;
	}

	.insights-skill-legend-swatch--have {
		background: var(--g400);
	}

	.insights-skill-legend-swatch--gap {
		background: var(--a400);
	}
	.insights-drivers-card :global(.insights-drivers-cols) {
		margin-top: 0;
	}
	.insights-drivers-cols {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--space-2-5);
		margin-top: var(--space-1);
	}
	@media (max-width: 1100px) {
		.insights-page :global(.insights-editorial-grid) {
			grid-template-columns: 1fr;
			grid-template-areas:
				'scatter'
				'weekday'
				'drivers'
				'pace'
				'arc'
				'skill';
		}
	}
	@media (max-width: 820px) {
		.insights-drivers-cols {
			grid-template-columns: 1fr;
		}
	}
	.insights-drivers-col-header {
		font-size: var(--text-2xs);
		font-weight: 700;
		letter-spacing: 0.08em;
		margin-bottom: var(--space-1-5);
		color: var(--tx3);
	}
	.insights-driver-row {
		display: grid;
		grid-template-columns: 1fr auto auto;
		gap: var(--space-1-5);
		align-items: center;
		padding: var(--space-1-5) 0;
		border-bottom: 0.5px solid var(--bd);
	}
	.insights-driver-row:last-child {
		border-bottom: none;
	}
	.insights-driver-info {
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 1px;
	}
	.insights-driver-name {
		font-size: var(--text-xs);
		font-weight: 600;
		color: var(--tx);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.insights-driver-days {
		font-size: 0.62rem;
		color: var(--tx3);
	}
	.insights-driver-score {
		font-weight: 600;
		font-size: var(--text-xs);
		min-width: 36px;
		text-align: right;
	}
	.insights-driver-empty {
		font-size: var(--text-xs);
		color: var(--tx3);
		margin: 0;
		line-height: 1.4;
	}

	.insights-pace-row {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		margin-top: var(--space-1-5);
		font-size: var(--text-xs);
	}
	.insights-pace-label {
		color: var(--tx2);
	}
	.insights-pace-val {
		font-weight: 600;
		color: var(--tx);
	}
	.insights-pace-delta {
		margin-left: var(--space-1-5);
		font-weight: 700;
		font-size: 0.62rem;
	}
	.insights-pace-bar-bg {
		height: 3px;
		background: var(--bg2);
		border-radius: var(--radius-sm);
		margin-top: 4px;
		overflow: hidden;
	}
	.insights-pace-bar-fill {
		height: 100%;
		border-radius: var(--radius-sm);
	}
	.insights-pace-baseline-note {
		font-size: 0.62rem;
		color: var(--tx3);
		margin-top: var(--space-2);
		line-height: 1.35;
	}

	.insights-arc-switch {
		flex-shrink: 0;
	}
	.insights-arc-svg {
		width: 100%;
		height: auto;
		display: block;
		max-height: 72px;
	}

	.insights-page :global(.insights-corr-grid) {
		gap: var(--space-1-5);
		margin-bottom: var(--space-1-5);
		grid-template-columns: repeat(auto-fill, minmax(168px, 1fr));
	}

	.insights-page :global(.insights-corr-card.card) {
		padding-block: var(--space-1-5);
		background: color-mix(in srgb, var(--bg3) 90%, var(--g50));
	}

	.insights-page :global(.insights-corr-card:hover) {
		transform: none;
		box-shadow: 0 1px 0 color-mix(in srgb, var(--tx) 3%, transparent);
	}

	.insights-page :global(.insights-empty-card.card) {
		padding: var(--space-1-5) var(--space-2);
	}

	.insights-page :global(.insights-empty-card .in-chart-area--empty) {
		min-height: 40px;
		padding: var(--space-1);
	}

	.insights-empty-hint {
		font-size: var(--text-2xs);
		color: var(--tx3);
		margin-top: var(--space-0-5);
		line-height: 1.35;
	}

	@media (max-width: 980px) {
		.insights-weekday-strip {
			gap: var(--space-1);
		}
		.insights-weekday-block {
			min-height: 50px;
		}
		.insights-weekday-pct {
			font-size: var(--text-xs);
		}
	}

	@media (max-width: 820px) {
		.insights-page {
			margin-top: calc(-1 * var(--space-1));
			padding-bottom: var(--space-3);
		}
		.insights-hero {
			padding: var(--space-2-5) var(--space-3);
		}
	}
</style>
