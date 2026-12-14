// AppState + UIState — mirrors createDefaultState() / createDefaultUI() in src/state/defaults.js
// Ground truth: src/state/defaults.js
// CRITICAL: localStorage key is 'ritual_v5' (NOT 'ritual') — see src/constants/core.js

import type {
	Category,
	Habit,
	HabitLog,
	Goal,
	Person,
	SocialLog,
	MoodLog,
	JournalEntry,
	NewsState,
	TimePlanDay,
	TextEntry
} from './domain';
import type {
	CareerPreferences,
	CareerTarget,
	CareerMeta,
	CareerSkill,
	SkillFocus,
	Application,
	InterestedJob,
	LinkedinMessage,
	LinkedinInvitation,
	CareerJob,
	CareerFilters,
	GmailCandidateJob,
	CompanyDossier,
	ResearchRequest
} from './career';

// ─── User's own profile ───────────────────────────────────────────────────────

export interface UserProfile {
	name: string;
	birthday: string;
	mbti: string;
	occupation: string;
	company: string;
	hometown: string;
	city: string;
	college: string;
	likes: string;
	activities: string;
	dislikes: string;
	birthOrder: string;
	siblings: string;
	loveLang: string;
	notes: string;
}

// ─── Persisted app state (S) ──────────────────────────────────────────────────

export interface AppState {
	schemaVersion: number; // RITUAL_SCHEMA_VERSION = 4
	habits: Habit[];
	logs: Record<string, HabitLog>; // key: "YYYY-MM-DD:habitId"
	notes: Record<string, string>; // key: "YYYY-MM-DD"
	cats: Category[];
	goals: Goal[];
	mood: MoodLog;
	people: Person[];
	social: SocialLog;
	journal: JournalEntry[];
	checkins: Record<string, unknown>;
	applications: Application[];
	interestedJobs: InterestedJob[];
	linkedinMessages: LinkedinMessage[];
	linkedinInvitations: LinkedinInvitation[];
	dismissedGaps: string[];
	birthdayTaskDone: Record<string, boolean>;
	importantDateGoalCreated: Record<string, boolean>;
	news: NewsState;
	careerPreferences: CareerPreferences;
	careerTargets: CareerTarget[];
	careerMeta: CareerMeta;
	careerSkills: CareerSkill[];
	skillsFocus: SkillFocus[];
	/** Record<jobId, HiddenCareerJob> — jobs hidden from career tab */
	hiddenCareerJobs: Record<string, HiddenCareerJob | boolean>;
	/** Record<company, true> — companies hidden from career tab */
	hiddenCareerCompanies: Record<string, boolean>;
	/** Record<jobId, JobAnalysis> — AI job-fit analyses cache */
	careerJobAnalyses: Record<string, JobAnalysis>;
	/** User's own profile — used for letter writing context and AI features */
	userProfile: UserProfile;
	/** Daily time planners — keyed by YYYY-MM-DD */
	timePlans: Record<string, TimePlanDay>;
	/** Inbound text log — for reply tracking */
	textInbox: TextEntry[];
	/** Company-level research dossiers used by Career > Research */
	companyDossiers: CompanyDossier[];
	/** Request queue/history for generating or refreshing company research */
	researchRequests: ResearchRequest[];
}

// ─── Hidden job entry ────────────────────────────────────────────────────────

export type DismissReason = 'wrong-role' | 'wrong-level' | 'bad-company' | 'bad-location' | 'low-pay' | 'stale';

export interface HiddenCareerJob {
	t: number;
	title: string;
	company: string;
	reason: DismissReason | null;
	/** Which source this job came from — used to restore it to the right list */
	source?: 'board' | 'gmail' | 'radar';
	/** Full Gmail candidate — present when source === 'gmail' */
	gmailCandidate?: GmailCandidateJob;
	/** Full radar/URL job — present when source === 'radar' */
	radarJob?: InterestedJob;
}

// ─── Job-fit analysis types ──────────────────────────────────────────────────

export interface QualRow {
	text: string;
	status: 'match' | 'partial' | 'gap';
	note: string;
}

