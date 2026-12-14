/* Ritual UI Kit — App Shell
 * Sticky header (brand + tagline + reload + settings)
 * + sidebar nav with Browse / Create / Info sections.
 * Mirrors Ritual App/sveltekit/src/routes/+layout.svelte. */

const TABS = [
  { id: "summary",  label: "Summary" },
  { id: "habits",   label: "Habits" },
  { id: "goals",    label: "Goals" },
  { id: "mood",     label: "Mood" },
  { id: "people",   label: "People" },
  { id: "journal",  label: "Journal" },
  { id: "insights", label: "Insights" },
  { id: "career",   label: "Career" },
  { id: "skills",   label: "Skills focus" },
];

function AppHeader({ date, loadedAt, onReload }) {
  const [openDisclosure, setOpenDisclosure] = React.useState(false);
  const [openSettings, setOpenSettings] = React.useState(false);
  const [theme, setTheme] = React.useState("auto");

  return (
    <header
      style={{
        position: "sticky",
        top: 12,
        zIndex: 10,
        margin: "12px 0",
      }}
    >
      <div
        style={{
          background: "color-mix(in srgb, var(--bg3) 84%, transparent)",
          backdropFilter: "blur(18px)",
          WebkitBackdropFilter: "blur(18px)",
          border: "0.5px solid var(--bd)",
          borderRadius: 22,
          padding: "14px 20px",
          display: "flex",
          alignItems: "center",
          gap: 16,
          boxShadow: "0 8px 28px rgba(22, 18, 12, 0.07)",
        }}
      >
        <div style={{ display: "flex", alignItems: "baseline", gap: 12, flex: 1, minWidth: 0 }}>
          <div
            style={{
              fontFamily: "var(--sf)",
              fontSize: 26,
              fontWeight: 500,
              letterSpacing: "-0.03em",
              color: "var(--tx)",
              lineHeight: 1,
            }}
          >
            Ritual
          </div>
          <div
            style={{
              fontSize: 12,
              color: "var(--tx3)",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            Daily clarity for habits, goals, and people
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: "var(--tx2)" }}>{date}</div>
            <div style={{ fontSize: 10, color: "var(--tx3)" }}>{loadedAt}</div>
          </div>
          <Button kind="secondary" size="sm" onClick={onReload}>↻ Reload</Button>
          <div style={{ position: "relative" }}>
            <IconButton title="Settings" onClick={() => setOpenSettings((v) => !v)}>⚙</IconButton>
            {openSettings && (
              <>
                <div
                  onClick={() => setOpenSettings(false)}
                  style={{ position: "fixed", inset: 0, zIndex: 20 }}
                />
                <div
                  style={{
                    position: "absolute",
                    right: 0,
                    top: 38,
                    zIndex: 21,
                    minWidth: 220,
                    background: "var(--bg3)",
                    border: "0.5px solid var(--bd)",
                    borderRadius: 14,
                    padding: 12,
                    boxShadow: "0 20px 52px rgba(22, 18, 12, 0.11)",
                  }}
                >
                  <SectionLabel>Theme</SectionLabel>
                  <div style={{ display: "flex", gap: 4 }}>
                    {[
                      ["auto",  "Auto"],
                      ["light", "Light"],
                      ["dark",  "Dark"],
                    ].map(([v, l]) => {
                      const on = theme === v;
                      return (
                        <button
                          key={v}
                          onClick={() => setTheme(v)}
                          style={{
                            flex: 1,
                            padding: "6px 8px",
                            fontSize: 11,
                            fontWeight: on ? 700 : 500,
                            background: on ? "var(--bg)" : "transparent",
                            color: on ? "var(--tx)" : "var(--tx2)",
                            border: "0.5px solid",
                            borderColor: on ? "var(--bd2)" : "transparent",
                            borderRadius: 8,
                            cursor: "pointer",
                            fontFamily: "var(--ss)",
                          }}
                        >
                          {l}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      <details
        open={openDisclosure}
        onToggle={(e) => setOpenDisclosure(e.target.open)}
        style={{ marginTop: 6, paddingLeft: 6 }}
      >
        <summary
          style={{
            fontSize: 11,
            color: "var(--tx3)",
            cursor: "pointer",
            listStyle: "none",
            padding: "4px 8px",
            display: "inline-block",
          }}
        >
          {openDisclosure ? "▾" : "▸"} Your data and backups
        </summary>
        {openDisclosure && (
          <div
            style={{
              marginTop: 8,
              padding: 14,
              background: "var(--bg3)",
              border: "0.5px solid var(--bd)",
              borderRadius: 14,
            }}
          >
            <div style={{ display: "flex", gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
              <Button kind="secondary" size="sm">Export backup</Button>
              <Button kind="secondary" size="sm">Import backup</Button>
              <Button kind="destructive" size="sm">Clear data</Button>
            </div>
            <p style={{ margin: 0, fontSize: 12, color: "var(--tx2)", lineHeight: 1.5 }}>
              Ritual stores habits, goals, people, mood, career notes, and more in this browser
              only. Nothing is uploaded to Ritual servers. Export creates a JSON file you control;
              keep it private.
            </p>
          </div>
        )}
      </details>
    </header>
  );
}

function NavItem({ label, badge, active, quick, onClick }) {
  const [hover, setHover] = React.useState(false);
  return (
    <a
      href="#"
      onClick={(e) => { e.preventDefault(); onClick?.(); }}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "8px 12px",
        margin: "1px 0",
        fontSize: 13,
        fontWeight: active ? 600 : 500,
        color: active ? "var(--tx)" : (hover ? "var(--tx)" : "var(--tx2)"),
        background: active
          ? "var(--bg2)"
          : hover ? "var(--bg2)" : "transparent",
        boxShadow: active
          ? "inset 0 0 0 1px color-mix(in srgb, #4f7f1c 16%, transparent)"
          : "none",
        borderRadius: 10,
        textDecoration: "none",
        transform: !active && hover ? "translateX(1px)" : "translateX(0)",
        transition: "all 0.12s ease",
        ...(quick ? { color: "var(--tx2)" } : {}),
      }}
    >
      <span>{label}</span>
      {badge != null && badge > 0 && (
        <span
          style={{
            fontSize: 10,
            fontWeight: 700,
            background: "#a86812",
            color: "#fff",
            padding: "2px 7px",
            borderRadius: 999,
          }}
        >
          {badge}
        </span>
      )}
    </a>
  );
}

function Sidebar({ active, onNavigate, goalsDueSoon }) {
  return (
    <nav
      style={{
        position: "sticky",
        top: 132,
        alignSelf: "start",
        width: 200,
        flexShrink: 0,
        padding: "12px 8px",
        background: "color-mix(in srgb, var(--bg3) 84%, transparent)",
        backdropFilter: "blur(18px)",
        WebkitBackdropFilter: "blur(18px)",
        border: "0.5px solid var(--bd)",
        borderRadius: 18,
      }}
    >
      <SectionLabel style={{ paddingLeft: 12, marginBottom: 4 }}>Browse</SectionLabel>
      {TABS.map((t) => (
        <NavItem
          key={t.id}
          label={t.label}
          active={active === t.id}
          badge={t.id === "goals" ? goalsDueSoon : undefined}
          onClick={() => onNavigate(t.id)}
        />
      ))}
      <div style={{ height: 12 }} />
      <SectionLabel style={{ paddingLeft: 12, marginBottom: 4 }}>Create</SectionLabel>
      <NavItem label="+ New habit" quick onClick={() => onNavigate("habits")} />
      <NavItem label="+ New goal" quick onClick={() => onNavigate("goals")} />
      <NavItem label="+ New person" quick onClick={() => onNavigate("people")} />
      <div style={{ height: 12 }} />
      <SectionLabel style={{ paddingLeft: 12, marginBottom: 4 }}>Info</SectionLabel>
      <NavItem label="Dev log" quick />
    </nav>
  );
}

function AppShell({ active, onNavigate, goalsDueSoon, children }) {
  const [now] = React.useState(() => new Date());
  const date = now.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  const time = now.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

  return (
    <div
      style={{
        maxWidth: 1180,
        margin: "0 auto",
        padding: "0 24px 80px",
        minHeight: "100vh",
        boxSizing: "border-box",
      }}
    >
      <AppHeader date={date} loadedAt={`Loaded ${time} — ~12 KB`} />
      <div style={{ display: "flex", gap: 20, alignItems: "flex-start" }}>
        <Sidebar active={active} onNavigate={onNavigate} goalsDueSoon={goalsDueSoon} />
        <main style={{ flex: 1, minWidth: 0 }}>{children}</main>
      </div>
    </div>
  );
}

Object.assign(window, { AppHeader, Sidebar, AppShell, NavItem, TABS });
