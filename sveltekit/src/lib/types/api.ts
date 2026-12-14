// API response types for news-server.js endpoints
// All API calls MUST use relative paths (/api/...) — never absolute URLs

export interface ApiSuccessResponse<T = unknown> {
	ok: true;
	data: T;
}

export interface ApiErrorResponse {
	ok: false;
	error: string;
	code?: string;
}

export type ApiResponse<T = unknown> = ApiSuccessResponse<T> | ApiErrorResponse;

// ─── /api/news ────────────────────────────────────────────────────────────────

export interface NewsArticle {
	title: string;
	url: string;
	source: string;
	publishedAt: string;
	description?: string;
	imageUrl?: string;
}

export interface NewsResponse {
	us: NewsArticle[];
	ai: NewsArticle[];
	jp: NewsArticle[];
	breaking: NewsArticle[];
	fetchedAt: string;
}

// ─── /api/jobs ────────────────────────────────────────────────────────────────

export interface JobListing {
	id: string;
	company: string;
	role: string;
	url: string;
	location: string;
	remote: boolean;
	posted: string;
	matchScore: number;
	salary: string;
	description: string;
	tags: string[];
	source: string;
}

export interface JobSearchResponse {
	jobs: JobListing[];
	total: number;
	page: number;
}

// ─── /api/groq ────────────────────────────────────────────────────────────────

export interface GroqRequest {
	prompt: string;
	system?: string;
	model?: string;
	maxTokens?: number;
}

export interface GroqResponse {
	text: string;
	tokens: number;
}

// ─── /api/gmail ───────────────────────────────────────────────────────────────

export interface GmailStatusResponse {
	status: 'connected' | 'disconnected' | 'error';
	email?: string;
}

// ─── /api/calendar ────────────────────────────────────────────────────────────

export interface CalendarStatusResponse {
	status: 'connected' | 'disconnected' | 'error';
	email?: string;
	csrf?: string;
}

export interface CalendarEventsResponse {
	events: CalendarEventRaw[];
	nextPageToken?: string;
}

export interface CalendarEventRaw {
	id: string;
	summary: string;
	start: { dateTime?: string; date?: string };
	end: { dateTime?: string; date?: string };
	description?: string;
	location?: string;
}
