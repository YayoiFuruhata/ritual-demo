/**
 * People vCard import — pure engine (no DOM, storage, or global state).
 * Ported from contacts-import-pure.js to TypeScript ES module.
 * Spec: docs/plans/people-vcard-import.md (§B, §E, §F, §H, §I, §K, §L, §M).
 *
 * Matcher tie-break (§F): multiple existing rows with same canonical name —
 * prefer birthday match when both set; else lexicographically smallest id;
 * else shortest name string.
 */

// ─── Types ───────────────────────────────────────────────────────────────────

export interface VcardLimits {
	MAX_FILE_BYTES: number;
	MAX_CARDS: number;
	MAX_LINE_CHARS: number;
	PARSE_YIELD_EVERY: number;
	MAX_WARNINGS: number;
}

export interface ParseLimitsHit {
	cardsTruncated: boolean;
	lineTooLong: boolean;
	rawRemaining?: number;
}

export interface VcardCandidate {
	candidateIndex: number;
	displayName: string;
	org: string;
	birthday: string;
	birthdayReasons: string[];
	importable: boolean;
	reasons: string[];
	encodingFlags: Record<string, string>;
}

export interface ParseVcfResult {
	ok: true;
	candidates: VcardCandidate[];
	warnings: string[];
	limits: ParseLimitsHit;
	rawCardCount: number;
}

export interface ParseOptions {
	onProgress?: (done: number, total: number) => void;
}

export interface PreflightSummary {
	totalCandidates: number;
	importableCount: number;
	notSelectedCount: number;
	skippedParseCount: number;
	limitsCardsTruncated: boolean;
}

export interface ImportToggles {
	importNames: boolean;
	importBirthdays: boolean;
	importOrgTags: boolean;
}

export interface ImportDecision {
	action: 'create' | 'update' | 'skip';
	targetId?: string;
}

export type ImportDecisions = Record<number, ImportDecision>;

export interface PersonSkeleton {
	id: string;
	name: string;
	relation: string;
	color: string;
	relCat: string;
	tags: string;
	contactGoal: string;
	seeGoal: string;
	birthday: string;
	anniversary: string;
	firstMet: string;
	lastSeen: string;
	lastContacted: string;
	metThrough: string;
	[key: string]: unknown;
}

export interface ImportOperation {
	type: 'create' | 'update' | 'skip';
	candidateIndex: number;
	candidate?: VcardCandidate;
	toggles?: ImportToggles;
	targetId?: string;
}

export interface ImportPlan {
	operations: ImportOperation[];
	toggles: ImportToggles;
	pcols: string[];
}

export interface ImportStats {
	created: number;
	updated: number;
	skipped: number;
}

export interface ApplyImportResult {
	people: PersonSkeleton[];
	stats: ImportStats;
}

export interface ApplyImportDeps {
	generateId?: () => string;
	clampBirthdayYearNotFuture?: (v: string) => string;
}

// ─── Constants ───────────────────────────────────────────────────────────────

export const LIMITS: VcardLimits = {
	MAX_FILE_BYTES: 12 * 1024 * 1024,
	MAX_CARDS: 8000,
	MAX_LINE_CHARS: 16384,
	PARSE_YIELD_EVERY: 200,
	MAX_WARNINGS: 400
};

// ─── Internal helpers ────────────────────────────────────────────────────────

function pad2(n: number): string {
	return String(n).padStart(2, '0');
}

