<script lang="ts">
import { appState, uiState, saveState } from '$lib/stores';
import { page } from '$app/stores';
import { goto } from '$app/navigation';
import EmojiMood from '$lib/components/ui/EmojiMood.svelte';
import SectionLabel from '$lib/components/ui/SectionLabel.svelte';
import Tabs from '$lib/components/ui/Tabs.svelte';
import Switch from '$lib/components/ui/Switch.svelte';

const MOOD_SUBTAB_ITEMS = [
	{ id: 'log', label: 'Log mood' },
	{ id: 'history', label: 'History' },
	{ id: 'analytics', label: 'Analytics' }
] as const;

const HISTORY_SUBTAB_ITEMS = [
	{ id: 'calendar', label: 'Calendar' },
	{ id: 'log', label: 'Log' }
] as const;

const CAL_SCOPE_OPTIONS = [
	{ id: 'month', label: 'Month' },
	{ id: 'year', label: 'Year' }
] as const;

const CAL_LAYER_OPTIONS = [
	{ id: 'mood', label: 'Mood' },
	{ id: 'sleep', label: 'Sleep' }
] as const;

const ANALYTICS_RANGE_OPTIONS = [
	{ id: '7d', label: '7d' },
	{ id: '30d', label: '30d' },
	{ id: '90d', label: '90d' },
	{ id: '365d', label: '365d' }
] as const;

// ─── Constants ─────────────────────────────────────────────────
const MOODS = [
{ e: '😄', lb: 'Great', sc: 5, c: '#639922' },
{ e: '🙂', lb: 'Good', sc: 4, c: '#1D9E75' },
{ e: '😐', lb: 'Okay', sc: 3, c: '#BA7517' },
{ e: '😔', lb: 'Low', sc: 2, c: '#D85A30' },
{ e: '😢', lb: 'Rough', sc: 1, c: '#E24B4A' }
];

const DEFAULT_MOOD_CATS = [
{ id: 'mc1', name: 'Physical Health', color: '#639922' },
{ id: 'mc2', name: 'Mental Health',   color: '#7F77DD' },
{ id: 'mc3', name: 'Personal Growth', color: '#378ADD' },
{ id: 'mc4', name: 'Social Life',       color: '#D4537E' }
];

const EVE_LABELS = ['', 'Rough', 'Low', 'Okay', 'Good', 'Great'];
const SLEEP_LOCS = [
{ id: 'own', label: 'My bed' },
{ id: 'partner', label: "Partner's bed" },
{ id: 'away', label: 'Away / travel' },
{ id: 'other', label: 'Other' }
];
const LOC_LABELS: Record<string, string> = {
own: 'My bed', partner: "Partner's bed", away: 'Away / travel', other: 'Other'
};

// ─── State ─────────────────────────────────────────────────────
function getMoodSubtab(p: string | null): 'log' | 'history' | 'analytics' {
	if (p === 'history' || p === 'analytics') return p;
	return 'log';
}
const subtab = $derived(getMoodSubtab($page.url.searchParams.get('subtab')));
function setSubtab(tab: 'log' | 'history' | 'analytics') {
	goto(`/mood?subtab=${tab}`, { replaceState: true, noScroll: true, keepFocus: true });
}
let viewDate = $state(new Date());
let morningExpandKey = $state<string | null>(null);
let eveningExpandKey = $state<string | null>(null);
let historySubtab = $state<'calendar' | 'log'>('calendar');
let analyticsRange = $state<'7d' | '30d' | '90d' | '365d'>('30d');
let calYM = $state(`${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`);
let calScope = $state<'month' | 'year'>('month');
let calLayer = $state<'mood' | 'sleep'>('mood');
let peopleQuery = $state('');
let historyPage = $state(0);
const HISTORY_PAGE_SIZE = 50;
let historySort = $state<'newest' | 'oldest'>('newest');
let historyFilterMood = $state<'all' | 'high' | 'mid' | 'low'>('all');
let historySearch = $state('');
$effect(() => { historySort; historyFilterMood; historySearch; historyPage = 0; });
let sharedBedSearch = $state('');
let sharedBedDropOpen = $state(false);

interface PersonWithRelation {
	id?: string;
	name?: string;
	relCat?: string;
	color?: string;
}

$effect(() => {
const sb = (appState.mood as Record<string, { sharedBed?: string }>)?.[dateKey]?.sharedBed;
if (sb && sb !== '__freetext__') {
const p = (appState.people as PersonWithRelation[])?.find((x) => x.id === sb);
sharedBedSearch = p?.name ?? '';
} else if (!sb) {
sharedBedSearch = '';
}
});

const PCOLS = ['#378ADD','#7F77DD','#D4537E','#639922','#D85A30','#1D9E75','#BA7517'];
const REL_CATS = ['Family','Partner','Friend','Coworker','Acquaintance','Mentor','Close Friend'];
function pcol(p: PersonWithRelation): string {
	if (p?.relCat) {
		const idx = REL_CATS.indexOf(p.relCat);
		if (idx >= 0) return PCOLS[idx % PCOLS.length];
	}
	return p?.color || PCOLS[0];
}

