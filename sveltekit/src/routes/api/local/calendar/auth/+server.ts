// Demo-mode mock — there is no real OAuth flow in the public demo.
// This page just confirms the (already-connected) demo status and closes
// itself, matching the popup-window flow the Calendar UI expects.
export function GET() {
	const html = `<!doctype html><html><body style="font-family:sans-serif;padding:24px"><h2 style="color:#639922">Demo mode — Calendar is already "connected" with mock data.</h2><p>No real Google account is used in this public demo.</p><script>setTimeout(() => window.close(), 1200)<\/script></body></html>`;
	return new Response(html, { headers: { 'content-type': 'text/html' } });
}
