// Shows an Anime theme's backdrop. Every layer is painted once, by a background worker; the movement
// is plain CSS on finished pictures, so nothing is redrawn while music plays.
import { useEffect, useRef } from "react";
import { SCENES, SceneId, SceneLayer } from "./animeScenes";
import type { PaintJob } from "./animeWorker";

type Box = [number, number, number, number];
const WHOLE: Box = [0, 0, 1, 1], WIDE: Box = [-0.04, 0, 1.08, 1];
const boxOf = (l: SceneLayer): Box => l.box ?? (l.move.startsWith("drift") ? WIDE : WHOLE);

let painter: Worker | null = null, rest = 0, jobs = 0, thumbs = 0;
const waiting = new Map<string, (p: ImageBitmap) => void>();
function paint(job: Omit<PaintJob, "job">, id: number): Promise<ImageBitmap> {
  if (!painter) {
    painter = new Worker(new URL("./animeWorker.ts", import.meta.url), { type: "module" });
    painter.onmessage = (e) => { const k = `${e.data.job}/${e.data.layer}`; waiting.get(k)?.(e.data.picture); waiting.delete(k); };
  }
  window.clearTimeout(rest); // the painter goes home when there is nothing left to do
  rest = window.setTimeout(() => { painter?.terminate(); painter = null; waiting.clear(); }, 20000);
  return new Promise((r) => { waiting.set(`${id}/${job.layer}`, r); painter!.postMessage({ ...job, job: id }); });
}

export function AnimeBackdrop({ scene, hidden }: { scene: SceneId; hidden?: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const layers = SCENES[scene];
  useEffect(() => {
    const box = root.current!;
    let mine = 0, wait = 0, W = 0, H = 0;
    const start = () => {
      const k = Math.min(devicePixelRatio || 1, 2560 / Math.max(1, box.clientWidth)), all = [...box.querySelectorAll("canvas")];
      W = box.clientWidth; H = box.clientHeight;
      if (!W || !H) return;
      const id = (mine = ++jobs);
      layers.forEach((l, i) => {
        const b = boxOf(l);
        paint({ scene, layer: i, w: Math.max(1, Math.round(b[2] * W * k)), h: Math.max(1, Math.round(b[3] * H * k)), H: H * k }, id).then((p) => {
          const show = all[i];
          if (id === mine && show) { show.width = p.width; show.height = p.height; show.getContext("2d")!.drawImage(p, 0, 0); show.dataset.ready = ""; }
          p.close();
        });
      });
    };
    const size = new ResizeObserver(() => { // stretched meanwhile, repainted once the window stops changing
      if (!W) { start(); return; }
      if (Math.abs(box.clientWidth - W) < 3 && Math.abs(box.clientHeight - H) < 3) return;
      window.clearTimeout(wait); wait = window.setTimeout(start, 350);
    });
    size.observe(box);
    return () => { mine = -1; window.clearTimeout(wait); size.disconnect(); };
  }, [scene]);
  return (
    <div className="anime-bg" ref={root} aria-hidden data-scene={scene} style={{ visibility: hidden ? "hidden" : undefined }}>
      {layers.map((l, i) => {
        const [x, y, w, h] = boxOf(l);
        return <canvas key={scene + i} className={`an-${l.move}`} style={{ left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${h * 100}%`, animationDuration: l.secs ? `${l.secs}s` : undefined, animationDelay: l.delay ? `${l.delay}s` : undefined }} />;
      })}
    </div>
  );
}

/** a small still of the scene, for the theme gallery */
export function SceneThumb({ scene }: { scene: SceneId }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!, W = c.width, H = c.height, x = c.getContext("2d")!, id = --thumbs;
    let gone = false;
    const todo = SCENES[scene].map((l, i) => ({ l, i })).filter(({ l }) => l.move !== "fall" && l.move !== "flicker");
    Promise.all(todo.map(({ l, i }) => { const b = boxOf(l); return paint({ scene, layer: i, w: Math.max(1, Math.round(b[2] * W)), h: Math.max(1, Math.round(b[3] * H)), H }, id); }))
      .then((pics) => pics.forEach((p, k) => { const b = boxOf(todo[k].l); if (!gone) x.drawImage(p, b[0] * W, b[1] * H); p.close(); }));
    return () => { gone = true; };
  }, [scene]);
  return <canvas ref={ref} className="tc-scene" width={560} height={300} />;
}