function dk(d: Date): string {
return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function today(): string {
return dk(new Date());
}

const dateKey = $derived(dk(viewDate));
const isFuture = $derived(dateKey > today());
const entry = $derived((appState.mood as Record<string, any>)?.[dateKey] ?? {});
const morningCollapsed = $derived(!!entry.morningSaved && morningExpandKey !== dateKey);
const eveningCollapsed = $derived(!!entry.eveningSaved && eveningExpandKey !== dateKey);

interface Category {
	id: string;
	name: string;
	color: string;
}

function moodCats(): Category[] {
if (appState.cats?.length) {
return (appState.cats as Category[]).map((c) => ({ id: c.id, name: c.name, color: c.color }));
}
return DEFAULT_MOOD_CATS;
}

function moodFor(sc: number) {
return MOODS.find((m) => m.sc === sc) ?? null;
}

// ─── Day navigation ────────────────────────────────────────────
function prevDay() {
const d = new Date(viewDate);
d.setDate(d.getDate() - 1);
viewDate = d;
}
function nextDay() {
const d = new Date(viewDate);
d.setDate(d.getDate() + 1);
viewDate = d;
}
function goToday() {
viewDate = new Date();
}

function formatDateLabel(d: Date): string {
const k = dk(d);
if (k === today()) return 'Today';
const yesterday = new Date();
yesterday.setDate(yesterday.getDate() - 1);
if (k === dk(yesterday)) return 'Yesterday';
return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

// ─── Mood mutations ───────────────────────────────────────────
function ensureEntry() {
if (!appState.mood) appState.mood = {};
if (!(appState.mood as any)[dateKey]) (appState.mood as any)[dateKey] = {};
return (appState.mood as any)[dateKey];
}

function setOverall(sc: number) {
const m = ensureEntry();
m.overall = m.overall === sc ? 0 : sc;
}

function setCatRating(catId: string, n: number) {
const m = ensureEntry();
if (!m.cats) m.cats = {};
m.cats[catId] = m.cats[catId] === n ? 0 : n;
}

function setSleep(val: number) {
const m = ensureEntry();
m.sleep = val;
// Clear bed/wake times when slider is manually adjusted
m.sleepBed = '';
m.sleepWake = '';
}

function clearSleep() {
const m = ensureEntry();
m.sleep = null;
m.sleepBed = '';
m.sleepWake = '';
}

function setSleepTimes(bed: string, wake: string) {
const m = ensureEntry();
m.sleepBed = bed;
m.sleepWake = wake;
if (bed && wake) {
// Calculate sleep duration
const [bh, bm] = bed.split(':').map(Number);
const [wh, wm] = wake.split(':').map(Number);
let bedMins = bh * 60 + bm;
let wakeMins = wh * 60 + wm;
// If wake is earlier than bed, assume next day
if (wakeMins <= bedMins) wakeMins += 24 * 60;
const sleepHours = Math.round((wakeMins - bedMins) / 60 * 2) / 2; // Round to 0.5
m.sleep = Math.min(12, Math.max(0, sleepHours));
}
}

function setSleepLocation(loc: string) {
const m = ensureEntry();
m.sleepLocation = m.sleepLocation === loc ? '' : loc;
}

function toggleSharedBed(partnerId: string) {
const m = ensureEntry();
m.sharedBed = m.sharedBed === partnerId ? '' : partnerId;
}

function setSharedBedName(name: string) {
const m = ensureEntry();
m.sharedBedName = name.trim() || null;
if (name.trim()) m.sharedBed = '__freetext__';
else m.sharedBed = '';
}

function selectSharedBedPerson(person: PersonWithRelation) {
const m = ensureEntry();
m.sharedBed = person.id ?? '';
m.sharedBedName = null;
sharedBedSearch = person.name ?? '';
sharedBedDropOpen = false;
}

function clearSharedBed() {
const m = ensureEntry();
m.sharedBed = '';
m.sharedBedName = null;
sharedBedSearch = '';
sharedBedDropOpen = false;
}

function setNote(val: string) {
const m = ensureEntry();
m.note = val;
}

function setWentOutside(val: boolean | null) {
const m = ensureEntry();
if (val === null) {
delete m.wentOutside;
delete m.walkedOutside;
} else {
m.wentOutside = val;
if (!val) delete m.walkedOutside;
}
}

function setWalkedOutside(val: boolean | null) {
const m = ensureEntry();
if (val === null) {
delete m.walkedOutside;
} else {
m.walkedOutside = val;
}
}

function clearDay() {
if (!appState.mood) return;
delete (appState.mood as any)[dateKey];
// trigger reactivity
appState.mood = { ...appState.mood };
}

function clearAll() {
if (confirm('This will permanently delete ALL mood data. Are you sure?')) {
appState.mood = {};
}
}

function togglePerson(pid: string) {
const m = ensureEntry();
if (!m.people) m.people = [];
const idx = m.people.indexOf(pid);
if (idx >= 0) m.people.splice(idx, 1);
else m.people.push(pid);
}

function saveMorning() {
const m = ensureEntry();
m.morningSaved = true;
morningExpandKey = null;
appState.mood = { ...appState.mood };
// y2p1: auto-create social log for sharedBed person if none exists for this date
// pxjz: morning sharedBed spans previous night, so also log the previous day
if (m.sharedBed && m.sharedBed !== '__freetext__') {
  const socialData = (appState.social as Record<string, any[]> | undefined) ?? {};
  const prevDay = new Date(viewDate);
  prevDay.setDate(prevDay.getDate() - 1);
  const prevKey = dk(prevDay);
  for (const logDate of [dateKey, prevKey]) {
    const bucket: any[] = Array.isArray(socialData[logDate]) ? socialData[logDate] : [];
    const alreadyLogged = bucket.some((e: any) => e.personId === m.sharedBed);
    if (!alreadyLogged) {
      bucket.push({ personId: m.sharedBed, type: 'saw', rating: 0, note: '' });
      socialData[logDate] = bucket;
    }
  }
  appState.social = { ...socialData };
  const person = (appState.people as any[])?.find((p: any) => p.id === m.sharedBed);
  if (person) {
    if (!person.lastContacted || dateKey > person.lastContacted) person.lastContacted = dateKey;
    if (!person.lastSeen || dateKey > person.lastSeen) person.lastSeen = dateKey;
  }
}
}

function saveEvening() {
const m = ensureEntry();
m.eveningSaved = true;
eveningExpandKey = null;
appState.mood = { ...appState.mood };
}

function expandMorning() {
morningExpandKey = dateKey;
}

function expandEvening() {
eveningExpandKey = dateKey;
}

function findById<T extends { id?: string }>(arr: T[], id: string): T | null {
return arr?.find((x) => x.id === id) ?? null;
}

function initials(name: string): string {
return (name || '?')[0].toUpperCase();
}

function firstWordName(name: string): string {
return (name || '').split(' ')[0];
}

function entryHasData(ent: any): boolean {
if (!ent) return false;
if (moodOverall(ent) != null) return true;
if (ent.sleep != null) return true;
if (ent.sleepBed && ent.sleepWake) return true;
if (ent.sleepLocation) return true;
if (ent.sharedBed) return true;
if (ent.note?.trim()) return true;
if (ent.people?.length) return true;
if (ent.cats) {
for (const ck in ent.cats) {
if (ent.cats[ck]) return true;
}
}
return false;
}

function moodOverall(ent: any): number | null {
if (!ent) return null;
const raw = ent.overall ?? ent.evening?.mood ?? ent.morning?.mood;
if (raw == null || raw === '') return null;
const n = Number(raw);
return Number.isFinite(n) && n > 0 ? n : null;
}

// Partner for shared bed checkbox
const moodPartner = $derived(
(appState.people as any[])?.find((p: any) => p.relCat === 'Partner') ?? null
);

const sharedBedSuggestions = $derived.by(() => {
const q = sharedBedSearch.trim().toLowerCase();
const people = (appState.people as any[]) || [];
return people
.filter((p: any) => !q || (p.name || '').toLowerCase().includes(q))
.slice(0, 8);
});

// ─── History helpers ──────────────────────────────────────────
function buildHistoryContext(
	range: '7d' | '30d' | '90d' | '365d',
	mood: Record<string, any> | undefined
) {
const count = range === '7d' ? 7 : range === '90d' ? 90 : range === '365d' ? 365 : 30;
const days: Date[] = [];
const d = new Date(); d.setHours(0, 0, 0, 0);
for (let i = 0; i < count; i++) {
days.push(new Date(d));
d.setDate(d.getDate() - 1);
}
const startKey = dk(days[days.length - 1]);
const endKey = dk(days[0]);
let withData = days.filter((day) => entryHasData(mood?.[dk(day)]));
// Key-based pass catches entries in the rolling window when day-key lookup misses (tz edge cases).
if (mood) {
	const seen = new Set(withData.map((day) => dk(day)));
	for (const key of Object.keys(mood)) {
		if (key < startKey || key > endKey || !entryHasData(mood[key])) continue;
		if (seen.has(key)) continue;
		seen.add(key);
		withData.push(new Date(`${key}T12:00:00`));
	}
	withData.sort((a, b) => a.getTime() - b.getTime());
}
const nLog = withData.length;

let sumOverall = 0, nOverall = 0, sumSleep = 0, nSleep = 0, nNotes = 0, nAnyCat = 0, nDaysWithPeople = 0, nLocEntries = 0, nOutside = 0, nOutsideLogged = 0, nWalked = 0, nWalkedLogged = 0;
let sumBed = 0, nBed = 0, sumWake = 0, nWake = 0;
const sleepAxis: { x: number; y: number }[] = [];
const locScores: Record<string, number[]> = {};
const byPerson: Record<string, { sum: number; n: number }> = {};
const outsideMoodScores: number[] = [], walkedMoodScores: number[] = [];
const insideMoodScores: number[] = [], noWalkMoodScores: number[] = [];
// Per-day series for bed/wake time chart (chronological order, oldest→newest)
const bedTimeSeries: { date: string; mins: number }[] = [];
const wakeTimeSeries: { date: string; mins: number }[] = [];
// For outside/walked correlation: {x: 0|1, y: mood}
const outsideCorrPairs: { x: number; y: number }[] = [];
const walkedCorrPairs: { x: number; y: number }[] = [];

withData.forEach(day => {
const ent = mood?.[dk(day)];
if (!ent) return;
const overall = moodOverall(ent);
if (overall != null) { sumOverall += overall; nOverall++; }
if (ent.sleep != null) {
sumSleep += ent.sleep; nSleep++;
if (overall != null) sleepAxis.push({ x: ent.sleep, y: overall });
}
if (ent.note?.trim()) nNotes++;
const anyC = moodCats().some(mc => ent.cats?.[mc.id]);
if (anyC) nAnyCat++;
if (ent.wentOutside === true) { nOutside++; if (ent.overall) outsideMoodScores.push(ent.overall); }
if (ent.wentOutside === false && ent.overall) insideMoodScores.push(ent.overall);
if (ent.wentOutside !== undefined) nOutsideLogged++;
if (ent.walkedOutside === true) { nWalked++; if (ent.overall) walkedMoodScores.push(ent.overall); }
if (ent.walkedOutside === false && ent.overall) noWalkMoodScores.push(ent.overall);
if (ent.walkedOutside !== undefined) nWalkedLogged++;
// Outside/walked correlation pairs (for Pearson)
if (ent.wentOutside !== undefined && ent.overall) outsideCorrPairs.push({ x: ent.wentOutside ? 1 : 0, y: ent.overall });
if (ent.walkedOutside !== undefined && ent.overall) walkedCorrPairs.push({ x: ent.walkedOutside ? 1 : 0, y: ent.overall });
if (ent.people?.length) {
nDaysWithPeople++;
if (ent.overall) {
ent.people.forEach((pid: string) => {
if (!byPerson[pid]) byPerson[pid] = { sum: 0, n: 0 };
byPerson[pid].sum += ent.overall;
byPerson[pid].n++;
});
}
}
if (ent.sleepLocation) {
nLocEntries++;
if (ent.overall) {
if (!locScores[ent.sleepLocation]) locScores[ent.sleepLocation] = [];
locScores[ent.sleepLocation].push(ent.overall);
}
}
if (ent.sleepBed) {
const [bh, bm] = (ent.sleepBed as string).split(':').map(Number);
// Times before noon are "past midnight" — shift forward 24h for averaging
let bedMins = (bh || 0) * 60 + (bm || 0);
if ((bh || 0) < 12) bedMins += 24 * 60;
sumBed += bedMins; nBed++;
bedTimeSeries.push({ date: dk(day), mins: bedMins });
}
if (ent.sleepWake) {
const [wh, wm] = (ent.sleepWake as string).split(':').map(Number);
const wakeMins = (wh || 0) * 60 + (wm || 0);
sumWake += wakeMins; nWake++;
wakeTimeSeries.push({ date: dk(day), mins: wakeMins });
}
});

const avgOverall = nOverall ? Math.round(sumOverall / nOverall * 100) / 100 : null;
const avgSleep = nSleep ? Math.round(sumSleep / nSleep * 10) / 10 : null;
const avgBedTime = nBed ? (() => {
const mins = Math.round(sumBed / nBed) % (24 * 60);
const h = Math.floor(mins / 60);
const m = mins % 60;
const hour12 = h % 12 === 0 ? 12 : h % 12;
const ampm = h < 12 ? 'am' : 'pm';
return `${hour12}:${m.toString().padStart(2, '0')} ${ampm}`;
})() : null;
const avgWakeTime = nWake ? (() => {
const mins = Math.round(sumWake / nWake);
const h = Math.floor(mins / 60) % 24;
const m = mins % 60;
const hour12 = h % 12 === 0 ? 12 : h % 12;
const ampm = h < 12 ? 'am' : 'pm';
return `${hour12}:${m.toString().padStart(2, '0')} ${ampm}`;
})() : null;

// Trend calculation
let trendHtml = '—';
const withOverallOnly = withData.filter(day => moodOverall(mood?.[dk(day)]) != null);
const nOv = withOverallOnly.length;
if (nOv >= 4) {
const chron = withOverallOnly.slice().sort((a, b) => a.getTime() - b.getTime());
const hh = Math.floor(nOv / 2);
let aOlder = 0, aNewer = 0;
for (let i = 0; i < hh; i++) aOlder += moodOverall(mood?.[dk(chron[i])]) || 0;
aOlder /= hh;
for (let i = hh; i < nOv; i++) aNewer += moodOverall(mood?.[dk(chron[i])]) || 0;
aNewer /= (nOv - hh);
const dlt = aNewer - aOlder;
if (dlt > 0.25) trendHtml = '<span class="mood-trend-word--up">Up</span> <span class="mood-trend-sub">later vs earlier</span>';
else if (dlt < -0.25) trendHtml = '<span class="mood-trend-word--down">Down</span> <span class="mood-trend-sub">later vs earlier</span>';
else trendHtml = '<span class="mood-trend-word--steady">Steady</span>';
} else if (nOv >= 2) {
trendHtml = '<span class="mood-trend-quiet">More evenings for trend</span>';
} else if (nOv === 0 && nLog) {
trendHtml = '<span class="mood-trend-quiet">No evening scores yet</span>';
}

// Sleep correlation
const sleepRPearson = nSleep >= 3 ? pearson(sleepAxis.map(p => p.x), sleepAxis.map(p => p.y)) : null;

// Outside/walked Pearson correlation with mood
const outsideRPearson = outsideCorrPairs.length >= 4 ? pearson(outsideCorrPairs.map(p => p.x), outsideCorrPairs.map(p => p.y)) : null;
const walkedRPearson = walkedCorrPairs.length >= 4 ? pearson(walkedCorrPairs.map(p => p.x), walkedCorrPairs.map(p => p.y)) : null;

// Sort bed/wake series chronologically (oldest first for chart rendering)
bedTimeSeries.sort((a, b) => a.date.localeCompare(b.date));
wakeTimeSeries.sort((a, b) => a.date.localeCompare(b.date));

// Sleep buckets
const buckLo: number[] = [], buckMid: number[] = [], buckHi: number[] = [];
sleepAxis.forEach(p => {
if (p.x < 6) buckLo.push(p.y);
else if (p.x < 8) buckMid.push(p.y);
else buckHi.push(p.y);
});

// Category correlations
const catCorrRows: { name: string; color: string; r: number | null; n: number }[] = [];
moodCats().forEach(mc => {
const xs: number[] = [], ys: number[] = [];
withData.forEach(day => {
const e = mood?.[dk(day)];
if (e?.overall && e?.cats?.[mc.id]) { xs.push(e.cats[mc.id]); ys.push(e.overall); }
});
if (xs.length >= 3) {
catCorrRows.push({ name: mc.name, color: mc.color, r: pearson(xs, ys), n: xs.length });
}
});
catCorrRows.sort((a, b) => Math.abs(b.r || 0) - Math.abs(a.r || 0));

// Day of week
const dowTotals = [0, 0, 0, 0, 0, 0, 0], dowCt = [0, 0, 0, 0, 0, 0, 0];
withData.forEach(day => {
const dow = day.getDay();
const m = mood?.[dk(day)];
if (!m?.overall) return;
dowTotals[dow] += m.overall;
dowCt[dow]++;
});
const dowAvgs = dowTotals.map((t, i) => dowCt[i] ? Math.round(t / dowCt[i] * 10) / 10 : null);

// Person rows
const personRows: { name: string; n: number; avg: number }[] = [];
Object.keys(byPerson).forEach(pid => {
const o = byPerson[pid];
const p = findById((appState.people as PersonWithRelation[]) || [], pid);
personRows.push({ name: p?.name || 'Unknown', n: o.n, avg: Math.round(o.sum / o.n * 10) / 10 });
});
personRows.sort((a, b) => b.n - a.n);

const label = range === '7d' ? 'Last 7 days' : range === '90d' ? 'Last 90 days' : range === '365d' ? 'Last 365 days' : 'Last 30 days';

return {
range, count, days, withData, nLog, nOverall, avgOverall, avgSleep,
nSleep, nNotes, nAnyCat, nDaysWithPeople, nLocEntries, trendHtml,
sleepRPearson, buckLo, buckMid, buckHi, catCorrRows, personRows,
dowAvgs, dowCt, locScores, label,
nOutside, nOutsideLogged, nWalked, nWalkedLogged,
avgBedTime, avgWakeTime, nBed, nWake,
bedTimeSeries, wakeTimeSeries,
outsideRPearson, walkedRPearson,
avgOutsideMood: outsideMoodScores.length ? Math.round(outsideMoodScores.reduce((s,v)=>s+v,0)/outsideMoodScores.length*10)/10 : null,
avgWalkedMood: walkedMoodScores.length ? Math.round(walkedMoodScores.reduce((s,v)=>s+v,0)/walkedMoodScores.length*10)/10 : null,
avgInsideMood: insideMoodScores.length ? Math.round(insideMoodScores.reduce((s,v)=>s+v,0)/insideMoodScores.length*10)/10 : null,
avgNoWalkMood: noWalkMoodScores.length ? Math.round(noWalkMoodScores.reduce((s,v)=>s+v,0)/noWalkMoodScores.length*10)/10 : null,
nInsideMood: insideMoodScores.length,
nNoWalkMood: noWalkMoodScores.length
};
}

function avgFromArr(arr: number[]): number | null {
return arr.length ? Math.round(arr.reduce((s, v) => s + v, 0) / arr.length * 10) / 10 : null;
}

const historyDays = $derived.by(() => {
const mood = appState.mood as Record<string, any> | undefined;
if (!mood) return [];
const peopleMap = Object.fromEntries((appState.people as any[] || []).map((p: any) => [p.id, (p.name || '').toLowerCase()]));
const keys = Object.keys(mood).filter(k => entryHasData(mood[k]));
keys.sort((a, b) => historySort === 'oldest' ? a.localeCompare(b) : b.localeCompare(a));
return keys.map(key => ({
key,
date: new Date(key + 'T12:00:00'),
entry: mood[key]
})).filter(day => {
const sq = historySearch.trim().toLowerCase();
if (sq) {
const dateMatch = day.key.includes(sq)
	|| day.date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).toLowerCase().includes(sq)
	|| day.date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }).toLowerCase().includes(sq)
	|| day.date.toLocaleDateString('en-US', { month: 'long', day: 'numeric' }).toLowerCase().includes(sq)
	|| day.date.toLocaleDateString('en-US', { month: 'long' }).toLowerCase().includes(sq)
	|| day.date.toLocaleDateString('en-US', { month: 'numeric', day: 'numeric' }).includes(sq);
const noteMatch = (day.entry.note || '').toLowerCase().includes(sq);
const peopleMatch = (day.entry.people as string[] || []).some((pid: string) => (peopleMap[pid] || '').includes(sq));
if (!dateMatch && !noteMatch && !peopleMatch) return false;
}
if (historyFilterMood === 'all') return true;
const ov = day.entry.overall;
if (historyFilterMood === 'high') return ov != null && ov >= 4;
if (historyFilterMood === 'mid') return ov != null && ov >= 2 && ov < 4;
if (historyFilterMood === 'low') return ov != null && ov < 2;
return true;
});
});