function isDateKey(s: unknown): s is string {
	return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

function clampDayOfMonth(year: number, month: number, day: number): number {
	const last = new Date(year, month + 1, 0).getDate();
	return Math.min(day, last);
}

function parseBirthday(bdayStr: string): Date | null {
	if (!isDateKey(bdayStr)) return null;
	const dt = new Date(bdayStr + 'T12:00:00');
	return isNaN(dt.getTime()) ? null : dt;
}

function pushWarning(warnings: string[], msg: string): void {
	if (warnings.length >= LIMITS.MAX_WARNINGS) return;
	warnings.push(msg);
}

function unfoldVCardLines(rawText: string): {
	ok: boolean;
	lines: string[];
	warnings: string[];
	lineTooLong: boolean;
} {
	let text = String(rawText == null ? '' : rawText)
		.replace(/\r\n/g, '\n')
		.replace(/\r/g, '\n');
	if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
	const rawLines = text.split('\n');
	const warnings: string[] = [];
	let lineTooLong = false;

	for (let i = 0; i < rawLines.length; i++) {
		if (rawLines[i].length > LIMITS.MAX_LINE_CHARS) {
			lineTooLong = true;
			pushWarning(warnings, 'line_too_long');
			rawLines[i] = rawLines[i].slice(0, LIMITS.MAX_LINE_CHARS);
		}
	}

	const lines: string[] = [];
	for (let i = 0; i < rawLines.length; i++) {
		const ln = rawLines[i];
		if (!ln.length) {
			lines.push('');
			continue;
		}
		const c0 = ln.charAt(0);
		if ((c0 === ' ' || c0 === '\t') && lines.length) {
			lines[lines.length - 1] += ln.substr(1);
		} else {
			lines.push(ln);
		}
	}

	for (let i = 0; i < lines.length; i++) {
		if (lines[i].length > LIMITS.MAX_LINE_CHARS) {
			lineTooLong = true;
			pushWarning(warnings, 'line_too_long');
			lines[i] = lines[i].slice(0, LIMITS.MAX_LINE_CHARS);
		}
	}

	return { ok: true, lines, warnings, lineTooLong };
}

/** RFC 6350 backslash escapes in property values. */
function decodeVCardValue(value: string): string {
	const s = String(value == null ? '' : value);
	let out = '';
	for (let i = 0; i < s.length; i++) {
		if (s.charAt(i) === '\\' && i + 1 < s.length) {
			const n = s.charAt(i + 1);
			if (n === 'n' || n === 'N') {
				out += '\n';
				i++;
				continue;
			}
			if (n === '\\' || n === ',' || n === ';') {
				out += n;
				i++;
				continue;
			}
		}
		out += s.charAt(i);
	}
	return out;
}

function decodeQuotedPrintableBestEffort(raw: string): string | null {
	try {
		const s = String(raw || '').replace(/=\r?\n/g, '');
		return s.replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
	} catch (e) {
		return null;
	}
}

function splitPropName(propPart: string): string {
	const semi = propPart.indexOf(';');
	const base = semi >= 0 ? propPart.slice(0, semi) : propPart;
	const parts = base.split('.');
	return parts[parts.length - 1].toUpperCase();
}

function parseParams(propPart: string): Record<string, string> {
	const params: Record<string, string> = {};
	const semi = propPart.indexOf(';');
	if (semi < 0) return params;
	const rest = propPart.slice(semi + 1);
	const segs = rest.split(';');
	for (const seg of segs) {
		const eq = seg.indexOf('=');
		if (eq < 0) continue;
		const k = seg.slice(0, eq).toUpperCase().trim();
		const v = seg.slice(eq + 1).trim();
		params[k] = v;
	}
	return params;
}

function propertyNeedsQuotedPrintableDecode(propPart: string): boolean {
	const up = propPart.toUpperCase();
	return /ENCODING=QUOTED-PRINTABLE/.test(up) || /ENCODING=QP/.test(up);
}

function extractValue(rawLine: string): string | null {
	const idx = rawLine.indexOf(':');
	if (idx < 0) return null;
	return rawLine.slice(idx + 1);
}

function extractPropPart(rawLine: string): string {
	const idx = rawLine.indexOf(':');
	if (idx < 0) return '';
	return rawLine.slice(0, idx);
}

function composeNameFromN(nValue: string): string {
	const parts = String(nValue || '').split(';');
	const family = (parts[0] || '').trim();
	const given = (parts[1] || '').trim();
	const additional = (parts[2] || '').trim();
	const bits: string[] = [];
	if (given) bits.push(given);
	if (additional) bits.push(additional);
	if (family) bits.push(family);
	return bits.join(' ').replace(/\s+/g, ' ').trim();
}

function normalizeBdayToIso(raw: string): { ok: true; value: string } | { ok: false; reason: string } {
	const v = String(raw || '').trim();
	if (!v) return { ok: false, reason: 'birthday_unparsed' };
	// 380h: handle vCard4 --MMDD and --MM-DD (no year) → store as 0000-MM-DD
	if (/^--\d{4}$/.test(v)) {
		// --MMDD format
		return { ok: true, value: `0000-${v.slice(2, 4)}-${v.slice(4, 6)}` };
	}
	if (/^--\d{2}-\d{2}$/.test(v)) {
		// --MM-DD format
		return { ok: true, value: `0000-${v.slice(2, 4)}-${v.slice(5, 7)}` };
	}
	if (/^\d{8}$/.test(v)) {
		const y = v.slice(0, 4);
		const mo = v.slice(4, 6);
		const d = v.slice(6, 8);
		return { ok: true, value: y + '-' + mo + '-' + d };
	}
	if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
		return { ok: true, value: v };
	}
	const digits = v.replace(/\D/g, '');
	if (digits.length === 8) {
		return {
			ok: true,
			value: digits.slice(0, 4) + '-' + digits.slice(4, 6) + '-' + digits.slice(6, 8)
		};
	}
	return { ok: false, reason: 'birthday_unparsed' };
}

