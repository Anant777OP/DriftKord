// Paints the Anime backdrops away from the page, so the app never stutters while a scene is made.
import { paintLayer, SCENES, SceneId } from "./animeScenes";

export interface PaintJob { job: number; scene: SceneId; layer: number; w: number; h: number; H: number }
let latest = 0;
self.onmessage = (e: MessageEvent<PaintJob>) => {
  const { job, scene, layer, w, h, H } = e.data;
  latest = Math.max(latest, job);
  setTimeout(() => { // lets a newer job (theme or window size changed) overtake
    const c = new OffscreenCanvas(w, h); // drawn by the processor: thousands of leaves would hold up the graphics card
    if (job === latest || job < 0) paintLayer(SCENES[scene][layer], c.getContext("2d", { willReadFrequently: true }) as unknown as CanvasRenderingContext2D, H);
    const picture = c.transferToImageBitmap();
    (self as unknown as Worker).postMessage({ job, layer, picture }, [picture]);
  }, 0);
};