const historyDaysPage = $derived(historyDays.slice(0, (historyPage + 1) * HISTORY_PAGE_SIZE));

// ─── Analytics helpers ─────────────────────────────────────────
function pearson(xs: number[], ys: number[]): number | null {
const n = xs.length;
if (n < 2) return null;
let mx = 0, my = 0;
for (let i = 0; i < n; i++) { mx += xs[i]; my += ys[i]; }
mx /= n; my /= n;
let num = 0, dx2 = 0, dy2 = 0;
for (let i = 0; i < n; i++) {
const ddx = xs[i] - mx, ddy = ys[i] - my;
num += ddx * ddy; dx2 += ddx * ddx; dy2 += ddy * ddy;
}
const denom = Math.sqrt(dx2 * dy2);
return denom === 0 ? null : Math.round(num / denom * 100) / 100;
}

const moodLogEntryCount = $derived.by(() => {
	const mood = appState.mood as Record<string, any> | undefined;
	if (!mood) return 0;
	let count = 0;
	for (const key of Object.keys(mood)) {
		const ent = mood[key];
		// Touch fields so loadState/import and entry edits invalidate analytics.
		void ent?.overall;
		void ent?.sleep;
		void ent?.sleepBed;
		void ent?.sleepWake;
		void ent?.sleepLocation;
		void ent?.sharedBed;
		void ent?.evening;
		void ent?.morning;
		void ent?.cats;
		void ent?.note;
		void ent?.people;
		if (entryHasData(ent)) count++;
	}
	return count;
});

const moodLogHasData = $derived(moodLogEntryCount > 0);

const analyticsRangeCounts = $derived.by(() => {
	const mood = appState.mood as Record<string, any> | undefined;
	void moodLogEntryCount;
	return {
		'7d': buildHistoryContext('7d', mood).withData.length,
		'30d': buildHistoryContext('30d', mood).withData.length,
		'90d': buildHistoryContext('90d', mood).withData.length,
		'365d': buildHistoryContext('365d', mood).withData.length
	} as const;
});

const analytics = $derived.by(() => {
	const mood = appState.mood as Record<string, any> | undefined;
	const range = analyticsRange;
	void moodLogEntryCount;
	return buildHistoryContext(range, mood);
});

function setAnalyticsRange(range: '7d' | '30d' | '90d' | '365d') {
	analyticsRange = range;
}

function openLogForDate(dateKey: string) {
setSubtab('log');
viewDate = new Date(dateKey + 'T12:00:00');
}

// kit §2.5 — subtitle for PageTitle
const todayEntry = $derived((appState.mood as Record<string, any>)?.[today()] ?? {});
const todayMoodLabel = $derived(
	todayEntry.overall ? (MOODS.find((m) => m.sc === todayEntry.overall)?.lb ?? '') : ''
);
</script>