interface RawCandidate {
	candidateIndex: number;
	displayName: string;
	fnLines: string[];
	nLines: string[];
	orgLines: string[];
	bdayLines: string[];
	reasons: string[];
	encodingFlags: Record<string, string>;
}

function emptyCandidate(idx: number): RawCandidate {
	return {
		candidateIndex: idx,
		displayName: '',
		fnLines: [],
		nLines: [],
		orgLines: [],
		bdayLines: [],
		reasons: [],
		encodingFlags: {}
	};
}

function finalizeCandidate(c: RawCandidate, _warnings: string[]): VcardCandidate {
	let displayName = '';
	for (const fn of c.fnLines) {
		const trimmed = String(fn || '').trim();
		if (trimmed) {
			displayName = trimmed;
			break;
		}
	}
	if (!displayName) {
		for (const nLine of c.nLines) {
			const comp = composeNameFromN(nLine);
			if (comp) {
				displayName = comp;
				break;
			}
		}
	}

	const org = c.orgLines.length ? String(c.orgLines[0] || '').trim() : '';

	let birthday = '';
	const birthdayReasons: string[] = [];
	if (c.bdayLines.length) {
		const rawB = String(c.bdayLines[0] || '').trim();
		const nb = normalizeBdayToIso(rawB);
		if (nb.ok) {
			birthday = nb.value;
		} else {
			birthdayReasons.push(nb.reason || 'birthday_unparsed');
		}
	}

	const importable = !!displayName;
	if (!importable) {
		c.reasons.push('name_required');
	}

	return {
		candidateIndex: c.candidateIndex,
		displayName,
		org,
		birthday,
		birthdayReasons,
		importable,
		reasons: c.reasons.slice(),
		encodingFlags: c.encodingFlags
	};
}

function parseCardBlock(blockLines: string[], cardIndex: number, warnings: string[]): VcardCandidate {
	const c = emptyCandidate(cardIndex);
	for (const rawLine of blockLines) {
		if (!rawLine || rawLine.charAt(0) === '#') continue;
		const propPart = extractPropPart(rawLine);
		if (!propPart) continue;
		const upperProp = splitPropName(propPart);
		if (upperProp === 'BEGIN' || upperProp === 'END' || upperProp === 'VERSION') continue;

		const valueRaw = extractValue(rawLine);
		if (valueRaw == null) continue;

		let decoded = decodeVCardValue(valueRaw);

		if (propertyNeedsQuotedPrintableDecode(propPart)) {
			const qp = decodeQuotedPrintableBestEffort(decoded);
			if (qp == null) {
				c.encodingFlags[upperProp] = 'encoding_unsupported';
				pushWarning(warnings, 'quoted_printable_fail:' + upperProp);
				decoded = decoded.replace(/=\r?\n/g, '');
			} else {
				decoded = qp;
			}
		}

		if (upperProp === 'FN') {
			c.fnLines.push(decoded);
		} else if (upperProp === 'N') {
			c.nLines.push(decoded);
		} else if (upperProp === 'ORG') {
			c.orgLines.push(decoded);
		} else if (upperProp === 'BDAY') {
			c.bdayLines.push(decoded);
		}
	}
	return finalizeCandidate(c, warnings);
}

function splitIntoCardLineGroups(lines: string[]): string[][] {
	const groups: string[][] = [];
	let cur: string[] | null = null;
	for (const ln of lines) {
		const propPart = extractPropPart(ln);
		const name = splitPropName(propPart);
		if (name === 'BEGIN' && /VCARD/i.test(String(extractValue(ln) || ''))) {
			cur = [];
			continue;
		}
		if (name === 'END' && /VCARD/i.test(String(extractValue(ln) || ''))) {
			if (cur) groups.push(cur);
			cur = null;
			continue;
		}
		if (cur) cur.push(ln);
	}
	return groups;
}

