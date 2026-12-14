<script lang="ts">
	import { goto } from '$app/navigation';
	import { appState, uiState } from '$lib/stores';
	import Button from '$lib/components/ui/Button.svelte';
	import Card from '$lib/components/ui/Card.svelte';
	import Checkbox from '$lib/components/ui/Checkbox.svelte';
	import Chip from '$lib/components/ui/Chip.svelte';
	import SectionLabel from '$lib/components/ui/SectionLabel.svelte';
	import Tabs from '$lib/components/ui/Tabs.svelte';
	import { CAREER_ENABLED } from '$lib/utils/feature-flags';

	const SKILLS_TABS = [
		{ id: 'gaps', label: 'Role-Based Gaps' },
		{ id: 'paths', label: 'Learning Paths' }
	] as const;

	// ─── Types for skill focus (matches vanilla JS runtime structure) ────────────

	interface SkillFocusItem {
		id: string;
		text: string;
		done: boolean;
	}

	interface SkillFocusSection {
		id: string;
		title: string;
		items: SkillFocusItem[];
	}

	interface SkillFocusResource {
		label: string;
		url: string;
	}

	interface SkillFocusPath {
		id: string;
		title: string;
		why: string;
		sections: SkillFocusSection[];
		resources: SkillFocusResource[];
	}

	// Default skill focus paths (from vanilla JS src/tabs/skills.js)
	const DEFAULT_SKILL_PATHS: SkillFocusPath[] = [
		{
			id: 'sf_python_from_r',
			title: 'Python (from R)',
			why: 'Translate your R fluency into Python workflows fast: data wrangling, modeling, packaging, and clean project structure.',
			sections: [
				{
					id: 'py_syntax',
					title: 'R → Python translation (2–4 hours)',
					items: [
						{
							id: 'py_syntax_1',
							text: 'Learn core syntax diffs: lists/dicts, for/if, functions, imports.',
							done: false
						},
						{
							id: 'py_syntax_2',
							text: 'Learn notebooks vs scripts, venv/conda basics, and how to run tests.',
							done: false
						}
					]
				},
				{
					id: 'py_pandas',
					title: 'Data wrangling (pandas) (1–2 days)',
					items: [
						{
							id: 'py_pd_1',
							text: 'pandas equivalents of dplyr: select/filter/mutate/groupby/summarize.',
							done: false
						},
						{
							id: 'py_pd_2',
							text: 'joins/merge patterns + datetime + missing values.',
							done: false
						},
						{
							id: 'py_pd_3',
							text: 'write one end-to-end "data cleaning → features → dataset" script.',
							done: false
						}
					]
				},
				{
					id: 'py_modeling',
					title: 'Modeling workflow (sklearn) (2–4 days)',
					items: [
						{
							id: 'py_ml_1',
							text: 'Train/test split, pipelines, preprocessing, metrics, cross-validation.',
							done: false
						},
						{
							id: 'py_ml_2',
							text: 'Write a single pipeline: preprocessing + model + evaluation report.',
							done: false
						}
					]
				},
				{
					id: 'py_packaging',
					title: 'Make it production-ish (2–4 days)',
					items: [
						{
							id: 'py_pkg_1',
							text: 'Organize a repo: src/, tests/, requirements, README.',
							done: false
						},
						{ id: 'py_pkg_2', text: 'Add 3 unit tests + one "smoke run" command.', done: false }
					]
				}
			],
			resources: [
				{ label: 'Official Python tutorial', url: 'https://docs.python.org/3/tutorial/' },
				{ label: 'pandas user guide', url: 'https://pandas.pydata.org/docs/user_guide/index.html' },
				{ label: 'scikit-learn user guide', url: 'https://scikit-learn.org/stable/user_guide.html' }
			]
		},
		{
			id: 'sf_ds_refresh',
			title: 'Data Science / Modeling refresh',
			why: 'Sharpen interview-ready fundamentals: experimentation, evaluation, leakage, calibration, and communicating tradeoffs.',
			sections: [
				{
					id: 'ds_eval',
					title: 'Evaluation & validation (1 week, small chunks)',
					items: [
						{
							id: 'ds_eval_1',
							text: "Review leakage patterns + time-based splits; write a checklist you follow.",
							done: false
						},
						{
							id: 'ds_eval_2',
							text: 'Classification metrics: ROC/PR tradeoffs; thresholds; calibration.',
							done: false
						},
						{
							id: 'ds_eval_3',
							text: "Model monitoring story: data drift + performance decay (what you'd track).",
							done: false
						}
					]
				},
				{
					id: 'ds_exp',
					title: 'Experimentation & causal thinking (1 week)',
					items: [
						{
							id: 'ds_exp_1',
							text: 'Design one A/B test: metric, guardrails, duration/power, logging needs.',
							done: false
						},
						{
							id: 'ds_exp_2',
							text: 'Variance reduction: CUPED or stratification—know when/why.',
							done: false
						},
						{
							id: 'ds_exp_3',
							text: 'Write a 1-page decision memo template for experiment readouts.',
							done: false
						}
					]
				},
				{
					id: 'ds_proj',
					title: 'One "portfolio artifact" project (2 weeks)',
					items: [
						{
							id: 'ds_proj_1',
							text: 'Pick a realistic question (retention/churn/outcomes) and a public dataset.',
							done: false
						},
						{
							id: 'ds_proj_2',
							text: 'Deliver: cleaned dataset + modeling pipeline + short memo.',
							done: false
						}
					]
				}
			],
			resources: [
				{
					label: 'Google ML Crash Course (fast review)',
					url: 'https://developers.google.com/machine-learning/crash-course'
				},
				{ label: 'StatQuest (target weak areas)', url: 'https://www.youtube.com/@statquest' },
				{ label: 'Kaggle (practice + notebooks)', url: 'https://www.kaggle.com/learn' }
			]
		}
	];

	// ─── Skill focus state ───────────────────────────────────────────────────────
	// The vanilla JS stores skillsFocus in S but the types don't match.
	// We'll use a typed accessor that casts the runtime data.

	type SkillFocusStore = SkillFocusPath[];

	function getSkillsFocus(): SkillFocusStore {
		const sf = appState.skillsFocus as unknown;
		if (!sf || !Array.isArray(sf) || sf.length === 0) {
			return DEFAULT_SKILL_PATHS;
		}
		return sf as SkillFocusStore;
	}

	function setSkillsFocus(paths: SkillFocusStore): void {
		// Cast to the simplified type expected by AppState
		appState.skillsFocus = paths as unknown as typeof appState.skillsFocus;
	}

	// Initialize skillsFocus if empty
	function initSkillsFocus(): void {
		if (!appState.skillsFocus || (appState.skillsFocus as unknown[]).length === 0) {
			setSkillsFocus(DEFAULT_SKILL_PATHS);
		}
	}

	// ─── UI state ────────────────────────────────────────────────────────────────
	// Read uiState.skillsSubtab directly in markup (same pattern as Habits Switch +
	// uiState.checkinStreaksView). Do not wrap in $derived — that broke tab updates.

	// ─── Gap review ──────────────────────────────────────────────────────────────

	const currentYearMonth = new Date().toISOString().slice(0, 7);
	const lastGapReviewMonth = $derived(appState.careerMeta?.lastGapReviewMonth || '');
	const needsMonthlyReview = $derived(lastGapReviewMonth !== currentYearMonth);

	function markGapReviewDone(): void {
		if (!appState.careerMeta) {
			appState.careerMeta = {
				lastGapReviewMonth: currentYearMonth,
				outreachWeekId: '',
				outreachCount: 0,
				outreachLog: [],
				weeklyApplyGoal: 2,
				interestedApplyOpened: {}
			};
		} else {
			appState.careerMeta = {
				...appState.careerMeta,
				lastGapReviewMonth: currentYearMonth
			};
		}
	}

	// ─── Toggle skill item ───────────────────────────────────────────────────────

	let collapsedSections = $state<Record<string, boolean>>({});
	let collapsedPaths = $state<Record<string, boolean>>({ sf_python_from_r: true, sf_ds_refresh: true });

	function toggleSectionCollapse(key: string): void {
		collapsedSections = { ...collapsedSections, [key]: !collapsedSections[key] };
	}

	function togglePathCollapse(pathId: string): void {
		collapsedPaths = { ...collapsedPaths, [pathId]: !collapsedPaths[pathId] };
	}

	function toggleSkillItem(pathId: string, sectionId: string, itemId: string): void {
		const paths = getSkillsFocus();
		const updated = paths.map((path) => {
			if (path.id !== pathId) return path;
			return {
				...path,
				sections: path.sections.map((sec) => {
					if (sec.id !== sectionId) return sec;
					return {
						...sec,
						items: sec.items.map((item) => {
							if (item.id !== itemId) return item;
							return { ...item, done: !item.done };
						})
					};
				})
			};
		});
		setSkillsFocus(updated);
	}

	// ─── Dismissed gaps ──────────────────────────────────────────────────────────

	const dismissedGaps = $derived(new Set(appState.dismissedGaps || []));

	function dismissGap(gapLabel: string): void {
		appState.dismissedGaps = [...(appState.dismissedGaps || []), gapLabel];
	}

	function restoreDismissedGaps(): void {
		appState.dismissedGaps = [];
	}

	// ─── Skill gaps from interested jobs / career data ───────────────────────────
	// Simplified gap computation - in full implementation would analyze job requirements

	interface SkillGap {
		label: string;
		count: number;
		roles: { id: string; title: string; company: string; source: string; url: string }[];
	}

	function computeSkillGaps(): SkillGap[] {
		// In the full vanilla JS, this analyzes:
		// - UI.careerJobs (Find Roles)
		// - S.interestedJobs (Interested)
		// - UI.inboxAnalysis (Inbox)
		// For now, return empty - TODO: implement full gap analysis
		const gaps: SkillGap[] = [];
		const gapMap = new Map<string, SkillGap>();

		// Combine all job sources: interested, fetched, and applications
		const interestedJobs = appState.interestedJobs || [];
		const fetchedJobs = (appState as any).careerJobs || [];
		const applications = appState.applications || [];

		// Helper to process tags from a job
		function processJob(tags: string[], job: { id: string; title: string; company: string; applyUrl?: string }, source: string) {
			for (const tag of tags) {
				if (!tag || dismissedGaps.has(tag)) continue;
				if (!gapMap.has(tag)) {
					gapMap.set(tag, { label: tag, count: 0, roles: [] });
				}
				const gap = gapMap.get(tag)!;
				if (!gap.roles.some(r => r.id === job.id)) {
					gap.count++;
					gap.roles.push({ id: job.id, title: job.title, company: job.company, source, url: job.applyUrl || '' });
				}
			}
		}

		for (const job of interestedJobs) processJob(job.tags || [], job, 'Interested');
		for (const job of fetchedJobs) processJob(job.tags || [], job, 'Find Roles');
		for (const app of applications) {
			const appTags = (app as any).tags || [];
			if (appTags.length) processJob(appTags, { id: app.id, title: app.role || '', company: app.company || '', applyUrl: '' }, 'Applied');
		}

		// cub2: filter out gaps that appear in only 1 role
		return Array.from(gapMap.values()).filter(g => g.count >= 2).sort((a, b) => b.count - a.count);
	}

	const skillGaps = $derived(computeSkillGaps());

	// ─── Learning paths ──────────────────────────────────────────────────────────

	const skillPaths = $derived(getSkillsFocus());

	// Initialize on mount
	$effect(() => {
		initSkillsFocus();
	});
