<script lang="ts">
import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import { page } from '$app/stores';
import { appState, uiState } from '$lib/stores';
import type { JournalEntry, Letter, Person } from '$lib/types';
import Button from '$lib/components/ui/Button.svelte';
import Card from '$lib/components/ui/Card.svelte';
import CardHead from '$lib/components/ui/CardHead.svelte';
import Input from '$lib/components/ui/Input.svelte';
import Modal from '$lib/components/ui/Modal.svelte';
import SectionLabel from '$lib/components/ui/SectionLabel.svelte';
import Tabs from '$lib/components/ui/Tabs.svelte';

const JOURNAL_TABS = [
	{ id: 'entries', label: 'Entries' },
	{ id: 'letters', label: 'Letters' }
];

type JournalSubtab = 'entries' | 'letters';
type LetterType = 'handwritten' | 'card' | 'text' | 'email' | 'other';
type LetterSortKey = 'newest' | 'oldest' | 'person-az' | 'recently-added';
type LegacyLetter = Letter & { createdAt?: number };
type LegacyLetterWithArchive = LegacyLetter & { archivedAt?: string };
type LegacyPerson = Person & { relation?: string; letters?: LegacyLetter[] };
type LetterArchiveRow = { person: LegacyPerson; letter: LegacyLetter; date: string; createdAt: number };

interface EntryFormState {
id: string | null;
date: string;
prompt: string;
text: string;
tags: string;
peopleIds: string[];
}

interface LetterFormState {
id: string | null;
personId: string;
personSearch: string;
date: string;
occasion: string;
type: LetterType;
typeNote: string;
text: string;
direction: 'sent' | 'received';
}

type JournalEntryWithArchive = JournalEntry & { archivedAt?: string };


const LETTER_TYPES: Array<{ value: LetterType; label: string }> = [
{ value: 'handwritten', label: 'Handwritten' },
{ value: 'card', label: 'Card' },
{ value: 'text', label: 'Text' },
{ value: 'email', label: 'Email' },
{ value: 'other', label: 'Other' }
];
const LETTER_SORTS: Array<{ value: LetterSortKey; label: string }> = [
{ value: 'newest', label: 'Newest first' },
{ value: 'oldest', label: 'Oldest first' },
{ value: 'person-az', label: 'Person A-Z' },
{ value: 'recently-added', label: 'Recently saved' }
];

const journalEntries = $derived(appState.journal);
const people = $derived(appState.people as unknown as LegacyPerson[]);
const currentSubtab = $derived<JournalSubtab>(
	$page.url.searchParams.get('subtab') === 'letters' ? 'letters' : 'entries'
);
const sortedPeople = $derived.by(() => [...people].sort((a, b) => (a.name || '').localeCompare(b.name || '')));
const relationshipCategories = $derived.by(() => {
const seen = new Set<string>();
const values: string[] = [];
for (const person of people) {
const relCat = (person.relCat || '').trim();
if (!relCat || seen.has(relCat)) continue;
seen.add(relCat);
values.push(relCat);
}
return values.sort((a, b) => a.localeCompare(b));
});
function isLetterArchived(letter: LegacyLetter): boolean {
	return !!(letter as LegacyLetterWithArchive).archivedAt;
}

function buildLetterRows(includeArchived: boolean): LetterArchiveRow[] {
	const rows: LetterArchiveRow[] = [];
	for (const person of people) {
		for (const letter of getLetters(person)) {
			if (!(letter.text || '').trim()) continue;
			if (isLetterArchived(letter) !== includeArchived) continue;
			rows.push({
				person,
				letter,
				date: letter.date || '',
				createdAt: letter.createdAt ?? 0
			});
		}
	}
	return rows;
}

const archiveRows = $derived.by(() => buildLetterRows(false));
const archivedLetterRows = $derived.by(() =>
	[...buildLetterRows(true)].sort((a, b) => {
		if (a.date && b.date && a.date !== b.date) return b.date.localeCompare(a.date);
		return b.createdAt - a.createdAt;
	})
);

// State variables - declared before derived that uses them
let entryForm = $state(createEmptyEntryForm());
let showEntryComposer = $state(false);
let entryBrowseDate = $state('');
let entrySearch = $state('');
let selectedEntryId = $state<string | null>(null);
let entryPeopleQuery = $state('');
let letterArchiveSearch = $state('');
let letterSort = $state<LetterSortKey>('newest');
let letterFilterType = $state('');
let letterFilterRelCat = $state('');
let letterFilterPersonId = $state('');
let showLetterFilters = $state(false);
let letterModalOpen = $state(false);
let personPickerOpen = $state(false);
let letterForm = $state(createEmptyLetterForm());
let archiveEntryId = $state<string | null>(null);
let journalArchiveUndo = $state<{
	entry: JournalEntry;
	timer: ReturnType<typeof setTimeout> | null;
} | null>(null);
let archiveLetterRef = $state<{ personId: string; letterId: string } | null>(null);
let journalLetterArchiveUndo = $state<{
	personId: string;
	letterId: string;
	timer: ReturnType<typeof setTimeout> | null;
} | null>(null);

// ── Letter guidance / Review wording ──────────────────────────────────────
interface GuidanceHit {
	bucket: 'same-person' | 'similar-importance' | 'close-circle';
	score: number;
	personName: string;
	relCat: string;
	snippet: string;
	occasion: string;
}
interface GuidanceResult {
	hasDraft: boolean;
	topHits: GuidanceHit[];
	warnings: string[];
	suggestions: string[];
	grammarNotes: string[];
}
let guidanceResult = $state<GuidanceResult | null>(null);

const LETTER_STOPWORDS: Record<string, true> = {
	the:true,and:true,for:true,with:true,that:true,this:true,have:true,from:true,
	your:true,you:true,are:true,was:true,were:true,will:true,would:true,just:true,
	about:true,into:true,over:true,really:true,very:true,thank:true,thanks:true,
	love:true,dear:true,hope:true,been:true,feel:true,felt:true,much:true,more:true,
	some:true,because:true,when:true,where:true,what:true,then:true,than:true,
	they:true,them:true,their:true,there:true,our:true,out:true,but:true,not:true,
	too:true,also:true,can:true,could:true,should:true,i:true,me:true,my:true,we:true,us:true
};

