"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { FaceLandmarker } from "@mediapipe/tasks-vision";
import { poses, poseMatches, yawPitchFromMatrix } from "@/lib/headPose";
import { useT } from "@/lib/i18n";

interface Props {
  onDone: (files: File[]) => void;
  onUnavailable: () => void;
  onCancel: () => void;
}

function capture(video: HTMLVideoElement, name: string) {
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight));
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  canvas.getContext("2d")!.drawImage(video, 0, 0, canvas.width, canvas.height);
  return new Promise<File>((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob) resolve(new File([blob], name + ".jpg", { type: "image/jpeg" }));
      else reject(new Error("Frame encoding failed"));
    }, "image/jpeg", 0.9);
  });
}

type Hint = "scanLoading" | "scanHintMore" | "scanHintHold" | "scanNoFace" | "scanTwoFaces";

export default function FaceScan({ onDone, onUnavailable, onCancel }: Props) {
  const fs = useT().faceSearch;
  const prompts = [fs.scanPoseStraight, fs.scanPoseLeft, fs.scanPoseRight, fs.scanPoseUp, fs.scanPoseDown];
  const preview = useRef<HTMLVideoElement>(null);
  const skip = useRef<(() => void) | null>(null);
  const [index, setIndex] = useState(0);
  const [done, setDone] = useState<number[]>([]);
  const [hint, setHint] = useState<Hint>("scanLoading");
  const [canSkip, setCanSkip] = useState(false);
  const [tooFew, setTooFew] = useState(false);
  const finish = useEffectEvent(onDone);
  const unavailable = useEffectEvent(onUnavailable);

  useEffect(() => {
    const video = preview.current!;
    const files: File[] = [];
    let stream: MediaStream | undefined;
    let model: FaceLandmarker | undefined;
    let stopped = false;
    let frame = 0;
    let timer = 0;
    let current = 0;
    let heldSince = 0;
    let lastTime = -1;
    let lastDetection = 0;

    function stop() {
      if (stopped) return;
      stopped = true;
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      stream?.getTracks().forEach(track => track.stop());
      video.srcObject = null;
      model?.close();
    }

    function fail() {
      if (stopped) return;
      stop();
      unavailable();
    }

    function advance() {
      if (stopped) return;
      heldSince = 0;
      current++;
      if (current === poses.length) {
        stop();
        if (files.length >= 3) finish(files);
        else setTooFew(true);
        return;
      }
      setIndex(current);
      setHint("scanHintMore");
      timer = window.setTimeout(() => {
        skip.current = skipAngle;
        setCanSkip(true);
      }, 20000);
      frame = requestAnimationFrame(detect);
    }

    function skipAngle() {
      skip.current = null;
      cancelAnimationFrame(frame);
      setCanSkip(false);
      advance();
    }

    function detect(now: number) {
      try {
        if (video.readyState >= 2 && video.currentTime !== lastTime) {
          lastTime = video.currentTime;
          if (now - lastDetection > 1000) heldSince = 0;
          lastDetection = now;
          const result = model!.detectForVideo(video, now);
          const matrix = result.facialTransformationMatrixes[0];
          let next: Hint = "scanNoFace";
          if (result.faceLandmarks.length > 1) next = "scanTwoFaces";
          else if (result.faceLandmarks.length === 1 && matrix) {
            const { yaw, pitch } = yawPitchFromMatrix(matrix.data);
            next = poseMatches(poses[current], yaw, pitch) ? "scanHintHold" : "scanHintMore";
          }
          setHint(next);
          if (next !== "scanHintHold") heldSince = 0;
          else if (!heldSince) heldSince = now;
          else if (now - heldSince >= 400) {
            window.clearTimeout(timer);
            skip.current = null;
            setCanSkip(false);
            const captured = current;
            capture(video, poses[captured]).then(file => {
              if (stopped || captured !== current) return;
              files.push(file);
              setDone(previous => [...previous, captured]);
              timer = window.setTimeout(advance, 350);
            }).catch(fail);
            return;
          }
        }
        frame = requestAnimationFrame(detect);
      } catch {
        fail();
      }
    }

    async function start() {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" } });
      if (stopped) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      stream.getVideoTracks()[0].onended = fail;
      video.srcObject = stream;
      await video.play();
      const { FaceLandmarker, FilesetResolver } = await import("@mediapipe/tasks-vision");
      const wasm = await FilesetResolver.forVisionTasks("/mediapipe/wasm");
      if (stopped) return;
      const create = (delegate: "GPU" | "CPU") => FaceLandmarker.createFromOptions(wasm, {
        baseOptions: { modelAssetPath: "/mediapipe/face_landmarker.task", delegate },
        runningMode: "VIDEO",
        numFaces: 2,
        outputFacialTransformationMatrixes: true,
      });
      try {
        model = await create("GPU");
      } catch {
        if (stopped) return;
        model = await create("CPU");
      }
      if (stopped) model.close();
      else frame = requestAnimationFrame(detect);
    }

    start().catch(fail);
    return stop;
  }, []);

  if (tooFew) return (
    <div className="space-y-4 text-center">
      <p>{fs.scanNeedMore}</p>
      <button className="underline" onClick={onCancel}>{fs.tryAgain}</button>
    </div>
  );

  return (
    <div className="space-y-3 text-center">
      <p className="text-xs">{fs.scanProgress(index + 1, poses.length)}</p>
      <h3 className="text-lg font-semibold">{prompts[index]}</h3>
      <video ref={preview} muted playsInline className="mx-auto aspect-square w-full max-w-64 -scale-x-100 rounded-full bg-black object-cover" />
      <div className="flex justify-center gap-2" aria-hidden>
        {poses.map((pose, i) => (
          <span key={pose} className={i === index ? "font-bold underline" : "opacity-70"}>
            {done.includes(i) ? "✓" : i + 1}
          </span>
        ))}
      </div>
      <p aria-live="polite">{fs[hint]}</p>
      <div className="flex justify-around py-2 text-sm underline">
        <button onClick={onCancel}>{fs.scanCancel}</button>
        {canSkip && <button onClick={() => skip.current?.()}>{fs.scanSkip}</button>}
      </div>
    </div>
  );
}
