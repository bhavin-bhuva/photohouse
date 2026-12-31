export const poses = ["straight", "left", "right", "up", "down"] as const;
type Pose = typeof poses[number];

const limits = { straight: 10, cross: 15, yawMin: 20, yawMax: 45, pitchMin: 15, pitchMax: 35 };

export function yawPitchFromMatrix(m: number[]) {
  // Column-major forward vector. In raw video +X is the guest's left
  // (screen left after CSS mirroring), and +Y points up.
  const degrees = 180 / Math.PI;
  return {
    yaw: Math.atan2(m[8], m[10]) * degrees,
    pitch: Math.atan2(m[9], Math.hypot(m[8], m[10])) * degrees,
  };
}

export function poseMatches(target: Pose, yaw: number, pitch: number) {
  if (target === "straight") {
    return Math.abs(yaw) <= limits.straight && Math.abs(pitch) <= limits.straight;
  }
  if (target === "left" || target === "right") {
    const turn = target === "left" ? yaw : -yaw;
    return Math.abs(pitch) <= limits.cross && turn >= limits.yawMin && turn <= limits.yawMax;
  }
  const tilt = target === "up" ? pitch : -pitch;
  return Math.abs(yaw) <= limits.cross && tilt >= limits.pitchMin && tilt <= limits.pitchMax;
}
