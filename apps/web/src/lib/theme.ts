// Minimal theme handling: toggles the `.dark` class on <html> and persists the
// choice. Applied on load from main.tsx to avoid a flash of the wrong theme.
const KEY = "opencrm.theme";

export function getTheme(): "light" | "dark" {
  return (localStorage.getItem(KEY) as "light" | "dark") || "light";
}

export function applyTheme(t: "light" | "dark") {
  document.documentElement.classList.toggle("dark", t === "dark");
  localStorage.setItem(KEY, t);
}

export function toggleTheme(): "light" | "dark" {
  const next = getTheme() === "dark" ? "light" : "dark";
  applyTheme(next);
  return next;
}
