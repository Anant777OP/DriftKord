// Streaming services shown in the Streaming tab. YouTube Music is open (not DRM-protected), so it can
// be routed through DriftKord's engine; the others protect their audio with DRM and play through
// their own web player (DriftKord controls them, shows now-playing, lyrics and visualizers).
import type { QueueItem, YtState } from "./api";

export interface StreamService {
  id: string;
  name: string;
  short: string;
  color: string;
  home: string;
  /** audio is DRM-protected: can't go through DriftKord's DSP engine */
  drm: boolean;
  /** plain audio that can be routed through DriftKord's engine (EQ, DSP, output device) */
  routable?: boolean;
  note: string;
}

export const SERVICES: StreamService[] = [
  { id: "youtube", name: "YouTube Music", short: "YouTube", color: "#ff0033", home: "https://music.youtube.com/", drm: false, routable: true, note: "Full DriftKord engine: EQ, DSP, ad shield" },
  { id: "spotify", name: "Spotify", short: "Spotify", color: "#1ed760", home: "https://open.spotify.com/", drm: true, note: "Free or Premium account" },
  { id: "apple", name: "Apple Music", short: "Apple", color: "#fa2d48", home: "https://music.apple.com/", drm: true, note: "Apple Music subscription" },
  { id: "tidal", name: "TIDAL", short: "TIDAL", color: "#33ffee", home: "https://listen.tidal.com/", drm: true, note: "TIDAL subscription" },
  { id: "amazon", name: "Amazon Music", short: "Amazon", color: "#25d1da", home: "https://music.amazon.com/", drm: true, note: "Amazon Music / Prime" },
  { id: "vivaldi", name: "Vivaldi Radio", short: "Radio", color: "#ef3939", home: "https://radio.vivaldi.net/app/browse", drm: false, routable: true, note: "Free internet radio · DriftKord EQ & DSP where the station allows it" },
];

/** Services whose audio can go through DriftKord's engine. */
export const isRoutable = (id: string | null | undefined) => !!SERVICES.find((s) => s.id === id)?.routable;

/** The service whose audio is going through DriftKord's engine right now, or null. */
export function routedSvc(s: { ytActive: boolean; ytRouteEngine: boolean; queue: QueueItem[]; queueIndex: number; streams: Record<string, YtState | undefined> }): string | null {
  if (!s.ytActive || !s.ytRouteEngine) return null;
  const svc = itemService(s.queue[s.queueIndex]);
  if (!isRoutable(svc) || s.streams[svc]?.routeBlocked) return null;
  return svc;
}

export const serviceById = (id: string | undefined | null) => SERVICES.find((s) => s.id === id) ?? SERVICES[0];

/** Which streaming service a queue item belongs to (non-YouTube items carry a `svc:<id>:` key). */
export function itemService(it?: QueueItem | null): string {
  const v = it?.videoId;
  if (v && v.startsWith("svc:")) return v.slice(4).split(":")[0];
  return "youtube";
}
