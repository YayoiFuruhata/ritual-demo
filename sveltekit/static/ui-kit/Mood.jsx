/* Ritual UI Kit — Mood screen */

const CATS = [
  { id: "work",    label: "Work",    color: "#2f7fd4" },
  { id: "social",  label: "Social",  color: "#c94d78" },
  { id: "health",  label: "Health",  color: "#18976f" },
  { id: "growth",  label: "Growth",  color: "#6f67d4" },
];

function CategorySlider({ label, color, value, onChange }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
      <div style={{ width: 80, fontSize: 12, color: "var(--tx2)" }}>{label}</div>
      <div style={{ flex: 1, display: "flex", gap: 6 }}>
        {[1, 2, 3, 4, 5].map((n) => {
          const on = value === n;
          return (
            <button
              key={n}
              type="button"
              onClick={() => onChange(n)}
              style={{
                flex: 1,
                height: 32,
                borderRadius: 8,
                border: "0.5px solid",
                borderColor: on ? color : "var(--bd)",
                background: on ? color : "var(--bg3)",
                color: on ? "#fff" : "var(--tx2)",
                fontFamily: "var(--ss)",
                fontWeight: on ? 700 : 500,
                fontSize: 12,
                cursor: "pointer",
                transition: "all 0.12s ease",
              }}
            >
              {n}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Mood({ mood, onSetMood, note, onSetNote, cats, onSetCat }) {
  return (
    <div>
      <PageTitle title="Mood" subtitle="A quick check-in. One tap, one note." />

      <Card padding={24}>
        <SectionLabel>Overall</SectionLabel>
        <EmojiMood value={mood} onChange={onSetMood} style={{ marginBottom: 24 }} />

        <SectionLabel>By area</SectionLabel>
        <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 24 }}>
          {CATS.map((c) => (
            <CategorySlider
              key={c.id}
              label={c.label}
              color={c.color}
              value={cats[c.id] ?? 3}
              onChange={(v) => onSetCat(c.id, v)}
            />
          ))}
        </div>

        <Field label="Note">
          <textarea
            value={note}
            onChange={(e) => onSetNote(e.target.value)}
            rows={3}
            placeholder="What's on your mind?"
            style={{
              width: "100%",
              boxSizing: "border-box",
              fontFamily: "var(--ss)",
              fontSize: 13,
              color: "var(--tx)",
              background: "var(--bg3)",
              border: "0.5px solid var(--bd)",
              borderRadius: 10,
              padding: "10px 12px",
              outline: "none",
              resize: "vertical",
              lineHeight: 1.5,
            }}
          />
        </Field>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 18 }}>
          <Button kind="ghost">Skip today</Button>
          <Button kind="primary">Save check-in</Button>
        </div>
      </Card>

      {/* Recent history */}
      <div style={{ marginTop: 12 }}>
        <Card padding={20}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
            <h2 style={{ margin: 0, fontFamily: "var(--sf)", fontSize: 20, fontWeight: 600, letterSpacing: "-0.02em" }}>
              Last 14 days
            </h2>
            <SectionLabel>scroll →</SectionLabel>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(14, 1fr)", gap: 4 }}>
            {Array.from({ length: 14 }).map((_, i) => {
              const v = ((i * 7) % 5) + 1;
              const m = MOODS.find((m) => m.v === v);
              return (
                <div key={i} style={{ textAlign: "center" }}>
                  <div
                    style={{
                      aspectRatio: 1,
                      borderRadius: 8,
                      background: m.c,
                      opacity: 0.85,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: 14,
                    }}
                  >
                    {m.e}
                  </div>
                  <div style={{ fontSize: 9, color: "var(--tx3)", marginTop: 3 }}>
                    {new Date(Date.now() - (13 - i) * 86400000).getDate()}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      </div>
    </div>
  );
}

Object.assign(window, { Mood, CategorySlider });
