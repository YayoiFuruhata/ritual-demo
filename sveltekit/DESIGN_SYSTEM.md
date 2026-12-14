# Ritual App Design System

> Last verified against `src/app.css` on 2025-07-14.

> Reference for all design tokens, component classes, and patterns.
> Enforced by `npm run check:tokens` and CI.

## Typography

| Token | Value | Use |
|-------|-------|-----|
| `--sf` | Fraunces, Georgia, serif | Page headings, decorative text |
| `--ss` | Plus Jakarta Sans, system-ui, sans-serif | Body text, labels, buttons |

### Type Scale

| Token | Size | Use |
|-------|------|-----|
| `--text-xs` | 10px | Tiny labels, badge counts |
| `--text-2xs` | 11px | Secondary labels, compact UI |
| `--text-sm` | 12px | Small body text, pill labels |
| `--text-sm-md` | 13px | Card body text, medium labels |
| `--text-base` | 14px | Default body text |
| `--text-md` | 15px | Emphasized body text |
| `--text-lg` | 18px | Section headings |
| `--text-xl` | 20px | Page headings |
| `--text-2xl` | 26px | Large headings, stat values |
| `--text-3xl` | 30px | Hero headings |
| `--text-4xl` | 36px | Display text |
| `--text-display` | 56px | Dashboard greeting / hero h1 |
| `--text-5xl` | 76px | Oversized greeting / serif hero |

### Line Heights

| Token | Value | Use |
|-------|-------|-----|
| `--lh-tight` | 1.12 | Headings, single-line |
| `--lh-snug` | 1.25 | Compact lists, pills |
| `--lh-normal` | 1.45 | Body text (default) |
| `--lh-relaxed` | 1.6 | Long-form text, descriptions |

## Spacing

| Token | Value |
|-------|-------|
| `--space-1` | 4px |
| `--space-1-5` | 6px |
| `--space-2` | 8px |
| `--space-2-5` | 10px |
| `--space-3` | 12px |
| `--space-3-5` | 14px |
| `--space-4` | 16px |
| `--space-4-5` | 18px |
| `--space-5` | 20px |
| `--space-5-5` | 22px |
| `--space-6` | 24px |
| `--space-7` | 28px |
| `--space-8` | 32px |
| `--space-9` | 40px |
| `--space-10` | 48px |

**Rule:** Never use hardcoded pixel values for gap, padding, or margin in `.svelte` files. Use `var(--space-N)` tokens. Values without a token (3px, 5px, 7px, 9px) are acceptable as-is.

## Border Radii

| Token | Value | Use |
|-------|-------|-----|
| `--radius-xs` | 4px | Chart cells, mini indicators, tiny badges |
| `--radius-sm` | 8px | Small components, icon buttons |
| `--radius-md` | 10px | Buttons, inputs, form elements |
| `--radius-lg` | 12px | Nav items, tags |
| `--radius-xl` | 16px | Cards, modal tops |
| `--radius-2xl` | 20px | Sidebar |
| `--radius-pill` | 999px | Pills, badges, toggle buttons |
| `--surface-radius` | 18px | Card surfaces |
| `--chrome-radius` | 22px | Modal box, topbar |

## Colors

### Neutrals / Surfaces
| Token | Light | Use |
|-------|-------|-----|
| `--bg` | #f2efe6 | Page background (warm linen) |
| `--bg2` | #e6e2d8 | Darker surface |
| `--bg3` | #fbf8f2 | Card/elevated surface |
| `--bg-soft` | #f7f4ec | Soft background |
| `--bg-elev` | #ebe7dd | Elevated elements |
| `--tx` | #171512 | Primary text |
| `--tx2` | #5a5852 | Secondary text |
| `--tx3` | #8e8b84 | Tertiary/muted text |
| `--bd` | rgba(0,0,0,0.09) | Subtle borders |
| `--bd2` | rgba(0,0,0,0.15) | Stronger borders |

### Semantic Colors
| Family | 50 (light bg) | 400 (primary) | 600 (dark/hover) |
|--------|---------------|---------------|-------------------|
| Green | `--g50` | `--g400` | `--g600` |

**Green accent scale:** `--g100` (pale tint) · `--g300` (light accent, italic text highlights in dark contexts) · `--g400` (primary) · `--g500` / `--g600` (hover/dark)
| Teal | `--t50` | `--t400` | `--t600` |
| Red | `--r50` | `--r400` | `--r600` |
| Amber | `--a50` | `--a400` | `--a600` |
| Blue | `--b50` | `--b400` | `--b600` |
| Purple | `--p50` | `--p400` | `--p600` |
| Pink | `--pk50` | `--pk400` | `--pk600` |

**Green** = primary actions, progress, success  
**Teal** = secondary actions, links  
**Red** = destructive, errors, warnings  
**Amber** = caution, pending states  
**Blue** = informational, career/external  
**Purple** = insights, analytics  

### Special
| Token | Use |
|-------|-----|
| `--linkedin` | LinkedIn branding |
| `--indigo` | Auto-apply feature accent |