function safeStr(v: unknown): string { return String(v == null ? '' : v); }
function tokenizeText(text: string): string[] {
	return safeStr(text).toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/)
		.map(t => t.trim()).filter(t => t.length >= 3 && !LETTER_STOPWORDS[t]);
}
function buildNgrams(tokens: string[], n: number): string[] {
	const out: string[] = [];
	for (let i = 0; i <= tokens.length - n; i++) out.push(tokens.slice(i, i + n).join(' '));
	return out;
}
function buildPhraseSet(text: string): Set<string> {
	const t = tokenizeText(text);
	return new Set([...buildNgrams(t, 3), ...buildNgrams(t, 4)]);
}
function jaccardSim(a: Set<string>, b: Set<string>): number {
	if (!a.size || !b.size) return 0;
	let inter = 0;
	for (const k of a) if (b.has(k)) inter++;
	const union = new Set([...a, ...b]).size;
	return union ? inter / union : 0;
}
function relationTier(relCat: string): string {
	const rc = safeStr(relCat);
	if (rc === 'Partner' || rc === 'Family' || rc === 'Close Friend') return 'inner';
	if (rc === 'Friend' || rc === 'Mentor') return 'core';
	return 'extended';
}
function personTagsSet(p: LegacyPerson): Set<string> {
	return new Set(safeStr((p as any).tags).split(',').map((s: string) => s.trim().toLowerCase()).filter(Boolean));
}
function isCloseCirclePeer(target: LegacyPerson, other: LegacyPerson): boolean {
	if (target.id === other.id) return false;
	if ((target as any).metThrough === other.id || (other as any).metThrough === target.id) return true;
	const at = personTagsSet(target), bt = personTagsSet(other);
	for (const t of at) if (bt.has(t)) return true;
	return relationTier(target.relCat || '') === 'inner' && relationTier(other.relCat || '') === 'inner';
}
function letterSnippet(text: string): string {
	const clean = safeStr(text).trim().replace(/\s+/g, ' ');
	return clean.length <= 120 ? clean : clean.slice(0, 117) + '...';
}
function analyzeDraft(): GuidanceResult {
	const text = (letterForm.text || '').trim();
	const textLower = text.toLowerCase();
	const words = text.split(/\s+/).filter(Boolean);
	const sentences = text.split(/[.!?]+/).filter(s => s.trim());
	const firstLine = text.split('\n')[0] || '';
	const draftText = text;
	const draftPhrases = buildPhraseSet(draftText);
	const empty: GuidanceResult = { hasDraft: false, topHits: [], warnings: [], suggestions: [], grammarNotes: [] };
	if (!draftText || !draftPhrases.size) return empty;

	const targetPerson = people.find(p => p.id === letterForm.personId) || null;
	const hits: (GuidanceHit & { _bucket: string })[] = [];
	for (const person of people) {
		if (!person.id) continue;
		for (const letter of getLetters(person)) {
			if (letterForm.id && letter.id === letterForm.id) continue;
			if (isLetterArchived(letter)) continue;
			if (!(letter.text || '').trim()) continue;
			const score = jaccardSim(draftPhrases, buildPhraseSet(letter.text));
			if (score < 0.15) continue;
			let bucket: string;
			if (targetPerson && person.id === targetPerson.id) bucket = 'same-person';
			else if (targetPerson && safeStr(targetPerson.relCat) === safeStr(person.relCat) && safeStr(person.relCat)) bucket = 'similar-importance';
			else if (targetPerson && isCloseCirclePeer(targetPerson, person)) bucket = 'close-circle';
			else continue;
			hits.push({ _bucket: bucket, bucket: bucket as GuidanceHit['bucket'], score, personName: person.name, relCat: person.relCat || '', snippet: letterSnippet(letter.text), occasion: (letter as any).occasion || '' });
		}
	}
	hits.sort((a, b) => b.score - a.score);
	const bucketCounts: Record<string, number> = { 'same-person': 0, 'similar-importance': 0, 'close-circle': 0 };
	const topHits: GuidanceHit[] = [];
	for (const h of hits) { if ((bucketCounts[h._bucket] || 0) < 3) { bucketCounts[h._bucket]++; topHits.push(h); } }

	const warnings: string[] = [];
	if (bucketCounts['same-person']) warnings.push('High overlap with earlier letters to this same person. Consider a fresh opening and memory details.');
	if (bucketCounts['similar-importance']) warnings.push('This wording overlaps with letters sent to people in the same relationship category.');
	if (bucketCounts['close-circle']) warnings.push("This wording overlaps with someone in this person's close circle. Avoid copy-paste warmth among connected friends.");

	const suggestions: string[] = [];
	const push = (s: string) => { if (s && !suggestions.includes(s)) suggestions.push(s); };
	const occasion = (letterForm.occasion || '').trim().toLowerCase();
	const typeNote = (letterForm.typeNote || '').trim().toLowerCase();
	const lType = (letterForm.type || '').trim().toLowerCase();
	const relCat = (targetPerson?.relCat || '').trim();

	// Occasion-specific tips
	if (occasion === 'birthday') push(`Start with the specific number (their age) or a real memory from the year — not just "Happy Birthday!" — so the first line is already theirs.`);
	else if (occasion === 'thank you' || occasion === 'thanks') push(`Name the exact thing you're thanking them for in the first sentence. Vague gratitude reads as a template; a specific detail makes it land.`);
	else if (occasion === 'holiday' || occasion === 'christmas' || occasion === 'new year') push(`Avoid generic holiday warmth as an opener. Lead with one real thing that happened between you two this year instead.`);
	else if (occasion === 'apology' || occasion === 'sorry') push(`Name what actually happened — don't soften it with vague language. Then say what you understand now that you didn't before.`);
	else if (occasion === 'congratulations' || occasion === 'congrats') push(`Be specific about what the achievement means for them, not just how it made you feel. Show that you understand why it matters in their life.`);
	else if (occasion) push(`Open directly with an ${occasion} — make the first line feel like it could only be the opening of this kind of note.`);

	// Type-based tips
	if (typeNote) push(`A ${typeNote} should feel tight: one vivid detail, one feeling, and one concrete next beat. Cut anything that reads like filler.`);
	else if (lType) push(`Shape the pacing like a ${lType} so the note feels native to the format instead of over-written.`);

	// Relationship-specific tips
	if (relCat === 'Partner') push(`For a partner, the most powerful sentences reference something private — a shared shorthand, a moment only you two know, or an inside language that wouldn't make sense to anyone else.`);
	else if (relCat === 'Close Friend') push(`With a close friend, lean into the real and unpolished — a slightly embarrassing shared memory or a running joke will land better than formal warmth.`);
	else if (relCat === 'Family') push(`Family letters often default to routine. Make one line about something you noticed or appreciate about this person specifically — not just the relationship role.`);
	else if (relCat === 'Friend') push(`For a friend, anchor one line in a concrete shared experience from the past year. It signals you're paying attention, not just maintaining contact.`);
	else if (relCat === 'Mentor') push(`A good mentor letter names what changed in you because of them — a specific shift in how you think or work, not just "you helped me so much."`);
	else if (relCat === 'Coworker') push(`Professional warmth has to be earned with specifics — cite a moment where you actually saw their skills, not just general appreciation.`);
	else if (relCat) push(`Match the warmth to a ${relCat} relationship, but make sure at least one line could only belong to this person.`);

	// Person-specific detail hooks
	const likes = safeStr((targetPerson as any)?.likes).split(',').map((s: string) => s.trim()).filter(Boolean);
	const activities = safeStr((targetPerson as any)?.activities).split(',').map((s: string) => s.trim()).filter(Boolean);
	const tags = safeStr((targetPerson as any)?.tags).split(',').map((s: string) => s.trim()).filter(Boolean);
	const mbti = safeStr((targetPerson as any)?.mbti).trim();
	if (likes[0]) push(`Weave in something from their world — like ${likes[0].toLowerCase()} — at a natural moment so the note feels specific, not interchangeable.`);
	else if (activities[0]) push(`Anchor one sentence in something you actually do together, like ${activities[0].toLowerCase()}, rather than abstract appreciation.`);
	else if (tags[0]) push(`Pull in a detail from their world (${tags[0].toLowerCase()}) so this note cannot be mistaken for one you'd send anyone else.`);
	if (mbti) {
		const mbtiUpper = mbti.toUpperCase();
		// Dynamic MBTI analysis: analyze the actual letter text against the recipient's type
		const feelingWords = ['feel', 'love', 'cherish', 'wonderful', 'amazing', 'beautiful', 'grateful', 'appreciate', 'warmth', 'heart', 'so much', 'really', 'truly', 'deeply', 'precious', 'blessed', 'lucky', 'happy', 'joy', 'kind'];
		const concreteAnchors = [/\b\d+\b/, /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/, /\b(january|february|march|april|may|june|july|august|september|october|november|december)\b/, /\b(ago|last|this|when we|the time|remember|that day|that night|that moment)\b/];
		const fluffyCount = feelingWords.filter(w => textLower.includes(w)).length;
		const concreteCount = concreteAnchors.filter(r => r.test(textLower)).length;
		const isEmotional = fluffyCount >= 4;
		const isVague = concreteCount <= 1;
		const tTypes = ['ENTJ', 'INTJ', 'ENTP', 'INTP', 'ESTJ', 'ISTJ', 'ESTP', 'ISTP'];
		const fTypes = ['ENFJ', 'INFJ', 'ENFP', 'INFP', 'ESFJ', 'ISFJ', 'ESFP', 'ISFP'];
		const isThinker = tTypes.includes(mbtiUpper);
		const isFeeler = fTypes.includes(mbtiUpper);
		const mbtiStaticTips: Record<string, string> = {
			'ENTJ': `ENTJs value directness — skip the flowery build-up. Lead with what you respect about their competence or impact, and keep it concise. They'll sense insincerity in vague praise.`,
			'INTJ': `INTJs prefer depth over warmth. One precise, insightful observation will land harder than five compliments. Show you understand their mind, not just their actions.`,
			'ENTP': `ENTPs love wit and novelty — open with something unexpected. Reference a debate, a wild idea, or a moment that surprised you. Avoid sentimental clichés.`,
			'INTP': `INTPs value authenticity over polish. Don't over-romanticize — say something real about how they've changed your thinking. A specific intellectual moment means more than emotional declarations.`,
			'ENFJ': `ENFJs pour energy into others — tell them something about themselves they might not see. Name a time their presence changed the room, not just that they're "great with people."`,
			'INFJ': `INFJs crave being truly known. Reference something you've observed about their inner world — a quiet strength, something others miss. Surface warmth will feel hollow.`,
			'ENFP': `ENFPs love feeling seen for who they're becoming. Reference a specific dream or evolution you've noticed. Emotional authenticity trumps eloquence.`,
			'INFP': `INFPs feel words deeply. Be genuine, not performative. One quiet, real observation about who they are will move them more than a paragraph of praise.`,
			'ESTJ': `ESTJs appreciate being recognized for their reliability. Be specific about what they did, not just how it made you feel. Concrete acknowledgment over abstract gratitude.`,
			'ISTJ': `ISTJs value sincerity and action. Name what they've done that matters and why. They trust specifics more than sentiment.`,
			'ESFJ': `ESFJs care about being valued. Name a specific moment they showed up for you. Show that you notice their effort, not just the result.`,
			'ISFJ': `ISFJs go unacknowledged for their quiet care. Name the specific things they do that others take for granted.`,
			'ESTP': `ESTPs prefer energy over essays. Keep it punchy, reference a shared adventure, and don't over-explain your feelings.`,
			'ISTP': `ISTPs respect brevity and genuineness. Say less but mean it. Reference something you actually did together.`,
			'ESFP': `ESFPs thrive on connection. Reference a specific shared moment that made you both feel alive. Warmth should feel spontaneous.`,
			'ISFP': `ISFPs feel things quietly. Be gentle and genuine — reference something beautiful you've shared. Avoid anything performative.`,
		};
		// Personalized critique based on actual letter content vs MBTI preferences
		if (isThinker && isEmotional && isVague) {
			const examples = feelingWords.filter(w => textLower.includes(w)).slice(0, 3).join(', ');
			push(`Your letter leans heavily emotional (${examples}…) — ${mbtiUpper}s respond better to specifics. For every feeling phrase, try anchoring it in one concrete moment or action you observed.`);
		} else if (isThinker && isEmotional) {
			push(`Good specifics, but the emotional warmth may feel excessive to an ${mbtiUpper}. Trim the feeling words by ~30% and let the concrete examples carry the weight.`);
		} else if (isFeeler && isVague && text.length > 50) {
			push(`This reads a bit surface-level for an ${mbtiUpper}. They value depth — add one line about something you've noticed in their inner world that they might not realize others can see.`);
		} else {
			const tip = mbtiStaticTips[mbtiUpper];
			if (tip) push(tip);
		}
	}

	// Prior letter awareness
	const personLetters = targetPerson ? getLetters(targetPerson) : [];
	const lastLetter = personLetters.length ? personLetters[personLetters.length - 1] : null;
	if (lastLetter && (lastLetter as any).occasion) push(`Your last ${safeStr((lastLetter as any).occasion).toLowerCase()} letter used a similar opening frame — try a different emotional angle this time.`);

	// Structural fallbacks
	push('Reference one concrete moment unique to this person before any gratitude line.');
	push('End with one specific future-facing line — a plan, a date, or a next step — instead of a generic closer.');

	// ─── Text-aware analysis (actually reviews the words in the letter) ───
	// (text, textLower, words, sentences, firstLine declared at top of function)

	// Generic opener detection
	const genericOpeners = ['dear', 'i hope this finds you', 'just wanted to say', 'i wanted to write', 'hey there', 'how are you', 'i just wanted', 'i hope you are', 'hope all is well'];
	const usedOpener = genericOpeners.find(g => firstLine.toLowerCase().startsWith(g) || firstLine.toLowerCase().includes(g));
	if (usedOpener) push(`Your opening ("${firstLine.slice(0, 40)}…") uses a common template phrase. Try opening with a specific moment, question, or observation instead.`);

	// Check if person's name appears in letter body
	if (targetPerson?.name && text.length > 20) {
		const firstName = targetPerson.name.split(' ')[0];
		if (firstName.length > 1 && !textLower.includes(firstName.toLowerCase())) {
			push(`You never mention ${firstName} by name in the letter. Using their name at least once makes it feel personal.`);
		}
	}

	// Filler / vague word density
	const vagueWords = ['really', 'very', 'so much', 'amazing', 'awesome', 'great', 'wonderful', 'incredible'];
	const vagueUsed = vagueWords.filter(w => textLower.includes(w));
	if (vagueUsed.length >= 3) push(`This letter uses ${vagueUsed.length} vague intensifiers (${vagueUsed.slice(0, 3).join(', ')}). Replace at least one with a concrete detail or specific feeling.`);

	// Length check
	if (words.length > 0 && words.length < 15) push('This is very short — even a brief note benefits from one specific detail and one forward-looking sentence.');
	if (words.length > 500) push('This letter is quite long. Consider whether every paragraph adds something unique — trim anything that repeats a sentiment already expressed.');

	// Check for personal detail mentions from person profile
	const allPersonDetails = [...likes, ...activities, ...tags].filter(Boolean);
	if (allPersonDetails.length > 0 && text.length > 30) {
		const mentioned = allPersonDetails.filter(d => textLower.includes(d.toLowerCase()));
		if (mentioned.length === 0) {
			const hint = allPersonDetails.slice(0, 2).join(' or ');
			push(`You know things about this person (${hint}) but didn't reference any in the letter. Weaving in one personal detail makes it feel unmistakably theirs.`);
		}
	}

	// Repetitive sentence starts
	if (sentences.length >= 4) {
		const starts = sentences.map(s => s.trim().split(/\s+/).slice(0, 2).join(' ').toLowerCase()).filter(Boolean);
		const startCounts: Record<string, number> = {};
		for (const s of starts) startCounts[s] = (startCounts[s] || 0) + 1;
		const repeated = Object.entries(startCounts).find(([, c]) => c >= 3);
		if (repeated) push(`Multiple sentences start with "${repeated[0]}" — vary your sentence openings to keep the rhythm natural.`);
	}

	// ─── Grammar checks ─────────────────────────────────────────────────────────
	const grammarNotes: string[] = [];
	const gpush = (s: string) => { if (s && !grammarNotes.includes(s)) grammarNotes.push(s); };

	// Repeated consecutive words: "the the", "really really"
	const dupWordMatch = text.match(/\b(\w+)\s+\1\b/i);
	if (dupWordMatch) gpush(`Repeated word detected: "${dupWordMatch[0]}" — remove the duplicate.`);

	// Double spaces
	if (/  /.test(text)) gpush('Double space found — use a single space between words.');

	// Double punctuation (not ellipsis)
	const doublePunct = text.match(/([.!?,])\1+/);
	if (doublePunct && !/\.\.\./.test(doublePunct[0])) gpush(`Double punctuation detected: "${doublePunct[0]}" — keep just one.`);

	// Unclosed parenthesis
	const openCount = (text.match(/\(/g) || []).length;
	const closeCount = (text.match(/\)/g) || []).length;
	if (openCount !== closeCount) gpush(`Unmatched parentheses (${openCount} opening, ${closeCount} closing) — check your brackets.`);

	// Missing space after sentence-ending punctuation before capital letter
	const missingSpace = text.match(/[.!?][A-Z][a-z]/);
	if (missingSpace) gpush(`Missing space after punctuation: "…${missingSpace[0]}…" — add a space after the punctuation mark.`);

	// Sentence starts lowercase (after ". " pattern) — basic sentence case check
	const lowercaseStart = text.match(/[.!?]\s+[a-z]/);
	if (lowercaseStart) gpush('A sentence appears to start with a lowercase letter — capitalize the first word after a period.');

	// Run-on sentence (single sentence over 50 words)
	const longSentence = sentences.find(s => s.trim().split(/\s+/).length > 50);
	if (longSentence) gpush('One sentence is very long (50+ words) — consider splitting it into two for readability.');

	// Trailing whitespace on lines
	if (/[ \t]+\n/.test(text)) gpush('Trailing whitespace found on one or more lines — clean it up for a tidy letter.');

	// Prioritize: MBTI critique > text-specific > structural
	// MBTI tip (if set) is the last pushed item — bring it to front
	const mbtiTip = suggestions[suggestions.length - 1];
	const restSuggestions = suggestions.slice(0, suggestions.length - 1);
	const orderedSuggestions = mbti && mbtiTip ? [mbtiTip, ...restSuggestions] : suggestions;
	return { hasDraft: true, topHits: topHits.slice(0, 6), warnings, suggestions: orderedSuggestions.slice(0, 5), grammarNotes: grammarNotes.slice(0, 5) };
}
function reviewWording() {
	guidanceResult = analyzeDraft();
}

