/* Ritual UI Kit — Habits screen */

function Habits({ habits, onToggleHabit, onAdd }) {
  const kept = habits.filter((h) => h.done).length;
  return (
    <div>
      <PageTitle
        title="Habits"
        subtitle={`${kept} of ${habits.length} kept today · ${habits.length} active`}
        action={<Button kind="primary" onClick={onAdd} style={{ whiteSpace: "nowrap" }}>+ New Habit</Button>}
      />

      <Card padding={4}>
        {habits.map((h, i) => (
          <div
            key={h.id}
            style={{
              display: "grid",
              gridTemplateColumns: "auto 1fr auto auto auto",
              alignItems: "center",
              gap: 14,
              padding: "14px 16px",
              borderBottom: i < habits.length - 1 ? "0.5px solid var(--bd)" : "none",
            }}
          >
            <Checkbox checked={h.done} onChange={() => onToggleHabit(h.id)} />
            <div>
              <div
                style={{
                  fontFamily: "var(--sf)",
                  fontSize: 16,
                  fontWeight: 600,
                  color: h.done ? "var(--tx3)" : "var(--tx)",
                  textDecoration: h.done ? "line-through" : "none",
                }}
              >
                {h.name}
              </div>
              <div style={{ fontSize: 11, color: "var(--tx3)", marginTop: 2 }}>{h.category}</div>
            </div>
            <Chip tone="neutral">{h.freq}</Chip>
            <div style={{ textAlign: "right" }}>
              <div style={{ fontFamily: "var(--sf)", fontSize: 18, fontWeight: 600, color: "#2f5610" }}>
                {h.streak}
              </div>
              <div
                style={{
                  fontSize: 9,
                  letterSpacing: "0.12em",
                  textTransform: "uppercase",
                  fontWeight: 700,
                  color: "var(--tx3)",
                }}
              >
                streak
              </div>
            </div>
            <IconButton title="Edit">⋯</IconButton>
          </div>
        ))}
      </Card>

      {/* Last 7 days mini grid */}
      <div style={{ marginTop: 12 }}>
        <Card padding={20}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
            <h2 style={{ margin: 0, fontFamily: "var(--sf)", fontSize: 20, fontWeight: 600, letterSpacing: "-0.02em" }}>
              Last 7 days
            </h2>
            <SectionLabel>Mon — Sun</SectionLabel>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "180px repeat(7, 1fr)", gap: 6, alignItems: "center" }}>
            {habits.slice(0, 5).map((h) => (
              <React.Fragment key={h.id}>
                <div style={{ fontSize: 12, color: "var(--tx2)" }}>{h.name}</div>
                {Array.from({ length: 7 }).map((_, d) => {
                  const filled = (h.id.charCodeAt(0) + d) % 3 !== 0;
                  return (
                    <div
                      key={d}
                      style={{
                        height: 24,
                        borderRadius: 6,
                        background: filled ? "#4f7f1c" : "var(--bg2)",
                        opacity: filled ? 0.4 + (d / 12) : 1,
                      }}
                    />
                  );
                })}
              </React.Fragment>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}

Object.assign(window, { Habits });
