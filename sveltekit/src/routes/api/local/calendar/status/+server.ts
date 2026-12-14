import { json } from '@sveltejs/kit';

// Demo-mode mock — always reports "connected" with a fake account so the
// Calendar UI renders fully without any real Google OAuth flow.
export function GET() {
	return json({ status: 'connected', csrfToken: 'demo-csrf-token', connectedAccount: 'demo@example.com' });
}