const sortedAndFilteredLetters = $derived.by(() => {
let rows = [...archiveRows];
const query = letterArchiveSearch.trim().toLowerCase();
const filterType = letterFilterType.trim();
const filterRelCat = letterFilterRelCat.trim();
const filterPersonId = letterFilterPersonId.trim();
const sort = letterSort || 'newest';

// Apply search filter
if (query) {
rows = rows.filter(({ person, letter }) => {
const haystack = [person.name, person.relCat, letter.occasion, letter.type, letter.typeNote, letter.text]
.join(' ')
.toLowerCase();
return haystack.includes(query);
});
}

// Apply type filter
if (filterType) {
rows = rows.filter(({ letter }) => normalizeLetterType(letter.type || '') === filterType);
}

// Apply relationship category filter
if (filterRelCat) {
rows = rows.filter(({ person }) => (person.relCat || '').trim() === filterRelCat);
}

// Apply person filter
if (filterPersonId) {
rows = rows.filter(({ person }) => (person.id || '').trim() === filterPersonId);
}

// Sort
rows.sort((a, b) => {
const aName = (a.person?.name || '').toLowerCase();
const bName = (b.person?.name || '').toLowerCase();
if (sort === 'oldest') {
if (a.date && b.date && a.date !== b.date) return a.date > b.date ? 1 : -1;
return a.createdAt - b.createdAt;
}
if (sort === 'person-az') {
if (aName !== bName) return aName.localeCompare(bName);
if (a.date && b.date && a.date !== b.date) return a.date > b.date ? -1 : 1;
return b.createdAt - a.createdAt;
}
if (sort === 'recently-added') {
if (a.createdAt !== b.createdAt) return b.createdAt - a.createdAt;
if (a.date && b.date && a.date !== b.date) return a.date > b.date ? -1 : 1;
return aName.localeCompare(bName);
}
// Default: newest first
if (a.date && b.date && a.date !== b.date) return a.date > b.date ? -1 : 1;
return b.createdAt - a.createdAt;
});

return rows;
});
const activeFilterCount = $derived(
(letterFilterType.trim() ? 1 : 0) +
(letterFilterRelCat.trim() ? 1 : 0) +
(letterFilterPersonId.trim() ? 1 : 0)
);
function isEntryArchived(entry: JournalEntry): boolean {
	return !!(entry as JournalEntryWithArchive).archivedAt;
}

const archivedJournalEntries = $derived.by(() =>
	[...journalEntries]
		.filter(isEntryArchived)
		.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
);

const filteredEntries = $derived.by(() => {
const search = entrySearch.trim().toLowerCase();
return [...journalEntries]
.filter((entry) => {
if (isEntryArchived(entry)) return false;
if (entryBrowseDate && entry.date !== entryBrowseDate) return false;
if (!search) return true;
const entryPeopleNames = Array.isArray((entry as any).peopleIds)
  ? ((entry as any).peopleIds as string[])
      .map((id: string) => people.find((p) => p.id === id)?.name ?? '')
      .join(' ')
  : '';
const haystack = `${entry.text} ${(entry.tags || []).join(' ')} ${entryPeopleNames}`.toLowerCase();
return haystack.includes(search);
})
.sort((a, b) => b.date.localeCompare(a.date));
});
const selectedEntry = $derived(
	filteredEntries.find((e) => e.id === selectedEntryId) ?? null
);
$effect(() => {
	const list = filteredEntries;
	if (!list.length) {
		selectedEntryId = null;
		return;
	}
	if (selectedEntryId === null || !list.some((e) => e.id === selectedEntryId)) {
		selectedEntryId = list[0]!.id;
	}
});
const personMatches = $derived.by(() => {
const query = letterForm.personSearch.trim().toLowerCase();
if (!query) return [];
return sortedPeople.filter((person) => {
return `${person.name} ${person.relCat}`.toLowerCase().includes(query);
});
});
const selectedLetterPerson = $derived(
people.find((person) => person.id === letterForm.personId) ?? null
);
const entryPeopleMatches = $derived.by(() => {
const query = entryPeopleQuery.trim().toLowerCase();
return sortedPeople.filter((person) => {
if (!query) return false;
if (entryForm.peopleIds.includes(person.id)) return false;
return `${person.name} ${person.relCat}`.toLowerCase().includes(query);
});
});

$effect(() => {
uiState.journalSubtab = currentSubtab;
});

$effect(() => {
	if (currentSubtab !== 'letters') return;
	const personId = ($page.url.searchParams.get('person') || '').trim();
	const letterId = ($page.url.searchParams.get('letter') || '').trim();
	if (personId && letterFilterPersonId !== personId) {
		letterFilterPersonId = personId;
	}
	if (!personId || !letterId) return;
	const person = people.find((p) => p.id === personId);
	if (!person) return;
	const target = getLetters(person).find((l) => l.id === letterId);
	if (!target) return;
	if (letterModalOpen && letterForm.id === letterId && letterForm.personId === personId) return;
	editLetter(personId, letterId);
});


function setJournalSubtab(subtab: JournalSubtab): void {
const nextUrl = new URL(resolve('/journal'), $page.url);
nextUrl.searchParams.set('subtab', subtab);
goto(nextUrl, { replaceState: true, noScroll: true, keepFocus: true });
}

