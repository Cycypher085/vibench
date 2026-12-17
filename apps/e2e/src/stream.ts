import { API_VERSION, TUNNEL_VERSION } from '@vibench/connection/version';
import { parseApiResponse } from './api.ts';
// Records the server's push channel (/api/stream) for the whole run, so that a check can look at
// the states an issue went through, including ones that did not last long enough to be polled.
import type { Issue } from './types.ts';

export interface Pushed {
  at: number;
  data: { type: string; [key: string]: unknown };
}

export class PushRecorder {
  readonly messages: Pushed[] = [];
  private readonly abort = new AbortController();
  private readonly baseUrl: string;
  private readonly cookie: string;

  constructor(baseUrl: string, cookie: string) {
    this.baseUrl = baseUrl;
    this.cookie = cookie;
  }

  async open(): Promise<void> {
    const response = await fetch(`${this.baseUrl}/api/stream?apiVersion=${API_VERSION}&tunnelVersion=${TUNNEL_VERSION}`, {
      headers: { cookie: this.cookie, accept: 'text/event-stream' },
      signal: this.abort.signal,
    });
    if (!response.ok || !response.body) throw new Error(`could not open the push channel: ${response.status}`);
    void this.read(response.body).catch(() => {
      // closed by close() or by the server shutting down
    });
  }

  close(): void {
    this.abort.abort();
  }

  /** Every status an issue was pushed with, in order, without repeats. */
  issueStatuses(issueId: string, sinceMs = 0): string[] {
    const statuses: string[] = [];
    for (const { at, data } of this.messages) {
      if (at < sinceMs || data.type !== 'issue.updated') continue;
      const issue = data.issue as Issue;
      if (issue.id === issueId && statuses.at(-1) !== issue.status) statuses.push(issue.status);
    }
    return statuses;
  }

  private async read(body: ReadableStream<Uint8Array>): Promise<void> {
    const decoder = new TextDecoder();
    let buffer = '';
    for await (const chunk of body) {
      buffer += decoder.decode(chunk, { stream: true });
      let end: number;
      while ((end = buffer.indexOf('\n\n')) >= 0) {
        this.onFrame(buffer.slice(0, end));
        buffer = buffer.slice(end + 2);
      }
    }
  }

  private onFrame(frame: string): void {
    const data = frame
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart())
      .join('\n');
    if (data) this.messages.push({ at: Date.now(), data: parseApiResponse(data) });
  }
}
