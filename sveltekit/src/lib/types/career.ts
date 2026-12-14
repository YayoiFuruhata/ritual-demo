// Career-specific types — derived from src/state/defaults.js + news-server.js scoring logic

export interface CareerPreferences {
	locationMode: 'nyc_remote' | 'nyc_only' | 'remote_only' | 'any';
	domains: string[];
}

export interface CareerTarget {
	id: string;
	/** Display name for the target company/role */
	name: string;
	url: string;
	notes: string;
}

export interface CareerMeta {
	lastGapReviewMonth: string; // YYYY-MM
	outreachWeekId: string;
	outreachCount: number;
	outreachLog: OutreachEntry[];
	weeklyApplyGoal: number;
	interestedApplyOpened: Record<string, boolean>;
}

export interface OutreachEntry {
	id: string;
	date: string; // YYYY-MM-DD
	personId: string; // Person.id or ''
	company: string;
	note: string;
}

export interface Application {
	id: string;
	company: string;
	role: string;
	url: string;
	appliedDate: string; // YYYY-MM-DD
	status:
		| 'reached_out'
		| 'applied'
		| 'phone_screen'
		| 'interview'
		| 'offer'
		| 'rejected'
		| 'withdrawn'
		| 'ghosted';
	notes: string;
	salary: string;
	contactName: string;
	contactEmail: string;
	resumeVersion: string;
	coverLetter: string;
	followUpDate?: string;
	subtasks: import('./domain').Subtask[];
	/** Full original inbound email body (recruiter/LinkedIn DM) — carried from InterestedJob */
	inboundEmail?: string;
	/** Whether user has replied to recruiter outreach (distinct from formally applying) */
	replied?: boolean;
	/** ISO date when user marked as replied */
	repliedAt?: string;
	/** Actual wording user sent in their reply — used for style learning and record-keeping */
	replyText?: string;
	/** Recruiter email draft — agent-generated reply to recruiter outreach */
	recruiterDraft?: RecruiterDraft;
	/** AI job-fit analysis summary — imported from agent workflow */
	fitAnalysis?: ApplicationFitAnalysis;
	/** Intro call prep notes — agent-generated interview preparation */
	interviewPrep?: InterviewPrep;
}

/** Recruiter email draft tied to an application */
export interface RecruiterDraft {
	recruiterName: string;
	recruiterRole: string; // e.g. "internal hiring manager" or "external recruiter"
	tone: 'interest' | 'decline' | 'questions' | 'negotiate';
	subject: string;
	body: string;
	createdAt: string; // ISO date
	editedAt?: string; // ISO date — set when user edits the draft
}

/** Fit analysis summary imported from agent workflow */
export interface ApplicationFitAnalysis {
	recommendation: 'Apply' | 'Maybe' | 'No';
	reasoning: string;
	compensationRange: string;
	missionAlignment: 'strong' | 'moderate' | 'weak' | 'none';
	missionNote: string;
	keyGaps: string[];
	keyStrengths: string[];
	atsKeywords: string[];
	/** Per-requirement fit scores */
	qualScores: { text: string; status: 'Strong' | 'Partial' | 'Gap'; note: string }[];
	createdAt: string; // ISO date
}

/** Interview prep notes for an application */
export interface InterviewPrep {
	tellMeAboutYourself: string;
	likelyQuestions: { question: string; answer: string }[];
	technicalProbes: string[];
	questionsToAsk: string[];
	resumePositioning: string;
	redFlags: string[];
	createdAt: string; // ISO date
	editedAt?: string; // ISO date
}

export interface InterestedJob {
	id: string;
	jobRef: string;
	title: string;
	company: string;
	companySummary: string;
	location: string;
	remote: string;
	salary: string;
	industry: string;
	tags: string[];
	applyUrl: string;
	match: number;
	postedAt: string;
	sourceCreatedAt: string;
	source?: 'board' | 'manual' | 'email-recruiter' | 'linkedin-recruiter' | 'linkedin-job-alert';
	description?: string;           // full JD text stored for manual jobs (for AI analysis)
	descriptionQuality?: 'full' | 'partial' | 'thin' | 'none';
	pendingEnrichment?: boolean;
	easyApply?: boolean;
	missingUrl?: boolean;
	recruiterContext?: {
		recruiterName?: string;
		recruiterEmail?: string;
		reach: 'targeted' | 'template' | 'unknown';
		urgent: boolean;
		toneNotes?: string;
	};
	urls?: {                        // multi-URL storage
		company?: string;
		linkedin?: string;
		other?: string[];
	};
	/** Full original inbound email body (recruiter/LinkedIn DM) — stored on Save to Radar */
	inboundEmail?: string;
	addedDate?: string;             // YYYY-MM-DD when saved; used for today's mission daily check
	// User explicitly promoted an imported (manual / email / linkedin alert) job
	// to the curated "Saved" shortlist via the ★ Save button. When true, the job
	// is excluded from the Imported subtab and shown in Saved regardless of
	// `source`. (igke)
	replied?: boolean;
	repliedAt?: string;
	replyText?: string;
	pinned?: boolean;
	/** Per-recruiter-opportunity decision: moving forward or passing */
	radarDecision?: 'called' | 'passed';
	/** Gmail threadId — used to fetch the full back-and-forth email chain */
	threadId?: string;
	/** Full email thread loaded via /gmail/thread-messages */
	emailThread?: ThreadMessage[];
	/** Manually links this job to a recruiter group (value = group.key) */
	recruiterKey?: string;
}

