import type { PushEvent } from '@vibench/http';

/** What the server pushes to the web, as @vibench/http defines it. The stream writes ready and ping itself. */
export type WebEvent = Exclude<PushEvent, { type: 'ready' | 'ping' }>;

export type Subscriber = (event: WebEvent) => void;

/** Hands events to every open push channel. Nothing is kept: a client that was away reads the state again. */
export class WebEventBus {
  private readonly subscribers = new Map<Subscriber, string | undefined>();

  subscribe(subscriber: Subscriber, userId?: string): () => void {
    this.subscribers.set(subscriber, userId);
    return () => this.subscribers.delete(subscriber);
  }

  publish(events: WebEvent[], userId?: string): void {
    for (const event of events) {
      for (const [subscriber, owner] of this.subscribers) {
        if (userId === undefined || userId === owner) subscriber(event);
      }
    }
  }

  subscriberCount(): number {
    return this.subscribers.size;
  }
}
