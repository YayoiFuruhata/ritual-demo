/* Ritual UI Kit — Summary screen
 * Greeting + today's habits checklist + mood check-in + due goals.
 * Mirrors Ritual App/sveltekit/src/routes/summary/+page.svelte. */

function PageTitle({ title, subtitle, action }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "flex-end",
        justifyContent: "space-between",
        margin: "20px 0 16px",
        gap: 16,
      }}
    >
      <div style={{ minWidth: 0, flex: 1 }}>
        <h1
          style={{
            margin: 0,
            fontFamily: "var(--sf)",
            fontSize: 36,
            fontWeight: 500,
            letterSpacing: "-0.03em",
            lineHeight: 1.05,
            color: "var(--tx)",
          }}
        >
          {title}
        </h1>
        {subtitle && (
          <div style={{ fontSize: 13, color: "var(--tx2)", marginTop: 6 }}>{subtitle}</div>
        )}
      </div>
      {action}
    </div>
  );
}

function Stat({ value, label, color = "var(--tx)" }) {
  return (
    <div>
      <div
        style={{
          fontFamily: "var(--sf)",
          fontSize: 26,
          fontWeight: 600,
          letterSpacing: "-0.02em",
          lineHeight: 1,
          color,
        }}
      >
        {value}
      </div>
      <div
        style={{
          fontSize: 10,
          letterSpacing: "0.12em",
          textTransform: "uppercase",
          fontWeight: 700,
          color: "var(--tx3)",
          marginTop: 4,
        }}
      >
        {label}
      </div>
    </div>
  );
}

function Summary({ habits, onToggleHabit, mood, onSetMood, goals, onOpenGoals }) {
  const hour = new Date().getHours();
  const greet = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const doneCount = habits.filter((h) => h.done).length;
  const dueGoals = goals.filter((g) => !g.done && g.daysLeft != null && g.daysLeft <= 7);

  return (
    <div>
      <PageTitle
        title={`${greet}.`}
        subtitle={`${doneCount} of ${habits.length} habits kept today.`}
      />

      {/* Stats row */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12, marginBottom: 16 }}>
        <Card padding={16}><Stat value={doneCount} label="Today · kept" color="#2f5610" /></Card>
        <Card padding={16}><Stat value="14d" label="Longest streak" color="#0c6b4f" /></Card>
        <Card padding={16}><Stat value={dueGoals.length} label="Goals due soon" color="#a86812" /></Card>
        <Card padding={16}><Stat value={mood ? MOODS.find((m) => m.v === mood).lb : "—"} label="Today · mood" color={mood ? MOODS.find((m) => m.v === mood).c : "var(--tx3)"} /></Card>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr", gap: 12 }}>
        {/* Today's habits */}
        <Card padding={20}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
            <h2 style={{ margin: 0, fontFamily: "var(--sf)", fontSize: 20, fontWeight: 600, letterSpacing: "-0.02em" }}>
              Today's habits
            </h2>
            <Button kind="ghost" size="sm">View all</Button>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {habits.map((h) => (
              <div key={h.id} style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <Checkbox checked={h.done} onChange={() => onToggleHabit(h.id)} />
                <div style={{ flex: 1 }}>
                  <div
                    style={{
                      fontSize: 14,
                      fontWeight: 500,
                      color: h.done ? "var(--tx3)" : "var(--tx)",
                      textDecoration: h.done ? "line-through" : "none",
                    }}
                  >
                    {h.name}
                  </div>
                  <div style={{ fontSize: 11, color: "var(--tx3)", marginTop: 2 }}>
                    {h.streak ? `${h.streak}-day streak · ` : ""}
                    {h.freq}
                  </div>
                </div>
                <Chip tone={h.done ? "green" : "neutral"}>{h.done ? "kept" : "today"}</Chip>
              </div>
            ))}
          </div>
        </Card>

        {/* Mood check-in */}
        <Card padding={20}>
          <h2 style={{ margin: "0 0 14px", fontFamily: "var(--sf)", fontSize: 20, fontWeight: 600, letterSpacing: "-0.02em" }}>
            How's today?
          </h2>
          <EmojiMood value={mood} onChange={onSetMood} />
          <p style={{ margin: "14px 0 0", fontSize: 12, color: "var(--tx3)", lineHeight: 1.5 }}>
            One tap. Add a note in the Mood tab.
          </p>
        </Card>
      </div>

      {/* Goals due soon */}
      <div style={{ marginTop: 12 }}>
        <Card padding={20}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
            <h2 style={{ margin: 0, fontFamily: "var(--sf)", fontSize: 20, fontWeight: 600, letterSpacing: "-0.02em" }}>
              Goals due soon
            </h2>
            <Button kind="ghost" size="sm" onClick={onOpenGoals}>Open Goals</Button>
          </div>
          {dueGoals.length === 0 ? (
            <div style={{ fontSize: 13, color: "var(--tx3)" }}>Nothing due in the next 7 days.</div>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              {dueGoals.map((g) => {
                const tone = g.daysLeft <= 1 ? "red" : g.daysLeft <= 3 ? "amber" : "green";
                const label = g.daysLeft === 0 ? "today" : g.daysLeft === 1 ? "tomorrow" : `in ${g.daysLeft}d`;
                return (
                  <div
                    key={g.id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "10px 12px",
                      background: "var(--bg)",
                      border: "0.5px solid var(--bd)",
                      borderRadius: 12,
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 500, color: "var(--tx)" }}>{g.name}</div>
                      <div style={{ fontSize: 11, color: "var(--tx3)", marginTop: 2 }}>{g.category}</div>
                    </div>
                    <Chip tone={tone}>{label}</Chip>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

Object.assign(window, { Summary, PageTitle, Stat });
