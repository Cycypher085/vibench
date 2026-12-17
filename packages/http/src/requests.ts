// What a request of the agent carries (a question, a plan, a permission, or something else), and
// the answer the web sends to a question or the decision on a permission. The server turns them into
// what the agent receives.

export interface QuestionOption {
  label: string;
  description?: string;
}

export interface Question {
  /** Stable within its request; answers name the question by it. */
  id: string;
  /** The question text, exactly as the agent wrote it. */
  question: string;
  header?: string | undefined;
  multiSelect: boolean;
  options: QuestionOption[];
  /** The user may write an answer of their own. */
  allowCustom: boolean;
  /** false: the agent keeps working while the question waits. */
  isBlocking: boolean;
}

/**
 * A plan the agent asked to leave plan mode with. A type rather than an interface, so that it can
 * be handed on where any JSON object is taken.
 */
export type Plan = {
  plan: string;
  planFilePath?: string;
};

/**
 * The request in the agent's terms turned into one of four kinds. native: the agent waits for an
 * answer through the request itself. A question whose shape is not supported comes without
 * `questions`, perhaps with `previewQuestions` to show it read only; a plan that cannot be read
 * comes without `plan`. permission: the agent asks to use a tool (its name and input are on the
 * request item), for example to write a file in plan mode; the user allows or denies it.
 */
export type RequestBody =
  | {
      kind: 'question';
      native: boolean;
      previewQuestions?: Pick<Question, 'question' | 'multiSelect' | 'options'>[];
      questions?: Question[] | undefined;
    }
  | { kind: 'plan'; native: boolean; plan?: Plan; via?: 'reporter' }
  | { kind: 'permission'; native: boolean }
  | { kind: 'other'; native: boolean };

/** What the user chose and wrote for one question. */
export interface QuestionAnswer {
  /** Stable question ID; old stored answers may use a numeric index. */
  question: string | number;
  /** Labels of the chosen options. */
  labels: string[];
  /** The user's own answer, exactly as typed. */
  custom?: string;
}

/** The answer to a question request, as the web sends it and as an answered request carries it. */
export interface RequestAnswer {
  /** Only the questions that were answered. */
  answers: QuestionAnswer[];
  /** What the user wrote about the questions as a whole, exactly as typed. */
  comment?: string;
}

/**
 * The user's decision on a permission request, as the web sends it and as a decided request carries
 * it. reason: what the user wrote when denying, exactly as typed. auto: the server allowed it on its
 * own, as it does every permission (KI-101); only the server writes it, the web cannot send it.
 */
export type PermissionDecision = { allow: true; auto?: true } | { allow: false; reason?: string };
