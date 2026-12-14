import { json } from '@sveltejs/kit';

// Demo-mode mock — disconnect is a no-op; status always reports connected.
export function POST() {
	return json({ ok: true });
}
