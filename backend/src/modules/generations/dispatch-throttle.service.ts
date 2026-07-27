import { Inject, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

@Injectable()
export class DispatchThrottleService {
  private tail = Promise.resolve();
  private lastDispatch = 0;

  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

  wait() {
    const delayConfig = Number(
      this.config.get("GENERATION_DISPATCH_DELAY_MS", "1000"),
    );
    // Add random jitter: 70% to 130% of target delay to make it look natural
    const delay = Math.round(delayConfig * (0.7 + Math.random() * 0.6));
    const next = this.tail.then(async () => {
      const remaining = Math.max(0, this.lastDispatch + delay - Date.now());
      if (remaining)
        await new Promise((resolve) => setTimeout(resolve, remaining));
      this.lastDispatch = Date.now();
    });
    this.tail = next.catch(() => undefined);
    return next;
  }
}
