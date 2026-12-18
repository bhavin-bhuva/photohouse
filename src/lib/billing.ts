import { getSettings } from "./platform-settings";

export const GB = 1024 ** 3;

export async function billingSettings() {
  const s = await getSettings(["payg_price_per_gb_minor", "payg_currency", "payg_grace_days"]);
  const price = Number(s.payg_price_per_gb_minor);
  const enabled = s.payg_currency === "INR" && Number.isSafeInteger(price) && price > 0;
  return { pricePerGbMinor: enabled ? price : 0, graceDays: Number(s.payg_grace_days) };
}

export function graceEnd(failedAt: Date, days: number) {
  return new Date(failedAt.getTime() + days * 86400000);
}

export function computeCharge({ dailyBytes, daysInMonth, freeBytes, pricePerGbMinor }: {
  dailyBytes: bigint[];
  daysInMonth: number;
  freeBytes: bigint;
  pricePerGbMinor: number;
}) {
  const total = dailyBytes.reduce((sum, b) => b > freeBytes ? sum + b - freeBytes : sum, 0n);
  const billableGbMonths = Number(total) / daysInMonth / GB;
  return { billableGbMonths, amountMinor: Math.round(billableGbMonths * pricePerGbMinor) };
}
