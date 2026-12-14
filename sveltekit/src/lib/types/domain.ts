// Core domain object types — derived from src/state/defaults.js + docs/DATA_MODEL.md
// All Date fields are ISO strings (YYYY-MM-DD) — never Date objects in persisted state.

export interface Category {
	id: string;
	name: string;
	color: string; // hex color string
}

// ─── Habits ──────────────────────────────────────────────────────────────────

export interface Habit {
	id: string;
	name: string;
	category: string; // Category.id
	color: number; // index into app color palette
	freq: 'daily' | 'weekdays' | 'weekends' | 'custom' | 'weekly' | 'monthly';
	days: number[]; // 0=Sun … 6=Sat; only meaningful when freq === 'custom'
	timesPerWeek?: number; // 1-7; only meaningful when freq === 'weekly'
	timesPerMonth?: number; // 1-31; only meaningful when freq === 'monthly'
	timeOfDay?: 'morning' | 'evening' | 'both' | null; // morning/evening/both habit
	type: 'build' | 'break' | 'tracker';
	quickCheckin?: boolean; // include in daily check-in section (for daily build/break habits)
	archived: boolean;
}

/** Key format: "YYYY-MM-DD:habitId" */
export interface HabitLog {
	date: string; // YYYY-MM-DD
	habit_id: string;
	done: boolean;
	notes: string;
}

// ─── Goals ───────────────────────────────────────────────────────────────────

export interface Subtask {
	id: string;
	name: string;
	status: 'not-started' | 'in-progress' | 'done' | 'blocked' | 'wont_do';
	subtasks: Subtask[]; // recursive; never null
	notes: string;
	deadline: string; // YYYY-MM-DD or ''
	personIds?: string[]; // Person.id[] — people tagged on this subtask
}

export interface Goal {
	id: string;
	name: string;
	deadline: string; // YYYY-MM-DD or ''
	category: string; // Category.id
	color: number;
	done: boolean;
	/** Parent-only goal: intentionally skipped; recoverable via Restore */
	wontDo?: boolean;
	subtasks: Subtask[];
	peopleTagged: string[]; // Person.id[]
	importantDateKey?: string; // e.g. "{personId}:birthday:{year}" for auto-generated goals
}

// ─── People ──────────────────────────────────────────────────────────────────

export interface Letter {
	id: string;
	personId: string; // must match parent Person.id
	date: string; // YYYY-MM-DD
	occasion: string;
	type: 'handwritten' | 'card' | 'text' | 'email' | 'other';
	typeNote: string;
	tone?: string;
	text: string;
	draft: boolean;
	direction?: 'sent' | 'received';
}

export interface Person {
	id: string;
	name: string;
	relCat: string; // Category.id
	email: string;
	birthday: string; // YYYY-MM-DD or MM-DD
	anniversary: string; // YYYY-MM-DD or ''
	firstMet: string; // YYYY-MM-DD
	lastSeen: string; // YYYY-MM-DD
	lastContacted: string; // YYYY-MM-DD
	metThrough: string; // Person.id or ''
	tags: string; // comma-separated free text
	likes: string;
	activities: string;
	dislikes: string;
	giftIdeas: string;
	giftIdeasGenerated: string;
	mbti: string; // e.g. 'INFJ' or ''
	birthdayYearUnknown?: boolean; // true when birthday stored as MM-DD only
	seeGoal: 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly' | 'space_2w' | 'space_1m' | '';
	contactGoal: 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly' | 'space_2w' | 'space_1m' | '';
	letters: Letter[];
}

// ─── Social ──────────────────────────────────────────────────────────────────

export interface SocialSession {
	sessionId: string;
	people: string[]; // Person.id[]
	type: 'saw' | 'called' | 'texted' | 'online';
	rating: number; // 1–5
	note: string;
	place: string;
	category: string; // free-text activity category
	isGroup: boolean;
	sharedRating: number; // 1–5 or 0 if not set
	perRatings?: Record<string, number>; // Person.id → rating (for group sessions)
}

/** S.social: sparse Record<dateStr, SocialSession[]> */
export type SocialLog = Record<string, SocialSession[]>;

// ─── Mood ────────────────────────────────────────────────────────────────────

export interface MoodEntry {
  overall?: number;        // 1–5 evening mood
  cats?: Record<string, number>; // category ratings 1-5
  sleep?: number | null;   // hours of sleep
  sleepBed?: string;
  sleepWake?: string;
  sleepLocation?: string;
  sharedBed?: string;
  note?: string;
  people?: string[];
  morningSaved?: boolean;
  eveningSaved?: boolean;
  // Legacy nested shape — some stored entries may have these
  morning?: { mood?: number; energy?: number; note?: string };
  evening?: { mood?: number; energy?: number; note?: string; gratitude?: string };
}

/** S.mood: Record<YYYY-MM-DD, MoodEntry> */
export type MoodLog = Record<string, MoodEntry>;

// ─── Checkins ────────────────────────────────────────────────────────────────

export interface CheckinEntry {
	date: string; // YYYY-MM-DD
	note: string;
	[key: string]: unknown;
}

// ─── Journal ─────────────────────────────────────────────────────────────────

export interface JournalEntry {
	id: string;
	date: string; // YYYY-MM-DD
	prompt?: string; // optional title
	text: string;
	tags: string[];
	peopleIds?: string[];
}

// ─── News ────────────────────────────────────────────────────────────────────

export interface NewsState {
	us: unknown[];
	ai: unknown[];
	jp: unknown[];
	breaking: unknown[];
	fetchedAt: string;
	date: string;
}

// ─── Time planner (oin9) ─────────────────────────────────────────────────────

export interface TimePlanTask {
id: string;
name: string;
durationMin: number; // estimated duration in minutes
done: boolean;
}

export interface TimePlanDay {
deadline: string; // "HH:MM" 24-hour — deadline for the day
tasks: TimePlanTask[];
}

/** S.timePlans: Record<YYYY-MM-DD, TimePlanDay> */
export type TimePlans = Record<string, TimePlanDay>;

// ─── Social Inbox (ql5n) ─────────────────────────────────────────────────────

/**
 * Urgency classification for a person's inbox status.
 * - overdue:         last texted/called > 3 days ago — response overdue
 * - pending:         last texted/called 1–3 days ago — response expected
 * - seen:            last interaction was 'saw' or 'online' — no reply needed
 * - never-contacted: no interaction logged for this person
 */
export type InboxStatus = 'overdue' | 'pending' | 'seen' | 'never-contacted';

/** A single item in the Summary Inbox widget. */
export interface InboxItem {
	personId: string;
	personName: string;
	/** Type of most recent interaction, or null if never contacted. */
	lastInteractionType: SocialSession['type'] | null;
	/** YYYY-MM-DD of most recent interaction, or null if never contacted. */
	lastInteractionDate: string | null;
	/** Full calendar days since last interaction. 0 = today. null = never. */
	daysSince: number | null;
	status: InboxStatus;
	/** Carried from Person.contactGoal for rendering hints. */
	contactGoal: Person['contactGoal'];
}

// ─── Text reply tracker (hpdv) ───────────────────────────────────────────────

export interface TextEntry {
id: string;
personId: string; // '' if person not in app
personName?: string; // used when personId === ''
receivedAt?: string; // ISO datetime string
note?: string;
replied: boolean;
repliedAt?: string; // ISO datetime string
/** ytfb: when true, only the date portion of receivedAt is meaningful;
 *  the time component (hh:mm) was not specified by the user and the UI
 *  should render the date alone. */
noTime?: boolean;
}