## Shadows

| Token | Use |
|-------|-----|
| `--shadow-sm` | Cards at rest |
| `--shadow-md` | Cards on hover, elevated modals |
| `--shadow-focus` | Focus ring (2px, green-tinted) |
| `--shadow-focus-strong` | Strong focus ring |

## Component Classes

### Buttons

| Class | Type | Use |
|-------|------|-----|
| `.btnp` | Primary (green bg, white text) | Main CTA: Save, Apply, Submit |
| `.btns` | Secondary (light bg, border) | Cancel, Close, secondary actions |
| `.btns-compact` | Compact secondary (4px 8px, 11px font) | Dense layouts, toolbars |
| `.rbtn` | Rounded pill toggle | Tab-like toggles, filter chips |
| `.ibtn` | Icon button (24×24, no bg) | Close, edit, delete icons |
| `.text-link` | Inline text link | "clear", "edit", "view all" |
| `.tog` | Toggle option | Build/break, on/off toggles |
| `.fopt` / `.dopt` | Frequency/day option | Day-of-week, frequency selectors |

**Do:** Use one of these classes on every `<button>`.
**Don't:** Create a new button class with custom padding/font-size/border-radius.
**Don't:** Put `padding`, `font-size`, or `border-radius` in inline `style=""` on buttons.

### Cards

| Class | Description |
|-------|-------------|
| `.card` | Standard card container (18px radius, subtle shadow, hover lift) |
| `.card:hover` | Darker border, medium shadow, -1px translateY |

**Do:** Use `.card` for all elevated content containers.
**Don't:** Create a new container class with custom border-radius/shadow.

### Forms & Inputs

| Class | Description |
|-------|-------------|
| `.field` | Text input/textarea wrapper (full-width, subtle border, 12px radius) |
| `.field input` | Standard text/search input (8px 12px padding, green focus ring) |
| `.field select` | Dropdown select (custom chevron, green focus ring) |
| `.input-date` | Date input (base class for date pickers) |
| `.input-date-compact` | Compact date input (154px min-width, 8px 11px padding) |
| `.chk` | Circular checkbox (22×22, green when `.on`) |
| `.sqchk` | Square checkbox (18×18, green when `.on`) |

**Do:** Use `.field` wrapper + `.field input` for all text/search inputs.
**Do:** Use `.input-date.input-date-compact` for date pickers.
**Don't:** Create custom input classes with different padding/border-radius.
**Don't:** Put `padding`, `font-size`, or `border-radius` in inline `style=""` on inputs.

### Search Bars

All search inputs follow the `.field input` pattern:
```html
<input type="search" class="entries-search-input" placeholder="Search..." />
```
They inherit `.field` styles from the parent or directly apply them. Every search input uses:
- `padding: 8px 12px`
- `border-radius: 12px` (from `.field`)
- Green focus ring: `border-color: var(--g400)` + `box-shadow: 0 0 0 3px var(--g400-a20)`

**Don't:** Create a new search input class with different padding or border-radius.

### Pills & Badges

| Class | Description |
|-------|-------------|
| `.badge` | Small status badge (10px font, 4px 8px padding, pill radius) |
| `.pchip` | Person chip (avatar + name, 20px border-radius) |
| `.person-chip` | Dynamic person chip (colored avatar, inline display) |
| `.rbtn.on` | Active filter pill (bg3, bold, subtle shadow) |

**Do:** Use `.badge` for status indicators, `.pchip` for person references.
**Don't:** Create a new pill/chip class with custom border-radius.

### Modals & Overlays

| Class | Description |
|-------|-------------|
| `.modal-bg` | Full-screen backdrop (fixed, z-100, rgba black + blur) |
| `.modal-box` | Modal content container (max-width 620px, 24px padding) |

Modals use two animations:
- `modalFadeIn` (150ms) for backdrop
- `modalSlideUp` (200ms) for content box

**Do:** Use `.modal-bg` + `.modal-box` for all modal dialogs.
**Don't:** Create custom overlay classes with different z-index or backdrop.

### Section Labels

| Class | Description |
|-------|-------------|
| `.sec-label` | ALL CAPS section divider (10px, 0.12em letter-spacing) |
| `.field-label` | Form field label (10px, uppercase, inside `.field`) |
| `.sidebar-section-label` | Sidebar section (10px, 700 weight, 0.14em spacing) |

### Layout

| Class | Description |
|-------|-------------|
| `.row` | Flex row with gap and padding |
| `.nav-inner` | Navigation container |
| `.day-nav-date-cluster` | Day navigation (date picker + arrows) |

## Patterns & Rules

### Section Labels
- Use ALL CAPS with `letter-spacing: 0.08em` for section dividers
- Use Title Case for card titles and headings
- Never mix casing patterns within the same component type

### Hover States
All interactive elements must have hover transitions:
```css
transition: background 0.12s ease, border-color 0.12s ease;
```

