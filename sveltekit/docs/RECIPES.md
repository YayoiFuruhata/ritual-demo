# Ritual UI Kit — Design System Recipes

Copy-paste recipes for common patterns. Each recipe follows the design system rules enforced by `npm run check:ritual`.

---

## Recipe A — A new card on an existing page

Use this when adding a new content section to an existing route.

```svelte
<script lang="ts">
	import { Card, SectionLabel, Button, Chip } from '$lib/components/ui';
	// your data + handlers
	let isLoading = false;
</script>

<Card padding={20}>
	<SectionLabel>Section title</SectionLabel>
	<!-- content using only tokens via class= or style:foo="var(--…)" -->
	<div class="card-content">
		<p>Description text here.</p>
		<Button kind="primary" onclick={handleAction}>Take action</Button>
	</div>
</Card>

<style>
	.card-content {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		margin-top: var(--space-3);
	}
</style>
```

### DO and DON'T

❌ **DON'T — hex color inline**
```svelte
<div style="color: #ff6b6b">Error message</div>
```

✅ **DO — use token variable**
```svelte
<div style="color: var(--tx-danger)">Error message</div>
```

---

## Recipe B — A new full route

Step-by-step for a new page from scratch.

### 1. Create the route file

```bash
mkdir -p src/routes/<name>
touch src/routes/<name>/+page.svelte
```

### 2. Start with PageTitle

All routes start with a heading using the `PageTitle` primitive:

```svelte
<script lang="ts">
	import { PageTitle } from '$lib/components/ui';
</script>

<PageTitle title="Page Name" subtitle="Optional description here" />
```

### 3. Use the core-surface convention

Layout follows a pattern:
1. **Page title** (step 2)
2. **Quick stats row** (optional, use `Stat` primitives)
3. **Primary card grid** (main content)
4. **Ancillary features** (inside `<details>` disclosure, collapsed by default)

```svelte
<script lang="ts">
	import { PageTitle, Card, Stat, Button } from '$lib/components/ui';
</script>

<PageTitle title="Page Name" subtitle="…" />

<!-- Quick stats row (optional) -->
<div class="stats-row">
	<Stat label="Total" value={42} />
	<Stat label="This week" value={7} />
</div>

<!-- Primary content -->
<div class="content-grid">
	<Card padding={20}>
		<h2>Main section</h2>
		<!-- core content -->
	</Card>
</div>

<!-- Ancillary: collapsed by default, revealed on demand -->
<details>
	<summary>Advanced options</summary>
	<!-- legacy widgets or experimental features go here -->
</details>

<style>
	.stats-row {
		display: flex;
		gap: var(--space-4);
		margin-bottom: var(--space-6);
		flex-wrap: wrap;
	}
	.content-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
		gap: var(--space-5);
	}
</style>
```

### 4. Add CHANGELOG entry

At the top of `CHANGELOG.md`:

```markdown
## [X.Y.Z] — YYYY-MM-DD

### Added

- **New "Page Name" route** — core workflow for [use case here].
  - Primary card shows [what].
  - Quick stats highlight [key metrics].
  - Advanced options in `<details>` for [legacy features].
```

### 5. Add screenshot tests

Create `sveltekit/tests/<name>.spec.ts`:

```typescript
import { test, expect } from '@playwright/test';

test('Page Name — desktop, tablet, mobile', async ({ page }) => {
	await page.goto('/<name>');
	
	// Verify key elements exist
	await expect(page.locator('[data-testid="ui-page-title"]')).toBeVisible();
	await expect(page.locator('[data-testid="ui-primary-card"]')).toBeVisible();
	
	// Baseline screenshots at 3 viewports
	await page.setViewportSize({ width: 1180, height: 720 });
	await expect(page).toHaveScreenshot('<name>-desktop.png');
	
	await page.setViewportSize({ width: 768, height: 1024 });
	await expect(page).toHaveScreenshot('<name>-tablet.png');
	
	await page.setViewportSize({ width: 375, height: 667 });
	await expect(page).toHaveScreenshot('<name>-mobile.png');
});
```

---

## Recipe C — A new chip tone or stat color

**Don't. Use the existing eight chip tones:**

| Tone | Semantic use |
|------|--------------|
| `neutral` | Default, unlabeled state |
| `primary` | Active, selected, highlighted |
| `success` | Done, completed, good |
| `warning` | At-risk, pending review, caution |
| `danger` | Error, failed, blocked |
| `info` | Informational, footnote |
| `purple` | Rhythm, music, audio |
| `teal` | Social, relationships, people |

If your status word doesn't fit any tone, **it belongs in `neutral`**.

If you genuinely need a new tone, open an issue labeled `design-system` and propose why the 8 existing tones don't work. New tones require:
- Update `src/app.css` (color variables)
- Update `DESIGN_SYSTEM.md` (token reference)
- Update `src/lib/components/ui/Chip.svelte` (prop variant)
- Screenshot tests in all tones