function defaultPcCols(): string[] {
	return ['#378ADD', '#7F77DD', '#D4537E', '#639922', '#D85A30', '#1D9E75', '#BA7517'];
}

function shallowClonePeople(people: PersonSkeleton[]): PersonSkeleton[] {
	return (people || []).map((p) => ({ ...p }));
}

function findPersonById(arr: PersonSkeleton[], id: string): PersonSkeleton | null {
	for (const p of arr) {
		if (p && p.id === id) return p;
	}
	return null;
}

// ─── Exported functions ──────────────────────────────────────────────────────

/** Same behavior as people-helpers / form (year cannot be in the future). */
export function clampBirthdayYearNotFuture(v: string): string {
	if (!v || !isDateKey(v)) return '';
	const dt = parseBirthday(v);
	if (!dt) return '';
	const curYear = new Date().getFullYear();
	const y = dt.getFullYear();
	if (y <= curYear) return v;
	const month = dt.getMonth();
	const day = dt.getDate();
	const dayClamped = clampDayOfMonth(curYear, month, day);
	return curYear + '-' + pad2(month + 1) + '-' + pad2(dayClamped);
}

export function canonicalizeName(name: string): string {
	return String(name || '')
		.normalize('NFKC')
		.replace(/\s+/g, ' ')
		.trim()
		.toLowerCase();
}

/**
 * §F — deterministic tie-break when multiple existing people share canonical name.
 * Sort key: (birthdayMatch desc), id asc, name length asc, name asc.
 */
export function findDuplicateMatch(
	people: PersonSkeleton[],
	importedCanonicalName: string,
	importedBirthday: string
): PersonSkeleton | null {
	if (!importedCanonicalName) return null;
	const list = (people || []).filter(
		(p) => p && canonicalizeName(p.name as string) === importedCanonicalName
	);
	if (!list.length) return null;
	if (list.length === 1) return list[0];

	const ib = importedBirthday && isDateKey(importedBirthday) ? importedBirthday : '';

	function score(p: PersonSkeleton): [number, string, number, string] {
		const pb = p.birthday && isDateKey(p.birthday as string) ? (p.birthday as string) : '';
		const birthdayMatch = ib && pb && ib === pb ? 0 : 1;
		const idStr = String(p.id || '');
		const nm = String(p.name || '');
		return [birthdayMatch, idStr, nm.length, nm];
	}

	list.sort((a, b) => {
		const sa = score(a);
		const sb = score(b);
		for (let i = 0; i < sa.length; i++) {
			if (sa[i] < sb[i]) return -1;
			if (sa[i] > sb[i]) return 1;
		}
		return 0;
	});
	return list[0];
}

function splitTagsComma(s: string): string[] {
	if (!s) return [];
	return String(s)
		.split(',')
		.map((t) => t.trim())
		.filter(Boolean);
}

/** §K — ORG tokenized on comma/semicolon; case-insensitive dedupe; first-seen wins. */
export function tokenizeOrg(orgStr: string): string[] {
	if (!orgStr) return [];
	return String(orgStr)
		.split(/[,;]/)
		.map((t) => t.trim())
		.filter(Boolean);
}

export function mergeTags(existingStr: string, orgTokens: string[]): string {
	const seen: Record<string, boolean> = Object.create(null);
	const out: string[] = [];

	function add(t: string): void {
		if (!t) return;
		const k = t.toLocaleLowerCase();
		if (seen[k]) return;
		seen[k] = true;
		out.push(t);
	}

	splitTagsComma(existingStr).forEach(add);
	(orgTokens || []).forEach((t) => {
		const k = t.toLocaleLowerCase();
		if (seen[k]) return;
		seen[k] = true;
		out.push(t);
	});

	return out.join(', ');
}

/**
 * Parse .vcf text into candidates. options.onProgress(processedCards, totalCards) optional.
 */
