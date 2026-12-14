/* Ritual UI Kit — Primitives
 * Tokens come from ../../colors_and_type.css (loaded by index.html).
 * Components use inline styles so they're easy to lift. */

const { useState } = React;

/* ── Section label — tracked uppercase ───────────────────────────────── */
function SectionLabel({ children, style }) {
  return (
    <div
      style={{
        fontSize: 10,
        letterSpacing: "0.12em",
        textTransform: "uppercase",
        fontWeight: 700,
        color: "var(--tx3)",
        marginBottom: 8,
        ...style,
      }}
    >
      {children}
    </div>
  );
}

/* ── Card ────────────────────────────────────────────────────────────── */
function Card({ children, hover, style, onClick, padding = 16 }) {
  const [h, setH] = useState(false);
  const lifted = hover && h;
  return (
    <div
      onClick={onClick}
      onMouseEnter={() => setH(true)}
      onMouseLeave={() => setH(false)}
      style={{
        background: "color-mix(in srgb, var(--bg3) 96%, transparent)",
        border: "0.5px solid",
        borderColor: lifted ? "var(--bd2)" : "var(--bd)",
        borderRadius: 18,
        boxShadow: lifted
          ? "0 20px 52px rgba(22, 18, 12, 0.11)"
          : "0 8px 28px rgba(22, 18, 12, 0.07)",
        padding,
        transform: lifted ? "translateY(-1px)" : "translateY(0)",
        transition: "all 0.18s ease",
        cursor: onClick ? "pointer" : "default",
        ...style,
      }}
    >
      {children}
    </div>
  );
}

/* ── Button ──────────────────────────────────────────────────────────── */
function Button({ kind = "secondary", size = "md", children, onClick, disabled, style, type = "button" }) {
  const [hover, setHover] = useState(false);
  const [press, setPress] = useState(false);

  const base = {
    fontFamily: "var(--ss)",
    fontSize: size === "sm" ? 12 : 13,
    fontWeight: 600,
    padding: size === "sm" ? "6px 12px" : "9px 16px",
    borderRadius: 10,
    border: "0.5px solid",
    cursor: disabled ? "not-allowed" : "pointer",
    transition: "all 0.12s ease",
    transform: press ? "translateY(1px)" : "translateY(0)",
    opacity: disabled ? 0.5 : 1,
    fontFamily: "var(--ss)",
  };
  const variants = {
    primary: {
      background: hover ? "#2f5610" : "#4f7f1c",
      color: "#fff",
      borderColor: hover ? "#2f5610" : "#4f7f1c",
      boxShadow: hover
        ? "0 2px 8px color-mix(in srgb, #4f7f1c 22%, transparent)"
        : "none",
    },
    secondary: {
      background: hover ? "var(--bg2)" : "var(--bg3)",
      color: hover ? "var(--tx)" : "var(--tx2)",
      borderColor: "var(--bd)",
    },
    ghost: {
      background: hover ? "var(--bg2)" : "transparent",
      color: hover ? "var(--tx)" : "var(--tx2)",
      borderColor: "transparent",
    },
    destructive: {
      background: hover ? "#fce8e8" : "transparent",
      color: "#9a2f2e",
      borderColor: "rgba(154, 47, 46, 0.3)",
    },
  };

  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => { setHover(false); setPress(false); }}
      onMouseDown={() => setPress(true)}
      onMouseUp={() => setPress(false)}
      style={{ ...base, ...variants[kind], ...style }}
    >
      {children}
    </button>
  );
}

/* ── Icon button ─────────────────────────────────────────────────────── */
function IconButton({ children, onClick, title, style }) {
  const [hover, setHover] = useState(false);
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={title}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        width: 32,
        height: 32,
        borderRadius: 8,
        border: "0.5px solid transparent",
        background: hover ? "var(--bg2)" : "transparent",
        color: hover ? "var(--tx2)" : "var(--tx3)",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        cursor: "pointer",
        transition: "all 0.12s ease",
        fontSize: 16,
        ...style,
      }}
    >
      {children}
    </button>
  );
}

/* ── Field — input/select with floating uppercase label ──────────────── */
function Field({ label, children, style }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", ...style }}>
      <label
        style={{
          fontSize: 10,
          letterSpacing: "0.12em",
          textTransform: "uppercase",
          fontWeight: 700,
          color: "var(--tx3)",
          marginBottom: 6,
        }}
      >
        {label}
      </label>
      {children}
    </div>
  );
}

const inputBaseStyle = {
  width: "100%",
  boxSizing: "border-box",
  fontFamily: "var(--ss)",
  fontSize: 13,
  color: "var(--tx)",
  background: "var(--bg3)",
  border: "0.5px solid var(--bd)",
  borderRadius: 10,
  padding: "9px 12px",
  outline: "none",
  transition: "all 0.12s ease",
};

function Input(props) {
  const [focused, setFocused] = useState(false);
  return (
    <input
      {...props}
      onFocus={(e) => { setFocused(true); props.onFocus?.(e); }}
      onBlur={(e) => { setFocused(false); props.onBlur?.(e); }}
      style={{
        ...inputBaseStyle,
        borderColor: focused ? "#4f7f1c" : "var(--bd)",
        boxShadow: focused
          ? "0 0 0 2px color-mix(in srgb, #4f7f1c 22%, transparent)"
          : "none",
        ...props.style,
      }}
    />
  );
}

