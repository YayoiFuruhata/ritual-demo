export { default as Card } from './Card.svelte';
export { default as Button } from './Button.svelte';
export { default as IconButton } from './IconButton.svelte';
export { default as SectionLabel } from './SectionLabel.svelte';
export { default as Field } from './Field.svelte';
export { default as Input } from './Input.svelte';
export { default as Select } from './Select.svelte';
export { default as Chip } from './Chip.svelte';
export { default as Checkbox } from './Checkbox.svelte';
export { default as ProgressBar } from './ProgressBar.svelte';
export { default as EmojiMood } from './EmojiMood.svelte';
export { default as Stat } from './Stat.svelte';
export { default as PageTitle } from './PageTitle.svelte';
export { default as PersonChip } from './PersonChip.svelte';
export { default as Avatar } from './Avatar.svelte';
export { default as Donut } from './Donut.svelte';
export { default as Sparkline } from './Sparkline.svelte';
export { default as CardHead } from './CardHead.svelte';
export { default as Tabs } from './Tabs.svelte';
export { default as Switch } from './Switch.svelte';
export { default as Modal } from './Modal.svelte';
export type { TabItem } from './Tabs.svelte';
export type { SwitchOption } from './Switch.svelte';

export const CHIP_TONES = {
	green: { bg: '#e2eed0', fg: '#27450d' },
	teal: { bg: '#dff5ec', fg: '#0c6b4f' },
	amber: { bg: '#f8ebd8', fg: '#7a4a0a' },
	red: { bg: '#fce8e8', fg: '#9a2f2e' },
	blue: { bg: '#e3eefc', fg: '#0f4a85' },
	purple: { bg: '#eceafd', fg: '#4a42b0' },
	pink: { bg: '#f8e8ef', fg: '#9a3458' },
	fire: { bg: '#fde4d4', fg: '#8c3a1a' },
	warm: { bg: '#fdf3d8', fg: '#7a5010' },
	neutral: { bg: 'var(--bg2)', fg: 'var(--tx2)' }
} as const;

export const MOODS = [
	{ v: 5, e: '😄', lb: 'Great', c: '#18976f' },
	{ v: 4, e: '🙂', lb: 'Good', c: '#4f7f1c' },
	{ v: 3, e: '😐', lb: 'Okay', c: '#a86812' },
	{ v: 2, e: '😔', lb: 'Low', c: '#c94d78' },
	{ v: 1, e: '😞', lb: 'Rough', c: '#9a2f2e' }
] as const;

export type ChipTone = keyof typeof CHIP_TONES;
export type MoodValue = (typeof MOODS)[number]['v'];