---

## Recipe D — A new modal or popover

Use `Card` for the surface with `--chrome-radius`:

```svelte
<script lang="ts">
	import { Card, Button } from '$lib/components/ui';
	let isOpen = false;
</script>

{#if isOpen}
	<!-- Backdrop -->
	<div class="modal-backdrop" onclick={() => (isOpen = false)} />
	
	<!-- Modal card -->
	<div class="modal-wrapper">
		<Card padding={20} class="modal-card">
			<h2>Modal title</h2>
			<p>Modal content goes here.</p>
			<div class="modal-actions">
				<Button kind="ghost" onclick={() => (isOpen = false)}>Cancel</Button>
				<Button kind="primary" onclick={handleConfirm}>Confirm</Button>
			</div>
		</Card>
	</div>
{/if}

<style>
	.modal-backdrop {
		position: fixed;
		inset: 0;
		background: color-mix(in srgb, var(--bg) 60%, transparent);
		z-index: 999;
	}
	.modal-wrapper {
		position: fixed;
		inset: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		z-index: 1000;
	}
	.modal-card {
		border-radius: var(--chrome-radius);
		max-width: 500px;
		animation: slide-up 0.3s ease-out;
	}
	.modal-actions {
		display: flex;
		gap: var(--space-3);
		margin-top: var(--space-5);
		justify-content: flex-end;
	}
	@media (prefers-reduced-motion: reduce) {
		.modal-card {
			animation: none;
		}
	}
	@keyframes slide-up {
		from {
			opacity: 0;
			transform: translateY(20px);
		}
		to {
			opacity: 1;
			transform: translateY(0);
		}
	}
</style>
```

---

## Recipe E — Adding a font, color, icon, or other token

**Stop. Don't add it inline.**

### Step 1: Open an issue

Open a GitHub issue labeled `design-system` with:
- **What:** The new token (e.g., "color for seasonal mood boost")
- **Why:** Why existing tokens don't work
- **Semantic role:** What will use this (e.g., "mood insight banners for outdoor activities")
- **Name proposal:** Following naming conventions (e.g., `--tx-seasonal`)

Example:
```
Title: New token: --tx-seasonal for activity mood boosts

This is a secondary text color used specifically for insight callouts
about outdoor/movement mood boosts. It's distinct from --tx2 (muted
secondary text) because it appears in a highlighted context.

Propose: --tx-seasonal: #6B8E23 (dark olive-green)
```

### Step 2: Get approval

Wait for design review. The maintainer will either:
- ✅ Approve → proceed to step 3
- 🔄 Suggest alternative → go back to step 1
- ❌ Reject → use an existing token or close the issue

### Step 3: Add in a dedicated PR

**Never add tokens in a feature PR.** Create a separate commit:

1. Update `src/app.css` (in the `:root` block):
   ```css
   :root {
     /* … existing tokens … */
     --tx-seasonal: #6B8E23;
   }
   ```

2. Update `DESIGN_SYSTEM.md` (in the appropriate section):
   ```markdown
   | `--tx-seasonal` | #6B8E23 | Activity mood boost callouts (outdoor, movement) |
   ```

3. If it's an icon, add to `scripts/checks/.icon-allowlist`:
   ```
   lucide-svelte/Leaf
   ```

4. Commit message:
   ```
   chore(ui-kit): add token --tx-seasonal for activity boosts
   
   Color used in mood insights for outdoor/movement mood deltas.
   ```

5. Push, open PR, get review, merge.

### Step 4: Use in your feature PR

Now in your feature PR, use the new token:

```svelte
<div style="color: var(--tx-seasonal)">Outdoor time boosted your mood</div>
```

---

## Checklist before opening a PR

- [ ] **Primitives only** — no raw `<button>`, `<input>`, `<select>` in routes
- [ ] **Tokens only** — no hex colors, raw px sizes, or font names inline
- [ ] **No new tokens** — (or: separate token PR already merged)
- [ ] **No new icons** — (or: added to `scripts/checks/.icon-allowlist`)
- [ ] **No emoji** — except in `EmojiMood.svelte`
- [ ] **`data-testid` on all visible elements** — for Playwright selectors
- [ ] **Run `npm run check:ritual`** — must pass locally and in CI
- [ ] **CHANGELOG.md entry** — at the top, clear description of what changed
- [ ] **Screenshot tests** — baselined at 1180/768/375px (if route was touched)

---

## Stuck? Read more

- **Token reference** → `DESIGN_SYSTEM.md`
- **Primitive reference** → `/_dev/ui-kit` in dev server
- **Enforcement rules** → `CONTRIBUTING.md` → "Design System Rules"
- **CI checks** → `sveltekit/scripts/check-ritual.mjs` + `sveltekit/scripts/checks/`
