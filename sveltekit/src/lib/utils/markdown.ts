import DOMPurify from 'isomorphic-dompurify';
import { marked } from 'marked';

marked.setOptions({
	gfm: true,
	breaks: false
});

export function renderMarkdown(raw: string): string {
	const source = raw.trim();
	if (!source) return '';
	const unsafe = marked.parse(source, { async: false });
	return DOMPurify.sanitize(unsafe, {
		USE_PROFILES: { html: true },
		FORBID_TAGS: ['style', 'script'],
		FORBID_ATTR: ['onerror', 'onload', 'style']
	});
}

/**
 * Renders dossier markdown with enhanced visual treatments for
 * AI-generated content patterns:
 *
 * - `> 📎 Sources: …`  → `.dossier-sources-callout` chip row
 * - `- **Green flags:** …`  → `.li-flag-green` with green left border
 * - `- **Red flags:** …`   → `.li-flag-red` with red left border
 * - `### ATS Keywords` + following paragraph → pill chip badges
 * - `Fit score: N/10` paragraph → styled score display
 * - `<p>Action: …` → `.dossier-action-callout` directive block
 * - `<li>Label: value` → `.fact-label` + `.fact-value` styled pair
 * - `<h3>…</h3>` within sections → updated to use existing h3 styling
 */
export function renderDossierMarkdown(raw: string): string {
	const html = renderMarkdown(raw);
	if (!html) return html;

	return (
		html
			// ── 1. Sources callout ───────────────────────────────────────────────
			// Matches: <blockquote><p>📎 Sources: …</p></blockquote>
			.replace(
				/<blockquote>\s*<p>📎\s*Sources:([\s\S]*?)<\/p>\s*<\/blockquote>/gi,
				'<div class="dossier-sources-callout"><span class="dossier-sources-callout__icon" aria-hidden="true">📎</span><span class="dossier-sources-callout__text">Sources:$1</span></div>'
			)

			// ── 2. Green flags list items ────────────────────────────────────────
			.replace(/<li><strong>(Green flags[^<]*)<\/strong>/gi, '<li class="li-flag-green"><strong>$1</strong>')

			// ── 3. Red flags list items ──────────────────────────────────────────
			.replace(/<li><strong>(Red flags[^<]*)<\/strong>/gi, '<li class="li-flag-red"><strong>$1</strong>')

			// ── 4. ATS Keywords subsection → chip badges ─────────────────────────
			// Matches <h3>ATS Keywords</h3> followed immediately by a <p>…</p>
			.replace(
				/(<h3[^>]*>ATS Keywords<\/h3>\s*<p>)([\s\S]*?)(<\/p>)/gi,
				(_full, before, inner, close) => {
					const chips = inner
						.split(',')
						.map((k: string) => k.trim())
						.filter(Boolean)
						.map((k: string) => `<span class="ats-chip">${k}</span>`)
						.join('');
					return `${before.replace('<p>', '<p class="ats-keywords-list">')}${chips}${close}`;
				}
			)

			// ── 5. Fit score line ────────────────────────────────────────────────
			// Matches: <p>Fit score: 7/10 …</p>  (number can be decimal)
			.replace(
				/<p>(Fit score:\s*)(\d+(?:\.\d+)?)(\/\d+)(.*?)<\/p>/gi,
				'<p class="dossier-fit-score-line"><span class="dossier-fit-score-line__label">Fit score</span><span class="dossier-fit-score-line__value">$2</span><span class="dossier-fit-score-line__denom">$3</span>$4</p>'
			)
			// ── 6. Action callout ────────────────────────────────────────────────────
			// Matches: <p>Action: …</p> — the directive element in Quick Evaluation
			.replace(
				/<p>(Action:)/gi,
				'<p class="dossier-action-callout">$1'
			)

			// ── 7. Fact-label:value in list items ───────────────────────────────
			// Matches: <li>Label: value</li> colon-separated pairs; excludes URLs
			.replace(
				/<li>([A-Za-z][A-Za-z\s/\-]{1,30}):\s(?!\/\/)((?:(?!<\/li>)[\s\S])*?)<\/li>/g,
				'<li><span class="fact-label">$1:</span> <span class="fact-value">$2</span></li>'
			)
	);
}
