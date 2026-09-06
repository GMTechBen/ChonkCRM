import type { BadgeProps } from "@/components/ui/badge";

export type PillVariant = NonNullable<BadgeProps["variant"]>;

// Shared semantic status → pill-variant maps so every screen colors the same
// concept identically (Attio-style: color carries meaning, applied consistently).

export function lifecycleVariant(stage?: string | null): PillVariant {
  switch ((stage ?? "").toLowerCase()) {
    case "donor":
    case "major_donor":
    case "active":
      return "success";
    case "member":
      return "info";
    case "volunteer":
      return "warning";
    case "prospect":
    case "lead":
      return "purple";
    case "lapsed":
    case "inactive":
    case "archived":
      return "muted";
    default:
      return "secondary";
  }
}

export function giftVariant(status?: string): PillVariant {
  switch ((status ?? "").toLowerCase()) {
    case "completed":
    case "succeeded":
    case "paid":
      return "success";
    case "pending":
    case "partially_refunded":
      return "warning";
    case "failed":
      return "destructive";
    case "refunded":
    case "voided":
      return "muted";
    default:
      return "secondary";
  }
}

export function membershipVariant(status?: string): PillVariant {
  switch ((status ?? "").toLowerCase()) {
    case "current":
    case "lifetime":
    case "active":
      return "success";
    case "grace":
    case "pending":
      return "warning";
    case "lapsed":
    case "expired":
    case "cancelled":
      return "muted";
    default:
      return "secondary";
  }
}

// initials builds a 1–2 letter monogram for avatars ("Terry Nguyen" → "TN").
export function initials(name?: string): string {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

// prettify turns snake/kebab tokens into a readable label ("major_donor" → "Major donor").
export function prettify(s?: string | null): string {
  if (!s) return "";
  const t = s.replace(/[_-]+/g, " ");
  return t.charAt(0).toUpperCase() + t.slice(1);
}