function Select({ children, value, onChange, style }) {
  const [focused, setFocused] = useState(false);
  return (
    <select
      value={value}
      onChange={onChange}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={{
        ...inputBaseStyle,
        borderColor: focused ? "#4f7f1c" : "var(--bd)",
        boxShadow: focused
          ? "0 0 0 2px color-mix(in srgb, #4f7f1c 22%, transparent)"
          : "none",
        appearance: "none",
        backgroundImage:
          "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 8' fill='none' stroke='%235a5852' stroke-width='1.5'%3E%3Cpath d='M2 2l4 4 4-4'/%3E%3C/svg%3E\")",
        backgroundRepeat: "no-repeat",
        backgroundPosition: "right 12px center",
        paddingRight: 32,
        ...style,
      }}
    >
      {children}
    </select>
  );
}

/* ── Chip ────────────────────────────────────────────────────────────── */
const CHIP_TONES = {
  green:  { bg: "#e2eed0", fg: "#27450d" },
  teal:   { bg: "#dff5ec", fg: "#0c6b4f" },
  amber:  { bg: "#f8ebd8", fg: "#7a4a0a" },
  red:    { bg: "#fce8e8", fg: "#9a2f2e" },
  blue:   { bg: "#e3eefc", fg: "#0f4a85" },
  purple: { bg: "#eceafd", fg: "#4a42b0" },
  pink:   { bg: "#f8e8ef", fg: "#9a3458" },
  neutral:{ bg: "var(--bg2)", fg: "var(--tx2)" },
};
function Chip({ tone = "neutral", children, style }) {
  const t = CHIP_TONES[tone] || CHIP_TONES.neutral;
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 4,
        background: t.bg,
        color: t.fg,
        fontSize: 11,
        fontWeight: 600,
        padding: "4px 10px",
        borderRadius: 999,
        whiteSpace: "nowrap",
        ...style,
      }}
    >
      {children}
    </span>
  );
}

/* ── Checkbox — Ritual's CSS-drawn check ─────────────────────────────── */
function Checkbox({ checked, onChange, label, style }) {
  return (
    <label
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 10,
        cursor: "pointer",
        userSelect: "none",
        ...style,
      }}
    >
      <span
        onClick={() => onChange?.(!checked)}
        style={{
          width: 18,
          height: 18,
          border: "1.5px solid",
          borderColor: checked ? "#4f7f1c" : "var(--tx2)",
          borderRadius: 5,
          background: checked ? "#4f7f1c" : "transparent",
          position: "relative",
          flexShrink: 0,
          transition: "all 0.12s ease",
        }}
      >
        {checked && (
          <span
            style={{
              position: "absolute",
              left: 5,
              top: 2,
              width: 4,
              height: 8,
              border: "solid #fff",
              borderWidth: "0 2px 2px 0",
              transform: "rotate(45deg)",
            }}
          />
        )}
      </span>
      {label && (
        <span
          style={{
            fontSize: 13,
            color: checked ? "var(--tx3)" : "var(--tx)",
            textDecoration: checked ? "line-through" : "none",
          }}
        >
          {label}
        </span>
      )}
    </label>
  );
}

/* ── Progress bar ────────────────────────────────────────────────────── */
function ProgressBar({ value, max = 100, color = "#4f7f1c", style }) {
  const pct = Math.min(100, Math.max(0, (value / max) * 100));
  return (
    <div
      style={{
        height: 6,
        background: "var(--bg2)",
        borderRadius: 3,
        overflow: "hidden",
        ...style,
      }}
    >
      <div
        style={{
          height: "100%",
          width: `${pct}%`,
          background: color,
          borderRadius: 3,
          transition: "width 0.18s ease",
        }}
      />
    </div>
  );
}

/* ── Emoji mood pill (the 5-step scale) ──────────────────────────────── */
const MOODS = [
  { v: 5, e: "😄", lb: "Great",  c: "#18976f" },
  { v: 4, e: "🙂", lb: "Good",   c: "#4f7f1c" },
  { v: 3, e: "😐", lb: "Okay",   c: "#a86812" },
  { v: 2, e: "😔", lb: "Low",    c: "#c94d78" },
  { v: 1, e: "😞", lb: "Rough",  c: "#9a2f2e" },
];
function EmojiMood({ value, onChange, style }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 8, ...style }}>
      {MOODS.map((m) => {
        const on = value === m.v;
        return (
          <button
            key={m.v}
            type="button"
            onClick={() => onChange?.(m.v)}
            style={{
              background: on ? m.c : "var(--bg3)",
              color: on ? "#fff" : "var(--tx2)",
              border: "0.5px solid",
              borderColor: on ? m.c : "var(--bd)",
              borderRadius: 14,
              padding: "12px 8px",
              cursor: "pointer",
              transition: "all 0.12s ease",
              boxShadow: on ? "0 4px 14px rgba(0,0,0,0.06)" : "none",
              fontFamily: "var(--ss)",
            }}
          >
            <div style={{ fontSize: 22, lineHeight: 1 }}>{m.e}</div>
            <div style={{ fontFamily: "var(--sf)", fontWeight: 600, fontSize: 13, marginTop: 4 }}>
              {m.lb}
            </div>
          </button>
        );
      })}
    </div>
  );
}

/* Export to window so other Babel files can reach them */
Object.assign(window, {
  SectionLabel, Card, Button, IconButton, Field, Input, Select,
  Chip, CHIP_TONES, Checkbox, ProgressBar, EmojiMood, MOODS,
});
