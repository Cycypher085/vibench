import { z } from 'zod';
import { idSchema } from './common.ts';

/** Device-level connectivity, independent of Vibench sessions. */
export const herdrStatusSchema = z.object({
  state: z.enum(['connected', 'unavailable']),
  /** Known reasons: not_installed, not_running, unsupported, error. Preserve unknown values. */
  reason: z.string().optional(),
  detail: z.string().optional(),
  serverVersion: z.string().optional(),
  binaryVersion: z.string().optional(),
  protocol: z.number().int().optional(),
});

/** Raw herdr fields; status normalization and version comparisons belong to Server. */
export const herdrAgentSchema = z.object({
  paneId: z.string().min(1),
  workspaceId: z.string().min(1),
  tabId: z.string().min(1),
  agent: z.string(),
  status: z.string(),
  name: z.string().optional(),
  title: z.string().optional(),
  cwd: z.string().optional(),
  stateChangeSeq: z.number().int().optional(),
  completionSeq: z.number().int().optional(),
  /** Original pane dimensions, when available; reserved for terminal takeover. */
  size: z.object({ cols: z.number().int().positive(), rows: z.number().int().positive() }).optional(),
});

/** Complete replaceable snapshot: no session event seq, persistence or acknowledgement. */
export const herdrStateMessageSchema = z.object({
  kind: z.literal('herdr.state'),
  status: herdrStatusSchema,
  workspaces: z.array(z.object({ id: z.string().min(1), number: z.number().int(), label: z.string() })),
  tabs: z.array(z.object({ id: z.string().min(1), workspaceId: z.string().min(1), label: z.string() })),
  /** Empty while herdr is unavailable. */
  agents: z.array(herdrAgentSchema),
});

export type HerdrStatus = z.infer<typeof herdrStatusSchema>;
export type HerdrAgent = z.infer<typeof herdrAgentSchema>;
export type HerdrStateMessage = z.infer<typeof herdrStateMessageSchema>;

/** Protocol v14. Server always supplies both dimensions, derived from the snapshot size. */
export const herdrTerminalOpenPayload = z.object({
  streamId: idSchema,
  paneId: z.string().min(1),
  cols: z.number().int().positive().optional(),
  rows: z.number().int().positive().optional(),
  takeover: z.boolean(),
});

/** Each item becomes one control stdin line, in order. */
export const herdrTerminalInputSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('input'), text: z.string() }),
  z.object({ type: z.literal('resize'), cols: z.number().int().positive(), rows: z.number().int().positive() }),
  z.object({
    type: z.literal('mouse'),
    action: z.enum(['down', 'up', 'drag', 'move']),
    button: z.enum(['left', 'right', 'middle']),
    /** Zero-based cell coordinates, unlike the one-based coordinates in SGR wheel text. */
    column: z.number().int().nonnegative(),
    row: z.number().int().nonnegative(),
    modifiers: z.number().int().nonnegative().optional(),
  }),
  z.object({
    type: z.literal('scroll'),
    direction: z.enum(['up', 'down']),
    // One native event per step. A larger lines value does not repeat mouse events in herdr.
    lines: z.literal(1),
    column: z.number().int().nonnegative(),
    row: z.number().int().nonnegative(),
  }),
]);

export const herdrTerminalWritePayload = z.object({ streamId: idSchema, inputs: z.array(herdrTerminalInputSchema) });
export const herdrTerminalClosePayload = z.object({ streamId: idSchema });

/** Device-level transient frame: seq belongs to this control stream, never to a session outbox. */
export const herdrTerminalFrameMessageSchema = z.object({
  kind: z.literal('herdr.terminal.frame'),
  streamId: idSchema,
  seq: z.number().int().nonnegative(),
  full: z.boolean(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  encoding: z.literal('ansi'),
  bytes: z.base64(),
});

/** Raw control reason; preserve unknown values. Unexpected process exit is reported as `exited`. */
export const herdrTerminalClosedMessageSchema = z.object({
  kind: z.literal('herdr.terminal.closed'),
  streamId: idSchema,
  reason: z.string(),
});

export type HerdrTerminalInput = z.infer<typeof herdrTerminalInputSchema>;
export type HerdrTerminalFrameMessage = z.infer<typeof herdrTerminalFrameMessageSchema>;
export type HerdrTerminalClosedMessage = z.infer<typeof herdrTerminalClosedMessageSchema>;
