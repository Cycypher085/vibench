// When a turn of agy begins and ends. agy has no event for either: a session/prompt returns when its part is
// over, and one sent while another runs makes that one return at once. So a turn lasts from the first prompt
// until every prompt sent has returned, and only the driver, which sent them, can tell.
import { randomUUID } from 'node:crypto';
import type { JsonObject } from '@vibench/protocol';

interface PromptError {
  code?: number;
  message: string;
}

/** vibench/turnEnded: what the sessions package reads (packages/sessions/src/adapters/agy). */
interface TurnEnded {
  turnId: string;
  inputIds: string[];
  /** Of the prompt that returned last, as agy gave it. */
  stopReason?: string;
  /** We cancelled it. It may still have come to its end by itself: stopReason says. */
  interrupted: boolean;
  error?: PromptError;
  usage?: JsonObject;
}

interface Turn {
  id: string;
  inputIds: string[];
  /** Prompts not returned yet. */
  open: number;
  interrupted: boolean;
  compaction: boolean;
  stopReason?: string;
  usage?: JsonObject;
  error?: PromptError;
  over: ReturnType<typeof Promise.withResolvers<void>>;
}

/** A prompt on its way. Exactly one of the two is called, once; neither when the process went. */
export interface Prompt {
  returned(result: unknown): void;
  failed(error: PromptError): void;
}

export class Turns {
  private turn?: Turn;

  constructor(
    private readonly report: (method: string, params: JsonObject) => void,
    /** Before a turn's end is reported: the text still held goes out. What it returns is why the turn failed. */
    private readonly beforeEnd: () => string | undefined,
  ) {}

  get id() {
    return this.turn?.id;
  }
  get active(): boolean {
    return this.turn !== undefined;
  }

  /** What holds back the next input: the turn we cancelled (agy cancels a prompt sent before it returns too), or a compaction. */
  get holding(): Promise<void> | undefined {
    return this.turn && (this.turn.interrupted || this.turn.compaction) ? this.turn.over.promise : undefined;
  }

  /** A prompt goes out: in the turn going on, or it begins one. */
  begin({ inputId, compaction = false }: { inputId?: string; compaction?: boolean } = {}): Prompt {
    const turn = (this.turn ??= this.start(compaction));
    turn.open += 1;
    if (inputId !== undefined) turn.inputIds.push(inputId);
    return {
      returned: (result) => {
        const { stopReason, usage } = (result ?? {}) as JsonObject;
        turn.stopReason = typeof stopReason === 'string' ? stopReason : undefined;
        turn.usage = usage && typeof usage === 'object' ? (usage as JsonObject) : turn.usage;
        this.settled(turn);
      },
      failed: (error) => {
        // Not hidden by another prompt of the turn that ends well: this input was refused.
        turn.error = error;
        this.settled(turn);
      },
    };
  }

  interrupted(): void {
    if (this.turn) this.turn.interrupted = true;
  }

  /** The process is going: no turn ends any more, whoever waits for one goes on. */
  abandon(): void {
    this.turn?.over.resolve();
    this.turn = undefined;
  }

  private start(compaction: boolean): Turn {
    const turn = {
      id: randomUUID(),
      inputIds: [],
      open: 0,
      interrupted: false,
      compaction,
      over: Promise.withResolvers<void>(),
    };
    this.report('vibench/turnStarted', { turnId: turn.id });
    return turn;
  }

  private settled(turn: Turn): void {
    turn.open -= 1;
    if (turn.open > 0 || this.turn !== turn) return;
    const { id: turnId, inputIds, stopReason, interrupted, usage } = turn;
    const said = this.beforeEnd();
    const error = turn.error ?? (said === undefined ? undefined : { message: said });
    this.turn = undefined;
    if (turn.compaction && !error && stopReason === 'end_turn') this.report('vibench/compacted', { turnId });
    const ended: TurnEnded = {
      turnId,
      inputIds,
      ...(stopReason !== undefined && { stopReason }),
      interrupted,
      ...(error && { error }),
      ...(usage && { usage }),
    };
    this.report('vibench/turnEnded', { ...ended });
    turn.over.resolve();
  }
}