<!-- ─── Phase 8: Mood hero header ─── -->
<div class="md-header">
	<div class="md-header-left">
		<SectionLabel>MOOD · TODAY</SectionLabel>
		<h1 class="md-h1" style:font-family="var(--sf)">
			How are you, really<span class="md-period">?</span>
		</h1>
		{#if todayMoodLabel}
			<p class="md-sub" style:font-family="var(--sf)">Today: <span class="md-sub-label">{todayMoodLabel}</span></p>
		{/if}
	</div>
</div>

<Tabs
	class="mood-main-tabs"
	tabs={[...MOOD_SUBTAB_ITEMS]}
	value={subtab}
	onchange={(id) => setSubtab(id as typeof subtab)}
/>

<div class="mood-body">
{#if subtab === 'log'}
<!-- Day navigation -->
<div class="day-nav">
  <h2 class="day-nav-title">{dateKey === today() ? 'Today' : formatDateLabel(viewDate)}</h2>
  <div class="day-nav-tools">
    <button type="button" class="btns ui-shrink-0 ui-btn-dense btns--danger-outline" onclick={clearDay}>Clear Mood</button>
    <div class="day-nav-date-cluster">
      {#if dateKey !== today()}<button type="button" class="btns day-arrow-today" onclick={goToday}>Today</button>{/if}
      <button type="button" class="day-arrow" onclick={prevDay} aria-label="Previous day">‹</button>
      <input type="date" class="input-date input-date-compact" value={dateKey} max={today()} onchange={(e) => { viewDate = new Date((e.target as HTMLInputElement).value + 'T12:00:00'); }} />
      <button type="button" class="day-arrow" onclick={() => { if (dateKey < today()) { const d = new Date(viewDate); d.setDate(d.getDate() + 1); viewDate = d; } }} aria-label="Next day" disabled={dateKey >= today()}>›</button>
    </div>
  </div>
</div>

{#if isFuture}
<div class="formwrap"><div class="ui-helper-11">You can only log mood up to today.</div></div>
{:else}
<!-- Morning card -->
{#if true}
{@const morningCollapsed = !!entry.morningSaved && morningExpandKey !== dateKey}
<div class="mood-section mood-card-pad">
{#if morningCollapsed}
<!-- Collapsed morning summary -->
<div class="ui-flex-between ui-flex-between--mb-sm" role="button" tabindex="0" style="cursor:pointer" onclick={expandMorning} onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); expandMorning(); } }}>
<div class="sec-label sec-label--flush">Morning</div>
</div>
<div class="mood-chip-row" role="button" tabindex="0" style="cursor:pointer" onclick={expandMorning} onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); expandMorning(); } }}>
{#if entry.sleep != null}<span class="mood-pill-sleep">💤 {entry.sleep}h sleep</span>{/if}
{#if entry.sleepBed && entry.sleepWake}<span class="mood-pill-muted">{entry.sleepBed} → {entry.sleepWake}</span>{/if}
{#if entry.sleepLocation}<span class="mood-pill-muted">🏠 {LOC_LABELS[entry.sleepLocation] || entry.sleepLocation}</span>{/if}
{#if entry.sharedBed}
{@const sbp = findById((appState.people as PersonWithRelation[]) || [], entry.sharedBed)}
{#if sbp}<span class="mood-pill-muted">💑 Shared w/ {sbp.name}</span>{/if}
{/if}
{#if entry.sleep == null && !(entry.sleepBed && entry.sleepWake) && !entry.sleepLocation && !entry.sharedBed}
<span class="mood-pill-placeholder">Morning check-in saved.</span>
{/if}
</div>
{:else}
<!-- Expanded morning form -->
<div class="sec-label sec-label--mt0">Morning</div>

<div class="field">
<label for="mood-sleep-range">Sleep last night <span data-tip="If wake time is earlier than bed time, we assume you woke up the next day." class="info-tip info-tip--inline-round" role="img" aria-label="Tip: If wake time is earlier than bed time, we assume you woke up the next day.">ℹ</span></label>
<div class="mood-sleep-editor">
<div class="mood-sleep-slider-block">
<div class="mood-sleep-slider-row">
<input
id="mood-sleep-range"
type="range"
class="mood-sleep-slider"
class:mood-sleep-slider--unset={entry.sleep == null}
min="0" max="12" step="0.5"
value={entry.sleep ?? 7}
oninput={(e) => setSleep(parseFloat((e.target as HTMLInputElement).value))}
/>
<span class="mood-sleep-val">{entry.sleep != null ? `${entry.sleep}h` : '--'}</span>
{#if entry.sleep != null}
<button type="button" onclick={clearSleep} class="text-link mood-sleep-clear">clear</button>
{/if}
</div>
<div class="mood-sleep-ticks"><span>0h</span><span>6h</span><span>12h</span></div>
</div>
<div class="mood-sleep-times-row">
<div class="mood-sleep-time-field">
<label class="mood-sleep-time-lbl" for="mood-sleep-bed">Bed time</label>
<input id="mood-sleep-bed" type="time" class="mood-sleep-time-inp" value={entry.sleepBed || ''} onchange={(e) => setSleepTimes((e.target as HTMLInputElement).value, entry.sleepWake || '')} />
</div>
<div class="mood-sleep-time-field">
<label class="mood-sleep-time-lbl" for="mood-sleep-wake">Wake time</label>
<input id="mood-sleep-wake" type="time" class="mood-sleep-time-inp" value={entry.sleepWake || ''} onchange={(e) => setSleepTimes(entry.sleepBed || '', (e.target as HTMLInputElement).value)} />
</div>
</div>
</div>
</div>

<div class="field">
<div class="field-label">Slept at</div>
<div class="mood-sleep-locs">
{#each SLEEP_LOCS as loc (loc.id)}
<button type="button" onclick={() => setSleepLocation(loc.id)} class="rbtn mood-sleep-loc-btn" class:on={entry.sleepLocation === loc.id}>{loc.label}</button>
{/each}
</div>
{#if moodPartner}
<button
  type="button"
  class="mood-shared-bed-label"
  onclick={() => toggleSharedBed(moodPartner.id)}
>
  <span class="mood-shared-bed-toggle-pill" class:on={entry.sharedBed === moodPartner.id} aria-hidden="true">
    <span class="mood-shared-bed-toggle-thumb"></span>
  </span>
  <span class="mood-shared-bed-text">Shared bed with {moodPartner.name}</span>
</button>
{:else}
<div class="mood-shared-bed-picker">
<span class="mood-shared-bed-text mood-shared-bed-lbl-pre">Shared bed with</span>
<div class="mood-sharedbed-search-wrap">
{#if entry.sharedBed && entry.sharedBed !== '__freetext__'}
{@const sbp = findById((appState.people as PersonWithRelation[]) || [], entry.sharedBed)}
<button type="button" class="mood-sharedbed-selected" onclick={() => clearSharedBed()}>
{sbp?.name ?? 'Unknown'} ✕
</button>
{:else}
<input
type="text"
class="mood-sharedbed-name-input"
placeholder="Type name or search people…"
value={entry.sharedBed === '__freetext__' ? (entry.sharedBedName ?? '') : sharedBedSearch}
oninput={(e) => {
const v = (e.target as HTMLInputElement).value;
sharedBedSearch = v;
sharedBedDropOpen = v.length > 0;
setSharedBedName(v);
}}
onfocus={() => { sharedBedDropOpen = sharedBedSearch.length > 0 || (appState.people as any[])?.length > 0; }}
onblur={() => setTimeout(() => { sharedBedDropOpen = false; }, 150)}
maxlength={80}
/>
{#if sharedBedDropOpen && sharedBedSuggestions.length > 0}
<div class="mood-sharedbed-dropdown">
{#each sharedBedSuggestions as p (p.id)}
<button type="button" class="mood-sharedbed-option" onmousedown={(e) => { e.preventDefault(); selectSharedBedPerson(p); }}>
{p.name}
</button>
{/each}
</div>
{/if}
{/if}
</div>
</div>
{/if}
</div>

<button type="button" onclick={saveMorning} class="btnp mood-save-morning">Save morning</button>
{/if}
</div>
{/if}

<!-- Evening card -->
<div class="mood-section">
<div class="mood-card-pad">
{#if eveningCollapsed}
<!-- Collapsed evening summary -->
<div class="ui-flex-between ui-flex-between--mb-sm" role="button" tabindex="0" style="cursor:pointer" onclick={expandEvening} onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); expandEvening(); } }}>
<div class="sec-label sec-label--flush">Evening</div>
</div>
<div class="mood-chip-row" role="button" tabindex="0" style="cursor:pointer" onclick={expandEvening} onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); expandEvening(); } }}>
{#if entry.overall}
{@const cur = moodFor(entry.overall)}
{#if cur}<span class="mood-pill-muted" style="color:{cur.c}">{cur.e} {cur.lb}</span>{/if}
{/if}
{#if entry.people?.length}<span class="mood-pill-muted">👥 {entry.people.length} {entry.people.length === 1 ? 'person' : 'people'}</span>{/if}
{#if entry.wentOutside === true}<span class="mood-pill-muted">🌳 Outside</span>{:else if entry.wentOutside === false}<span class="mood-pill-muted mood-pill-muted--no">🚫 No Outside</span>{/if}
{#if entry.walkedOutside === true}<span class="mood-pill-muted">🏃 Walked</span>{:else if entry.walkedOutside === false}<span class="mood-pill-muted mood-pill-muted--no">🚫 No Walk</span>{/if}
{#if !entry.overall && !(entry.people?.length) && entry.wentOutside === undefined && entry.walkedOutside === undefined}
<span class="mood-pill-placeholder">Evening check-in saved.</span>
{/if}
</div>
{:else}
<div class="sec-label sec-label--mt0">Evening</div>

<div class="mood-overall-outside-row">
<div class="field mood-field-overall">
<div class="field-label">Overall mood</div>
<EmojiMood value={entry.overall || null} onchange={setOverall} />
</div>

<div class="field mood-field-outside">
<div class="field-label">Outside?</div>
<div class="mood-yn-row">
<button type="button" class="mood-yn-btn" class:on={entry.wentOutside === true} onclick={() => setWentOutside(entry.wentOutside === true ? null : true)}>Yes</button>
<button type="button" class="mood-yn-btn mood-yn-btn--no" class:on={entry.wentOutside === false} onclick={() => setWentOutside(entry.wentOutside === false ? null : false)}>No</button>
</div>
{#if entry.wentOutside === true}
<div class="mood-yn-sub">
<div class="mood-yn-sub-label">Walk/run 30+ min?</div>
<div class="mood-yn-row">
<button type="button" class="mood-yn-btn" class:on={entry.walkedOutside === true} onclick={() => setWalkedOutside(entry.walkedOutside === true ? null : true)}>Yes</button>
<button type="button" class="mood-yn-btn mood-yn-btn--no" class:on={entry.walkedOutside === false} onclick={() => setWalkedOutside(entry.walkedOutside === false ? null : false)}>No</button>
</div>
</div>
{/if}
</div>
</div>

<div class="field">
<div class="field-label">By category <span class="mood-field-hint">(1 = rough, 5 = great)</span></div>
<div class="mood-cat-grid">
{#each moodCats() as mc (mc.id)}
<div class="mood-cat-card">
<div class="mood-cat-card-head">
<div class="mood-cat-dot" style="--mood-cat-dot: {mc.color}"></div>
<span class="mood-cat-name">{mc.name}</span>
</div>
<div class="mood-cat-ratings">
{#each [1, 2, 3, 4, 5] as n (n)}
{@const on = (entry.cats?.[mc.id] ?? 0) === n}
<button type="button"
onclick={() => setCatRating(mc.id, n)}
class="mrating-btn"
class:on
title={EVE_LABELS[n]}
style={on ? `--mrating-cat: ${mc.color}` : ''}
>{on ? '●' : n}</button>
{/each}
{#if entry.cats?.[mc.id]}
<span class="mood-cat-rating-lbl">{EVE_LABELS[entry.cats[mc.id]]}</span>
{/if}
</div>
</div>
{/each}
</div>
</div>

{#if appState.people?.length}
{@const allPeople = (appState.people as any[]).filter((p: any) => p && p.id)}
{@const nPeople = allPeople.length}
{@const taggedIds = new Set(entry.people ?? [])}
{@const taggedPeople = allPeople.filter((p: any) => taggedIds.has(p.id))}
			<div class="field">
				<label for="mood-people-search">People on your mind</label>
				{#if true}
					{@const q = peopleQuery.trim().toLowerCase()}
					{@const sortedPeople = allPeople.slice().sort((a: any, b: any) => ((a.name || '').split(' ')[0]).localeCompare((b.name || '').split(' ')[0], undefined, { sensitivity: 'base' }))}
					{@const maxToShow = 12}
					{@const matches = q ? sortedPeople.filter((p: any) => (p.name || '').toLowerCase().includes(q)) : []}
					{@const suggestions = matches.filter((p: any) => !taggedIds.has(p.id)).slice(0, Math.max(0, maxToShow - taggedPeople.length))}
					<div class="mood-people-search-row">
						<div class="mood-people-search-input-wrap">
							<input id="mood-people-search" type="text" class="mood-people-search-input" placeholder="Type to filter people…" bind:value={peopleQuery} />
							{#if peopleQuery}
								<button type="button" class="text-link mood-people-search-clear" onclick={() => (peopleQuery = '')}>clear</button>
							{/if}
						</div>
					</div>
					{#if q && matches.length}
						<div class="mood-people-search-hint">{Math.min(matches.length, 12)} match{matches.length === 1 ? '' : 'es'}{matches.length > 12 ? ' (showing 12)' : ''}</div>
					{:else if q && !matches.length}
						<div class="mood-people-search-hint">No matches. Add someone in the People tab.</div>
					{/if}
					<div class="mood-people-picker">
						{#if taggedPeople.length}
							<div class="mood-people-subhead">Selected ({taggedPeople.length})</div>
							<div class="mood-people-chips mood-people-chips--filtered">
								{#each taggedPeople as p (p.id)}
									{@const pcolor = pcol(p)}
									<button type="button" onclick={() => togglePerson(p.id)} class="pchip mood-pchip-12 sel">
										<span class="pchip-av pchip-av--dyn" style="--pchip-bg:{pcolor}">{(p.name ?? '?').split(' ').map((w: string) => w[0] || '').join('').slice(0,2).toUpperCase()}</span>
										{(p.name ?? '').split(' ')[0]} ✓
									</button>
								{/each}
							</div>
						{/if}
						{#if suggestions.length}
							{#if q}<div class="mood-people-subhead">Matches</div>{/if}
							<div class="mood-people-chips mood-people-chips--filtered">
								{#each suggestions as p (p.id)}
									{@const pcolor = pcol(p)}
									<button type="button" onclick={() => togglePerson(p.id)} class="pchip mood-pchip-12">
										<span class="pchip-av pchip-av--dyn" style="--pchip-bg:{pcolor}">{(p.name ?? '?').split(' ').map((w: string) => w[0] || '').join('').slice(0,2).toUpperCase()}</span>
										{(p.name ?? '').split(' ')[0]}
									</button>
								{/each}
							</div>
						{/if}
					</div>
				{/if}
			</div>
{:else}
<div class="field">
<div class="field-label">People on your mind</div>
<div class="mood-empty-hint">Add someone in the <a href="/social" class="empty-link">People</a> tab first; then you can chip-tag them here for analytics.</div>
</div>
{/if}

<div class="field">
<label for="mood-note">Notes</label>
<textarea
id="mood-note"
class="field-textarea"
rows="3"
placeholder="Anything on your mind today?"
value={entry.note ?? ''}
oninput={(e) => setNote((e.target as HTMLTextAreaElement).value)}
></textarea>
</div>

<button type="button" onclick={saveEvening} class="btnp">Save evening</button>
{/if}
</div></div>
{/if}

{:else if subtab === 'history'}
{@const mood = appState.mood as Record<string, any> | undefined}
{@const calParts = (typeof calYM === 'string' ? calYM : `${new Date().getFullYear()}-${String(new Date().getMonth()+1).padStart(2,'0')}`).split('-')}
{@const calY = parseInt(calParts[0], 10)}
{@const calM = parseInt(calParts[1], 10) - 1}
{@const MONTH_NAMES = ['January','February','March','April','May','June','July','August','September','October','November','December']}
{@const SHORT_MO = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']}
{@const DOW = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat']}
{@const todayKey = today()}

<Tabs
	class="mood-history-subtabs"
	tabs={[...HISTORY_SUBTAB_ITEMS]}
	value={historySubtab}
	onchange={(id) => (historySubtab = id as typeof historySubtab)}
/>

<div class="mood-history-body" class:mood-history-body--log={historySubtab === 'log'}>
{#if historySubtab === 'calendar'}
<div class="card people-analytics-card">
<div class="pa-head">
<div class="pa-head-top">
<div class="pa-title" style:font-family="var(--sf)">Mood Calendar</div>
<div class="pa-toolbar pa-toolbar--inline">
<span class="pa-range-lbl">View</span>
<Switch
	class="mood-cal-switch"
	options={[...CAL_SCOPE_OPTIONS]}
	value={calScope}
	onchange={(id) => (calScope = id as typeof calScope)}
/>
</div></div>
<div class="pa-toolbar pa-toolbar--start mood-cal-toolbar">
<span class="pa-range-lbl">Show</span>
<Switch
	class="mood-cal-switch"
	options={[...CAL_LAYER_OPTIONS]}
	value={calLayer}
	onchange={(id) => (calLayer = id as typeof calLayer)}
/>
</div>
{#if calLayer === 'sleep'}<div class="pa-sub mood-cal-caption">Teal = hours slept (darker = more). Empty days fade into the background.</div>{/if}
</div>
<div class="soc-cal-wrap mood-cal-wrap">
{#if calScope === 'month'}
<div class="soc-cal-nav">
<button type="button" class="btns mood-cal-nav-btn" onclick={() => { const d = new Date(calY, calM - 1, 1); calYM = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`; }} aria-label="Previous month">← Prev</button>
<div class="soc-cal-nav-center">
<strong class="soc-cal-nav-title">{MONTH_NAMES[calM]} {calY}</strong>
<button type="button" class="btnp soc-cal-today-btn" onclick={() => { const n = new Date(); calYM = `${n.getFullYear()}-${String(n.getMonth()+1).padStart(2,'0')}`; calScope = 'month'; }}>Today</button>
</div>
<button type="button" class="btns mood-cal-nav-btn" onclick={() => { const d = new Date(calY, calM + 1, 1); calYM = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`; }} aria-label="Next month">Next →</button>
</div>
{@const firstDay = new Date(calY, calM, 1)}
{@const padDays = firstDay.getDay()}
{@const daysInMonth = new Date(calY, calM + 1, 0).getDate()}
{@const maxSleep = (() => { let mx = 0; for (let d = 1; d <= daysInMonth; d++) { const e = mood?.[dk(new Date(calY, calM, d))]; if (e?.sleep != null && Number(e.sleep) > mx) mx = Number(e.sleep); } return mx < 0.25 ? 1 : mx; })()}
<div class="soc-cal-dow-row">
{#each DOW as d (d)}<div class="soc-cal-dow">{d}</div>{/each}
</div>
<div class="soc-cal-grid">
{#each Array(padDays) as _, pi (pi)}<div class="soc-cal-cell soc-cal-cell--pad"></div>{/each}
{#each Array(daysInMonth) as _, i (i)}
{@const dayNum = i + 1}
{@const dkKey = dk(new Date(calY, calM, dayNum))}
{@const ent = mood?.[dkKey]}
{@const isToday = dkKey === todayKey}
{@const cellInfo = (() => {
  if (calLayer === 'sleep') {
    const hrs = ent?.sleep != null ? Number(ent.sleep) : null;
    if (hrs == null) {
      // No sleep recorded for this day — neutral if entry exists, empty if no entry
      return { cls: ent && entryHasData(ent) ? 'sleep-cal sleep-cal--noslp-unset' : 'sleep-cal sleep-cal--0', tip: ent && entryHasData(ent) ? 'Sleep not recorded' : 'No log' };
    }
    if (hrs <= 0) {
      return { cls: 'sleep-cal sleep-cal--nosleep', tip: 'No sleep hours logged' };
    }
    const sl = Math.min(4, Math.max(1, Math.ceil(hrs / maxSleep * 4)));
    return { cls: `sleep-cal sleep-cal--l${sl}`, tip: `${hrs}h sleep` };
  }
  if (!entryHasData(ent)) return { cls: 'mood-hm mood-hm--0', tip: 'No log' };
  if (!ent.overall) return { cls: 'mood-hm mood-hm--partial', tip: 'Partial log' };
  const o = ent.overall;
  const mf = moodFor(o);
  const cls = o <= 1 ? 'mood-hm--rough' : o === 2 ? 'mood-hm--low' : o === 3 ? 'mood-hm--okay' : o === 4 ? 'mood-hm--good' : 'mood-hm--great';
  return { cls: `mood-hm ${cls}`, tip: mf?.lb ?? '' };
})()}
<div class="soc-cal-cell soc-cal-cell--in {cellInfo.cls}" class:soc-cal-cell--today={isToday}
  title={dkKey} role="button" tabindex="0"
  onclick={() => { viewDate = new Date(calY, calM, dayNum); setSubtab('log'); }}
  onkeydown={(e) => { if (e.key === 'Enter') { viewDate = new Date(calY, calM, dayNum); setSubtab('log'); } }}>
<span class="soc-cal-cell-n">{dayNum}</span>
</div>
{/each}
{#each Array((7 - (padDays + daysInMonth) % 7) % 7) as _, ti (ti)}<div class="soc-cal-cell soc-cal-cell--pad"></div>{/each}
</div>
{:else}
<!-- Year view -->
<div class="soc-cal-nav">
<button type="button" class="btns mood-cal-nav-btn" onclick={() => { calYM = `${calY - 1}-${String(calM + 1).padStart(2,'0')}`; }} aria-label="Previous year">← {calY - 1}</button>
<div class="soc-cal-nav-center">
<strong class="soc-cal-nav-title">{calY}</strong>
<button type="button" class="btnp soc-cal-today-btn" onclick={() => { const n = new Date(); calYM = `${n.getFullYear()}-${String(n.getMonth()+1).padStart(2,'0')}`; calScope = 'month'; }}>Jump to current month</button>
</div>
<button type="button" class="btns mood-cal-nav-btn" onclick={() => { calYM = `${calY + 1}-${String(calM + 1).padStart(2,'0')}`; }} aria-label="Next year">{calY + 1} →</button>
</div>
{@const maxSleepYear = (() => { let mx = 0; for (let m = 0; m < 12; m++) { const dim = new Date(calY, m+1, 0).getDate(); for (let d = 1; d <= dim; d++) { const e = mood?.[dk(new Date(calY, m, d))]; if (e?.sleep != null && Number(e.sleep) > mx) mx = Number(e.sleep); } } return mx < 0.25 ? 1 : mx; })()}
<div class="soc-cal-year-grid">
{#each Array(12) as _, mi (mi)}
{@const firstDayY = new Date(calY, mi, 1)}
{@const padDaysY = firstDayY.getDay()}
{@const dimY = new Date(calY, mi + 1, 0).getDate()}
{@const maxSleepMo = calLayer === 'sleep' ? maxSleepYear : 1}
<div class="soc-cal-month-block">
<div class="soc-cal-month-name">{SHORT_MO[mi]} {calY}</div>
<div class="soc-cal-dow-row">
{#each DOW as d (d)}<div class="soc-cal-dow soc-cal-dow--mini">{d}</div>{/each}
</div>
<div class="soc-cal-grid soc-cal-grid--mini">
{#each Array(padDaysY) as _, pj (pj)}<div class="soc-cal-cell soc-cal-cell--pad soc-cal-cell--mini"></div>{/each}
{#each Array(dimY) as _, j (j)}
{@const dayNumY = j + 1}
{@const dkKeyY = dk(new Date(calY, mi, dayNumY))}
{@const entY = mood?.[dkKeyY]}
{@const isTodayY = dkKeyY === todayKey}
{@const cellInfoY = (() => {
  if (calLayer === 'sleep') {
    const hrs = entY?.sleep != null ? Number(entY.sleep) : null;
    if (hrs == null) return { cls: entY && entryHasData(entY) ? 'sleep-cal sleep-cal--noslp-unset' : 'sleep-cal sleep-cal--0' };
    if (hrs <= 0) return { cls: 'sleep-cal sleep-cal--nosleep' };
    const sl = Math.min(4, Math.max(1, Math.ceil(hrs / maxSleepMo * 4)));
    return { cls: `sleep-cal sleep-cal--l${sl}` };
  }
  if (!entryHasData(entY)) return { cls: 'soc-cal-cell--0' };
  if (!entY.overall) return { cls: 'soc-cal-cell--l1' };
  const o = Number(entY.overall);
  const l = o <= 1 ? 1 : o === 2 ? 2 : o === 3 ? 2 : o === 4 ? 3 : 4;
  return { cls: `soc-cal-cell--l${l}` };
})()}
<div class="soc-cal-cell soc-cal-cell--mini {cellInfoY.cls}" class:soc-cal-cell--today={isTodayY}
  role="button" tabindex="0"
  onclick={() => { viewDate = new Date(calY, mi, dayNumY); calYM = `${calY}-${String(mi+1).padStart(2,'0')}`; calScope = 'month'; setSubtab('log'); }}
  onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { viewDate = new Date(calY, mi, dayNumY); calYM = `${calY}-${String(mi+1).padStart(2,'0')}`; calScope = 'month'; setSubtab('log'); } }}>
<span class="soc-cal-cell-n">{dayNumY}</span>
</div>
{/each}
{#each Array((7 - (padDaysY + dimY) % 7) % 7) as _, tj (tj)}<div class="soc-cal-cell soc-cal-cell--pad soc-cal-cell--mini"></div>{/each}
</div>
</div>
{/each}
</div>
{/if}
<!-- Legend -->
{#if calLayer === 'sleep'}
<div class="soc-cal-leg soc-cal-leg--sleep">
<span class="soc-cal-leg-split"><span class="soc-cal-leg-split-lbl">No hours</span><span class="soc-cal-leg-sq sleep-cal--nosleep"></span></span>
<span class="soc-cal-leg-split"><span class="soc-cal-leg-split-lbl">Less sleep</span>
{#each [1,2,3,4] as li (li)}<span class="soc-cal-leg-sq sleep-cal--l{li}"></span>{/each}
<span class="soc-cal-leg-split-lbl">More</span></span>
</div>
{:else}
<div class="soc-cal-leg"><span>Rough</span>
<span class="soc-cal-leg-sq mood-hm--rough"></span>
<span class="soc-cal-leg-sq mood-hm--low"></span>
<span class="soc-cal-leg-sq mood-hm--okay"></span>
<span class="soc-cal-leg-sq mood-hm--good"></span>
<span class="soc-cal-leg-sq mood-hm--great"></span>
<span>Great</span></div>
{/if}
</div>
</div>
{:else}
<!-- Log view -->
<div class="mood-history-log-toolbar">
	<div class="mood-history-log-toolbar-filters">
		<div class="mood-history-filter-group">
			<span class="mood-history-filter-label">Sort</span>
			<button type="button" class="rbtn mood-hfilt-rbtn" class:on={historySort==='newest'} onclick={() => historySort='newest'}>Newest</button>
			<button type="button" class="rbtn mood-hfilt-rbtn" class:on={historySort==='oldest'} onclick={() => historySort='oldest'}>Oldest</button>
		</div>
		<div class="mood-history-filter-group">
			<span class="mood-history-filter-label">Mood</span>
			{#each [['all','All'],['high','High ≥4'],['mid','Mid'],['low','Low <2']] as [val,lbl] (val)}
				<button type="button" class="rbtn mood-hfilt-rbtn" class:on={historyFilterMood===val} onclick={() => historyFilterMood=val as typeof historyFilterMood}>{lbl}</button>
			{/each}
		</div>
	</div>
	<div class="mood-history-log-toolbar-spacer" aria-hidden="true"></div>
	<div class="mood-history-log-toolbar-actions">
		<button type="button" onclick={clearAll} class="btns ui-btn-dense btns--danger-outline mood-history-clear-all">Clear All Mood History</button>
	</div>
</div>
<div class="mood-history-search-row">
<input type="search" class="mood-history-search" placeholder="Search by date or note…" bind:value={historySearch} />
{#if historySearch}<button type="button" class="mood-history-search-clear" onclick={() => historySearch = ''}>✕</button>{/if}
</div>
<div class="mood-history-list-hint">All days with any mood-related data.{#if historyDays.length > 0}{' '}{historyDays.length} result{historyDays.length !== 1 ? 's' : ''}.{/if}</div>
<div class="card" style="padding: var(--space-4)">
{#if historyDays.length === 0}
<div class="empty-state mood-history-empty">{#if historySearch.trim()}<span class="empty-state-icon">🔍</span>No entries match "{historySearch}".{:else}<span class="empty-state-icon">😦</span>No entries yet.<br>
<button class="empty-link" type="button" onclick={() => setSubtab('log')}>Log sleep or mood</button>{/if}</div>
{:else}
{#each historyDaysPage as day, dayIdx (day.key)}
{@const m = moodFor(day.entry.overall)}
{@const ent = day.entry}
{@const allPeopleMap = Object.fromEntries((appState.people as any[] || []).map((p: any) => [p.id, p]))}
<button type="button" class="mood-history-row" class:mood-history-row--bordered={dayIdx < historyDaysPage.length - 1} onclick={() => { viewDate = new Date(day.key + 'T12:00:00'); setSubtab('log'); }} aria-label="Edit entry for {day.key}">
<span class="mood-history-date">{day.key}</span>
{#if m}
<span title={m.lb}>{m.e}</span>
<span class="mood-dyn-txt mood-history-mood-lbl" style="--mood-dyn:{m.c}">{m.lb}</span>
{:else}
<span class="mood-history-no-mood">No mood</span>
{/if}
{#if ent.sleep != null}
<span class="mood-history-sleep">💤 {ent.sleep}h</span>
{/if}
{#if ent.sharedBed && allPeopleMap[ent.sharedBed]?.name}
<span class="mood-history-tag">🛏 {allPeopleMap[ent.sharedBed].name.split(' ')[0]}</span>
{/if}
{#if ent.wentOutside === true}
<span class="mood-history-tag">🌿 Outside</span>
{/if}
{#if ent.walkedOutside === true}
<span class="mood-history-tag">🚶 Walked</span>
{/if}
{#if ent.people?.length}
{@const nameList = (ent.people as string[]).slice(0, 3).map((pid: string) => allPeopleMap[pid]?.name?.split(' ')[0] || pid).join(', ')}
<span class="mood-history-tag" title={nameList}>👥 {nameList}{ent.people.length > 3 ? ` +${ent.people.length - 3}` : ''}</span>
{/if}
{#if (ent.note || '').trim()}
<span class="mood-history-note-icon" title={ent.note}>📝</span>
<span class="mood-history-note-explanation">{ent.note}</span>
{/if}
</button>
{/each}
{#if historyDaysPage.length < historyDays.length}
<button type="button" class="btns mood-history-load-more" onclick={() => historyPage++}>Load more ({historyDays.length - historyDaysPage.length} remaining)</button>
{/if}
{/if}
</div>
{/if}
</div>

{:else}
<!-- Analytics -->
<div class="sec-label sec-label--history-tight">Analytics</div>
<div class="card mood-analytics-card">
<div class="mood-analytics-range-row">
<div class="sec-label">{analytics.label}</div>
<Switch
	class="mood-analytics-range-switch"
	options={[...ANALYTICS_RANGE_OPTIONS]}
	value={analyticsRange}
	onchange={(id) => setAnalyticsRange(id as typeof analyticsRange)}
/>
</div>
{#if !analytics.withData.length}
<div class="empty-state mood-analytics-range-empty">
<span class="empty-state-icon">😦</span>
{#if moodLogHasData}
<p class="mood-analytics-range-empty-msg">No entries in {analytics.label.toLowerCase()}.</p>
<div class="mood-analytics-range-actions">
{#each ANALYTICS_RANGE_OPTIONS as opt (opt.id)}
{#if opt.id !== analyticsRange && analyticsRangeCounts[opt.id] > 0}
<button type="button" class="btns ui-btn-dense" onclick={() => setAnalyticsRange(opt.id)}>{opt.label} ({analyticsRangeCounts[opt.id]})</button>
{/if}
{/each}
</div>
{:else}
No entries yet.<br />
<button class="empty-link" type="button" onclick={() => setSubtab('log')}>Log sleep or mood</button>
{/if}
</div>
{:else}
<div class="mood-sparkline">
{#each analytics.days.slice().reverse() as day (day.getTime())}
{@const m = (appState.mood as Record<string,any>)?.[dk(day)]}
{@const sc = m?.overall || 0}
{@const mood = sc ? moodFor(sc) : null}
{@const ht = mood ? Math.round(sc / 5 * 52) : (m?.sleep != null ? Math.max(5, Math.round(m.sleep / 12 * 52)) : (m && entryHasData(m) ? 4 : 0))}
{@const barBg = mood ? mood.c : (m?.sleep != null ? 'var(--t400)' : 'var(--tx3)')}
{@const barOp = mood ? '1' : (m?.sleep != null ? '0.75' : '0.35')}
<div class="mood-sparkline-cell"><div class="mood-sparkline-bar" style="--mood-spark-bg:{barBg};--mood-spark-op:{barOp};--mood-spark-h:{ht}px"></div></div>
{/each}
</div>
<div class="mood-sparkline-axis"><span class="mood-sparkline-axis-lbl">{analytics.count === 7 ? '7d ago' : analytics.count + 'd ago'}</span><span class="mood-sparkline-axis-lbl">Today</span></div>
<div class="mood-sparkline-legend-hint">Bar: mood height by score; teal = sleep hours only; faint = other partial log.</div>
<div class="mood-mood-legend">
{#each MOODS as m (m.sc)}
<span class="mood-mood-legend-item" style="--mood-legend:{m.c}"><span class="mood-mood-legend-dot"></span>{m.lb}</span>
{/each}
</div>
{/if}
</div>

{#if analytics.withData.length}
<!-- Summary KPI grid -->
<div class="sec-label">Summary</div>
<div class="card mood-analytics-card mood-analytics-card--block">
<div class="mood-summary-hero">
<div class="mood-summary-hero-stat">
	<div class="mood-summary-hero-val">{analytics.avgOverall ?? '—'}</div>
	<div class="mood-summary-hero-lbl">Avg mood<span class="mood-summary-hero-sub">{analytics.nOverall ? `out of 5 · ${analytics.nOverall} entries` : ''}</span></div>
</div>
<div class="mood-summary-hero-stat">
	<div class="mood-summary-hero-val mood-stat-val-trend">{@html analytics.trendHtml}</div>
	<div class="mood-summary-hero-lbl">Trend<span class="mood-summary-hero-sub">vs start of range</span></div>
</div>
{#if analytics.avgSleep !== null}
<div class="mood-summary-hero-stat">
	<div class="mood-summary-hero-val mood-stat-val-sleep">{analytics.avgSleep}h</div>
	<div class="mood-summary-hero-lbl">Avg sleep<span class="mood-summary-hero-sub">{analytics.nSleep} night{analytics.nSleep !== 1 ? 's' : ''}</span></div>
</div>
{/if}
{#if analytics.avgBedTime}
<div class="mood-summary-hero-stat">
	<div class="mood-summary-hero-val mood-stat-val-sleep">{analytics.avgBedTime}</div>
	<div class="mood-summary-hero-lbl">Avg bedtime<span class="mood-summary-hero-sub">{analytics.nBed} night{analytics.nBed !== 1 ? 's' : ''}</span></div>
</div>
{/if}
{#if analytics.avgWakeTime}
<div class="mood-summary-hero-stat">
	<div class="mood-summary-hero-val mood-stat-val-sleep">{analytics.avgWakeTime}</div>
	<div class="mood-summary-hero-lbl">Avg wake up<span class="mood-summary-hero-sub">{analytics.nWake} morning{analytics.nWake !== 1 ? 's' : ''}</span></div>
</div>
{/if}
<div class="mood-summary-hero-stat">
	<div class="mood-summary-hero-val">{analytics.nLog}</div>
	<div class="mood-summary-hero-lbl">Days logged<span class="mood-summary-hero-sub">in {analytics.count}d window</span></div>
</div>
</div>
{#if analytics.nLog > 0}
<div class="mood-summary-detail-row">
	<span class="mood-summary-detail">📝 {Math.round(analytics.nNotes / analytics.nLog * 100)}% w/ notes</span>
	<span class="mood-summary-detail">🏷️ {Math.round(analytics.nAnyCat / analytics.nLog * 100)}% w/ pillars</span>
	<span class="mood-summary-detail">👥 {Math.round(analytics.nDaysWithPeople / analytics.nLog * 100)}% tagged people</span>
	{#if analytics.nLocEntries}<span class="mood-summary-detail">📍 {Math.round(analytics.nLocEntries / analytics.nLog * 100)}% w/ place</span>{/if}
	{#if analytics.nOutsideLogged >= 3}<span class="mood-summary-detail">🌳 {Math.round(analytics.nOutside / analytics.nOutsideLogged * 100)}% outside{analytics.avgOutsideMood ? ` · avg ${analytics.avgOutsideMood}` : ''}</span>{/if}
	{#if analytics.nWalkedLogged >= 3}<span class="mood-summary-detail">🏃 {Math.round(analytics.nWalked / analytics.nWalkedLogged * 100)}% walked{analytics.avgWalkedMood ? ` · avg ${analytics.avgWalkedMood}` : ''}</span>{/if}
</div>
{/if}
</div>

<!-- Mood by sleep amount -->
{#if analytics.nSleep >= 3}
<div class="sec-label">Mood by sleep amount</div>
<div class="card mood-analytics-card mood-analytics-card--block">
{#if analytics.sleepRPearson !== null}
{@const sl = Math.abs(analytics.sleepRPearson) < 0.3 ? 'Weak' : Math.abs(analytics.sleepRPearson) < 0.6 ? 'Moderate' : 'Strong'}
{@const scCol = analytics.sleepRPearson > 0 ? 'var(--g400)' : 'var(--r400)'}
<div class="mood-sleep-corr-line" style="--mood-line-c:{scCol}">{sl} {analytics.sleepRPearson > 0 ? 'positive' : 'negative'} link &nbsp;<span class="mood-sleep-corr-r">r = {analytics.sleepRPearson}</span></div>
{/if}
<div class="mood-sleep-buck-grid">
{#each [['Under 6h', analytics.buckLo, 'var(--r400)'], ['6h to 8h', analytics.buckMid, 'var(--a400)'], ['8h+', analytics.buckHi, 'var(--g400)']] as [label, arr, col] (label)}
{@const av = avgFromArr(arr as number[])}
<div class="mood-sleep-buck"><div class="mood-sleep-buck-k">{label}</div>
<div class="mood-sleep-buck-val" style="--mood-buck-val:{col}">{av ?? '—'}</div>
<div class="mood-sleep-buck-sub">avg mood · {(arr as number[]).length} night{(arr as number[]).length !== 1 ? 's' : ''}</div></div>
{/each}
</div>
</div>
{/if}

<!-- Bedtime & wake time chart -->
{#if analytics.bedTimeSeries.length >= 3 || analytics.wakeTimeSeries.length >= 3}
{@const W = 420}
{@const H = 120}
{@const PL = 34}
{@const PR = 8}
{@const PT = 10}
{@const PB = 18}
{@const IW = W - PL - PR}
{@const IH = H - PT - PB}
{@const allSeries = [...analytics.bedTimeSeries, ...analytics.wakeTimeSeries]}
{@const allDates = [...new Set(allSeries.map(p => p.date))].sort()}
{@const nDates = allDates.length}
{@const bedMin = Math.min(...analytics.bedTimeSeries.map(p => p.mins), ...analytics.wakeTimeSeries.map(p => p.mins)) - 30}
{@const bedMax = Math.max(...analytics.bedTimeSeries.map(p => p.mins), ...analytics.wakeTimeSeries.map(p => p.mins)) + 30}
{@const yRange = bedMax - bedMin || 120}
{@const toX = (i: number) => nDates > 1 ? PL + (i / (nDates - 1)) * IW : PL + IW / 2}
{@const toY = (m: number) => PT + IH - ((m - bedMin) / yRange) * IH}
{@const fmtMins = (m: number) => { const norm = ((m % 1440) + 1440) % 1440; const h = Math.floor(norm / 60); const mn = norm % 60; const h12 = h % 12 === 0 ? 12 : h % 12; return `${h12}:${mn.toString().padStart(2,'0')}${h < 12 ? 'a' : 'p'}`; }}
<div class="sec-label">Bedtime & wake time</div>
<div class="card mood-analytics-card mood-analytics-card--block mood-analytics-card--clip">
<svg class="mood-sleep-time-svg" viewBox="0 0 {W} {H}">
<!-- Y grid lines -->
<line x1={PL} y1={PT} x2={PL} y2={H - PB} stroke="var(--bd2)" stroke-width="1"/>
<line x1={PL} y1={H - PB} x2={W - PR} y2={H - PB} stroke="var(--bd2)" stroke-width="1"/>
<!-- Y labels: show 3 time ticks -->
{#each [0, 0.5, 1] as t (t)}
{@const m = bedMin + t * yRange}
<line x1={PL} y1={toY(m)} x2={W - PR} y2={toY(m)} stroke="var(--bd2)" stroke-width="0.5" stroke-dasharray="2,3"/>
<text x={PL - 3} y={toY(m) + 3} text-anchor="end" font-size="7" fill="var(--tx3)">{fmtMins(m)}</text>
{/each}
<!-- Bedtime line -->
{#if analytics.bedTimeSeries.length >= 2}
{@const pts = analytics.bedTimeSeries.map((p) => `${toX(allDates.indexOf(p.date))},${toY(p.mins)}`).join(' ')}
<polyline points={pts} fill="none" stroke="var(--b400)" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" opacity="0.85"/>
{#each analytics.bedTimeSeries as p (p.date)}
<circle cx={toX(allDates.indexOf(p.date))} cy={toY(p.mins)} r="2.5" fill="var(--b400)" opacity="0.9"/>
{/each}
{/if}
<!-- Wake time line -->
{#if analytics.wakeTimeSeries.length >= 2}
{@const pts2 = analytics.wakeTimeSeries.map((p) => `${toX(allDates.indexOf(p.date))},${toY(p.mins)}`).join(' ')}
<polyline points={pts2} fill="none" stroke="var(--a400)" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" opacity="0.85"/>
{#each analytics.wakeTimeSeries as p (p.date)}
<circle cx={toX(allDates.indexOf(p.date))} cy={toY(p.mins)} r="2.5" fill="var(--a400)" opacity="0.9"/>
{/each}
{/if}
<!-- X labels: first and last date -->
{#if nDates >= 2}
<text x={PL} y={H - 3} text-anchor="start" font-size="7" fill="var(--tx3)">{allDates[0].slice(5)}</text>
<text x={W - PR} y={H - 3} text-anchor="end" font-size="7" fill="var(--tx3)">{allDates[allDates.length - 1].slice(5)}</text>
{/if}
</svg>
<!-- Legend -->
<div class="mood-sleep-time-legend">
{#if analytics.bedTimeSeries.length >= 2}<span class="mood-sleep-time-dot" style="background:var(--b400)"></span><span class="mood-sleep-time-lbl">Bedtime</span>{/if}
{#if analytics.wakeTimeSeries.length >= 2}<span class="mood-sleep-time-dot" style="background:var(--a400)"></span><span class="mood-sleep-time-lbl">Wake time</span>{/if}
{#if analytics.avgBedTime}<span class="mood-sleep-time-avg">avg bed: {analytics.avgBedTime}</span>{/if}
{#if analytics.avgWakeTime}<span class="mood-sleep-time-avg">avg wake: {analytics.avgWakeTime}</span>{/if}
</div>
</div>
{/if}

<!-- Outside & Walk/run vs mood -->
{#if analytics.nOutsideLogged >= 3 || analytics.nWalkedLogged >= 3 || Object.entries(analytics.locScores).filter(([, arr]) => arr.length >= 2).length > 0}
{@const factors = (() => {
  const rows: Array<{id: string, icon: string, label: string, yesAvg: number, noAvg: number | null, yesLabel: string, noLabel: string, n: number, nYes: number, r: number | null, delta: number | null, pct: number | null, locAvgs?: Array<{loc: string, avg: number, n: number}>}> = [];
  if (analytics.nOutsideLogged >= 3 && analytics.avgOutsideMood !== null) {
    const d = analytics.avgInsideMood !== null ? Math.round((analytics.avgOutsideMood - analytics.avgInsideMood) * 10) / 10 : null;
    rows.push({ id: 'outside', icon: '🌳', label: 'Went outside', yesAvg: analytics.avgOutsideMood, noAvg: analytics.avgInsideMood, yesLabel: 'Yes', noLabel: 'No', n: analytics.nOutsideLogged, nYes: analytics.nOutside, r: analytics.outsideRPearson, delta: d, pct: Math.round(analytics.nOutside / analytics.nOutsideLogged * 100) });
  }
  if (analytics.nWalkedLogged >= 3 && analytics.avgWalkedMood !== null) {
    const d = analytics.avgNoWalkMood !== null ? Math.round((analytics.avgWalkedMood - analytics.avgNoWalkMood) * 10) / 10 : null;
    rows.push({ id: 'walk', icon: '🏃', label: 'Walk/run 30 min', yesAvg: analytics.avgWalkedMood, noAvg: analytics.avgNoWalkMood, yesLabel: 'Yes', noLabel: 'No', n: analytics.nWalkedLogged, nYes: analytics.nWalked, r: analytics.walkedRPearson, delta: d, pct: Math.round(analytics.nWalked / analytics.nWalkedLogged * 100) });
  }
  const locs = Object.entries(analytics.locScores).filter(([, arr]) => arr.length >= 2);
  if (locs.length >= 2) {
    const locAvgs = locs.map(([loc, arr]) => ({ loc, avg: Math.round(arr.reduce((s,v) => s+v, 0) / arr.length * 10) / 10, n: arr.length }));
    locAvgs.sort((a, b) => b.avg - a.avg);
    const best = locAvgs[0];
    const worst = locAvgs[locAvgs.length - 1];
    rows.push({ id: 'sleep-loc', icon: '🛏️', label: 'Sleep location', yesAvg: best.avg, noAvg: worst.avg, yesLabel: best.loc, noLabel: worst.loc, n: locAvgs.reduce((s, l) => s + l.n, 0), nYes: best.n, r: null, delta: Math.round((best.avg - worst.avg) * 10) / 10, pct: null, locAvgs });
  }
  rows.sort((a, b) => Math.abs(b.delta ?? 0) - Math.abs(a.delta ?? 0));
  return rows;
})()}

<div class="sec-label">What affects your mood?</div>
<div class="card mood-analytics-card mood-analytics-card--block">
{#if factors.length === 0}
<p class="mood-factor-empty">Not enough data yet — keep logging to unlock lifestyle insights.</p>
{:else}
<p class="mood-factor-hint">Your average mood on days you did vs didn't do each activity.</p>

{#each factors as f (f.id)}
<div class="mood-factor-row">
  <div class="mood-factor-row-label">
    <span class="mood-factor-row-icon">{f.icon}</span>
    <span class="mood-factor-row-name">{f.label}</span>
  </div>
  <div class="mood-factor-row-bars">
    <div class="mood-factor-bar-pair">
      <div class="mood-factor-bar-line">
        <span class="mood-factor-bar-tag mood-factor-bar-tag--yes">With</span>
        <div class="mood-factor-bar-track">
          <div class="mood-factor-bar mood-factor-bar--yes" style="width: {((f.yesAvg - 1) / 4) * 100}%"></div>
        </div>
        <span class="mood-factor-bar-val">{f.yesAvg}</span>
      </div>
      <div class="mood-factor-bar-line">
        <span class="mood-factor-bar-tag mood-factor-bar-tag--no">Without</span>
        <div class="mood-factor-bar-track">
          {#if f.noAvg !== null}
          <div class="mood-factor-bar mood-factor-bar--no" style="width: {((f.noAvg - 1) / 4) * 100}%"></div>
          {:else}
          <div class="mood-factor-bar mood-factor-bar--no" style="width: 0%"></div>
          {/if}
        </div>
        <span class="mood-factor-bar-val">{f.noAvg ?? '—'}</span>
      </div>
    </div>
  </div>
  <div class="mood-factor-row-verdict">
    {#if f.delta !== null && Math.abs(f.delta) >= 0.1}
    <span class="mood-factor-delta" class:mood-factor-delta--pos={f.delta > 0} class:mood-factor-delta--neg={f.delta < 0}>
      {f.delta > 0 ? '+' : ''}{f.delta}
    </span>
    <span class="mood-factor-row-insight">
      {#if f.delta > 0}Mood is higher when you {f.label.toLowerCase()}{:else}Mood is lower when you {f.label.toLowerCase()}{/if}
    </span>
    {:else}
    <span class="mood-factor-delta mood-factor-delta--neutral">~0</span>
    <span class="mood-factor-row-insight">No noticeable effect yet</span>
    {/if}
    {#if f.n < 10}<span class="mood-factor-row-warn">⚠ Only {f.n} days logged</span>{/if}
    {#if f.pct !== null}<span class="mood-factor-row-freq">Done {f.pct}% of days ({f.nYes}/{f.n})</span>{/if}
  </div>
</div>

{#if f.locAvgs}
<div class="mood-factor-loc-grid">
  {#each f.locAvgs as loc (loc.loc)}
  <div class="mood-factor-loc-item">
    <span class="mood-factor-loc-val">{loc.avg}</span>
    <span class="mood-factor-loc-name">{loc.loc}</span>
    <span class="mood-factor-loc-n">{loc.n} nights</span>
  </div>
  {/each}
</div>
{/if}
{/each}
{/if}
</div>
{/if}

<!-- Category ratings vs overall mood -->
{#if analytics.catCorrRows.length}
<div class="sec-label">Category ratings vs overall mood</div>
<div class="card mood-analytics-card mood-analytics-card--block">
<div class="mood-corr-hint">Correlation (Pearson r) on days that pillar was rated. Higher |r| → more in sync with overall.</div>
{#each analytics.catCorrRows as row (row.name)}
{@const rc = row.r !== null ? (row.r > 0 ? 'var(--g400)' : 'var(--r400)') : 'var(--tx3)'}
{@const rs = row.r !== null ? ((row.r > 0 ? '+' : '') + row.r) : '—'}
<div class="mood-corr-row"><span class="mood-corr-name"><span class="mood-corr-dot" style="--mood-corr-dot:{row.color}"></span>{row.name}</span><span class="mood-corr-val"><span class="mood-corr-r-val" style="--mood-corr-r:{rc}">{rs}</span> <span class="mood-corr-n-sub">n={row.n}</span></span></div>
{/each}
</div>
{/if}

<!-- People on your mood log -->
{#if analytics.personRows.filter(pr => pr.n >= 2).length}
<div class="sec-label">People on your mood log</div>
<div class="card mood-analytics-card mood-analytics-card--block">
{#each analytics.personRows.filter(pr => pr.n >= 2).slice(0, 8) as pr (pr.name)}
<div class="mood-pr-row"><span class="mood-pr-name">{pr.name}</span><span class="mood-pr-stats"><strong>{pr.avg}</strong> avg · {pr.n}d</span></div>
{/each}
</div>
{/if}

<!-- Mood by weekday -->
{#if analytics.dowAvgs.some(v => v !== null)}
{@const W = 420}
{@const H = 150}
{@const PL = 26}
{@const PR = 6}
{@const PT = 28}
{@const PB = 32}
{@const IW = W - PL - PR}
{@const IH = H - PT - PB}
{@const barWM = IW / 7 * 0.55}
{@const barGM = IW / 7}
{@const dowOrder = [1, 2, 3, 4, 5, 6, 0]}
{@const validDownAvgs = dowOrder.map(d => analytics.dowAvgs[d]).filter(v => v !== null) as number[]}
{@const grandAvg = validDownAvgs.length ? validDownAvgs.reduce((s,v) => s+v, 0) / validDownAvgs.length : null}
{@const bestDowIdx = dowOrder.reduce((best, dow, idx) => analytics.dowAvgs[dow] !== null && (best < 0 || (analytics.dowAvgs[dow] as number) > (analytics.dowAvgs[dowOrder[best]] as number)) ? idx : best, -1)}
{@const worstDowIdx = dowOrder.reduce((worst, dow, idx) => analytics.dowAvgs[dow] !== null && (worst < 0 || (analytics.dowAvgs[dow] as number) < (analytics.dowAvgs[dowOrder[worst]] as number)) ? idx : worst, -1)}
<div class="sec-label">Your best & worst days of the week</div>
<div class="card mood-analytics-card mood-analytics-card--block mood-analytics-card--clip">
<svg class="mood-dow-chart-svg" viewBox="0 0 {W} {H}">
<line x1={PL} y1={PT} x2={PL} y2={H - PB} stroke="var(--bd2)" stroke-width="1"/>
<line x1={PL} y1={H - PB} x2={W - PR} y2={H - PB} stroke="var(--bd2)" stroke-width="1"/>
{#each [1, 3, 5] as sc (sc)}
{@const yp = PT + IH - (sc - 1) / 4 * IH}
<text x={PL - 3} y={yp + 3} text-anchor="end" font-size="8" fill="var(--tx3)">{sc}</text>
{/each}
{#if grandAvg !== null}
{@const avgY = PT + IH - (grandAvg - 1) / 4 * IH}
<line x1={PL} y1={avgY} x2={W - PR} y2={avgY} stroke="var(--b400)" stroke-width="1" stroke-dasharray="3 3" opacity="0.5"/>
<text x={W - PR - 1} y={avgY - 3} text-anchor="end" font-size="7" fill="var(--b400)" opacity="0.8">avg {Math.round(grandAvg * 10) / 10}</text>
{/if}
{#each dowOrder as dow, idx (idx)}
{@const avg = analytics.dowAvgs[dow]}
{@const cx = PL + barGM * idx + barGM / 2}
{@const isBest = idx === bestDowIdx && validDownAvgs.length > 1}
{@const isWorst = idx === worstDowIdx && validDownAvgs.length > 1}
{#if avg !== null}
{@const barH = (avg - 1) / 4 * IH}
{@const barY = PT + IH - barH}
{@const colM = isBest ? 'var(--g400)' : isWorst ? 'var(--r400)' : avg >= 4 ? 'var(--g300)' : avg >= 3 ? 'var(--a400)' : 'var(--r300)'}
<rect x={cx - barWM / 2} y={barY} width={barWM} height={barH} rx="2" fill={colM} fill-opacity={isBest || isWorst ? '1' : '0.75'}/>
<text x={cx} y={barY - 3} text-anchor="middle" font-size="8" fill="var(--tx2)">{avg}</text>
{#if isBest}<text x={cx} y={barY - 12} text-anchor="middle" font-size="9">⭐</text>{/if}
{#if isWorst}<text x={cx} y={barY - 12} text-anchor="middle" font-size="9">😶</text>{/if}
{/if}
<text x={cx} y={H - PB + 12} text-anchor="middle" font-size="8" fill={isBest || isWorst ? 'var(--tx)' : 'var(--tx3)'} font-weight={isBest || isWorst ? '600' : '400'}>{['Mon','Tue','Wed','Thu','Fri','Sat','Sun'][idx]}</text>
<text x={cx} y={H - PB + 23} text-anchor="middle" font-size="7" fill="var(--tx3)" opacity="0.7">n={analytics.dowCt[dow]}</text>
{/each}
</svg>
{#if bestDowIdx >= 0 && worstDowIdx >= 0 && bestDowIdx !== worstDowIdx}
<div class="mood-activity-note" style="margin-top:var(--space-2);padding:0 var(--space-2)">
⭐ {['Mon','Tue','Wed','Thu','Fri','Sat','Sun'][bestDowIdx]}s tend to be your best days · 😶 {['Mon','Tue','Wed','Thu','Fri','Sat','Sun'][worstDowIdx]}s are tougher
</div>
{/if}
</div>
{/if}

<!-- Category averages -->
<div class="sec-label">Category averages <span class="mood-field-hint">(1=rough, 5=great)</span></div>
<div class="mood-cat-avg-grid">
{#each moodCats() as mc (mc.id)}
{@const catEntries = analytics.withData.filter(day => {
const m = (appState.mood as Record<string,any>)?.[dk(day)];
return m?.cats?.[mc.id];
})}
{@const avgC = catEntries.length ? Math.round(catEntries.reduce((s, day) => s + ((appState.mood as Record<string,any>)?.[dk(day)]?.cats?.[mc.id] || 0), 0) / catEntries.length * 10) / 10 : null}
<div class="stat mood-stat-cat"><div class="stat-lbl mood-stat-cat-lbl"><span class="mood-stat-cat-dot" style="--mood-cat-dot:{mc.color}"></span>{mc.name}</div><div class="stat-val mood-stat-cat-val" style="--mood-cat-val:{mc.color}">{avgC ?? '—'}</div><div class="stat-sub">avg / 5</div></div>
{/each}
</div>
{/if}
{/if}
</div>

<style>
	.mood-main-tabs {
		margin-bottom: 0;
	}
	.mood-body {
		padding-top: var(--space-3);
		min-width: 0;
	}
	:global(.mood-history-subtabs) {
		margin-bottom: var(--space-1);
	}
	.mood-history-body {
		padding-top: var(--space-3);
		min-width: 0;
	}
	.mood-history-body--log {
		padding-top: 0;
		width: 100%;
	}
	.mood-history-log-toolbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		column-gap: var(--space-6);
		row-gap: var(--space-2);
		width: 100%;
		margin-bottom: var(--space-1);
	}
	.mood-history-log-toolbar-filters {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
		flex: 1 1 16rem;
		min-width: 0;
		max-width: calc(100% - 11.5rem - var(--space-6));
	}
	.mood-history-log-toolbar-spacer {
		flex: 1 1 var(--space-8);
		min-width: var(--space-8);
	}
	.mood-history-log-toolbar-actions {
		flex: 0 0 auto;
		margin-left: auto;
		padding-left: var(--space-4);
		border-left: 0.5px solid var(--bd);
	}
	:global(.mood-history-body--log) .mood-history-filter-group {
		gap: var(--space-1-5);
	}
	.mood-history-clear-all {
		flex-shrink: 0;
		white-space: nowrap;
	}
	@media (max-width: 720px) {
		.mood-history-log-toolbar-spacer {
			display: none;
		}
		.mood-history-log-toolbar-filters {
			flex: 1 1 100%;
			max-width: 100%;
		}
		.mood-history-log-toolbar-actions {
			flex: 1 1 100%;
			margin-left: 0;
			padding-left: 0;
			border-left: none;
			display: flex;
			justify-content: flex-end;
		}
	}
	:global(.mood-history-body--log) .mood-history-search-row {
		margin-bottom: var(--space-1);
	}
	:global(.mood-history-body--log) .mood-history-list-hint {
		margin: 0 0 var(--space-2);
	}
	.mood-analytics-range-empty {
		margin-top: var(--space-2);
		padding: var(--space-3) var(--space-2);
	}
	.mood-analytics-range-empty-msg {
		margin: 0 0 var(--space-2);
	}
	.mood-analytics-range-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		justify-content: center;
	}
	:global(.mood-cal-switch),
	:global(.mood-analytics-range-switch) {
		flex-shrink: 0;
	}

	/* ─── Card replacement ─── */
	.mood-section {
		background: var(--bg-soft);
		border: 0.5px solid var(--bd);
		border-radius: var(--radius-xl);
		padding: var(--space-5);
		margin-bottom: var(--space-4);
	}

	/* ─── Phase 8: Mood hero header ─── */
	.md-header {
		display: flex;
		align-items: flex-end;
		justify-content: space-between;
		margin-bottom: var(--space-4-5);
		gap: var(--space-4);
		flex-wrap: wrap;
	}
	.md-header-left { display: flex; flex-direction: column; gap: var(--space-1); min-width: 0; }
	.md-h1 {
		font-size: var(--text-display);
		font-weight: 400;
		letter-spacing: -0.025em;
		color: var(--tx);
		margin: 0;
		line-height: 1.1;
	}
	.md-period { color: var(--g400); }
	.md-sub {
		font-size: var(--text-sm);
		color: var(--tx2);
		font-style: italic;
		margin: 0;
	}
	.md-sub-label { color: var(--tx); font-weight: 500; font-style: normal; }

	@media (max-width: 640px) {
		.md-header { flex-direction: column; align-items: flex-start; }
	}
</style>
