import assert from "node:assert/strict";
import { poses, poseMatches, yawPitchFromMatrix } from "../src/lib/headPose";

function check(matrix: number[], expected: string) {
  const { yaw, pitch } = yawPitchFromMatrix(matrix);
  assert.deepEqual(poses.filter(p => poseMatches(p, yaw, pitch)), [expected]);
}

check([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1], "straight");
for (const sign of [1, -1]) {
  const c = Math.cos(Math.PI / 6), s = sign * 0.5;
  check([c,0,-s,0, 0,1,0,0, s,0,c,0, 0,0,0,1], sign > 0 ? "left" : "right");
  const a = sign * 25 * Math.PI / 180;
  const x = Math.cos(a), y = Math.sin(a);
  check([1,0,0,0, 0,x,-y,0, 0,y,x,0, 0,0,0,1], sign > 0 ? "up" : "down");
}