export interface JobAnalysis {
	verdict: 'apply' | 'apply-caveats' | 'skip';
	verdictReason: string;
	hardBlockers: string[];
	requiredQuals: QualRow[];
	preferredQuals: QualRow[];
	responsibilities: QualRow[];
	/** Supporting analysis paragraphs (where she might undersell, gap analysis) */
	confidenceChecks: string[];
	/** Direct final recommendation paragraph */
	finalRecommendation?: string;
	atsKeywords: string[];
	missionAlignment: 'strong' | 'moderate' | 'weak' | 'none';
	missionNote: string;
	analyzedAt: number;
	_loading?: boolean;
}

// ─── Calendar UI types ────────────────────────────────────────────────────────

export interface CalendarEvent {
	id: string;
	summary: string;
	start: string;
	end: string;
	description?: string;
	location?: string;
	sourceCalendarId?: string;
	calendarSummary?: string;
}

// ─── Transient UI state (not persisted between sessions) ─────────────────────

export interface UIState {
	tab: string;
	hSubtab: string;
	mSubtab: string;
	careerSubtab: string;
	/** Only in UIState — NOT in AppState */
	skillsSubtab: string;
	/** ISO date strings — NOT Date objects (Date objects break JSON round-trip) */
	viewDate: string;
	moodDate: string;
	socialDate: string;
	checkinDate: string;
	pRange: string;
	expandGoals: Record<string, boolean>;
	collCats: Record<string, boolean>;
	openNote: string | null;
	moodMorningExpandKey: string | null;
	moodEveningExpandKey: string | null;
	editHabitId: string | null;
	editGoalId: string | null;
	editPersonId: string | null;
	hType: 'build' | 'break';
	hColor: number;
	hFreq: string;
	hDays: number[];
	hCat: string;
	gColor: number;
	gCat: string;
	goalPeopleQuery: string;
	goalPeopleTagged: string[];
	newCatColor: number;
	newPersonRelCat: string;
	newPersonContactGoal: string;
	metThroughQuickAddOpen: boolean;
	metThroughQuickAddName: string;
	clearDataConfirmOpen: boolean;
	// Person draft fields
	personDraftName: string;
	personDraftRelation: string;
	personDraftSeeGoal: string;
	personDraftContactGoal: string;
	personDraftMetThrough: string;
	personDraftTags: string;
	personDraftLikes: string;
	personDraftActivities: string;
	personDraftDislikes: string;
	personDraftEmail: string;
	personDraftBirthday: string;
	personDraftAnniversary: string;
	personDraftFirstMet: string;
	personDraftLastSeen: string;
	personDraftLastContacted: string;
	personDraftMbti: string;
	personDraftGiftIdeas: string;
	personDraftGiftIdeasGenerated: string;
	personLetterDraftDate: string;
	personLetterDraftOccasion: string;
	personLetterDraftType: string;
	personLetterDraftTypeNote: string;
	personLetterDraftTone: string;
	personLetterDraftText: string;
	personLetterGuidanceRequested: boolean;
	personDraftContactGoalTouched: boolean;
	personDraftSeeGoalTouched: boolean;
	personDraftGoalsAutoRelCat: string;
	personFormSectionOpen: {
		basics: boolean;
		preferences: boolean;
		dates: boolean;
		letters: boolean;
	};
	// Mood / history UI
	moodHistoryRange: string;
	socialRange: string;
	analyticsTab: string;
	paShowAllRated: boolean;
	paShowAllCadence: boolean;
	paShowAllQuiet: boolean;
	// Social UI
	socialSubtab: string;
	socialCalendarMode: string;
	socialCalYM: string;
	socialCalScope: string;
	socialCalPersonFilter: Record<string, boolean>;
	socialCalPersonPickerOpen: boolean;
	moodHistorySubtab: string;
	moodCalYM: string;
	moodCalScope: string;
	moodCalLayer: string;
	socialShowAllPeopleLog: boolean;
	socialPeopleQuery: string;
	socialLettersQuery: string;
	socialLetterArchiveModal: string | null;
	socialPeopleCatOpen: Record<string, boolean>;
	socialPeopleOverdueOpen: boolean;
	socialGroupMode: boolean;
	socialIndividualMode: boolean;
	socialIndividualSelectedPid: string;
	socialIndividualPersonQuery: string;
	socialIndividualType: string;
	socialIndividualRating: number;
	socialIndividualNote: string;
	socialGroupSelected: Record<string, boolean>;
	socialGroupLabel: string;
	socialGroupType: string;
	socialGroupTagQuery: string;
	socialGroupTagPickerOpen: boolean;
	socialGroupPersonQuery: string;
	socialSessionAddPeopleOpenSid: string | null;
	socialGroupSharedRating: number;
	socialGroupSharedNote: string;
	socialGroupAllowDifferentRatings: boolean;
	socialGroupPerRatings: Record<string, number>;
	socialIndividualPlace: string;
	socialIndividualPlaceCat: string;
	socialIndividualEditPersonId: string;
	socialIndividualEditDateKey: string;
	socialGroupPlace: string;
	socialGroupPlaceCat: string;
	socialEditGroupSessionId: string | null;
	socialEditGroupDateKey: string;
	// Career UI
	careerExpandJob: string | null;
	careerExpandApp: string | null;
	careerNoteEditId: string | null;
	interestedBatchSelected: Record<string, boolean>;
	careerFilters: CareerFilters;
	careerFiltersExpanded: boolean;
	careerFetchScopeOpen: boolean;
	shortlistQueueExpanded: boolean;
	careerSearchProfile: string;
	careerExtraBatchLoaded: boolean;
	careerLoadMoreLoading: boolean;
	careerJobs: CareerJob[];
	careerLoading: boolean;
	careerPage: number;
	careerJobsError: string | null;
	careerTrackerFilter: string;
	careerShowAllNetworkCompanies: boolean;
	careerExpandedNetworkCompanies: Record<string, boolean>;
	careerExpandedJobConnections: Record<string, boolean>;
	// Summary UI
	summaryShowAllHabits: boolean;
	summaryShowAllDueSoon: boolean;
	summaryNewsLane: string;
	summaryNewsExpanded: boolean;
	// LinkedIn / network
	linkedinConnections: unknown[];
	connectionsLoaded: boolean;
	networkContacts: unknown[];
	// Modals
	coverModal: unknown | null;
	manualAppModal: unknown | null;
	resumeModal: unknown | null;
	appPrepGenerating: Record<string, boolean>;
	editSubtask: unknown | null;
	// Calendar / integrations
	gmailStatus: string;
	calendarStatus: string;
	calendarCsrf: string;
	calendarConnectedAccount: string;
	calendarPreviewLoading: boolean;
	calendarPreviewError: string;
	calendarPreviewErrorCode: string;
	calendarPreviewEvents: CalendarEvent[];
	calendarPreviewRangeLabel: string;
	calendarNextPageToken: string;
	calendarPreviewStartIso: string;
	calendarPreviewEndIso: string;
	calendarPreviewCenterKey: string;
	calendarReviewSelection: Record<string, boolean>;
	calendarReviewFlatRows: unknown[];
	calendarAnnounce: string;
	calendarFocusTarget: string;
	// Inbox
	inboxMessages: unknown[];
	inboxLoading: boolean;
	inboxFilter: string;
	inboxDismissed: Record<string, boolean>;
	inboxAnalysis: Record<string, unknown>;
	inboxAnalyzing: Record<string, boolean>;
	inboxExpandedConnections: Record<string, boolean>;
	// Gap analysis
	gapClusters: unknown | null;
	gapClustersLoading: boolean;
	expandedGapCluster: string | null;
	// Journal
	journalSubtab: string;
	journalEditId: string | null;
	journalSearch: string;
	journalLettersQuery: string;
	journalLettersSort: string;
	journalLettersFilterType: string;
	journalLettersFilterRelCat: string;
	journalLettersFilterPersonId: string;
	journalLettersShowFilters: boolean;
	journalLetterPersonId: string;
	journalLetterPersonSearch: string;
	journalLetterPersonDropdownOpen: boolean;
	journalLetterEdit: unknown | null;
	journalLetterComposerOpen: boolean;
	journalLetterComposerMode: 'new' | 'edit';
	journalLetterDraftDate: string;
	journalLetterDraftOccasion: string;
	journalLetterDraftType: string;
	journalLetterDraftTypeNote: string;
	journalLetterDraftTone: string;
	journalLetterDraftText: string;
	journalLetterGuidanceRequested: boolean;
	journalLetterArchiveModal: string | null;
	// Habits UI
	checkinStreaksView: string;
	// Misc
	lastPersistedBytes: number | null;
	contactsImport: unknown | null;
}

// ─── Persistence envelope ─────────────────────────────────────────────────────

/** Shape stored in localStorage under key 'ritual_v5' */
export interface PersistedEnvelope {
	state: AppState;
	ui: Partial<UIState>;
}