export function parseVcf(text: string, options?: ParseOptions): ParseVcfResult {
	const opts = options || {};
	let warnings: string[] = [];
	const unfolded = unfoldVCardLines(text);
	warnings = unfolded.warnings || warnings;
	const lines = unfolded.lines;
	const groups = splitIntoCardLineGroups(lines);
	const total = groups.length;
	const candidates: VcardCandidate[] = [];
	const limitsHit: ParseLimitsHit = {
		cardsTruncated: false,
		lineTooLong: unfolded.lineTooLong === true
	};
	const maxCards = LIMITS.MAX_CARDS;

	for (let g = 0; g < groups.length; g++) {
		if (g >= maxCards) {
			limitsHit.cardsTruncated = true;
			limitsHit.rawRemaining = Math.max(0, groups.length - maxCards);
			pushWarning(warnings, 'limits_cards_exceeded');
			break;
		}
		const cand = parseCardBlock(groups[g], g, warnings);
		candidates.push(cand);
		if (typeof opts.onProgress === 'function' && (g + 1) % LIMITS.PARSE_YIELD_EVERY === 0) {
			opts.onProgress(g + 1, Math.min(total, maxCards));
		}
	}

	return {
		ok: true,
		candidates,
		warnings,
		limits: limitsHit,
		rawCardCount: groups.length
	};
}

/**
 * Same as parseVcf but yields between batches so the tab stays responsive on large exports.
 * Returns a Promise. Uses setTimeout(0) between batches of PARSE_YIELD_EVERY cards.
 */
export function parseVcfAsync(text: string, options?: ParseOptions): Promise<ParseVcfResult> {
	const opts = options || {};
	return new Promise((resolve) => {
		let warnings: string[] = [];
		const unfolded = unfoldVCardLines(text);
		warnings = unfolded.warnings || warnings;
		const lines = unfolded.lines;
		const groups = splitIntoCardLineGroups(lines);
		const candidates: VcardCandidate[] = [];
		const limitsHit: ParseLimitsHit = {
			cardsTruncated: false,
			lineTooLong: unfolded.lineTooLong === true,
			rawRemaining: 0
		};
		const maxCards = LIMITS.MAX_CARDS;
		let g = 0;

		function runBatch(): void {
			const batchEnd = Math.min(g + LIMITS.PARSE_YIELD_EVERY, groups.length, maxCards);
			for (; g < batchEnd; g++) {
				const cand = parseCardBlock(groups[g], g, warnings);
				candidates.push(cand);
			}
			if (typeof opts.onProgress === 'function') {
				opts.onProgress(
					Math.min(g, groups.length, maxCards),
					Math.min(groups.length, maxCards)
				);
			}
			if (g >= groups.length) {
				resolve({
					ok: true,
					candidates,
					warnings,
					limits: limitsHit,
					rawCardCount: groups.length
				});
				return;
			}
			if (g >= maxCards) {
				limitsHit.cardsTruncated = true;
				limitsHit.rawRemaining = Math.max(0, groups.length - maxCards);
				pushWarning(warnings, 'limits_cards_exceeded');
				resolve({
					ok: true,
					candidates,
					warnings,
					limits: limitsHit,
					rawCardCount: groups.length
				});
				return;
			}
			setTimeout(runBatch, 0);
		}
		setTimeout(runBatch, 0);
	});
}

export function buildPreflightSummary(
	candidates: VcardCandidate[],
	included: boolean[],
	limits: ParseLimitsHit | null
): PreflightSummary {
	const list = candidates || [];
	const inc = included || [];
	let notSelectedCount = 0;
	let skippedParseCount = 0;
	let importableCount = 0;

	for (let i = 0; i < list.length; i++) {
		const cd = list[i];
		if (cd.importable) importableCount++;
		if (cd.importable && inc[i] === false) notSelectedCount++;
		if (!cd.importable) skippedParseCount++;
	}
	if (limits && limits.cardsTruncated) {
		skippedParseCount += Math.max(0, limits.rawRemaining || 0);
	}
	return {
		totalCandidates: list.length,
		importableCount,
		notSelectedCount,
		skippedParseCount,
		limitsCardsTruncated: !!(limits && limits.cardsTruncated)
	};
}

export function countDuplicateRows(
	candidates: VcardCandidate[],
	people: PersonSkeleton[],
	included: boolean[]
): number {
	let dup = 0;
	for (let i = 0; i < candidates.length; i++) {
		if (included[i] === false) continue;
		const c = candidates[i];
		if (!c.importable) continue;
		const can = canonicalizeName(c.displayName);
		const m = findDuplicateMatch(people, can, c.birthday);
		if (m) dup++;
	}
	return dup;
}

export function newPersonSkeleton(id: string, pcols?: string[]): PersonSkeleton {
	const cols = pcols && pcols.length ? pcols : defaultPcCols();
	return {
		id,
		name: '',
		relation: '',
		color: cols[0],
		relCat: '',
		tags: '',
		contactGoal: '',
		seeGoal: '',
		birthday: '',
		anniversary: '',
		firstMet: '',
		lastSeen: '',
		lastContacted: '',
		metThrough: ''
	};
}

