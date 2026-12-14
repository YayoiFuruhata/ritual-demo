/* Ritual UI Kit — People (Social) screen */

const REL_TONES = {
  Family: "pink",
  Friend: "green",
  Partner: "pink",
  Coworker: "blue",
  Mentor: "purple",
};

function PersonAvatar({ name, color, size = 40 }) {
  const initials = name.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase();
  return (
    <div
      style={{
        width: size, height: size,
        borderRadius: 999,
        background: color || "#e6e2d8",
        color: "#fff",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontFamily: "var(--sf)",
        fontWeight: 600,
        fontSize: size * 0.4,
        flexShrink: 0,
      }}
    >
      {initials}
    </div>
  );
}

function PeopleGrid({ people, onOpen }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 10 }}>
      {people.map((p) => {
        const tone = REL_TONES[p.relCat] || "neutral";
        return (
          <Card key={p.id} hover padding={14} onClick={() => onOpen(p.id)}>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <PersonAvatar name={p.name} color={p.color} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontFamily: "var(--sf)", fontSize: 16, fontWeight: 600 }}>{p.name}</div>
                <div style={{ fontSize: 11, color: "var(--tx3)", marginTop: 2 }}>
                  Last seen {p.lastSeen}
                </div>
              </div>
              <Chip tone={tone}>{p.relCat}</Chip>
            </div>
          </Card>
        );
      })}
    </div>
  );
}

function PersonDetail({ person, onBack }) {
  const tone = REL_TONES[person.relCat] || "neutral";
  return (
    <div>
      <Button kind="ghost" size="sm" onClick={onBack} style={{ marginBottom: 12 }}>← Back to roster</Button>
      <Card padding={24}>
        <div style={{ display: "flex", alignItems: "center", gap: 18, marginBottom: 18 }}>
          <PersonAvatar name={person.name} color={person.color} size={64} />
          <div style={{ flex: 1 }}>
            <h1 style={{ margin: 0, fontFamily: "var(--sf)", fontSize: 30, fontWeight: 500, letterSpacing: "-0.03em", lineHeight: 1.05 }}>
              {person.name}
            </h1>
            <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
              <Chip tone={tone}>{person.relCat}</Chip>
              {person.city && <Chip tone="neutral">{person.city}</Chip>}
            </div>
          </div>
          <Button kind="secondary">Log a meet-up</Button>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
          <Field label="Last contacted">
            <div style={{ fontSize: 13, color: "var(--tx2)" }}>{person.lastContacted || "—"}</div>
          </Field>
          <Field label="Birthday">
            <div style={{ fontSize: 13, color: "var(--tx2)" }}>{person.birthday || "—"}</div>
          </Field>
          <Field label="Met through">
            <div style={{ fontSize: 13, color: "var(--tx2)" }}>{person.metThrough || "—"}</div>
          </Field>
          <Field label="Occupation">
            <div style={{ fontSize: 13, color: "var(--tx2)" }}>{person.occupation || "—"}</div>
          </Field>
        </div>

        {person.tags && (
          <>
            <SectionLabel style={{ marginTop: 18 }}>Tags</SectionLabel>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {person.tags.map((t) => <Chip key={t} tone="neutral">{t}</Chip>)}
            </div>
          </>
        )}

        {person.notes && (
          <>
            <SectionLabel style={{ marginTop: 18 }}>Recent notes</SectionLabel>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {person.notes.map((n, i) => (
                <div
                  key={i}
                  style={{
                    padding: "10px 12px",
                    background: "var(--bg)",
                    border: "0.5px solid var(--bd)",
                    borderRadius: 12,
                    fontSize: 13,
                    color: "var(--tx2)",
                    lineHeight: 1.5,
                  }}
                >
                  <div style={{ fontSize: 11, color: "var(--tx3)", marginBottom: 4 }}>{n.date}</div>
                  {n.text}
                </div>
              ))}
            </div>
          </>
        )}
      </Card>
    </div>
  );
}

function People({ people, openId, onOpen, onBack, onAdd }) {
  const person = people.find((p) => p.id === openId);
  if (person) return <PersonDetail person={person} onBack={onBack} />;
  return (
    <div>
      <PageTitle
        title="People"
        subtitle={`${people.length} in your roster`}
        action={<Button kind="primary" onClick={onAdd} style={{ whiteSpace: "nowrap" }}>+ New Person</Button>}
      />
      <PeopleGrid people={people} onOpen={onOpen} />
    </div>
  );
}

Object.assign(window, { People, PeopleGrid, PersonDetail, PersonAvatar });