/** One message in a Gmail thread (in = recruiter, out = your reply) */
export interface ThreadMessage {
	direction: 'in' | 'out';
	from: string;
	subject?: string;
	date: string;
	body: string;
}

// ─── Gmail candidate job (transient, not persisted) ──────────────────────────

export interface GmailCandidateJob {
	messageId: string;
	emailMessageId?: string; // Gmail message ID (for linkedin-job-alert where messageId is per-job)
	source: 'email-recruiter' | 'linkedin-recruiter' | 'linkedin-job-alert';
	company: string;
	role: string;
	location: string;
	salaryRange: string;
	jobUrl: string;
	contactEmail: string;
	contactName: string;
	rawSnippet: string;
	/** Full email body text (not truncated) — preserved for post-save reference */
	fullEmailBody?: string;
	confidence: number;
	reach: 'targeted' | 'template' | 'unknown';
	urgent: boolean;
	easyApply: boolean;
	receivedAt: string;
	// Enrichment fields (populated after /gmail/enrich-batch)
	industry?: string;
	companySummary?: string;
	tags?: string[];
	applyUrl?: string;    // real company careers URL (if found via SerpAPI)
	recruiterContext?: {
		recruiterName?: string;
		recruiterEmail?: string;
		reach: 'targeted' | 'template' | 'unknown';
		urgent: boolean;
		toneNotes?: string;
	};
	/** Gmail threadId for loading the full email chain */
	threadId?: string;
}

export interface LinkedinMessage {
	id: string;
	from: string;
	subject: string;
	date: string; // YYYY-MM-DD
	body: string;
	read: boolean;
}

export interface LinkedinInvitation {
	id: string;
	from: string;
	date: string;
	message: string;
	accepted: boolean;
}

export interface CareerSkill {
	name: string;
	level: 'beginner' | 'intermediate' | 'advanced' | 'expert';
	category: string;
}

export interface SkillFocus {
	skill: string;
	priority: number;
	notes: string;
}

// ─── Transient UI job objects (not persisted) ─────────────────────────────────

export interface CareerJob {
	id: string;
	company: string;
	role: string;
	url: string;
	location: string;
	remote: boolean;
	posted: string; // ISO date string
	matchScore: number;
	salary: string;
	description: string;
	tags: string[];
	source: string;
	saved?: boolean;
	// Extended fields from news-server
	matchingSkills: string[];
	gaps: string[];
	whyMatch: string;
	companySummary: string;
	companySize: string;
	industry: string;
	fitTier: 'Strong fit' | 'Good fit' | 'Weak fit';
	fitExplanations: string[];
	fitConcerns: string[];
}

export interface CareerFilters {
	remote: boolean;
	senior: boolean;
	rOnly: boolean;
	startupOnly: boolean;
	savedOnly: boolean;
	industry: string;
	industries: string[];
	search: string;
	impact: boolean;
	salaryMin: number;
	sort: 'match' | 'date' | 'salary' | 'alpha' | 'education' | 'mission' | 'similar';
	missionDriven: boolean;
	freshOnly: boolean;
}

export type DossierStatus = 'active' | 'conditional' | 'monitor' | 'passed' | 'archived';
export type AlignmentLevel = 'strong' | 'moderate' | 'weak' | 'none';
export type DossierResearchStatus = 'draft' | 'ready' | 'needs_review';

export interface DossierSection {
	key: string;
	title: string;
	content: string;
	collapsed?: boolean;
}

export interface DossierCitation {
	label: string;
	url: string;
	accessedAt?: string;
}

export interface RecruiterLink {
	name: string;
	email?: string;
	agency?: string;
	personId?: string;
	notes?: string;
}

export interface CompanyDossier {
	id: string;
	slug: string;
	company: string;
	companyUrl?: string;
	status: DossierStatus;
	researchStatus: DossierResearchStatus;
	missionFit: AlignmentLevel;
	technicalFit: AlignmentLevel;
	salaryRange?: string;
	location?: string;
	industry?: string;
	stage?: string;
	teamSize?: string;
	worthPursuing: string;
	sections: DossierSection[];
	citations: DossierCitation[];
	recruiters: RecruiterLink[];
	linkedJobRefs: string[];
	linkedJobUrl?: string;
	requestId?: string;
	generatedAt: string;
	updatedAt: string;
	analystVersion?: string;
	sourceAgent?: string;
	confidence: 'high' | 'medium' | 'low';
	rawMarkdown?: string;
	staleAfterDays: number;
	revisionNumber: number;
	previousVersionSummary?: string;
	lastRefreshedAt?: string;
	citationCount: number;
	factCheckFlags?: string[];
	/** User-authored notes; local only, not sent to research refresh */
	userNotes?: string;
	/** User decision on whether to pursue this company */
	userDecision?: 'pursue' | 'follow_up' | 'pass';
}

export type ResearchStatus = 'queued' | 'in_progress' | 'draft' | 'ready' | 'needs_review' | 'failed';
export type ResearchDepth = 'quick' | 'standard';

export interface ResearchRequest {
	id: string;
	companyName: string;
	companyUrl?: string;
	recruiterName?: string;
	recruiterEmail?: string;
	recruiterAgency?: string;
	roleLinks: string[];
	notes?: string;
	rawMarkdown?: string;
	status: ResearchStatus;
	depth: ResearchDepth;
	createdAt: string;
	startedAt?: string;
	completedAt?: string;
	failedAt?: string;
	error?: string;
	attemptCount: number;
	maxAttempts: number;
	lastAttemptAt?: string;
	dossierId?: string;
	source: 'manual' | 'job-card' | 'gmail-inbox' | 'agent-auto';
	sourceJobRef?: string;
}
