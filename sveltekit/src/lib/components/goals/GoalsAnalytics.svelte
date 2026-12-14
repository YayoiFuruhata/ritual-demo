<script lang="ts">
	import { appState } from '$lib/stores';
	import type { GoalRecord } from '$lib/features/goals';
	import SectionLabel from '$lib/components/ui/SectionLabel.svelte';
	import {
		computeCompletionRate,
		computeAverageTimeToCompletion,
		computeVelocityTrend,
		computeCompletionByCategory,
		computeOverdueItems
	} from '$lib/features/goals-analytics';

	let { goals }: { goals: GoalRecord[] } = $props();

	let timePeriod = $state<'week' | 'month' | 'all'>('month');
	const categories = $derived(appState.cats);

	const completionRate = $derived(computeCompletionRate(goals, timePeriod));
	const avgTimeToCompletion = $derived(computeAverageTimeToCompletion(goals));
	const velocity = $derived(computeVelocityTrend(goals, 8));
	const byCategory = $derived(computeCompletionByCategory(goals, categories));
	const overdue = $derived(computeOverdueItems(goals));

	// Find min/max velocity for chart scaling
	const velocityMax = $derived(Math.max(1, ...velocity.map((v) => v.count)));
</script>

<div class="goals-analytics">
	<div class="analytics-header">
		<SectionLabel>GOALS · ANALYTICS</SectionLabel>
		<div class="time-period-picker">
			<button
				type="button"
				class="period-btn"
				class:active={timePeriod === 'week'}
				onclick={() => (timePeriod = 'week')}
			>
				Week
			</button>
			<button
				type="button"
				class="period-btn"
				class:active={timePeriod === 'month'}
				onclick={() => (timePeriod = 'month')}
			>
				Month
			</button>
			<button
				type="button"
				class="period-btn"
				class:active={timePeriod === 'all'}
				onclick={() => (timePeriod = 'all')}
			>
				All-time
			</button>
		</div>
	</div>

	<div class="analytics-grid">
		<!-- Completion Rate Card -->
		<div class="card completion-card">
			<h4>Completion Rate</h4>
			<div class="stat-large">
				<div class="stat-number" style="color: var(--g400)">{completionRate.percent}%</div>
				<div class="stat-label">{completionRate.completed} of {completionRate.total}</div>
			</div>
			<div class="completion-bar">
				<div
					class="completion-fill"
					style="width: {Math.max(3, completionRate.percent)}%; background-color: var(--g400)"
				></div>
			</div>
		</div>

		<!-- Time-to-Completion Card -->
		<div class="card time-card">
			<h4>Completion Timeline</h4>
			<div class="time-metrics">
				<div class="time-stat">
					<div class="time-label">Typical Time</div>
					<div class="time-value" style="color: var(--tx2)">{avgTimeToCompletion.medianDays} <span class="time-unit">days</span></div>
				</div>
				<div class="time-stat">
					<div class="time-label">Duration Range</div>
					<div class="time-value">{avgTimeToCompletion.min}–{avgTimeToCompletion.max} <span class="time-unit">days</span></div>
				</div>
				<div class="time-stat">
					<div class="time-label">Sample Size</div>
					<div class="time-value">{avgTimeToCompletion.sampleSize} <span class="time-unit">items</span></div>
				</div>
			</div>
		</div>

		<!-- Overdue & At-Risk Card (hidden per feedback) -->
		<!-- 
		{#if overdue.overdue.length > 0 || overdue.atRisk.length > 0}
			<div class="card risk-card">
				<h4>Action Required</h4>
				{#if overdue.overdue.length > 0}
					<div class="risk-stat">
						<span class="risk-badge" style="background-color: var(--r400)">
							{overdue.overdue.length}
						</span>
						<span>Overdue</span>
					</div>
				{/if}
				{#if overdue.atRisk.length > 0}
					<div class="risk-stat">
						<span class="risk-badge" style="background-color: var(--y400)">
							{overdue.atRisk.length}
						</span>
						<span>Due in 7 days</span>
					</div>
				{/if}
			</div>
		{/if}
		-->
	</div>

	<!-- Velocity Chart -->
	<!-- beqw: previous bar chart had no y-axis ticks, no week labels,
	     and bars were scaled per-data so any single big week made
	     everything else look microscopic. The redesign adds:
	     – y-axis with 0 / max ticks
	     – horizontal gridlines at top + middle for scanning
	     – week-of label below each bar (Mon date, "Apr 21")
	     – an empty-state band (--bg2) inside the bar container so even
	       weeks with zero completions still show a visible track.
	     – a "this week" highlight on the rightmost column. -->
	<div class="card velocity-card">
		<div class="velocity-head">
			<h4>Completions per week</h4>
			<span class="velocity-sub">Last 8 weeks · weeks start Monday</span>
		</div>
		<div class="velocity-chart">
			<div class="velocity-axis" aria-hidden="true">
				<span>{velocityMax}</span>
				<span>0</span>
			</div>
			<div class="velocity-bars">
				<div class="velocity-grid-line velocity-grid-line--top"></div>
				<div class="velocity-grid-line velocity-grid-line--mid"></div>
				{#each velocity as period, i (period.period)}
					{@const labelDate = new Date(`${period.period}T12:00:00`)}
					{@const isCurrent = i === velocity.length - 1}
					<div class="velocity-bar-group" class:velocity-bar-group--current={isCurrent}>
						<span class="velocity-bar-count" class:velocity-bar-count--zero={period.count === 0}>{period.count}</span>
						<div class="velocity-bar-container">
							<div
								class="velocity-bar"
								class:velocity-bar--current={isCurrent}
								class:velocity-bar--zero={period.count === 0}
								style="height: {Math.max(2, (period.count / velocityMax) * 100)}%"
								title="{labelDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}: {period.count} completed{period.change !== 0 ? ` (${period.change > 0 ? '+' : ''}${period.change}%)` : ''}"
							></div>
						</div>
						<span class="velocity-bar-label">
							{labelDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
						</span>
						{#if period.change !== 0}
							<span class="velocity-change" class:velocity-change--up={period.change > 0} class:velocity-change--down={period.change < 0}>
								{period.change > 0 ? '▲' : '▼'} {period.change > 0 ? '+' : ''}{period.change}%
							</span>
						{:else}
							<span class="velocity-change velocity-change--neutral">·</span>
						{/if}
					</div>
				{/each}
			</div>
		</div>
	</div>

	<!-- By Category -->
	{#if byCategory.length > 0}
		<div class="card category-card">
			<h4>Completion by Category</h4>
			<div class="category-list">
				{#each byCategory as cat (cat.name)}
					<div class="category-row">
						<div class="category-info">
							<span class="category-name">{cat.name}</span>
							<span class="category-count">{cat.count} goals</span>
						</div>
						<div class="category-bar">
							<div
								class="category-fill"
								style="width: {cat.percent}%; background-color: var(--g400)"
								title="{cat.percent}% completion rate"
							></div>
						</div>
						<span class="category-percent">{cat.percent}%</span>
					</div>
				{/each}
			</div>
		</div>
	{/if}
</div>

<style>
	.goals-analytics {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		padding: var(--space-3);
	}

	.analytics-header {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: var(--space-2);
	}

	/* u0mt: replaced --gray-* and --text-* with the app-wide --bg2 /
	   --tx* / --bd token family so this surface matches the rest of
	   Ritual instead of looking like a stock dashboard. */
	.time-period-picker {
		display: flex;
		gap: var(--space-1);
		background: color-mix(in srgb, var(--bg3) 70%, transparent);
		padding: var(--space-1);
		border-radius: var(--radius-sm);
		border: 0.5px solid var(--bd);
	}

	.period-btn {
		padding: var(--space-1) var(--space-2);
		border: none;
		background: transparent;
		border-radius: var(--radius-sm);
		cursor: pointer;
		font-size: var(--text-sm);
		color: var(--tx2);
		transition: all 0.2s;
		font-family: inherit;
	}

	.period-btn.active {
		background: var(--bg);
		color: var(--tx);
		box-shadow: 0 1px 2px color-mix(in srgb, var(--tx) 8%, transparent);
	}

	.period-btn:hover:not(.active) {
		color: var(--tx);
	}

	.analytics-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
		gap: var(--space-3);
	}

	.card {
		background: color-mix(in srgb, var(--bg3) 96%, transparent);
		border: 0.5px solid var(--bd);
		border-radius: var(--surface-radius);
		box-shadow: var(--shadow-sm);
		padding: var(--space-3);
		margin-bottom: var(--space-3);
	}

	.card h4 {
		margin: 0 0 var(--space-2) 0;
		font-size: var(--text-sm);
		font-weight: 600;
		color: var(--tx2);
		text-transform: uppercase;
		letter-spacing: 0.05em;
	}

	.completion-card {
		grid-column: 1;
	}

	.stat-large {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
	}

	.stat-number {
		font-size: var(--text-3xl);
		font-weight: 700;
		font-family: var(--sf);
		color: var(--tx);
	}

	.stat-label {
		font-size: var(--text-xs);
		color: var(--tx3);
	}

	.completion-bar {
		height: 6px;
		background: color-mix(in srgb, var(--bg3) 55%, transparent);
		border-radius: var(--radius-pill);
		overflow: hidden;
		margin-top: var(--space-2);
		border: 0.5px solid color-mix(in srgb, var(--bd) 80%, transparent);
	}

	.completion-fill {
		height: 100%;
		border-radius: var(--radius-pill);
		transition: width 0.3s ease;
	}

	.time-card {
		grid-column: 2;
	}

	.time-metrics {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--space-2);
	}

	.time-stat {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
	}

	.time-label {
		font-size: var(--text-xs);
		color: var(--tx3);
		text-transform: uppercase;
		letter-spacing: 0.04em;
	}

	.time-value {
		font-size: var(--text-lg);
		font-weight: 600;
		font-family: var(--sf);
		color: var(--tx);
	}

	.time-unit {
		font-size: var(--text-sm);
		font-weight: 400;
		color: var(--tx2);
	}

	.velocity-card {
		grid-column: 1 / -1;
	}

	.velocity-head {
		display: flex;
		align-items: baseline;
		gap: var(--space-2);
		flex-wrap: wrap;
		margin-bottom: var(--space-2);
	}
	.velocity-head h4 {
		margin: 0;
		text-transform: none;
		letter-spacing: 0;
		font-size: var(--text-sm);
		color: var(--tx);
	}
	.velocity-sub {
		font-size: var(--text-xs);
		color: var(--tx3);
	}

	.velocity-chart {
		display: flex;
		gap: var(--space-2);
		padding: var(--space-2) 0 0;
	}
	.velocity-axis {
		display: flex;
		flex-direction: column;
		justify-content: space-between;
		font-size: var(--text-2xs);
		color: var(--tx3);
		text-align: right;
		padding-bottom: var(--space-6);
		min-width: 22px;
		height: 140px;
	}
	.velocity-bars {
		flex: 1;
		display: flex;
		gap: var(--space-1);
		position: relative;
		align-items: stretch;
		height: 140px;
	}
	.velocity-grid-line {
		position: absolute;
		left: 0;
		right: 0;
		border-top: 1px dashed color-mix(in srgb, var(--bd) 60%, transparent);
		pointer-events: none;
		bottom: var(--space-6);
	}
	.velocity-grid-line--top { top: 0; bottom: auto; }
	.velocity-grid-line--mid { top: 50%; }

	.velocity-bar-group {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--space-0-5);
		flex: 1;
		min-width: 0;
		justify-content: flex-end;
	}

	.velocity-bar-count {
		font-size: var(--text-2xs);
		color: var(--tx2);
		font-weight: 600;
		font-family: var(--sf);
		min-height: 1em;
	}
	.velocity-bar-count--zero { color: var(--tx3); font-weight: 400; }

	.velocity-bar-container {
		width: 100%;
		flex: 1;
		display: flex;
		align-items: flex-end;
		justify-content: center;
		background: color-mix(in srgb, var(--bg3) 55%, transparent);
		border-radius: var(--radius-sm);
		border: 0.5px solid color-mix(in srgb, var(--bd) 80%, transparent);
	}

	.velocity-bar {
		width: 60%;
		max-width: 24px;
		min-height: 2px;
		background: var(--g400);
		border-radius: var(--radius-sm) var(--radius-sm) 0 0;
		transition: height 0.25s ease;
	}
	.velocity-bar--zero {
		background: color-mix(in srgb, var(--bd) 50%, transparent);
	}
	.velocity-bar--current {
		background: var(--g400);
	}
	.velocity-bar-group--current .velocity-bar-count {
		color: var(--g400);
	}

	.velocity-bar-label {
		font-size: var(--text-2xs);
		color: var(--tx3);
		font-family: var(--sf);
		margin-top: var(--space-1);
	}
	.velocity-bar-group--current .velocity-bar-label {
		color: var(--tx2);
		font-weight: 600;
	}

	.velocity-change {
		font-size: var(--text-2xs);
		font-weight: 600;
		font-family: var(--sf);
	}
	.velocity-change--up { color: var(--g400); }
	.velocity-change--down { color: var(--r400); }
	.velocity-change--neutral { color: var(--tx3); font-weight: 400; }

	.category-card {
		grid-column: 1 / -1;
	}

	.category-list {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}

	.category-row {
		display: grid;
		grid-template-columns: 140px 1fr 50px;
		align-items: center;
		gap: var(--space-2);
	}

	.category-info {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: var(--space-1);
	}

	.category-name {
		font-size: var(--text-sm);
		font-weight: 500;
		color: var(--tx);
	}

	.category-count {
		font-size: var(--text-xs);
		color: var(--tx3);
	}

	.category-bar {
		height: 6px;
		background: color-mix(in srgb, var(--bg3) 55%, transparent);
		border-radius: var(--radius-pill);
		overflow: hidden;
		border: 0.5px solid color-mix(in srgb, var(--bd) 80%, transparent);
	}

	.category-fill {
		height: 100%;
		border-radius: var(--radius-pill);
		transition: width 0.3s ease;
	}

	.category-percent {
		font-size: var(--text-sm);
		font-weight: 600;
		color: var(--tx2);
		text-align: right;
		font-family: var(--sf);
	}

	@media (max-width: 900px) {
		.analytics-grid {
			grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
		}

		.completion-card {
			grid-column: auto;
		}

		.time-card {
			grid-column: auto;
		}
	}

	@media (max-width: 480px) {
		.analytics-header {
			flex-direction: column;
			align-items: flex-start;
		}

		.analytics-grid {
			grid-template-columns: 1fr;
		}

		.velocity-chart {
			gap: var(--space-1);
		}

		.category-row {
			grid-template-columns: 1fr;
			gap: var(--space-1);
		}

		.category-info {
			justify-content: space-between;
		}
	}
</style>
