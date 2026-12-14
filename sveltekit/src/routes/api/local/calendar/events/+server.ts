import { json } from '@sveltejs/kit';

const DEMO_EVENTS = [
	{
		"id": "demo-evt-1",
		"summary": "Coffee with a friend (demo)",
		"start": "2026-12-13T14:00:00.000Z",
		"end": "2026-12-13T15:00:00.000Z",
		"location": "",
		"sourceCalendarId": "demo-primary",
		"calendarSummary": "Personal"
	},
	{
		"id": "demo-evt-2",
		"summary": "Team sync (demo)",
		"start": "2026-12-14T18:00:00.000Z",
		"end": "2026-12-14T19:00:00.000Z",
		"location": "Demo Office",
		"sourceCalendarId": "demo-primary",
		"calendarSummary": "Work"
	},
	{
		"id": "demo-evt-3",
		"summary": "Dentist (demo)",
		"start": "2026-12-16T20:00:00.000Z",
		"end": "2026-12-16T21:00:00.000Z",
		"location": "",
		"sourceCalendarId": "demo-primary",
		"calendarSummary": "Personal"
	}
];

// Demo-mode mock — returns a fixed set of fake events regardless of the
// requested window, so the Calendar preview has something to show.
export function GET({ url }) {
	const start = url.searchParams.get('start') || '';
	const end = url.searchParams.get('end') || '';
	return json({ events: DEMO_EVENTS, nextPageToken: '', window: { start, end } });
}
