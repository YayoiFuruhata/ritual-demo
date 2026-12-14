import { expect, test } from '@playwright/test';

const BASE_URL = 'http://127.0.0.1:4173';

function isoNowMinusHours(hours: number): string {
	const now = new Date();
	now.setHours(now.getHours() - hours);
	return now.toISOString();
}

test.describe('Social inbox', () => {
	test.beforeEach(async ({ page }) => {
		await page.addInitScript((seed) => {
			localStorage.setItem('ritual_v5', JSON.stringify(seed));
		}, {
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
				},
				{
					id: 'p2',
					name: 'Colleague',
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
				},
				{
					id: 'p3',
					name: 'Guest',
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
			textInbox: [
				{ id: 'tx1', personId: 'p1', receivedAt: isoNowMinusHours(36), replied: false, note: 'Dinner plans' },
				{ id: 'tx2', personId: 'p2', receivedAt: isoNowMinusHours(12), replied: false, note: 'Weekend plans' }
			]
		});
	});

	test('opens the inbox subtab from the url', async ({ page }) => {
		await page.goto(`${BASE_URL}/social?subtab=inbox`);
		await expect(page.getByRole('heading', { name: 'Text inbox' })).toBeVisible();
		await expect(page.locator('.text-inbox-entry')).toHaveCount(2);
	});

	test('supports selecting multiple unreplied texts', async ({ page }) => {
		await page.goto(`${BASE_URL}/social?subtab=inbox`);

		await expect(page.locator('.text-inbox-bulk-bar')).toBeVisible();
		await expect(page.locator('.text-inbox-entry-check input')).toHaveCount(2);

		await page.locator('.text-inbox-entry-check input').nth(0).check();
		await page.locator('.text-inbox-entry-check input').nth(1).check();

		await expect(page.locator('.text-inbox-bulk-label')).toContainText('2 selected');
		await expect(page.locator('.text-inbox-bulk-reply-btn')).toContainText('Mark 2 replied');
	});

	test('lets me pick multiple people when logging a new text', async ({ page }) => {
		await page.goto(`${BASE_URL}/social?subtab=inbox`);

		await page.getByRole('button', { name: '+ New text' }).click();

		const searchInput = page.locator('.text-inbox-search-input');
		await searchInput.fill('bu');
		await page.locator('.text-inbox-search-result-btn', { hasText: 'Buddy' }).click();
		await expect(page.locator('.text-inbox-selected-chip')).toContainText(['Buddy']);

		await searchInput.fill('co');
		await page.locator('.text-inbox-search-result-btn', { hasText: 'Colleague' }).click();
		await expect(page.locator('.text-inbox-selected-chip')).toContainText(['Buddy', 'Colleague']);

		await page.locator('.text-inbox-note-input').fill('Brunch photo');
		await page.getByRole('button', { name: '+ Log' }).click();

		await expect(page.locator('.text-inbox-entry', { hasText: 'Buddy' }).filter({ hasText: 'Brunch photo' })).toHaveCount(1);
		await expect(page.locator('.text-inbox-entry', { hasText: 'Colleague' }).filter({ hasText: 'Brunch photo' })).toHaveCount(1);
	});

	test('hides already selected people from the new text picker', async ({ page }) => {
		await page.goto(`${BASE_URL}/social?subtab=inbox`);

		await page.getByRole('button', { name: '+ New text' }).click();

		const searchInput = page.locator('.text-inbox-search-input');
		await searchInput.fill('bu');
		await page.locator('.text-inbox-search-result-btn', { hasText: 'Buddy' }).click();
		await expect(page.locator('.text-inbox-selected-chip')).toContainText(['Buddy']);

		await searchInput.fill('bu');
		await expect(page.locator('.text-inbox-search-result-btn', { hasText: 'Buddy' })).toHaveCount(0);
		await expect(page.locator('.text-inbox-search-no-match')).toContainText('No match');
	});
});