/**
 * decisions: { candidateIndex: { action: 'create'|'update'|'skip', targetId?: string } }
 * toggles: { importNames, importBirthdays, importOrgTags }
 */
export function buildImportPlan(
	candidates: VcardCandidate[],
	people: PersonSkeleton[],
	included: boolean[],
	toggles: ImportToggles,
	decisions: ImportDecisions,
	pcols?: string[]
): ImportPlan {
	const peopleArr = people || [];
	const inc = included || [];
	const t = toggles || ({} as ImportToggles);
	const dec = decisions || {};
	const ops: ImportOperation[] = [];

	for (let i = 0; i < candidates.length; i++) {
		if (inc[i] === false) continue;
		const cand = candidates[i];
		if (!cand.importable) continue;
		const canName = canonicalizeName(cand.displayName);
		const match = findDuplicateMatch(peopleArr, canName, cand.birthday);
		const d = dec[i] || ({} as ImportDecision);
		let action: string = d.action || '';
		if (!action) {
			action = match ? 'update' : 'create';
		}
		if (action === 'skip') {
			ops.push({ type: 'skip', candidateIndex: i });
			continue;
		}
		if (action === 'create') {
			ops.push({ type: 'create', candidateIndex: i, candidate: cand, toggles: t });
			continue;
		}
		if (action === 'update') {
			const tid = d.targetId || (match && match.id) || '';
			if (!tid) {
				ops.push({ type: 'create', candidateIndex: i, candidate: cand, toggles: t });
				continue;
			}
			ops.push({ type: 'update', candidateIndex: i, targetId: tid, candidate: cand, toggles: t });
		}
	}

	return { operations: ops, toggles: t, pcols: pcols || defaultPcCols() };
}

export function applyImportPlan(
	people: PersonSkeleton[],
	plan: ImportPlan,
	deps?: ApplyImportDeps
): ApplyImportResult {
	const d = deps || {};
	let idSeq = 0;
	const genId =
		d.generateId ||
		function () {
			idSeq++;
			return (
				'p' +
				Date.now().toString(36) +
				'_' +
				idSeq.toString(36) +
				'_' +
				Math.random().toString(36).slice(2, 8)
			);
		};
	const clampB = d.clampBirthdayYearNotFuture || clampBirthdayYearNotFuture;

	const next = shallowClonePeople(people);
	let created = 0;
	let updated = 0;
	let skipped = 0;
	const ops = plan.operations || [];

	for (const op of ops) {
		if (op.type === 'skip') {
			skipped++;
			continue;
		}
		const cand = op.candidate!;
		const tg = op.toggles || plan.toggles || ({} as ImportToggles);
		const orgTok = tokenizeOrg(cand.org);

		if (op.type === 'create') {
			const np = newPersonSkeleton(genId(), plan.pcols);
			// Name always comes from candidate (importNames controls update behavior, not create)
			np.name = cand.displayName.trim();
			if (tg.importBirthdays && cand.birthday) np.birthday = clampB(cand.birthday);
			if (tg.importOrgTags && orgTok.length) {
				np.tags = mergeTags('', orgTok);
			}
			if (!String(np.name || '').trim()) {
				throw new Error('contacts_import: create without name');
			}
			next.push(np);
			created++;
			continue;
		}
		if (op.type === 'update') {
			const pid = op.targetId!;
			const ep = findPersonById(next, pid);
			if (!ep) {
				throw new Error('contacts_import: missing person ' + pid);
			}
			if (tg.importNames !== false) ep.name = cand.displayName.trim();
			if (tg.importBirthdays && cand.birthday) ep.birthday = clampB(cand.birthday);
			if (tg.importOrgTags && orgTok.length) {
				ep.tags = mergeTags((ep.tags as string) || '', orgTok);
			}
			updated++;
		}
	}

	return {
		people: next,
		stats: { created, updated, skipped }
	};
}

/** Test helper: stable JSON for comparing people arrays. */
export function hashPeopleJson(people: PersonSkeleton[]): string {
	const rows = (people || []).map((p) => ({
		id: p.id,
		name: p.name,
		birthday: p.birthday || '',
		tags: p.tags || ''
	}));
	rows.sort((a, b) => String(a.id).localeCompare(String(b.id)));
	return JSON.stringify(rows);
}
