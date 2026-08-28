import type { HarnessEvent, RendererCommand } from "../shared/events.js";

declare global {
  interface Window {
    openmizar: {
      send(c: RendererCommand): void;
      invoke<R = unknown>(c: RendererCommand): Promise<R>;
      onEvent(fn: (e: HarnessEvent) => void): () => void;
    };
  }
}
export {};
