import { expect, test } from '@playwright/test';

const BASE_URL = 'http://127.0.0.1:4173';

function todayKey(): string {
	const now = new Date();
	return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

test.describe('Round 17 feedback regressions', () => {
	test('keeps only the latest changelog version expanded', async ({ page }) => {
		await page.route('**/api/devlog', async (route) => {
			await route.fulfill({
				contentType: 'application/json',
				body: JSON.stringify({
					changelog: [
						'## [1.2.0] latest',
						'- newest change',
						'---',
						'## [1.1.0] older',
						'- older change',
						'---',
						'## [1.0.0] oldest',
						'- oldest change',
						'---'
					].join('\n'),
					learnings: ''
				})
			});
		});
		await page.route('http://localhost:4000/api/feedback', async (route) => {
			await route.fulfill({ contentType: 'application/json', body: '[]' });
		});

		await page.goto(`${BASE_URL}/changelog`);

		await expect(page.locator('.devlog-version-card')).toHaveCount(3);
		await expect(page.locator('.devlog-version-card[open]')).toHaveCount(1);
		await expect(page.locator('.devlog-version-card').first()).toHaveAttribute('open', '');
	});

	test('dismisses a summary inbox person when selected', async ({ page }) => {
		const today = todayKey();
		const older = new Date(`${today}T12:00:00.000Z`);
		older.setDate(older.getDate() - 5);
		const olderKey = older.toISOString().slice(0, 10);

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
				}
			],
			social: {
				[olderKey]: [
					{
						sessionId: 's1',
						people: ['p1'],
						type: 'texted',
						rating: 4,
						note: '',
						place: '',
						category: '',
						isGroup: false,
						sharedRating: 0
					}
				]
			}
		});

		await page.goto(`${BASE_URL}/summary`);

		await expect(page.locator('.su-inbox-name')).toContainText(['Buddy']);
		await page.locator('.su-inbox-row', { hasText: 'Buddy' }).click();
		await expect(page).toHaveURL(/\/summary$/);
		await expect(page.locator('.su-inbox-name', { hasText: 'Buddy' })).toHaveCount(0);
	});

	test('shows the task name with the goal as supporting detail in This Week', async ({ page }) => {
		const today = todayKey();

		await page.addInitScript((seed) => {
			localStorage.setItem('ritual_v5', JSON.stringify(seed));
		}, {
			schemaVersion: 4,
			goals: [
				{
					id: 'goal-1',
					name: "Friend's birthday",
					deadline: '',
					category: 'c4',
					color: 0,
					done: false,
					peopleTagged: ['p1'],
					subtasks: [
						{
							id: 'sub-1',
							name: 'Call / send birthday text',
							status: 'not-started',
							notes: '',
							deadline: today,
							subtasks: [],
							personIds: ['p1']
						}
					]
				}
			],
			people: [
				{
					id: 'p1',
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
				}
			]
		});

		await page.goto(`${BASE_URL}/summary`);

		await expect(page.locator('.su-cal-week-dot', { hasText: 'Call / send birthday text' })).toBeVisible();
		await expect(page.locator('.su-cal-week-dot-sub', { hasText: "Friend's birthday" })).toBeVisible();
	});

	test('shows which planner task should be happening right now', async ({ page }) => {
		const today = todayKey();
		const deadline = new Date(Date.now() + 90 * 60 * 1000);
		const deadlineLabel = `${String(deadline.getHours()).padStart(2, '0')}:${String(deadline.getMinutes()).padStart(2, '0')}`;

		await page.addInitScript(({ seed }) => {
			localStorage.setItem('ritual_v5', JSON.stringify(seed));
		}, {
			seed: {
				schemaVersion: 4,
				timePlans: {
					[today]: {
						blocks: [
							{
								id: 'b0',
								deadline: deadlineLabel,
								label: 'Dinner with friends',
								tasks: [
									{ id: 't1', name: 'Wash face', durationMin: 10, done: false },
									{ id: 't2', name: 'Makeup', durationMin: 20, done: false },
									{ id: 't3', name: 'Change', durationMin: 20, done: false },
									{ id: 't4', name: 'Travel', durationMin: 60, done: false }
								]
							}
						]
					}
				}
			}
		});

		await page.goto(`${BASE_URL}/summary`);

		await expect(page.locator('.su-page-alert--current')).toContainText('Right now');
		await expect(page.locator('.su-page-alert--current')).toContainText('Makeup');
	});

	test('lets me dismiss summary planner banners', async ({ page }) => {
		const today = todayKey();
		const currentDeadline = new Date(Date.now() + 90 * 60 * 1000);
		const startDeadline = new Date(Date.now() + 40 * 60 * 1000);
		const toTime = (date: Date) => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;

		await page.addInitScript(({ seed }) => {
			localStorage.setItem('ritual_v5', JSON.stringify(seed));
		}, {
			seed: {
				schemaVersion: 4,
				timePlans: {
					[today]: {
						blocks: [
							{
								id: 'b-current',
								deadline: toTime(currentDeadline),
								label: 'Dinner with friends',
								tasks: [
									{ id: 't1', name: 'Wash face', durationMin: 10, done: false },
									{ id: 't2', name: 'Makeup', durationMin: 20, done: false },
									{ id: 't3', name: 'Change', durationMin: 20, done: false },
									{ id: 't4', name: 'Travel', durationMin: 60, done: false }
								]
							},
							{
								id: 'b-start',
								deadline: toTime(startDeadline),
								label: 'Call mom',
								tasks: [
									{ id: 's1', name: 'Outline note', durationMin: 15, done: false },
									{ id: 's2', name: 'Send update', durationMin: 15, done: false }
								]
							}
						]
					}
				}
			}
		});

		await page.goto(`${BASE_URL}/summary`);

		await expect(page.locator('.su-page-alert--current')).toBeVisible();
		await expect(page.locator('.su-page-alert--start')).toBeVisible();

		await page.getByRole('button', { name: 'Dismiss current alert' }).click();
		await page.getByRole('button', { name: 'Dismiss start alert' }).click();
		await expect(page.locator('.su-page-alert--current')).toHaveCount(0);
		await expect(page.locator('.su-page-alert--start')).toHaveCount(0);

		await page.reload();
		await expect(page.locator('.su-page-alert--current')).toHaveCount(0);
		await expect(page.locator('.su-page-alert--start')).toHaveCount(0);
	});

	test('keeps the desktop summary shell compact instead of feeling zoomed in', async ({ page }) => {
		const today = todayKey();
		const deadline = new Date(Date.now() + 90 * 60 * 1000);
		const startDeadline = new Date(Date.now() + 40 * 60 * 1000);
		const toTime = (date: Date) => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;

		await page.setViewportSize({ width: 1440, height: 778 });
		await page.addInitScript(({ seed }) => {
			localStorage.setItem('ritual_v5', JSON.stringify(seed));
		}, {
			seed: {
				schemaVersion: 4,
				timePlans: {
					[today]: {
						blocks: [
							{
								id: 'b-current',
								deadline: toTime(deadline),
								label: 'Dinner with friends',
								tasks: [
									{ id: 't1', name: 'Wash face', durationMin: 10, done: false },
									{ id: 't2', name: 'Makeup', durationMin: 20, done: false },
									{ id: 't3', name: 'Change', durationMin: 20, done: false },
									{ id: 't4', name: 'Travel', durationMin: 60, done: false }
								]
							},
							{
								id: 'b-start',
								deadline: toTime(startDeadline),
								label: 'Call mom',
								tasks: [
									{ id: 's1', name: 'Outline note', durationMin: 15, done: false },
									{ id: 's2', name: 'Send update', durationMin: 15, done: false }
								]
							}
						]
					}
				}
			}
		});

		await page.goto(`${BASE_URL}/summary`);
		await expect(page.locator('.su-page-alert--current')).toBeVisible();
		await expect(page.locator('.su-page-alert--start')).toBeVisible();
		await expect(page.locator('.su-hero')).toBeVisible();

		const metrics = await page.evaluate(() => {
			const hero = document.querySelector('.su-hero');
			const greeting = document.querySelector('.su-greeting');
			const score = document.querySelector('.su-hero-score-num');
			const alert = document.querySelector('.su-page-alert');
			const tiles = document.querySelector('.su-tiles');
			const px = (value: string | null) => value ? Number.parseFloat(value) : 0;
			return {
				heroPaddingX: px(hero ? getComputedStyle(hero).paddingLeft : null),
				alertPaddingX: px(alert ? getComputedStyle(alert).paddingLeft : null),
				greetingSize: px(greeting ? getComputedStyle(greeting).fontSize : null),
				scoreSize: px(score ? getComputedStyle(score).fontSize : null),
				topStackBottom: tiles ? tiles.getBoundingClientRect().bottom : 0
			};
		});

		expect(metrics.heroPaddingX).toBeLessThanOrEqual(16);
		expect(metrics.alertPaddingX).toBeLessThanOrEqual(16);
		expect(metrics.greetingSize).toBeLessThanOrEqual(24);
		expect(metrics.scoreSize).toBeLessThanOrEqual(30);
		expect(metrics.topStackBottom).toBeLessThanOrEqual(540);
	});

	test('keeps planner checkboxes inset from the left edge of the summary task rows', async ({ page }) => {
		const today = todayKey();
		const deadline = new Date(Date.now() + 90 * 60 * 1000);
		const deadlineLabel = `${String(deadline.getHours()).padStart(2, '0')}:${String(deadline.getMinutes()).padStart(2, '0')}`;

		await page.addInitScript(({ seed }) => {
			localStorage.setItem('ritual_v5', JSON.stringify(seed));
		}, {
			seed: {
				schemaVersion: 4,
				timePlans: {
					[today]: {
						blocks: [
							{
								id: 'b0',
								deadline: deadlineLabel,
								label: 'Dinner',
								tasks: [
									{ id: 't1', name: 'Makeup', durationMin: 20, done: false }
								]
							}
						]
					}
				}
			}
		});

		await page.goto(`${BASE_URL}/summary`);
		await expect(page.locator('.su-planner-task')).toBeVisible();

		const metrics = await page.evaluate(() => {
			const row = document.querySelector('.su-planner-task');
			const chk = document.querySelector('.su-planner-chk');
			if (!row || !chk) return null;
			const rowRect = row.getBoundingClientRect();
			const chkRect = chk.getBoundingClientRect();
			return {
				rowPaddingLeft: Number.parseFloat(getComputedStyle(row).paddingLeft),
				leftInset: chkRect.left - rowRect.left
			};
		});

		expect(metrics).not.toBeNull();
		expect(metrics?.rowPaddingLeft).toBeGreaterThanOrEqual(8);
		expect(metrics?.leftInset).toBeGreaterThanOrEqual(8);
	});

	test('matches my profile insight chips to the regular person insights style', async ({ page }) => {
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
				}
			],
			userProfile: {
				name: 'Demo User',
				birthday: '1990-10-05',
				mbti: 'INFP',
				occupation: '',
				company: '',
				hometown: '',
				city: '',
				college: '',
				likes: '',
				activities: '',
				dislikes: '',
				birthOrder: 'youngest',
				siblings: '1 sister, 1 brother',
				loveLang: '',
				notes: '',
				vibe: 'sun-cat'
			}
		});

		await page.goto(`${BASE_URL}/social?subtab=people`);
		await page.locator('.people-my-profile-btn').click();
		await page.getByRole('button', { name: 'Insights' }).click();

		await expect(page.locator('.person-insights-trait-chip', { hasText: 'INFP' })).toBeVisible();
		await expect(page.locator('.person-insights-trait-chip', { hasText: 'Libra' })).toBeVisible();
		await expect(page.locator('.person-insights-trait-chip', { hasText: 'Sun cat' })).toBeVisible();
	});

	test('keeps my profile siblings controls within two rows on desktop', async ({ page }) => {
		await page.setViewportSize({ width: 900, height: 720 });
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
				}
			],
			userProfile: {
				name: 'Demo User',
				birthday: '1990-10-05',
				mbti: 'INFP',
				occupation: '',
				company: '',
				hometown: '',
				city: '',
				college: '',
				likes: '',
				activities: '',
				dislikes: '',
				birthOrder: 'youngest',
				siblings: '1 sister, 1 brother',
				loveLang: '',
				notes: '',
				vibe: 'sun-cat'
			}
		});
		await page.goto(`${BASE_URL}/social?subtab=people`);
		await page.locator('.people-my-profile-btn').click();

		const row = page.locator('.my-profile-modal .siblings-count-row');
		const rowCount = await row.locator('.siblings-count-group').evaluateAll((groups) => {
			return new Set(groups.map((group) => (group as HTMLElement).offsetTop)).size;
		});

		expect(rowCount).toBeLessThanOrEqual(2);
	});
});
