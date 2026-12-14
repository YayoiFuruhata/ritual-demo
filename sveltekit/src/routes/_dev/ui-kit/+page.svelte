<script lang="ts">
  import { dev } from '$app/environment';
  import { error } from '@sveltejs/kit';
  if (!dev) throw error(404);

  import {
    Card, Button, IconButton, SectionLabel, Field, Input, Select,
    Chip, Checkbox, ProgressBar, EmojiMood, Stat, PageTitle, PersonChip,
    CHIP_TONES, MOODS,
  } from '$lib/components/ui/index.js';
  import type { ChipTone } from '$lib/components/ui/index.js';

  let checkboxChecked = $state(false);
  let inputValue = $state('');
  let selectValue = $state('b');
  let moodValue = $state<number | null>(null);
</script>

<svelte:head><title>UI Kit Showcase</title></svelte:head>

<main class="showcase">
  <h1>Ritual UI Kit — Svelte Primitives</h1>
  <p class="subtitle">All 14 primitives, all variants. Dev-only (<code>/_dev/ui-kit</code>).</p>

  <!-- PageTitle -->
  <section>
    <h2>PageTitle</h2>
    <PageTitle title="Good morning." subtitle="3 of 5 habits kept today." />
    <PageTitle title="No subtitle." />
    <PageTitle title="With action.">
      {#snippet action()}<Button kind="primary" size="sm">+ New</Button>{/snippet}
    </PageTitle>
  </section>

  <!-- Stat -->
  <section>
    <h2>Stat</h2>
    <div class="row">
      <Card><Stat value={5} label="Today · kept" color="#2f5610" /></Card>
      <Card><Stat value="14d" label="Longest streak" color="#0c6b4f" /></Card>
      <Card><Stat value={3} label="Goals due soon" color="#a86812" /></Card>
      <Card><Stat value="Good" label="Today · mood" /></Card>
    </div>
  </section>

  <!-- Card -->
  <section>
    <h2>Card</h2>
    <div class="row">
      <Card>Default card</Card>
      <Card padding={8}>Tight padding (8px)</Card>
      <Card hover onclick={() => {}}>Hover me</Card>
    </div>
  </section>

  <!-- Button -->
  <section>
    <h2>Button</h2>
    <div class="row wrap">
      {#each (['primary', 'secondary', 'ghost', 'destructive'] as const) as kind}
        {#each (['md', 'sm'] as const) as size}
          <Button {kind} {size}>{kind} / {size}</Button>
        {/each}
      {/each}
      <Button kind="primary" disabled>Disabled</Button>
    </div>
  </section>

  <!-- IconButton -->
  <section>
    <h2>IconButton</h2>
    <div class="row">
      <IconButton title="Settings">⚙</IconButton>
      <IconButton title="Close">×</IconButton>
      <IconButton title="Edit">✎</IconButton>
    </div>
  </section>

  <!-- SectionLabel -->
  <section>
    <h2>SectionLabel</h2>
    <SectionLabel>Browse</SectionLabel>
    <SectionLabel>Create</SectionLabel>
  </section>

  <!-- Field + Input -->
  <section>
    <h2>Field + Input</h2>
    <div class="col">
      <Field label="Full name">
        <Input bind:value={inputValue} placeholder="Enter name…" />
      </Field>
      <Field label="Notes">
        <Input bind:value={inputValue} placeholder="Optional notes…" />
      </Field>
    </div>
    <p style="font-size:var(--text-sm);color:var(--tx3)">Value: {inputValue || '(empty)'}</p>
  </section>

  <!-- Select -->
  <section>
    <h2>Select</h2>
    <Field label="Category">
      <Select bind:value={selectValue}>
        <option value="a">Option A</option>
        <option value="b">Option B</option>
        <option value="c">Option C</option>
      </Select>
    </Field>
    <p style="font-size:var(--text-sm);color:var(--tx3)">Value: {selectValue}</p>
  </section>

  <!-- Chip -->
  <section>
    <h2>Chip — all {Object.keys(CHIP_TONES).length} tones</h2>
    <div class="row wrap">
      {#each Object.keys(CHIP_TONES) as tone (tone)}
        <Chip tone={tone as ChipTone}>{tone}</Chip>
      {/each}
    </div>
  </section>

  <!-- Checkbox -->
  <section>
    <h2>Checkbox</h2>
    <div class="col">
      <Checkbox bind:checked={checkboxChecked} label="Toggle me" />
      <Checkbox checked={true} label="Pre-checked (strikethrough)" />
      <Checkbox checked={false} label="Unchecked" />
    </div>
  </section>

  <!-- ProgressBar -->
  <section>
    <h2>ProgressBar</h2>
    <div class="col">
      <ProgressBar value={0} />
      <ProgressBar value={33} />
      <ProgressBar value={66} color="var(--a400, #a86812)" />
      <ProgressBar value={100} color="var(--g500, #4f7f1c)" />
    </div>
  </section>

  <!-- EmojiMood -->
  <section>
    <h2>EmojiMood</h2>
    <EmojiMood bind:value={moodValue} />
    <p style="font-size:var(--text-sm);color:var(--tx3);margin-top:8px">
      Selected: {moodValue != null ? MOODS.find((m) => m.v === moodValue)?.lb ?? '—' : '(none)'}
    </p>
  </section>

  <!-- PersonChip -->
  <section>
    <h2>PersonChip</h2>
    <div class="row wrap">
      <PersonChip name="Alpha Beta" color="#4f7f1c" />
      <PersonChip name="Gamma Delta" color="#0c6b4f" />
      <PersonChip name="Epsilon Zeta" color="#a86812" />
      <PersonChip name="Alpha Beta" color="#4f7f1c" size="md" />
      <PersonChip name="Single" />
    </div>
  </section>
</main>

<style>
  .showcase {
    max-width: 860px;
    margin: 0 auto;
    padding: var(--space-8) var(--space-6) 80px;
    font-family: var(--ss);
    color: var(--tx);
  }
  h1 {
    font-family: var(--sf);
    font-size: 32px;
    font-weight: 500;
    letter-spacing: -0.03em;
    margin: 0 0 var(--space-1);
    color: var(--tx);
  }
  .subtitle {
    font-size: var(--text-sm-md);
    color: var(--tx3);
    margin: 0 0 var(--space-9);
  }
  section {
    margin-bottom: 40px;
  }
  h2 {
    font-family: var(--ss);
    font-size: var(--text-2xs);
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--tx3);
    margin: 0 0 var(--space-3);
    padding-bottom: 6px;
    border-bottom: 0.5px solid var(--bd);
  }
  .row {
    display: flex;
    align-items: center;
    gap: var(--space-2-5);
  }
  .row.wrap { flex-wrap: wrap; }
  .col {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    max-width: 320px;
  }
</style>
