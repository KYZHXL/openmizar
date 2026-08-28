import { EventEmitter } from "node:events";
import type { HarnessEvent } from "../../shared/events.js";

/** 类型化事件总线：本地监听 + 一个 renderer sink（转发到窗口）。 */
export class EventBus {
  private emitter = new EventEmitter();
  private sink: (e: HarnessEvent) => void = () => {};

  setSink(fn: (e: HarnessEvent) => void) {
    this.sink = fn;
  }

  emit(e: HarnessEvent) {
    this.emitter.emit("event", e);
    try {
      this.sink(e);
    } catch {
      /* renderer 未就绪时忽略 */
    }
  }

  on(fn: (e: HarnessEvent) => void): () => void {
    this.emitter.on("event", fn);
    return () => this.emitter.off("event", fn);
  }
}
