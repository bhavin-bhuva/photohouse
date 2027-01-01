import assert from "node:assert/strict";
import { explainPhoto } from "../src/lib/faceSearchDiagnosis";

const photo = { found: false, hiddenFromLink: false, faces: [] };
const face = { confidence: 0.8, widthPx: 80, score: null };
const stronger = { ...face, confidence: 0.95 };
const match = { ...face, score: 0.6 };
const miss = { ...stronger, score: 0.59 };

assert.equal(explainPhoto({ ...photo, found: true, hiddenFromLink: true }).verdict, "found");
assert.equal(explainPhoto({ ...photo, hiddenFromLink: true }).verdict, "hidden");
assert.equal(explainPhoto(photo).verdict, "no-face");
assert.deepEqual(explainPhoto({ ...photo, faces: [face, stronger] }),
  { verdict: "no-score", best: stronger });
assert.equal(explainPhoto({ ...photo, faces: [miss] }).verdict, "below-threshold");
assert.deepEqual(explainPhoto({ ...photo, faces: [miss, match] }),
  { verdict: "should-match", best: match });
assert.equal(explainPhoto({ ...photo, faces: [stronger, { ...face, score: -0.2 }] }).best?.score, -0.2);

const hiddenMatch = { ...face, hidden: true, score: 0.82 };
const hiddenMiss = { ...miss, hidden: true };
const visibleMiss = { ...face, score: 0.1 };
const group = { ...photo, faces: [visibleMiss, hiddenMatch] };
assert.deepEqual(explainPhoto(group), { verdict: "hidden", best: hiddenMatch });
assert.deepEqual(explainPhoto({ ...group, found: true }), { verdict: "found", best: visibleMiss });
assert.deepEqual(explainPhoto({ ...photo, faces: [hiddenMatch, match] }),
  { verdict: "should-match", best: match });
assert.deepEqual(explainPhoto({ ...photo, faces: [hiddenMiss, visibleMiss] }),
  { verdict: "below-threshold", best: visibleMiss });
assert.equal(explainPhoto({ ...photo, faces: [hiddenMiss] }).verdict, "hidden");
