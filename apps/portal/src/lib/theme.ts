// Accent presets a member can pick to recolor their dashboard + public profile.
// Each maps to the four CSS variables consumed by index.css.
export interface Accent {
  key: string;
  label: string;
  strong: string;
  base: string;
  soft: string;
  ring: string;
}

export const ACCENTS: Accent[] = [
  { key: "evergreen", label: "Chonk", base: "#16a34a", strong: "#15803d", soft: "#dcfce7", ring: "#86efac" },
  { key: "pine",      label: "Deep Pine", base: "#0d9488", strong: "#0f766e", soft: "#ccfbf1", ring: "#5eead4" },
  { key: "sky",       label: "Sky",       base: "#2563eb", strong: "#1d4ed8", soft: "#dbeafe", ring: "#93c5fd" },
  { key: "sunset",    label: "Sunset",    base: "#ea580c", strong: "#c2410c", soft: "#ffedd5", ring: "#fdba74" },
  { key: "berry",     label: "Berry",     base: "#db2777", strong: "#be185d", soft: "#fce7f3", ring: "#f9a8d4" },
  { key: "dusk",      label: "Dusk",      base: "#7c3aed", strong: "#6d28d9", soft: "#ede9fe", ring: "#c4b5fd" },
];

export function accentByKey(key: string): Accent {
  return ACCENTS.find((a) => a.key === key) ?? ACCENTS[0];
}

// applyAccent sets the CSS variables on an element (or :root) for the given accent.
export function accentVars(key: string): React.CSSProperties {
  const a = accentByKey(key);
  return {
    ["--accent" as string]: a.base,
    ["--accent-strong" as string]: a.strong,
    ["--accent-soft" as string]: a.soft,
    ["--accent-ring" as string]: a.ring,
  };
}