### Dark Mode
All colors auto-invert via `@media (prefers-color-scheme: dark)`.
Never hardcode `#fff` for backgrounds — use `var(--bg3)`.
`#fff` is acceptable only for text on colored buttons (`color: #fff`).

### Accessibility
- All interactive elements need `cursor: pointer`
- Focus states use `--shadow-focus` or `--shadow-focus-strong`
- `@media (prefers-reduced-motion)` disables all transitions
- svelte-check enforces a11y rules (alt text, ARIA, roles)

## Enforcement

| Check | Command | CI? | What it catches |
|-------|---------|-----|-----------------|
| TypeScript + Svelte | `npm run check` | ✅ | Type errors, a11y warnings |
| Design tokens | `npm run check:tokens` | ✅ | Hardcoded font-size, spacing, radius |
| Component patterns | `npm run check:tokens` | ✅ | Inline hardcoded layout on form elements |
| Colors (opt-in) | `npm run check:tokens -- --colors` | ❌ | Hardcoded hex colors |
| ESLint + Svelte rules | `npm run lint` | via pre-commit | button-has-type, no-target-blank |
| Prettier formatting | `npm run format:check` | via pre-commit | Code style |

### Adding New Components

1. **Use existing classes first** — `.btnp`, `.btns`, `.card`, `.field`, `.rbtn`, `.badge`, etc.
2. **Use CSS variable tokens** — never hardcode px or hex values in `.svelte` files
3. **No inline layout styles on interactive elements** — don't put `padding`, `font-size`, `border-radius`, `margin`, or `gap` with px values in `style=""` on `<input>`, `<button>`, `<select>`, or `<textarea>`
4. **Run `npm run check:tokens`** before committing — it checks tokens AND component patterns
5. **New interactive elements need**: hover state, focus ring, `cursor: pointer`, and `prefers-reduced-motion` support
6. **New modal?** Use `.modal-bg` + `.modal-box` — don't create a custom overlay
7. **New search bar?** Use `.field input` styling — don't create a custom input class
8. **New pill/badge?** Use `.badge` or `.rbtn` — don't create a custom pill class
9. **New date picker?** Use `.input-date.input-date-compact` — don't create a custom date class

---

## Stat Strip Pattern

Multi-cell stat strips use a **flex border pattern** — one outer border, inner cells divided by `border-right`:

```svelte
<div class="ca-stats-strip">
  <div class="ca-stat-cell"><Stat value={n} label="Label" /></div>
  <div class="ca-stat-cell"><Stat value={n} label="Label" /></div>
</div>
```

```css
.ca-stats-strip {
  display: flex;
  border: 1px solid var(--bd);
  border-radius: var(--radius-card);
  overflow: hidden;
}
.ca-stat-cell {
  flex: 1;
  padding: var(--space-3) var(--space-4);
  border-right: 1px solid var(--bd);
}
.ca-stat-cell:last-child { border-right: none; }
```

**Never** wrap each stat cell in a `<Card>` component — this creates double borders and inconsistent spacing.

---

## Toggle Button Pattern

Segmented toggle buttons (like "Month / Year" selectors) use the global `.rbtn` class from `app.css`. Never add scoped `.rbtn` CSS to individual pages.

```svelte
<button type="button" class="rbtn" class:on={scope === 'month'} onclick={() => scope = 'month'}>Month</button>
```

For headings next to toggle buttons, add `style:font-family="var(--sf)"` as a Svelte directive — **never** add `font-family: var(--sf)` inside a scoped `<style>` block (it will be flagged as a rogue font).

---

## Empty State Pattern

Chart areas with no data use an inline SVG bars icon — **never** use the 📊 emoji:

```svelte
<div class="in-chart-area in-chart-area--empty">
  <svg class="in-empty-icon" width="32" height="28" viewBox="0 0 32 28" fill="none" aria-hidden="true">
    <rect x="0" y="14" width="6" height="14" rx="2" fill="currentColor" opacity=".35"/>
    <rect x="9" y="7" width="6" height="21" rx="2" fill="currentColor" opacity=".55"/>
    <rect x="18" y="0" width="6" height="28" rx="2" fill="currentColor" opacity=".75"/>
    <rect x="27" y="10" width="6" height="18" rx="2" fill="currentColor" opacity=".55"/>
  </svg>
  No data yet. Start logging to see patterns.
</div>
```

Note: `rx="2"` in SVG attributes is fine — it is **not** a CSS `border-radius` and won't be flagged.

---

## Anti-Patterns

| ❌ Don't | ✅ Do instead |
|---|---|
| `<Card padding={16}><Stat …/></Card>` in a strip | `<div class="ca-stat-cell"><Stat …/></div>` |
| `font-family: var(--sf)` in scoped `<style>` | `style:font-family="var(--sf)"` directive |
| `border-radius: 8px` | `border-radius: var(--radius-card)` |
| `📊` emoji in chart empty states | Inline SVG bars icon (see above) |
| Nested `<Card>` inside `<Card>` | Flat structure with border-bottom or gap |
| `gap: var(--space-4)` on dashboard grids | `gap: var(--space-2-5)` for compressed layouts |