function todayKey(): string {
const d = new Date();
return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function generateId(prefix: string): string {
return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

function normalizeLetterType(type: string): LetterType {
const key = (type || '').trim();
// Map legacy types to canonical types
if (key === 'serious-message') return 'text';
if (key === 'birthday' || key === 'thank-you' || key === 'check-in' || key === 'milestone' || key === 'apology' || key === 'custom') {
return 'other';
}
if (LETTER_TYPES.some(t => t.value === key)) return key as LetterType;
return 'other';
}

function letterTypeLabel(type: string): string {
const key = (type || '').trim();
// If the type is a known canonical type, return its label
if (LETTER_TYPES.some(t => t.value === key)) {
return LETTER_TYPES.find(t => t.value === key)!.label;
}
// For legacy/unknown types, show the original type title-cased (parity with old app)
if (key) return key.charAt(0).toUpperCase() + key.slice(1).replace(/-/g, ' ');
return '';
}

function toggleLetterFilters(): void {
showLetterFilters = !showLetterFilters;
}

function resetLetterFilters(): void {
letterFilterType = '';
letterFilterRelCat = '';
letterFilterPersonId = '';
}

function createEmptyEntryForm(): EntryFormState {
return {
id: null,
date: todayKey(),
prompt: '',
text: '',
tags: '',
peopleIds: []
};
}

function createEmptyLetterForm(): LetterFormState {
return {
id: null,
personId: '',
personSearch: '',
date: '',
occasion: '',
type: 'handwritten',
typeNote: '',
text: '',
direction: 'sent'
};
}

function parseTags(value: string): string[] {
return value
.split(',')
.map((tag) => tag.trim())
.filter(Boolean);
}

function getLetters(person: LegacyPerson): LegacyLetter[] {
return Array.isArray(person.letters) ? person.letters : [];
}

function formatLongDate(value: string): string {
if (!value) return 'Undated';
const date = new Date(`${value}T12:00:00`);
return date.toLocaleDateString(undefined, {
weekday: 'short',
month: 'short',
day: 'numeric',
year: 'numeric'
});
}

function formatJournalListWhen(dateStr: string): string {
	if (!dateStr) return '';
	if (dateStr === todayKey()) return 'TODAY';
	const d = new Date(`${dateStr}T12:00:00`);
	return d
		.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
		.toUpperCase()
		.replace(',', ' ·');
}

function entryMoodEmoji(dateStr: string): string {
	const m = appState.mood[dateStr] as { overall?: number } | undefined;
	const o = m?.overall;
	if (o == null || o < 1 || o > 5) return '';
	const em: Record<number, string> = { 1: '😢', 2: '😔', 3: '😐', 4: '🙂', 5: '😊' };
	return em[o] ?? '';
}

function entryWordCount(text: string): number {
	return text.trim().split(/\s+/).filter(Boolean).length;
}

function entryYearStats(entry: JournalEntry): { idx: number; total: number } {
	const y = (entry.date || '').slice(0, 4);
	const sameYear = journalEntries
		.filter((e) => !isEntryArchived(e) && (e.date || '').startsWith(y))
		.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
	const idx = Math.max(1, sameYear.findIndex((e) => e.id === entry.id) + 1);
	return { idx, total: Math.max(1, sameYear.length) };
}

function letterPreview(text: string): string {
const cleaned = text.trim().replace(/\s+/g, ' ');
if (cleaned.length <= 160) return cleaned;
return `${cleaned.slice(0, 157)}…`;
}

function initials(name: string): string {
const parts = (name || '').trim().split(/\s+/);
if (parts.length === 0 || !parts[0]) return '?';
if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
}

function firstName(name: string): string {
	const raw = (name || '').trim();
	if (!raw) return '?';
	return raw.split(/\s+/)[0];
}

const PCOLS = ['#378ADD','#7F77DD','#D4537E','#639922','#D85A30','#1D9E75','#BA7517'];
const REL_CATS = ['Family','Partner','Friend','Coworker','Acquaintance','Mentor','Close Friend'];

function pcol(person: LegacyPerson): string {
	const v = String(person.relCat || (person as any).relation || '').toLowerCase();
	if (v.includes('partner')) return '#7F77DD';
	if (v.includes('close')) return '#BA7517';
	if (v.includes('family')) return '#378ADD';
	if (v.includes('friend')) return '#D4537E';
	if (v.includes('cowork') || v.includes('work')) return '#639922';
	if (v.includes('acquain')) return '#D85A30';
	if (v.includes('mentor')) return '#1D9E75';
	return (person as any).color || '#8e8b84';
}

function resetEntryForm(): void {
entryForm = createEmptyEntryForm();
entryPeopleQuery = '';
showEntryComposer = false;
}

function editEntry(entry: JournalEntry): void {
entryForm = {
id: entry.id,
date: entry.date,
prompt: (entry as any).prompt || '',
text: entry.text,
tags: (entry.tags || []).join(', '),
peopleIds: Array.isArray((entry as any).peopleIds) ? ((entry as any).peopleIds as string[]) : []
};
entryPeopleQuery = '';
showEntryComposer = true;
}

function saveEntry(): void {
const text = entryForm.text.trim();
if (!text) return;
const promptVal = entryForm.prompt.trim();
const nextEntry: JournalEntry = {
id: entryForm.id ?? generateId('j'),
date: entryForm.date || todayKey(),
prompt: promptVal || undefined,
text,
tags: parseTags(entryForm.tags),
peopleIds: entryForm.peopleIds
};

if (entryForm.id) {
const existing = journalEntries.find((entry) => entry.id === entryForm.id);
if (!existing) return;
existing.date = nextEntry.date;
existing.prompt = nextEntry.prompt;
existing.text = nextEntry.text;
existing.tags = nextEntry.tags;
existing.peopleIds = nextEntry.peopleIds;
} else {
journalEntries.push(nextEntry);
}

resetEntryForm();
}

function requestEntryArchive(entryId: string): void {
archiveEntryId = entryId;
}

function cancelEntryArchive(): void {
archiveEntryId = null;
}

function clearJournalArchiveUndo(): void {
if (journalArchiveUndo?.timer) clearTimeout(journalArchiveUndo.timer);
journalArchiveUndo = null;
}

function showJournalArchiveUndo(entry: JournalEntry): void {
clearJournalArchiveUndo();
const timer = setTimeout(() => {
journalArchiveUndo = null;
}, 8000);
journalArchiveUndo = { entry, timer };
}

function archiveJournalEntry(entry: JournalEntry): void {
(entry as JournalEntryWithArchive).archivedAt = new Date().toISOString();
}

function restoreArchivedJournalEntry(entry: JournalEntry): void {
delete (entry as JournalEntryWithArchive).archivedAt;
if (journalArchiveUndo?.entry.id === entry.id) clearJournalArchiveUndo();
selectedEntryId = entry.id;
}

function undoArchiveJournalEntry(): void {
if (!journalArchiveUndo) return;
const { entry } = journalArchiveUndo;
clearJournalArchiveUndo();
restoreArchivedJournalEntry(entry);
}

function confirmArchiveEntry(): void {
if (!archiveEntryId) return;
const entry = journalEntries.find((item) => item.id === archiveEntryId);
if (!entry) {
archiveEntryId = null;
return;
}
archiveJournalEntry(entry);
if (entryForm.id === archiveEntryId) resetEntryForm();
archiveEntryId = null;
showJournalArchiveUndo(entry);
}

function archivedEntryLabel(entry: JournalEntry): string {
const title = (entry.prompt || '').trim();
if (title) return title;
return formatJournalListWhen(entry.date) || 'Untitled entry';
}

function openLetterModal(): void {
letterForm = createEmptyLetterForm();
letterModalOpen = true;
personPickerOpen = false;
guidanceResult = null;
}

function closeLetterModal(): void {
letterModalOpen = false;
personPickerOpen = false;
letterForm = createEmptyLetterForm();
guidanceResult = null;
}

function selectLetterPerson(person: LegacyPerson): void {
letterForm.personId = person.id;
letterForm.personSearch = person.name;
personPickerOpen = false;
}

function saveLetter(): void {
	const basePeople = people;
	const personSearch = letterForm.personSearch.trim().toLowerCase();
	const selectedPersonIndex = basePeople.findIndex(
		(person) =>
			person.id === letterForm.personId ||
			(personSearch !== '' && person.name.trim().toLowerCase() === personSearch)
	);
	const selectedPerson = selectedPersonIndex === -1 ? null : basePeople[selectedPersonIndex];
	const text = letterForm.text.trim();
	if (!selectedPerson || !text) return;

	// Remove old version if editing
	if (letterForm.id) {
		for (const person of basePeople) {
			const letters = getLetters(person);
			const index = letters.findIndex((letter) => letter.id === letterForm.id);
			if (index !== -1) {
				person.letters = letters.filter((letter) => letter.id !== letterForm.id);
				break;
			}
		}
	}

	// Build updated letters list for the selected person (after removal above)
	const targetLetters = [...getLetters(selectedPerson)];

	targetLetters.push({
		id: letterForm.id ?? generateId('ltr'),
		personId: selectedPerson.id,
date: letterForm.date || todayKey(),
occasion: letterForm.occasion.trim(),
type: letterForm.type,
typeNote: letterForm.typeNote.trim(),
text,
		direction: letterForm.direction || 'sent',
		draft: false,
		createdAt: Date.now()
	});
	const updatedPerson: LegacyPerson = {
		...selectedPerson,
		letters: targetLetters
	};
	people.splice(selectedPersonIndex, 1, updatedPerson as Person);

	closeLetterModal();
}

function editLetter(personId: string, letterId: string): void {
const person = people.find((entry) => entry.id === personId);
const letter = person ? getLetters(person).find((entry) => entry.id === letterId) : null;
if (!person || !letter) return;
letterForm = {
id: letter.id,
personId: person.id,
personSearch: person.name,
date: letter.date || '',
occasion: letter.occasion || '',
type: normalizeLetterType(letter.type || ''),
typeNote: letter.typeNote || '',
text: letter.text || '',
direction: letter.direction || 'sent'
};
letterModalOpen = true;
personPickerOpen = false;
}

function findLetterInPeople(
	personId: string,
	letterId: string
): { person: LegacyPerson; letter: LegacyLetter } | null {
	const person = people.find((entry) => entry.id === personId);
	if (!person) return null;
	const letter = getLetters(person).find((entry) => entry.id === letterId);
	if (!letter) return null;
	return { person, letter };
}

function requestLetterArchive(personId: string, letterId: string): void {
archiveLetterRef = { personId, letterId };
}

function cancelLetterArchive(): void {
archiveLetterRef = null;
}

function clearJournalLetterArchiveUndo(): void {
if (journalLetterArchiveUndo?.timer) clearTimeout(journalLetterArchiveUndo.timer);
journalLetterArchiveUndo = null;
}

function showJournalLetterArchiveUndo(personId: string, letterId: string): void {
clearJournalLetterArchiveUndo();
const timer = setTimeout(() => {
journalLetterArchiveUndo = null;
}, 8000);
journalLetterArchiveUndo = { personId, letterId, timer };
}

function archiveLetter(letter: LegacyLetter): void {
(letter as LegacyLetterWithArchive).archivedAt = new Date().toISOString();
}

function restoreArchivedLetter(personId: string, letterId: string, openAfter = false): void {
const hit = findLetterInPeople(personId, letterId);
if (!hit) return;
delete (hit.letter as LegacyLetterWithArchive).archivedAt;
if (
	journalLetterArchiveUndo?.personId === personId &&
	journalLetterArchiveUndo?.letterId === letterId
) {
	clearJournalLetterArchiveUndo();
}
if (openAfter) editLetter(personId, letterId);
}

function undoArchiveLetter(): void {
if (!journalLetterArchiveUndo) return;
const { personId, letterId } = journalLetterArchiveUndo;
clearJournalLetterArchiveUndo();
restoreArchivedLetter(personId, letterId);
}

function confirmArchiveLetter(): void {
if (!archiveLetterRef) return;
const hit = findLetterInPeople(archiveLetterRef.personId, archiveLetterRef.letterId);
if (!hit) {
archiveLetterRef = null;
return;
}
archiveLetter(hit.letter);
if (letterForm.id === archiveLetterRef.letterId) closeLetterModal();
const { personId, letterId } = archiveLetterRef;
archiveLetterRef = null;
showJournalLetterArchiveUndo(personId, letterId);
}

function archivedLetterLabel(row: LetterArchiveRow): string {
const occasion = (row.letter.occasion || '').trim();
if (occasion) return `${row.person.name || 'Unknown'} · ${occasion}`;
return `${row.person.name || 'Unknown'} · ${row.letter.date || 'Undated'}`;
}
</script>

<svelte:head>
<title>Ritual — Journal</title>
</svelte:head>

<div class="journal-page">
<div class="journal-shell">

<!-- ─── Phase 9: Journal hero header ─── -->
<div class="jr-header">
	<div class="jr-header-left">
		<SectionLabel>JOURNAL</SectionLabel>
		<h1 class="jr-h1" style:font-family="var(--sf)">
			Words you keep<span class="jr-period">.</span>
		</h1>
		<p class="jr-sub" style:font-family="var(--sf)">Daily entries and letters worth re-reading.</p>
	</div>
	<div class="jr-header-right">
		{#if currentSubtab === 'entries' && !showEntryComposer && !entryForm.id}
			<Button kind="primary" type="button" onclick={() => { entryForm = createEmptyEntryForm(); showEntryComposer = true; }}>+ New entry</Button>
		{:else if currentSubtab === 'letters'}
			<Button kind="primary" type="button" onclick={openLetterModal} disabled={!people.length}>+ New letter</Button>
		{/if}
	</div>
</div>

<div class="journal-tabs-wrap">
<Tabs
	class="journal-tabs"
	tabs={[...JOURNAL_TABS]}
	value={currentSubtab}
	onchange={(id) => setJournalSubtab(id as JournalSubtab)}
/>
</div>

{#if currentSubtab === 'entries'}
{#if showEntryComposer || entryForm.id}
<div class="entries-layout entries-layout--single">
<Card class="entry-composer" padding={16}>
<CardHead title={entryForm.id ? 'Edit entry' : 'New entry'}>
	{#snippet action()}
		<Button kind="ghost" type="button" onclick={resetEntryForm}>{entryForm.id ? 'Cancel edit' : 'Cancel'}</Button>
	{/snippet}
</CardHead>

<div class="entry-composer-fields">
<div class="entry-composer-date">
<Input bind:value={entryForm.date} type="date" max={todayKey()} class="input-date input-date-compact" style="width:fit-content; max-width:200px;" />
</div>
<Input bind:value={entryForm.prompt} type="text" placeholder="Title (optional)" />
<textarea bind:value={entryForm.text} rows="4" placeholder="Write freely..." class="journal-textarea journal-entry-textarea"></textarea>
<Input bind:value={entryForm.tags} placeholder="Tags: interview, career, goals... (comma separated)" />
{#if people.length}
<div class="journal-entry-people-field">
<div class="journal-entry-people-label">People tags (optional)</div>
<input bind:value={entryPeopleQuery} type="search" placeholder="Search people to tag..." class="entries-search-input journal-entry-people-search" />
{#if entryPeopleQuery.trim()}
<div class="tag-row journal-entry-people-row">
{#if entryPeopleMatches.length}
{#each entryPeopleMatches as person (person.id)}
								<button
									type="button"
									class="tag-chip journal-person-chip"
									class:selected={entryForm.peopleIds.includes(person.id)}
onclick={() => {
	if (entryForm.peopleIds.includes(person.id)) {
		entryForm.peopleIds = entryForm.peopleIds.filter((id) => id !== person.id);
	} else {
		entryForm.peopleIds = [...entryForm.peopleIds, person.id];
	}
}}
								><span class="journal-person-chip-i" style="background:{pcol(person)}">{initials(person.name)}</span>{firstName(person.name)}</button>
								{/each}
{:else}
<div class="social-cal-people-hint">No people match “{entryPeopleQuery.trim()}”</div>
{/if}
</div>
{/if}
{#if entryForm.peopleIds.length}
<div class="tag-row journal-entry-people-row journal-entry-people-row--selected">
{#each entryForm.peopleIds as personId (personId)}
{@const selected = people.find((p) => p.id === personId)}
{#if selected}
								<button
									type="button"
									class="tag-chip journal-person-chip selected"
									onclick={() => { entryForm.peopleIds = entryForm.peopleIds.filter((id) => id !== personId); }}
								><span class="journal-person-chip-i" style="background:{pcol(selected)}">{initials(selected.name)}</span>{firstName(selected.name)} ×</button>
								{/if}
								{/each}
</div>
{/if}
</div>
{/if}
</div>
<div class="composer-actions">
<Button kind="primary" type="button" onclick={saveEntry} disabled={!entryForm.text.trim()}>
{entryForm.id ? 'Save changes' : 'Save entry'}
</Button>
</div>
</Card>
</div>
{:else}
{#if journalArchiveUndo}
<div class="journal-archive-bar card" role="status" aria-live="polite">
	<span class="journal-archive-bar__text">Archived journal entry.</span>
	<button type="button" class="btns journal-archive-bar__undo" onclick={undoArchiveJournalEntry}>Undo</button>
</div>
{/if}
<Card class="journal-layout-card" padding={0}>
<div class="journal-layout">
	<aside class="journal-sidebar" aria-label="Journal entries list">
		<div class="journal-search-wrap">
			<label for="journal-entry-search" class="sr-only">Search entries</label>
			<input
				id="journal-entry-search"
				bind:value={entrySearch}
				type="search"
				class="journal-search"
				placeholder="Search entries..."
			/>
		</div>
		<div class="journal-entry-list-meta">{filteredEntries.length} {filteredEntries.length === 1 ? 'entry' : 'entries'}</div>
		<div class="journal-entry-list">
			{#if !filteredEntries.length}
				<p class="journal-sidebar-empty">No entries match. Try another search or add a new entry.</p>
			{:else}
				{#each filteredEntries as entry (entry.id)}
					{@const preview = letterPreview(entry.text)}
					<button
						type="button"
						class="journal-entry-card"
						class:selected={selectedEntry?.id === entry.id}
						onclick={() => { selectedEntryId = entry.id; }}
					>
						<div class="journal-entry-card-header">
							<span class="journal-entry-card-date">{formatJournalListWhen(entry.date)}</span>
							{#if entryMoodEmoji(entry.date)}<span class="journal-entry-card-mood" aria-hidden="true">{entryMoodEmoji(entry.date)}</span>{/if}
						</div>
						<div class="journal-entry-card-title">{entry.prompt || '(no title)'}</div>
						<div class="journal-entry-card-preview">{preview}</div>
						{#if entry.tags?.length}
							<div class="journal-entry-card-tags">
								{#each entry.tags as tag (tag)}
									<span class="journal-tag">#{tag}</span>
								{/each}
							</div>
						{/if}
					</button>
				{/each}
			{/if}
		</div>
		{#if archivedJournalEntries.length > 0}
			<details class="journal-archived-entries">
				<summary class="journal-archived-entries__sum">
					<span class="journal-archived-entries__head">
						<span class="journal-archived-entries__title">Archived entries</span>
						<span
							class="journal-archived-entries__count"
							aria-label="{archivedJournalEntries.length} archived"
						>
							{archivedJournalEntries.length}
						</span>
					</span>
					<span class="journal-archived-entries__chev" aria-hidden="true"></span>
				</summary>
				<div class="journal-archived-entries__body">
					<p class="journal-archived-entries__hint">Hidden from active Journal views; writing kept.</p>
					<div class="journal-archived-entries__list" role="list">
						{#each archivedJournalEntries as entry (entry.id)}
							<div class="journal-archived-entries__row" role="listitem">
								<span class="journal-archived-entries__name">{archivedEntryLabel(entry)}</span>
								<button
									type="button"
									class="journal-archived-entries__restore"
									onclick={() => restoreArchivedJournalEntry(entry)}
								>
									Restore
								</button>
							</div>
						{/each}
					</div>
				</div>
			</details>
		{/if}
	</aside>
	<div class="journal-detail">
		{#if selectedEntry}
			{@const se = selectedEntry}
			{@const ystats = entryYearStats(se)}
			<div class="journal-detail-header">
				<div class="journal-detail-meta">
					{#if entryMoodEmoji(se.date)}<span class="journal-detail-mood" aria-hidden="true">{entryMoodEmoji(se.date)}</span>{/if}
					<span class="journal-detail-date">{formatLongDate(se.date)}</span>
					{#each se.tags ?? [] as tag (tag)}
						<span class="journal-detail-tag">#{tag}</span>
					{/each}
				</div>
				<div class="journal-detail-actions">
					<button type="button" class="btns btns-compact" onclick={() => requestEntryArchive(se.id)}>Archive</button>
					<button type="button" class="btns btns-compact" onclick={() => editEntry(se)}>Edit</button>
				</div>
			</div>
			<h2 class="journal-detail-title">{se.prompt || '(no title)'}</h2>
			<p class="journal-detail-body">{se.text}</p>
			<div class="journal-detail-footer">
				Entry · {ystats.idx} of {ystats.total} this year · {entryWordCount(se.text)} words
			</div>
		{:else}
			<div class="journal-empty-detail">Select an entry to read it.</div>
		{/if}
	</div>
</div>
</Card>
{/if}
{:else}
<div class="letters-layout">
{#if journalLetterArchiveUndo}
<div class="journal-archive-bar card" role="status" aria-live="polite">
	<span class="journal-archive-bar__text">Archived letter.</span>
	<button type="button" class="btns journal-archive-bar__undo" onclick={undoArchiveLetter}>Undo</button>
</div>
{/if}
<div class="journal-list-toolbar journal-letter-toolbar">
<div class="journal-letter-toolbar-main">
<span class="journal-list-count">{sortedAndFilteredLetters.length} saved letter{sortedAndFilteredLetters.length === 1 ? '' : 's'}</span>
<input
type="text"
class="journal-search-input"
aria-label="Search saved letters"
placeholder="Search letters by person, occasion, or text..."
bind:value={letterArchiveSearch}
/>
<select
class="career-toolbar-sort journal-letter-toolbar-select"
aria-label="Sort saved letters"
bind:value={letterSort}
>
{#each LETTER_SORTS as option (option.value)}
<option value={option.value}>{option.label}</option>
{/each}
</select>
<button
type="button"
class="rbtn journal-letter-filter-toggle"
class:on={showLetterFilters}
aria-expanded={showLetterFilters}
aria-controls="journal-letter-filters"
onclick={toggleLetterFilters}
>
{activeFilterCount ? `Filters (${activeFilterCount})` : 'Filters'}
</button>
</div>
{#if showLetterFilters}
<div id="journal-letter-filters" class="journal-letter-filter-row">
<select
id="j-letter-filter-type"
class="career-toolbar-sort journal-letter-toolbar-select"
aria-label="Filter by type"
bind:value={letterFilterType}
>
<option value="">All types</option>
{#each LETTER_TYPES as option (option.value)}
<option value={option.value}>{option.label}</option>
{/each}
</select>
<select
id="j-letter-filter-relcat"
class="career-toolbar-sort journal-letter-toolbar-select"
aria-label="Filter by relationship"
bind:value={letterFilterRelCat}
>
<option value="">All relationships</option>
{#each relationshipCategories as relCat (relCat)}
<option value={relCat}>{relCat}</option>
{/each}
</select>
<select
id="j-letter-filter-person"
class="career-toolbar-sort journal-letter-toolbar-select"
aria-label="Filter by person"
bind:value={letterFilterPersonId}
>
<option value="">All people</option>
{#each sortedPeople as person (person.id)}
<option value={person.id}>{person.name}</option>
{/each}
</select>
{#if activeFilterCount}
<button type="button" class="text-link journal-letter-filter-clear" onclick={resetLetterFilters}>Clear filters</button>
{/if}
</div>
{/if}
</div>

{#if !people.length}
<Card class="empty-card" padding={24}>Add a person in People before saving letters.</Card>
{:else if !sortedAndFilteredLetters.length && !archivedLetterRows.length}
<Card class="journal-empty" padding={24}>No saved letters yet. Save one from the composer to start your archive.</Card>
{:else}
{#if sortedAndFilteredLetters.length}
<div class="people-letters-archive">
{#each sortedAndFilteredLetters as row, i (`${row.person.id}:${row.letter.id}:${i}`)}
<article class="people-letters-archive-item">
<button
type="button"
class="people-letters-archive-av"
title="View {row.person.name || 'person'}"
style="background: {pcol(row.person)}"
onclick={() => goto(`/social?person=${row.person.id}`, { noScroll: true })}
aria-label="View profile of {row.person.name || 'person'}"
>
{initials(row.person.name || '?')}
</button>
<button
type="button"
class="people-letters-archive-card"
onclick={() => editLetter(row.person.id, row.letter.id)}
aria-label="Open full letter from {row.person.name || 'Person'}"
>
<div class="people-letters-archive-meta">
<a href="/social?person={row.person.id}" class="people-letters-archive-person" onclick={(e: MouseEvent) => { e.preventDefault(); e.stopPropagation(); goto(`/social?person=${row.person.id}`, { noScroll: true }); }} title="View profile">{row.person.name || 'Unknown'}</a>
{#if row.letter.direction === 'received'}
<span class="letter-direction-badge letter-direction-badge--received">↙ Received</span>
{:else}
<span class="letter-direction-badge letter-direction-badge--sent">↗ Sent</span>
{/if}
{#if row.letter.date}
<span> · {row.letter.date}</span>
{/if}
{#if row.letter.occasion}
<span> · {row.letter.occasion}</span>
{/if}
{#if row.letter.type}
<span> · {letterTypeLabel(row.letter.type)}</span>
{/if}
{#if row.letter.typeNote}
<span> · {row.letter.typeNote}</span>
{/if}
</div>
<div class="people-letters-archive-preview">{letterPreview(row.letter.text || '')}</div>
</button>
<button
type="button"
class="btns btns-compact journal-letter-archive-btn"
onclick={() => requestLetterArchive(row.person.id, row.letter.id)}
aria-label="Archive letter from {row.person.name || 'person'}"
>Archive letter</button>
</article>
{/each}
</div>
{:else}
<p class="journal-letters-active-empty">No active letters. Restore one from Archived letters below.</p>
{/if}
{#if archivedLetterRows.length > 0}
<details class="journal-archived-letters">
	<summary class="journal-archived-letters__sum">
		<span class="journal-archived-letters__head">
			<span class="journal-archived-letters__title">Archived letters</span>
			<span
				class="journal-archived-letters__count"
				aria-label="{archivedLetterRows.length} archived"
			>
				{archivedLetterRows.length}
			</span>
		</span>
		<span class="journal-archived-letters__chev" aria-hidden="true"></span>
	</summary>
	<div class="journal-archived-letters__body">
		<p class="journal-archived-letters__hint">Hidden from active Letters; writing kept.</p>
		<div class="journal-archived-letters__list" role="list">
			{#each archivedLetterRows as row (`${row.person.id}:${row.letter.id}`)}
				<div class="journal-archived-letters__row" role="listitem">
					<span class="journal-archived-letters__name">{archivedLetterLabel(row)}</span>
					<button
						type="button"
						class="journal-archived-letters__restore"
						onclick={() => restoreArchivedLetter(row.person.id, row.letter.id, true)}
					>
						Restore
					</button>
				</div>
			{/each}
		</div>
	</div>
</details>
{/if}
{/if}
</div>
{/if}

{#if letterModalOpen}
<Modal
	open={letterModalOpen}
	title={letterForm.id ? 'Edit letter' : (letterForm.direction === 'received' ? 'Log received letter' : 'Compose letter')}
	subtitle="Letters are saved inside the person you choose."
	size="lg"
	onclose={closeLetterModal}
>
	{#snippet children()}
<div class="letter-modal-grid">
<div class="letter-meta-column">
<div class="letter-person-field-wrap">
<label class="field">
<span>Person</span>
<input
bind:value={letterForm.personSearch}
placeholder="Search people"
class:person-search-open={personPickerOpen && (personMatches.length > 0 || letterForm.personSearch.trim())}
onfocus={() => (personPickerOpen = true)}
oninput={() => {
personPickerOpen = true;
if (selectedLetterPerson?.name !== letterForm.personSearch) {
letterForm.personId = '';
}
}}
/>
</label>
{#if personPickerOpen && (personMatches.length || letterForm.personSearch.trim())}
<div class="person-picker">
{#if personMatches.length}
{#each personMatches as person (person.id)}
<button type="button" onclick={() => selectLetterPerson(person)}>
<span class="person-picker-av" style="background:{pcol(person)}">{initials(person.name)}</span>
<span class="person-picker-info"><span class="person-picker-name">{person.name}</span><small>{person.relCat || 'Other'}</small></span>
</button>
{/each}
{:else}
<div class="person-picker-empty">No matching people.</div>
{/if}
</div>
{/if}
</div>

<div class="letter-compose-row">
<label class="field letter-compose-row-field">
<span>Direction</span>
<select class="inp" bind:value={letterForm.direction}>
<option value="sent">Sent (I wrote this)</option>
<option value="received">Received (they wrote this)</option>
</select>
</label>
<label class="field letter-compose-row-field">
<span>Date</span>
<input bind:value={letterForm.date} type="date" max={todayKey()} />
</label>
</div>
<label class="field">
<span>Occasion</span>
<input bind:value={letterForm.occasion} placeholder="Birthday, check-in, congratulations..." />
</label>
<label class="field">
<span>Type</span>
<select class="inp" bind:value={letterForm.type}>
{#each LETTER_TYPES as option (option.value)}
<option value={option.value}>{option.label}</option>
{/each}
</select>
</label>
<label class="field">
<span>Type note</span>
<input bind:value={letterForm.typeNote} placeholder="Optional detail" />
</label>
</div>

<label class="letter-text-column">
<span>Letter text</span>
<textarea bind:value={letterForm.text} rows="18" placeholder="Write the full note here..." class="journal-textarea"></textarea>
</label>
</div>

{#if guidanceResult}
<div class="letter-guidance">
{#if !guidanceResult.hasDraft}
<div class="letter-guidance-empty">Add a bit more letter text, then click Review wording again.</div>
{:else}
<div class="letter-guidance-title">Overlap alerts</div>
{#if guidanceResult.warnings.length}
<ul class="letter-guidance-list">
{#each guidanceResult.warnings as warning, i (i)}
<li>{warning}</li>
{/each}
</ul>
{:else}
<div class="letter-guidance-ok">✓ No strong overlap detected right now.</div>
{/if}

{#if guidanceResult.topHits.length}
<div class="letter-guidance-title">Closest prior phrasing</div>
<div class="letter-hit-list">
{#each guidanceResult.topHits.slice(0, 4) as hit, i (i)}
<div class="letter-hit">
<div class="letter-hit-meta">
{hit.bucket === 'same-person' ? 'Same person' : hit.bucket === 'similar-importance' ? 'Same relationship category' : 'Close circle'} · {hit.personName}
{#if hit.occasion}<span style="color:var(--tx3)"> · {hit.occasion}</span>{/if}
</div>
<div class="letter-hit-snippet">{hit.snippet}</div>
</div>
{/each}
</div>
{/if}

{#if guidanceResult.suggestions.length}
<div class="letter-guidance-title">Wording tips</div>
<ul class="letter-guidance-list">
{#each guidanceResult.suggestions.slice(0, 3) as sug, i (i)}
<li>{sug}</li>
{/each}
</ul>
{/if}

{#if guidanceResult.grammarNotes.length}
<div class="letter-guidance-title">Grammar notes</div>
<ul class="letter-guidance-list letter-guidance-grammar">
{#each guidanceResult.grammarNotes as note, i (i)}
<li>{note}</li>
{/each}
</ul>
{:else if guidanceResult.hasDraft}
<div class="letter-guidance-ok letter-guidance-grammar-ok">✓ No grammar issues detected.</div>
{/if}
{/if}
</div>
{/if}
	{/snippet}
	{#snippet footer()}
<Button kind="ghost" type="button" onclick={reviewWording} disabled={!letterForm.text.trim()}>Review wording</Button>
<Button kind="ghost" type="button" onclick={closeLetterModal}>Discard</Button>
<Button
kind="primary"
type="button"
onclick={saveLetter}
disabled={!letterForm.personId || !letterForm.text.trim()}
>
{letterForm.id ? 'Save changes' : 'Save letter'}
</Button>
	{/snippet}
</Modal>
{/if}

{#if archiveEntryId}
<Modal
	open={archiveEntryId !== null}
	title="Archive entry?"
	size="sm"
	onclose={cancelEntryArchive}
>
	{#snippet children()}
	<p class="journal-archive-modal-copy">
		This entry will be hidden from active Journal views. Your writing is kept and you can restore it from Archived entries.
	</p>
	{/snippet}
	{#snippet footer()}
<Button kind="ghost" type="button" onclick={cancelEntryArchive}>Keep it</Button>
<Button kind="primary" type="button" onclick={confirmArchiveEntry}>Archive entry</Button>
	{/snippet}
</Modal>
{/if}

{#if archiveLetterRef}
<Modal
	open={archiveLetterRef !== null}
	title="Archive letter?"
	size="sm"
	onclose={cancelLetterArchive}
>
	{#snippet children()}
	<p class="journal-archive-modal-copy">
		This letter will be hidden from active Letters. Your writing is kept and you can restore it from Archived letters.
	</p>
	{/snippet}
	{#snippet footer()}
<Button kind="ghost" type="button" onclick={cancelLetterArchive}>Keep it</Button>
<Button kind="primary" type="button" onclick={confirmArchiveLetter}>Archive letter</Button>
	{/snippet}
</Modal>
{/if}
</div>
</div>

<style>
/* ─── Page shell ─── */
.journal-page {
	max-width: 1120px;
	margin: 0 auto;
	padding: 0 var(--space-4) var(--space-8);
}
.journal-tabs-wrap {
	margin-bottom: var(--space-4);
}
:global(.entry-composer.card) :global(.card-head) {
	margin-bottom: var(--space-2);
}
.entry-composer-fields {
	display: flex;
	flex-direction: column;
	gap: var(--space-2-5);
}
.entry-composer-date {
	margin-bottom: var(--space-1-5);
}
.journal-textarea {
	width: 100%;
	box-sizing: border-box;
	font-size: var(--text-sm-md);
	color: var(--tx);
	background: var(--bg3);
	border: 0.5px solid var(--bd);
	border-radius: var(--radius-md);
	padding: var(--space-3);
	outline: none;
	resize: vertical;
	min-height: 200px;
	line-height: 1.55;
}
.journal-textarea:focus {
	border-color: var(--g500, #4f7f1c);
	box-shadow: 0 0 0 2px color-mix(in srgb, var(--g500, #4f7f1c) 22%, transparent);
}
.journal-entry-textarea {
	min-height: 5.75rem;
	padding: var(--space-2) var(--space-3);
}
:global(.journal-layout-card.card) {
	overflow: hidden;
}
:global(.journal-empty.card),
:global(.empty-card.card) {
	color: var(--tx2);
	font-size: var(--text-sm);
	text-align: center;
}

/* ─── Phase 9: Journal hero header ─── */
.jr-header {
	display: flex;
	align-items: flex-end;
	justify-content: space-between;
	margin-bottom: var(--space-4-5);
	gap: var(--space-4);
	flex-wrap: wrap;
}
.jr-header-left { display: flex; flex-direction: column; gap: var(--space-1); min-width: 0; }
.jr-header-right { display: flex; gap: var(--space-2); align-items: center; flex-shrink: 0; }
.jr-h1 {
	font-size: var(--text-display);
	font-weight: 400;
	letter-spacing: -0.025em;
	color: var(--tx);
	margin: 0;
	line-height: 1.1;
}
.jr-period { color: var(--g400); }
.jr-sub {
	font-size: var(--text-sm);
	color: var(--tx2);
	font-style: italic;
	margin: 0;
}
@media (max-width: 640px) {
	.jr-header { flex-direction: column; align-items: flex-start; }
}

.journal-layout {
	display: grid;
	grid-template-columns: 340px 1fr;
	gap: 0;
	min-height: calc(100vh - 120px);
	overflow: hidden;
	background: var(--bg-soft);
}
.journal-sidebar {
	border-right: 0.5px solid var(--bd);
	overflow-y: auto;
	display: flex;
	flex-direction: column;
	min-height: 0;
}
.journal-search-wrap {
	padding: var(--space-3) var(--space-4);
	border-bottom: 0.5px solid var(--bd);
	background: var(--bg);
}
.journal-search {
	width: 100%;
	box-sizing: border-box;
	border: 1px solid var(--bd);
	border-radius: var(--radius-lg);
	padding: var(--space-2) var(--space-3);
	font-size: var(--text-sm);
	font-family: var(--ss);
	background: var(--bg3);
	color: var(--tx);
}
.journal-search:focus {
	outline: none;
	border-color: var(--g400);
	box-shadow: var(--shadow-focus);
}
.journal-entry-list-meta {
	font-size: var(--text-xs);
	font-weight: 600;
	color: var(--tx3);
	padding: var(--space-2) var(--space-4);
	text-transform: uppercase;
	letter-spacing: 0.06em;
}
.journal-entry-list {
	flex: 1;
	min-height: 0;
	overflow-y: auto;
}
.journal-sidebar-empty {
	padding: var(--space-4);
	color: var(--tx3);
	font-size: var(--text-sm);
	margin: 0;
}
.journal-entry-card {
	display: block;
	width: 100%;
	text-align: left;
	padding: var(--space-3) var(--space-4);
	border: none;
	border-bottom: 0.5px solid var(--bd);
	cursor: pointer;
	font: inherit;
	color: inherit;
	background: transparent;
	position: relative;
}
.journal-entry-card:hover {
	background: var(--bg3);
}
.journal-entry-card.selected {
	background: var(--bg3);
	border-left: 3px solid var(--g400);
	padding-left: calc(var(--space-4) - 3px);
}
.journal-entry-card-header {
	display: flex;
	justify-content: space-between;
	align-items: center;
	margin-bottom: var(--space-1);
}
.journal-entry-card-date {
	font-size: var(--text-xs);
	font-weight: 700;
	letter-spacing: 0.08em;
	text-transform: uppercase;
	color: var(--tx3);
}
.journal-entry-card-mood {
	font-size: 16px;
	line-height: 1;
}
.journal-entry-card-title {
	font-size: var(--text-sm);
	font-weight: 600;
	color: var(--tx);
	margin-bottom: var(--space-1);
}
.journal-entry-card-preview {
	font-size: var(--text-xs);
	color: var(--tx2);
	line-height: 1.4;
	display: -webkit-box;
	line-clamp: 2;
	-webkit-line-clamp: 2;
	-webkit-box-orient: vertical;
	overflow: hidden;
	margin-bottom: var(--space-1);
}
.journal-entry-card-tags {
	display: flex;
	gap: var(--space-1);
	flex-wrap: wrap;
}
.journal-tag {
	font-size: var(--text-2xs);
	color: var(--tx3);
}
.journal-detail {
	overflow-y: auto;
	padding: var(--space-6) var(--space-8);
	min-height: 0;
	min-width: 0;
}
.journal-detail-header {
	display: flex;
	justify-content: space-between;
	align-items: flex-start;
	gap: var(--space-4);
	margin-bottom: var(--space-4);
	flex-wrap: wrap;
}
.journal-detail-meta {
	display: flex;
	align-items: center;
	gap: var(--space-2);
	flex-wrap: wrap;
}
.journal-detail-mood {
	font-size: var(--text-lg);
	line-height: 1;
}
.journal-detail-date {
	font-size: var(--text-xs);
	font-weight: 700;
	letter-spacing: 0.08em;
	text-transform: uppercase;
	color: var(--tx3);
}
.journal-detail-tag {
	font-size: var(--text-xs);
	color: var(--tx3);
	background: var(--bg3);
	padding: var(--space-0-5) var(--space-2);
	border-radius: var(--radius-full);
}
.journal-detail-actions {
	display: flex;
	gap: var(--space-2);
	flex-shrink: 0;
}
.journal-detail-title {
	font-family: var(--sf);
	font-size: clamp(var(--text-2xl), 4vw, var(--text-4xl));
	font-weight: 600;
	line-height: 1.2;
	margin: 0 0 var(--space-5) 0;
	color: var(--tx);
}
.journal-detail-body {
	font-size: var(--text-base);
	line-height: 1.6;
	color: var(--tx);
	margin: 0 0 var(--space-6) 0;
	white-space: pre-wrap;
}
.journal-detail-footer {
	font-size: var(--text-xs);
	color: var(--tx3);
	margin-top: var(--space-8);
	padding-top: var(--space-4);
	border-top: 0.5px solid var(--bd);
}
.journal-empty-detail {
	font-size: var(--text-sm);
	color: var(--tx3);
	padding: var(--space-8);
}
@media (max-width: 900px) {
	.journal-layout {
		grid-template-columns: 1fr;
		min-height: auto;
	}
	.journal-sidebar {
		border-right: none;
		border-bottom: 0.5px solid var(--bd);
		max-height: 42vh;
	}
}

.journal-shell,
.entries-layout,
.letters-layout,
.letter-modal-grid,
.letter-meta-column {
	display: grid;
	gap: var(--space-4);
}

.composer-actions {
	display: flex;
	justify-content: flex-end;
	gap: var(--space-4);
	align-items: flex-start;
	flex-wrap: wrap;
}

.entries-layout {
	grid-template-columns: minmax(0, 0.95fr) minmax(0, 1.2fr);
	align-items: start;
}

.entries-layout--single {
	display: block;
}

.entries-search-input {
	border: 1px solid var(--bd);
	border-radius: var(--radius-lg);
	padding: var(--space-1-5) var(--space-3-5);
	font-size: var(--text-sm);
	font-family: var(--ss);
	background: var(--bg3);
	width: 200px;
	color: var(--fg);
	transition: border-color 0.15s, box-shadow 0.15s;
}

.entries-search-input:focus {
	outline: none;
	border-color: var(--g400);
	box-shadow: var(--shadow-focus);
}

.letter-meta-column label,
.letter-text-column {
	display: grid;
	gap: var(--space-1);
}
.letter-text-column {
	display: flex;
	flex-direction: column;
}
.letter-text-column textarea {
	flex: 1;
	min-height: 240px;
	resize: vertical;
}

.letter-meta-column label > span,
.letter-text-column > span {
	font-size: var(--text-xs);
	font-weight: 500;
	letter-spacing: 0.4px;
	color: var(--tx2);
	text-transform: uppercase;
}

:global(.entry-composer.card) :global(input.input),
:global(.entry-composer.card) .journal-textarea,
.letter-meta-column input,
.letter-meta-column select,
.letter-text-column textarea {
	width: 100%;
	padding: var(--space-2) var(--space-3);
	border-radius: var(--radius-lg);
	border: 0.5px solid var(--bd2);
	background: var(--bg3);
	color: var(--tx);
	font-family: var(--ss);
	font-size: var(--text-sm);
	box-sizing: border-box;
}

:global(.entry-composer.card) :global(input.input:focus),
:global(.entry-composer.card) .journal-textarea:focus,
.letter-meta-column input:focus,
.letter-meta-column select:focus,
.letter-text-column textarea:focus {
	outline: none;
	border-color: var(--g400);
	box-shadow: var(--shadow-focus);
}

.tag-row {
	display: flex;
	gap: var(--space-2);
	flex-wrap: wrap;
	margin-top: var(--space-2);
}

.tag-chip {
	border-radius: var(--radius-pill);
	padding: var(--space-1) var(--space-2);
	background: var(--bg2);
	font-size: var(--text-sm);
	color: var(--tx2);
}

.journal-entry-people-field {
	display: grid;
	gap: var(--space-2);
}

.journal-entry-people-label {
	font-size: var(--text-xs);
	font-weight: 500;
	letter-spacing: 0.4px;
	color: var(--tx2);
	text-transform: uppercase;
}

.journal-entry-people-row {
	margin-top: 0;
	max-height: 112px;
	overflow: auto;
	padding-right: var(--space-1);
}

.journal-entry-people-row--selected {
	max-height: none;
	overflow: visible;
}

.journal-entry-people-search {
	width: 100%;
	max-width: 100%;
}

.journal-person-chip {
	border: 1px solid var(--bd2);
	display: inline-flex;
	align-items: center;
	gap: var(--space-1);
	padding: var(--space-1) var(--space-2) var(--space-1) 3px;
	background: var(--bg3);
	color: var(--tx2);
	cursor: pointer;
	border-radius: var(--radius-pill);
	font-size: var(--text-sm);
	font-weight: 500;
	transition: background 0.12s, border-color 0.12s, color 0.12s;
}

.journal-person-chip-i {
	width: 18px;
	height: 18px;
	border-radius: var(--radius-pill);
	display: inline-flex;
	align-items: center;
	justify-content: center;
	font-size: var(--text-xs);
	font-weight: 700;
	line-height: 1;
	color: #fff;
	background: var(--b400);
}

.journal-person-chip.selected {
	border-color: var(--b400);
	background: var(--b50);
	color: var(--b600);
}

.text-link {
	background: none;
	border: none;
	padding: 0;
	color: var(--tx2);
	font-size: var(--text-sm);
	cursor: pointer;
	text-decoration: none;
}
.text-link:hover { text-decoration: underline; }

.letter-modal-grid {
	grid-template-columns: minmax(18rem, 22rem) minmax(0, 1fr);
	align-items: stretch;
}

.person-picker {
	max-height: 14rem;
	overflow: auto;
	border-radius: var(--radius-lg);
	border: 0.5px solid var(--bd2);
	border-top: none;
	background: var(--bg);
	margin-top: 0;
	border-top-left-radius: 0;
	border-top-right-radius: 0;
}
.letter-person-field-wrap {
	display: flex;
	flex-direction: column;
}
.letter-person-field-wrap .field {
	margin-bottom: 0;
}
:global(.field input.person-search-open) {
	border-bottom-left-radius: 0 !important;
	border-bottom-right-radius: 0 !important;
	border-bottom-color: transparent !important;
}

.person-picker button,
.person-picker-empty {
	width: 100%;
	padding: var(--space-2) var(--space-3);
	text-align: left;
	background: transparent;
	border: 0;
	color: var(--tx);
	font-family: var(--ss);
	font-size: var(--text-sm);
	display: flex;
	align-items: center;
	gap: var(--space-2);
	cursor: pointer;
}

.person-picker-av {
	width: 22px;
	height: 22px;
	border-radius: 50%;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	font-size: 9px;
	font-weight: 700;
	color: #fff;
	flex-shrink: 0;
}

.person-picker-info {
	display: flex;
	flex-direction: column;
	gap: 1px;
	min-width: 0;
}

.person-picker-name {
	font-size: var(--text-sm);
	color: var(--tx);
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
}

.person-picker button:hover {
	background: var(--bg2);
}

.person-picker button + button {
	border-top: 0.5px solid var(--bd);
}

.person-picker small {
	color: var(--tx2);
}

/* Journal letter toolbar matching original */
.journal-list-toolbar {
	display: flex;
	flex-direction: column;
	gap: var(--space-3);
	width: 100%;
}

.journal-letter-toolbar-main {
	display: flex;
	flex-wrap: nowrap;
	gap: var(--space-3);
	align-items: center;
	width: 100%;
}

.journal-list-count {
	font-size: var(--text-sm);
	color: var(--tx2);
	white-space: nowrap;
}

.journal-search-input {
	flex: 1 1 0;
	min-width: 0;
	padding: var(--space-2) var(--space-3);
	border-radius: var(--radius-lg);
	border: 0.5px solid var(--bd2);
	background: var(--bg3);
	color: var(--tx);
	font-family: var(--ss);
	font-size: var(--text-sm);
}

.journal-search-input:focus {
	outline: none;
	border-color: var(--g400);
	box-shadow: var(--shadow-focus);
}

.journal-letter-toolbar-select {
	padding: var(--space-2) var(--space-3);
	border-radius: var(--radius-lg);
	border: 0.5px solid var(--bd2);
	background: var(--bg3);
	color: var(--tx);
	font-family: var(--ss);
	font-size: var(--text-sm);
	cursor: pointer;
}

.journal-letter-toolbar-select:focus {
	outline: none;
	border-color: var(--g400);
}

.journal-letter-filter-toggle {
	padding: var(--space-2) var(--space-3);
	border-radius: var(--radius-lg);
	border: 0.5px solid var(--bd2);
	background: var(--bg3);
	color: var(--tx2);
	font-family: var(--ss);
	font-size: var(--text-sm);
	cursor: pointer;
	transition: background 0.12s, color 0.12s;
}

.journal-letter-filter-toggle:hover {
	background: var(--bg2);
	color: var(--tx);
}

.journal-letter-filter-toggle.on {
	background: color-mix(in srgb, var(--g400) 18%, transparent);
	border-color: color-mix(in srgb, var(--g400) 50%, transparent);
	color: var(--tx);
}

.journal-letter-filter-row {
	display: flex;
	flex-wrap: wrap;
	gap: var(--space-2);
	align-items: center;
	padding-top: var(--space-2);
	border-top: 0.5px solid var(--bd);
}

.journal-letter-filter-clear {
	padding: var(--space-2) 0;
	border: none;
	background: transparent;
	color: var(--g400);
	font-family: var(--ss);
	font-size: var(--text-sm);
	cursor: pointer;
	text-decoration: underline;
}

.journal-letter-filter-clear:hover {
	color: var(--tx);
}

/* People letters archive - matching original */
.people-letters-archive {
	display: flex;
	flex-direction: column;
	gap: var(--space-3);
}

.people-letters-archive-item {
	display: grid;
	grid-template-columns: 2.5rem 1fr auto;
	gap: var(--space-3);
	align-items: start;
	padding: var(--space-3);
	background: var(--bg3);
	border-radius: var(--surface-radius);
	border: 0.5px solid var(--bd);
}

.people-letters-archive-av {
	width: 2.5rem;
	height: 2.5rem;
	border-radius: 50%;
	display: flex;
	align-items: center;
	justify-content: center;
	font-size: var(--text-sm);
	font-weight: 600;
	color: #fff;
	background: var(--tx2);
	flex-shrink: 0;
	border: none;
	cursor: pointer;
}

.people-letters-archive-av:hover {
	opacity: 0.85;
}

.people-letters-archive-card {
	display: grid;
	gap: var(--space-2);
	padding: 0;
	border: none;
	background: transparent;
	color: var(--tx);
	text-align: left;
	cursor: pointer;
}

.people-letters-archive-card:hover {
	color: var(--g400);
}

.people-letters-archive-meta {
	font-size: var(--text-sm);
	font-family: var(--ss);
	color: var(--tx2);
	display: flex;
	flex-wrap: wrap;
	gap: var(--space-1-5);
	align-items: baseline;
}

.people-letters-archive-person {
	font-weight: 600;
	color: var(--tx);
}

.people-letters-archive-preview {
	font-size: var(--text-sm);
	font-family: var(--ss);
	color: var(--tx2);
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
	max-width: 100%;
}
.letter-direction-badge {
	font-size: var(--text-xs);
	font-family: var(--ss);
	padding: 1px var(--space-1-5);
	border-radius: var(--radius-full, 999px);
	font-weight: 500;
}
.letter-compose-row {
	display: flex;
	gap: var(--space-3);
	align-items: flex-start;
}
.letter-compose-row-field {
	flex: 1;
	min-width: 0;
}
.letter-direction-badge--sent {
	background: color-mix(in srgb, var(--accent, #6c47ff) 12%, transparent);
	color: var(--accent, #6c47ff);
}
.letter-direction-badge--received {
	background: color-mix(in srgb, var(--g500, #5a8a3c) 12%, transparent);
	color: var(--g700, #3d6a24);
}

@media (max-width: 900px) {
	.entries-layout,
	.letter-modal-grid {
		grid-template-columns: 1fr;
	}
}

/* ─── Letter guidance panel ────────────────────────────────────────────── */
.letter-guidance { margin-top: var(--space-3); padding: var(--space-3); background: var(--bg2); border-radius: var(--radius-md); border: 0.5px solid var(--bd); font-size: var(--text-sm); }
.letter-guidance-empty { color: var(--tx3); font-style: italic; }
.letter-guidance-title { font-weight: 600; font-size: var(--text-sm); margin-top: var(--space-2); margin-bottom: var(--space-1); color: var(--tx); }
.letter-guidance-title:first-child { margin-top: 0; }
.letter-guidance-ok { color: var(--g600); font-size: var(--text-sm); }
.letter-guidance-grammar-ok { margin-top: var(--space-1-5); }
.letter-guidance-list { margin: 0; padding-left: 18px; }
.letter-guidance-list li { margin-bottom: var(--space-1); color: var(--tx2); line-height: 1.45; }
.letter-guidance-grammar li { color: var(--r600); }
.letter-hit-list { display: grid; gap: var(--space-2); }
.letter-hit { background: var(--bg3); border-radius: var(--radius-sm); padding: var(--space-2) var(--space-2-5); border: 0.5px solid var(--bd); }
.letter-hit-meta { font-size: var(--text-2xs); font-weight: 500; color: var(--tx2); margin-bottom: 3px; }
.letter-hit-snippet { font-size: var(--text-2xs); color: var(--tx3); line-height: 1.35; }

.journal-archive-bar {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: var(--space-3);
	margin-bottom: var(--space-3);
	padding: var(--space-2-5) var(--space-4);
	background: color-mix(in srgb, var(--g400) 8%, var(--bg3));
	border: 1px solid color-mix(in srgb, var(--g400) 24%, var(--bd));
}

.journal-archive-bar__text {
	font-size: var(--text-sm);
	line-height: var(--lh-snug);
	color: var(--tx2);
}

.journal-archive-bar__undo {
	flex-shrink: 0;
	font-weight: 600;
	color: var(--tx);
}

.journal-archive-modal-copy {
	margin: 0;
	font-size: var(--text-sm);
	line-height: var(--lh-snug);
	color: var(--tx2);
}

.journal-archived-entries {
	margin: var(--space-2) var(--space-3) var(--space-3);
	padding: 0;
	overflow: hidden;
	border: 0.5px solid color-mix(in srgb, var(--bd) 30%, transparent);
	border-radius: var(--radius-md);
	background: color-mix(in srgb, var(--bg2) 22%, var(--bg3) 78%);
	box-shadow: inset 0 1px 0 color-mix(in srgb, var(--tx) 2%, transparent);
}

.journal-archived-entries__sum {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: var(--space-2);
	padding: var(--space-1-5) var(--space-2);
	cursor: pointer;
	list-style: none;
	user-select: none;
}

.journal-archived-entries__sum::-webkit-details-marker {
	display: none;
}

.journal-archived-entries__sum::marker {
	content: '';
}

.journal-archived-entries__head {
	display: flex;
	align-items: center;
	gap: var(--space-1-5);
	min-width: 0;
}

.journal-archived-entries__title {
	font-size: var(--text-2xs);
	font-weight: 600;
	letter-spacing: 0.02em;
	color: var(--tx3);
}

.journal-archived-entries__count {
	flex-shrink: 0;
	min-width: 1rem;
	padding: 0 var(--space-1);
	border: 0.5px solid color-mix(in srgb, var(--bd) 48%, transparent);
	border-radius: var(--radius-pill);
	font-size: 0.625rem;
	font-weight: 600;
	line-height: 1.45;
	text-align: center;
	color: var(--tx3);
	background: color-mix(in srgb, var(--bg3) 75%, transparent);
}

.journal-archived-entries__chev {
	flex-shrink: 0;
	width: 0.4rem;
	height: 0.4rem;
	margin-right: 1px;
	border-right: 1.5px solid var(--tx3);
	border-bottom: 1.5px solid var(--tx3);
	opacity: 0.55;
	transform: rotate(-45deg);
	transition:
		transform 120ms ease,
		opacity 120ms ease;
}

.journal-archived-entries[open] > .journal-archived-entries__sum .journal-archived-entries__chev {
	margin-top: -1px;
	opacity: 0.75;
	transform: rotate(45deg);
}

.journal-archived-entries__body {
	padding: 0 var(--space-2) var(--space-2);
	border-top: 0.5px solid color-mix(in srgb, var(--bd) 22%, transparent);
}

.journal-archived-entries__hint {
	margin: var(--space-1) 0 var(--space-1-5);
	font-size: 0.625rem;
	line-height: 1.35;
	color: var(--tx3);
}

.journal-archived-entries__list {
	display: flex;
	flex-direction: column;
	gap: var(--space-1);
}

.journal-archived-entries__row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: var(--space-2);
	padding: var(--space-1) var(--space-1-5);
	border-radius: var(--radius-sm);
	background: color-mix(in srgb, var(--bg3) 50%, transparent);
}

.journal-archived-entries__name {
	font-size: var(--text-2xs);
	font-weight: 500;
	color: var(--tx2);
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.journal-archived-entries__restore {
	appearance: none;
	-webkit-appearance: none;
	flex-shrink: 0;
	margin: 0;
	padding: 1px var(--space-1-5);
	border: 0.5px solid color-mix(in srgb, var(--bd) 45%, transparent);
	border-radius: var(--radius-sm);
	background: color-mix(in srgb, var(--bg2) 75%, transparent);
	font-family: inherit;
	font-size: 0.625rem;
	font-weight: 600;
	line-height: 1.35;
	color: var(--tx2);
	cursor: pointer;
}

.journal-letter-archive-btn {
	align-self: center;
	flex-shrink: 0;
	white-space: nowrap;
}

.journal-letters-active-empty {
	margin: 0 0 var(--space-3);
	padding: var(--space-3) var(--space-4);
	font-size: var(--text-sm);
	color: var(--tx3);
	background: var(--bg3);
	border: 0.5px solid var(--bd);
	border-radius: var(--radius-md);
}

.journal-archived-letters {
	margin: var(--space-1) 0 var(--space-3);
	padding: 0;
	overflow: hidden;
	border: 0.5px solid color-mix(in srgb, var(--bd) 30%, transparent);
	border-radius: var(--radius-md);
	background: color-mix(in srgb, var(--bg2) 22%, var(--bg3) 78%);
	box-shadow: inset 0 1px 0 color-mix(in srgb, var(--tx) 2%, transparent);
}

.journal-archived-letters__sum {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: var(--space-2);
	padding: var(--space-1-5) var(--space-2);
	cursor: pointer;
	list-style: none;
	user-select: none;
}

.journal-archived-letters__sum::-webkit-details-marker {
	display: none;
}

.journal-archived-letters__sum::marker {
	content: '';
}

.journal-archived-letters__head {
	display: flex;
	align-items: center;
	gap: var(--space-1-5);
	min-width: 0;
}

.journal-archived-letters__title {
	font-size: var(--text-2xs);
	font-weight: 600;
	letter-spacing: 0.02em;
	color: var(--tx3);
}

.journal-archived-letters__count {
	flex-shrink: 0;
	min-width: 1rem;
	padding: 0 var(--space-1);
	border: 0.5px solid color-mix(in srgb, var(--bd) 48%, transparent);
	border-radius: var(--radius-pill);
	font-size: 0.625rem;
	font-weight: 600;
	line-height: 1.45;
	text-align: center;
	color: var(--tx3);
	background: color-mix(in srgb, var(--bg3) 75%, transparent);
}

.journal-archived-letters__chev {
	flex-shrink: 0;
	width: 0.4rem;
	height: 0.4rem;
	margin-right: 1px;
	border-right: 1.5px solid var(--tx3);
	border-bottom: 1.5px solid var(--tx3);
	opacity: 0.55;
	transform: rotate(-45deg);
	transition:
		transform 120ms ease,
		opacity 120ms ease;
}

.journal-archived-letters[open] > .journal-archived-letters__sum .journal-archived-letters__chev {
	margin-top: -1px;
	opacity: 0.75;
	transform: rotate(45deg);
}

.journal-archived-letters__body {
	padding: 0 var(--space-2) var(--space-2);
	border-top: 0.5px solid color-mix(in srgb, var(--bd) 22%, transparent);
}

.journal-archived-letters__hint {
	margin: var(--space-1) 0 var(--space-1-5);
	font-size: 0.625rem;
	line-height: 1.35;
	color: var(--tx3);
}

.journal-archived-letters__list {
	display: flex;
	flex-direction: column;
	gap: var(--space-1);
}

.journal-archived-letters__row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: var(--space-2);
	padding: var(--space-1) var(--space-1-5);
	border-radius: var(--radius-sm);
	background: color-mix(in srgb, var(--bg3) 50%, transparent);
}

.journal-archived-letters__name {
	font-size: var(--text-2xs);
	font-weight: 500;
	color: var(--tx2);
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.journal-archived-letters__restore {
	appearance: none;
	-webkit-appearance: none;
	flex-shrink: 0;
	margin: 0;
	padding: 1px var(--space-1-5);
	border: 0.5px solid color-mix(in srgb, var(--bd) 45%, transparent);
	border-radius: var(--radius-sm);
	background: color-mix(in srgb, var(--bg2) 75%, transparent);
	font-family: inherit;
	font-size: 0.625rem;
	font-weight: 600;
	line-height: 1.35;
	color: var(--tx2);
	cursor: pointer;
}

.journal-archived-letters__restore:hover {
	color: var(--tx);
	border-color: color-mix(in srgb, var(--g400) 35%, var(--bd));
}
</style>
