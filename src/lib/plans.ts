export type PlanTier = "FREE" | "PAY_AS_YOU_GO";
export const PLAN_LABEL: Record<PlanTier, string> = { FREE: "Free", PAY_AS_YOU_GO: "Pay-as-you-go" };
export const GALLERY_THEMES = ["minimal", "dark", "cinematic", "warm", "custom"];
export const INTRO_ANIMATIONS = ["none", "fade", "reveal", "typewriter", "filmstrip"];


export function resolveEventLimit(
  tier: PlanTier,
  planLimits: Record<PlanTier, number>,
  override: number | null
): number | null {
  const value = override ?? planLimits[tier];
  return value === 0 ? null : value;
}

export function eventLimitLabel(n: number): string {
  return n === 0 ? "Unlimited events" : `${n} events`;
}