</script>

<div class="skills-page">
<!-- ─── Phase 10B: Skills hero header ─── -->
<div class="sk-header">
	<div class="sk-header-left">
		<SectionLabel>SKILLS FOCUS</SectionLabel>
		<h1 class="sk-h1" style:font-family="var(--sf)">
			Build your edge<span class="sk-period">.</span>
		</h1>
		<p class="sk-sub" style:font-family="var(--sf)">The skills that compound.</p>
	</div>
</div>

{#if CAREER_ENABLED}
<div class="skills-career-hint">
	Looking for roles?
	<Button kind="bare" size="sm" class="skills-career-hint-link" onclick={() => goto('/career')}>
		Open Career → Find Roles
	</Button>
</div>
{/if}

<div class="skills-intro">
	Use this tab to either follow structured learning paths or explore skill gaps from roles you're
	considering.
</div>

<Tabs
	class="skills-tabs"
	tabs={[...SKILLS_TABS]}
	value={uiState.skillsSubtab || 'gaps'}
	onchange={(id) => (uiState.skillsSubtab = id as 'gaps' | 'paths')}
/>

{#if (uiState.skillsSubtab || 'gaps') === 'gaps'}
	<!-- ─── Gaps View ──────────────────────────────────────────────────────────── -->

	{#if needsMonthlyReview}
		<Card class="skills-month-review">
			<div class="skills-month-review-title">Monthly gap review</div>
			<div class="skills-month-review-sub">
				Reload jobs in Career, skim these gaps, and pick one skill to drill this month.
			</div>
			<Button kind="primary" size="sm" onclick={markGapReviewDone}>
				Done for {currentYearMonth}
			</Button>
		</Card>
	{/if}

	{#if skillGaps.length === 0}
		<Card class="skills-empty-gaps" padding={24}>
			<div class="skills-card-title">Skill gaps from target roles</div>
			<div class="skills-empty-gaps-copy">
				No gaps identified yet. Try:
				<br />
				• <strong>Career → Find Roles</strong> — mark roles as Interested
				<br />
				• <strong>Career → Inbox</strong> — click "Analyze" on recruiter messages
			</div>
		</Card>
	{:else}
		<div class="skills-gaps-toolbar">
			<div class="skills-gaps-toolbar-left">
				<span>{skillGaps.length} gaps from</span>
				<Chip tone="blue">Interested</Chip>
				{#if dismissedGaps.size > 0}
					<Button kind="bare" size="sm" onclick={restoreDismissedGaps}>
						restore {dismissedGaps.size} skipped
					</Button>
				{/if}
			</div>
		</div>

		<Card class="skills-card skills-card--bg3">
			{#each skillGaps as gap, idx (gap.label)}
				{@const barW = Math.round((gap.count / (skillGaps[0]?.count ?? 1)) * 100)}
				{@const isTop = idx < 3}
				<div class="skills-gap-row">
					<div class="skills-gap-row-top">
						<span class="skills-gap-label" class:skills-gap-label--top={isTop}>
							{gap.label}
						</span>
						<span class="skills-gap-count">
							{gap.count} role{gap.count !== 1 ? 's' : ''}
						</span>
						<Chip tone="blue">Interested</Chip>
						<Button
							kind="ghost"
							size="sm"
							class="skills-btn-skip"
							title="Skip — too hard or not relevant"
							onclick={() => dismissGap(gap.label)}
						>
							Skip
						</Button>
					</div>
					<div class="skills-gap-bar-track">
						<div
							class="skills-gap-bar-fill"
							class:skills-gap-bar-fill--top={isTop}
							class:skills-gap-bar-fill--rest={!isTop}
							style="--skills-gap-w: {barW}%"
						></div>
					</div>
				</div>
			{/each}
		</Card>
	{/if}
{:else}
	<!-- ─── Learning Paths View ────────────────────────────────────────────────── -->

	<div class="skills-paths-intro">
		Follow one path at a time and check off items as you complete them.
	</div>

	{#each skillPaths as path (path.id)}
		{@const isPathCollapsed = collapsedPaths[path.id]}
		<Card class="skills-card">
			<button
				type="button"
				class="skills-path-head"
				onclick={() => togglePathCollapse(path.id)}
				aria-expanded={!isPathCollapsed}
			>
				<div class="skills-path-head-main">
					<div class="skills-path-title">{path.title}</div>
					{#if path.why}
						<div class="skills-path-why">{path.why}</div>
					{/if}
				</div>
				<span class="skills-path-chevron" class:collapsed={isPathCollapsed}>▾</span>
			</button>

			{#if !isPathCollapsed}
			{#if path.sections && path.sections.length > 0}
				{#each path.sections as sec (sec.id)}
					{@const secKey = `${path.id}:${sec.id}`}
					{@const isCollapsed = collapsedSections[secKey]}
					<div class="skills-path-section">
						<button
							type="button"
							class="skills-path-sec-toggle"
							onclick={() => toggleSectionCollapse(secKey)}
							aria-expanded={!isCollapsed}
						>
							<span class="skills-path-sec-title">{sec.title}</span>
							<span class="skills-path-sec-chevron" class:collapsed={isCollapsed}>▾</span>
						</button>
						{#if !isCollapsed}
						{#each sec.items || [] as item (item.id)}
							<div class="skills-path-item">
								<Checkbox
									checked={item.done}
									label={item.text}
									onchange={() => toggleSkillItem(path.id, sec.id, item.id)}
								/>
							</div>
						{/each}
						{/if}
					</div>
				{/each}
			{/if}

			{#if path.resources && path.resources.length > 0}
				<div class="skills-resources-wrap">
					<SectionLabel>Recommended resources</SectionLabel>
					<div class="skills-resource-links">
						{#each path.resources as r (r.url)}
							<a
								href={r.url}
								target="_blank"
								rel="noopener noreferrer"
								class="skills-resource-link"
							>
								{r.label}
							</a>
						{/each}
					</div>
				</div>
			{/if}
			{/if}
		</Card>
	{/each}
{/if}
</div>

<style>
	.skills-page {
		max-width: 720px;
		display: flex;
		flex-direction: column;
		gap: 0;
	}
	/* ─── Phase 10B: Skills hero header ─── */
	.sk-header {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		margin-bottom: var(--space-4-5);
		gap: var(--space-1);
	}
	.sk-header-left { display: flex; flex-direction: column; gap: var(--space-1); min-width: 0; }
	.sk-h1 {
		font-size: clamp(28px, 4vw, 48px);
		font-weight: 400;
		letter-spacing: -0.03em;
		color: var(--tx);
		margin: var(--space-1) 0 0;
		line-height: 1.1;
	}
	.sk-period { color: var(--g400); }
	.sk-sub {
		font-style: italic;
		font-size: var(--text-md);
		color: var(--tx2);
		margin: var(--space-1-5) 0 0;
	}

	.skills-career-hint {
		font-size: var(--text-sm);
		color: var(--tx2);
		margin-bottom: var(--space-3);
	}

	:global(.skills-career-hint-link) {
		color: var(--accent);
		font-size: var(--text-sm);
		font-weight: 500;
		padding: 0;
		min-height: 0;
	}

	.skills-intro {
		font-size: var(--text-base);
		color: var(--tx2);
		margin-bottom: var(--space-4);
	}

	:global(.skills-tabs) {
		margin-bottom: var(--space-4);
	}

	:global(.skills-month-review) {
		padding: var(--space-4);
		margin-bottom: var(--space-4);
	}

	.skills-month-review-title {
		font-weight: 600;
		margin-bottom: var(--space-1);
		color: var(--tx);
	}

	.skills-month-review-sub {
		font-size: var(--text-sm);
		color: var(--tx2);
		margin-bottom: var(--space-2);
	}

	:global(.skills-empty-gaps) {
		padding: var(--space-6);
	}

	.skills-card-title {
		font-weight: 600;
		margin-bottom: var(--space-2);
		color: var(--tx);
	}

	.skills-empty-gaps-copy {
		font-size: var(--text-base);
		color: var(--tx2);
		line-height: var(--lh-relaxed);
	}

	.skills-gaps-toolbar {
		display: flex;
		justify-content: space-between;
		align-items: center;
		margin-bottom: var(--space-3);
		font-size: var(--text-sm);
		color: var(--tx2);
	}

	.skills-gaps-toolbar-left {
		display: flex;
		align-items: center;
		gap: var(--space-2);
	}

	:global(.skills-card) {
		padding: var(--space-4);
		margin-bottom: var(--space-4);
	}

	:global(.skills-card--bg3) {
		background: var(--bg-elev);
	}

	.skills-gap-row {
		padding: var(--space-2) 0;
		border-bottom: 0.5px solid var(--bd);
	}

	.skills-gap-row:last-child {
		border-bottom: none;
	}

	.skills-gap-row-top {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		margin-bottom: var(--space-1);
	}

	.skills-gap-label {
		font-size: var(--text-base);
		color: var(--tx);
	}

	.skills-gap-label--top {
		font-weight: 600;
	}

	.skills-gap-count {
		font-size: var(--text-xs);
		color: var(--tx3);
	}

	:global(.skills-btn-skip) {
		margin-left: auto;
		flex-shrink: 0;
	}

	.skills-gap-bar-track {
		height: 4px;
		background: var(--bd);
		border-radius: 2px;
		overflow: hidden;
	}

	.skills-gap-bar-fill {
		height: 100%;
		width: var(--skills-gap-w);
		border-radius: 2px;
	}

	.skills-gap-bar-fill--top {
		background: var(--g400);
	}

	.skills-gap-bar-fill--rest {
		background: var(--tx3);
	}

	.skills-paths-intro {
		font-size: var(--text-base);
		color: var(--tx2);
		margin-bottom: var(--space-4);
	}

	.skills-path-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		width: 100%;
		background: none;
		border: none;
		padding: 0;
		cursor: pointer;
		text-align: left;
		margin-bottom: var(--space-4);
		gap: var(--space-2);
	}
	.skills-path-chevron {
		font-size: var(--text-lg);
		color: var(--tx2);
		transition: transform 0.15s;
		flex-shrink: 0;
		margin-top: 2px;
	}
	.skills-path-chevron.collapsed {
		transform: rotate(-90deg);
	}

	.skills-path-title {
		font-family: var(--sf);
		font-size: var(--text-lg);
		font-weight: 600;
		color: var(--tx);
	}

	.skills-path-why {
		font-size: var(--text-sm);
		color: var(--tx2);
		margin-top: var(--space-1);
	}

	.skills-path-section {
		margin-bottom: var(--space-4);
	}

	.skills-path-sec-toggle {
		display: flex;
		align-items: center;
		justify-content: space-between;
		width: 100%;
		background: none;
		border: none;
		padding: 0;
		cursor: pointer;
		margin-bottom: var(--space-2);
		gap: var(--space-2);
	}

	.skills-path-sec-title {
		font-size: var(--text-base);
		font-weight: 600;
		color: var(--tx2);
		text-align: left;
	}

	.skills-path-sec-chevron {
		font-size: var(--text-base);
		color: var(--tx3);
		transition: transform 0.15s ease;
		flex-shrink: 0;
	}

	.skills-path-sec-chevron.collapsed {
		transform: rotate(-90deg);
	}

	.skills-path-item {
		padding: var(--space-1) 0;
	}

	.skills-path-item :global(.checkbox) {
		align-items: flex-start;
	}

	.skills-path-item :global(.lbl) {
		font-size: var(--text-base);
		line-height: var(--lh-normal);
	}

	.skills-resources-wrap {
		margin-top: var(--space-4);
		padding-top: var(--space-4);
		border-top: 0.5px solid var(--bd);
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}

	.skills-resource-links {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}

	.skills-resource-link {
		display: inline-flex;
		align-items: center;
		font-size: var(--text-sm);
		font-weight: 600;
		color: var(--tx);
		background: var(--bg2);
		border: 0.5px solid var(--bd);
		border-radius: var(--radius-md);
		padding: var(--space-1-5) var(--space-3);
		text-decoration: none;
		transition: background 0.12s ease, border-color 0.12s ease;
	}

	.skills-resource-link:hover {
		background: var(--bg3);
		border-color: var(--bd2);
	}

	.skills-resource-link:focus-visible {
		outline: 2px solid var(--g400);
		outline-offset: 2px;
	}
</style>
