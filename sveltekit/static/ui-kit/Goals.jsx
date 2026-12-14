/* Ritual UI Kit — Goals screen */

function Goals({ goals, onToggleGoal, onAdd }) {
  const upcoming = goals.filter((g) => !g.done);
  const done = goals.filter((g) => g.done);

  return (
    <div>
      <PageTitle
        title="Goals"
        subtitle={`${upcoming.length} active · ${done.length} kept`}
        action={<Button kind="primary" onClick={onAdd} style={{ whiteSpace: "nowrap" }}>+ New Goal</Button>}
      />

      <SectionLabel>Active</SectionLabel>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        {upcoming.map((g) => {
          const tone =
            g.daysLeft == null ? "neutral" :
            g.daysLeft <= 1 ? "red" :
            g.daysLeft <= 7 ? "amber" :
            "green";
          const dlabel =
            g.daysLeft == null ? "no deadline" :
            g.daysLeft === 0 ? "today" :
            g.daysLeft === 1 ? "tomorrow" :
            g.daysLeft < 0 ? `${-g.daysLeft}d overdue` :
            `in ${g.daysLeft}d`;
          return (
            <Card key={g.id} hover padding={18}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                <h3 style={{ margin: 0, fontFamily: "var(--sf)", fontSize: 18, fontWeight: 600, lineHeight: 1.3 }}>
                  {g.name}
                </h3>
                <Chip tone={tone}>{dlabel}</Chip>
              </div>
              <div style={{ fontSize: 12, color: "var(--tx3)", marginTop: 6 }}>{g.category}</div>
              {g.subtasks && (
                <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 6 }}>
                  {g.subtasks.map((s, i) => (
                    <Checkbox key={i} checked={s.done} onChange={() => {}} label={s.text} />
                  ))}
                </div>
              )}
              <div style={{ marginTop: 12, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <ProgressBar
                  value={g.progress ?? 0}
                  style={{ flex: 1, marginRight: 12 }}
                  color={tone === "red" ? "#d94a48" : tone === "amber" ? "#a86812" : "#4f7f1c"}
                />
                <div style={{ fontFamily: "ui-monospace, monospace", fontSize: 11, color: "var(--tx2)" }}>
                  {g.progress ?? 0}%
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      {done.length > 0 && (
        <>
          <SectionLabel style={{ marginTop: 24 }}>Kept</SectionLabel>
          <Card padding={4}>
            {done.map((g, i) => (
              <div
                key={g.id}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 14,
                  padding: "12px 16px",
                  borderBottom: i < done.length - 1 ? "0.5px solid var(--bd)" : "none",
                  opacity: 0.7,
                }}
              >
                <Checkbox checked={true} onChange={() => onToggleGoal(g.id)} label={g.name} />
                <span style={{ flex: 1 }} />
                <Chip tone="teal">kept</Chip>
              </div>
            ))}
          </Card>
        </>
      )}
    </div>
  );
}

Object.assign(window, { Goals });
