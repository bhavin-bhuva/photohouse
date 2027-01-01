export const VERDICT_TEXT = {
  found: "The original search found this photo.",
  hidden: "The link hides the photo group, all faces, or the matching face.",
  "no-face": "No indexed face. Detection found none, or indexing failed or has not run for this photo.",
  "no-score": "Faces were indexed, but scan scores are unavailable.",
  "below-threshold": "The best visible face scored below the match threshold.",
  "should-match": "This photo qualifies now, possibly after indexing or clustering changed.",
};

type Face = { hidden?: boolean; confidence: number; widthPx: number; score: number | null };

function bestFace<T extends Face>(faces: T[]): T | null {
  let best: T | null = null;
  for (const face of faces) {
    if (!best || (face.score !== null
      ? best.score === null || face.score > best.score
      : best.score === null && face.confidence > best.confidence)) {
      best = face;
    }
  }

  return best;
}

export function explainPhoto<T extends Face>(p: {
  found: boolean;
  hiddenFromLink: boolean;
  faces: T[];
}, threshold = 0.6) {
  const visible = bestFace(p.faces.filter(face => !face.hidden));
  const hidden = bestFace(p.faces.filter(face => face.hidden));
  const hiddenMatch = !p.found && (visible?.score == null || visible.score < threshold)
    && hidden?.score != null && hidden.score >= threshold;
  const best = hiddenMatch ? hidden : visible ?? hidden;

  const verdict: keyof typeof VERDICT_TEXT = p.found ? "found"
    : p.hiddenFromLink || hiddenMatch || (!visible && hidden) ? "hidden"
    : !best ? "no-face"
    : best.score === null ? "no-score"
    : best.score < threshold ? "below-threshold"
    : "should-match";
  return { verdict, best };
}
