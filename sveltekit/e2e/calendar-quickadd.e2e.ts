import { expect, test } from '@playwright/test';

const BASE_URL = 'http://127.0.0.1:4173';

test('calendar quick-add creates a full person record and opens the composer', async ({ page }) => {
	const selectedDate = '2026-03-15';

	await page.addInitScript(
		(seed) => {
			localStorage.setItem('ritual_v5', JSON.stringify(seed));
		},
		{
			schemaVersion: 4,
			people: [
				{
					id: 'p1',
					name: 'Buddy',
					relCat: 'c4',
					email: '',
					birthday: '',
					anniversary: '',
					firstMet: '',
					lastSeen: '',
					lastContacted: '',
					metThrough: '',
					tags: '',
					likes: '',
					activities: '',
					dislikes: '',
					giftIdeas: '',
					giftIdeasGenerated: '',
					mbti: '',
					seeGoal: '',
					contactGoal: 'weekly',
					letters: []
				}
			],
			social: {},
			textInbox: []
		}
	);

	await page.route(/http:\/\/localhost:4000\/api\/feedback(\?.*)?$/, async (route) => {
		await route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: '[]'
		});
	});
	await page.route('http://localhost:4000/calendar/status', async (route) => {
		await route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({
				status: 'connected',
				connectedAccount: 'demo@example.com',
				csrfToken: 'token'
			})
		});
	});
	await page.route(/http:\/\/localhost:4000\/calendar\/events.*/, async (route) => {
		await route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({
				events: [
					{
						id: 'ev1',
						summary: 'Coffee with Guest',
						start: `${selectedDate}T10:00:00.000Z`,
						end: `${selectedDate}T11:00:00.000Z`,
						location: '',
						sourceCalendarId: 'primary',
						calendarSummary: 'Primary'
					}
				],
				window: {
					start: `${selectedDate}T00:00:00.000Z`,
					end: '2026-03-19T00:00:00.000Z'
				},
				nextPageToken: ''
			})
		});
	});

	await page.goto(`${BASE_URL}/social?subtab=log&date=${selectedDate}`);
	await page.getByRole('button', { name: 'Check status', exact: true }).click();
	await page.getByRole('button', { name: 'Fetch events' }).click();
	await page.locator('.calendar-review-event-head', { hasText: 'Coffee with Guest' }).click();

	const addChip = page.locator('.pchip.pchip--unmatched', { hasText: '+ Guest' });
	await expect(addChip).toHaveCount(1);
	await addChip.click();

	const modal = page.locator('.modal-box', { hasText: 'Add to your people' });
	await expect(modal).toBeVisible();
	await expect(modal.getByRole('textbox')).toHaveValue('Guest');

	await modal.getByRole('button', { name: 'Add person', exact: true }).click();

	await expect(modal).toBeHidden();
	await expect(page.locator('.indiv-picked-name')).toHaveText('Guest');
	await expect(page.locator('.social-log-session-head-main')).toContainText('Individual session');

	await page.waitForFunction(() => {
		const stored = localStorage.getItem('ritual_v5');
		if (!stored) return false;
		const parsed = JSON.parse(stored);
		return (parsed.people || []).some((person: { name?: string }) => person.name === 'Guest');
	});

	const createdPerson = await page.evaluate(() => {
		const stored = localStorage.getItem('ritual_v5');
		if (!stored) return null;
		const parsed = JSON.parse(stored);
		return (
			(parsed.people || []).find((person: { name?: string }) => person.name === 'Guest') || null
		);
	});

	expect(createdPerson).toMatchObject({
		name: 'Guest',
		relCat: 'Other',
		email: '',
		birthday: '',
		anniversary: '',
		firstMet: '',
		lastSeen: '',
		lastContacted: '',
		metThrough: '',
		tags: '',
		likes: '',
		activities: '',
		dislikes: '',
		giftIdeas: '',
		giftIdeasGenerated: '',
		mbti: '',
		seeGoal: '',
		contactGoal: '',
		relation: '',
		occupation: '',
		company: '',
		hometown: '',
		city: '',
		college: '',
		relStatus: '',
		partnerId: '',
		partnerName: '',
		birthOrder: '',
		siblings: '',
		vibe: ''
	});
	expect(createdPerson).not.toHaveProperty('letters');
});
