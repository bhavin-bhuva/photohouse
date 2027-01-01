export const VERDICT_TEXT = {
  found: "The original search found this photo.",
  hidden: "The link hides the photo group or all its faces.",
  "no-face": "No face passed detection at indexing.",
  "no-score": "Faces were indexed, but scan scores are unavailable.",
  "below-threshold": "The best visible face scored below the match threshold.",
  "should-match": "This photo qualifies now, possibly after indexing or clustering changed.",
};

type Face = { confidence: number; widthPx: number; score: number | null };

export function explainPhoto<T extends Face>(p: {
  found: boolean;
  hiddenFromLink: boolean;
  faces: T[];
}, threshold = 0.6) {
  let best: T | null = null;
  for (const face of p.faces) {
    if (!best || (face.score !== null
      ? best.score === null || face.score > best.score
      : best.score === null && face.confidence > best.confidence)) {
      best = face;
    }
  }

  const verdict: keyof typeof VERDICT_TEXT = p.found ? "found"
    : p.hiddenFromLink ? "hidden"
    : !best ? "no-face"
    : best.score === null ? "no-score"
    : best.score < threshold ? "below-threshold"
    : "should-match";
  return { verdict, best };
}
