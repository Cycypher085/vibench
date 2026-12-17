// Converts captured Claude fixtures to the HTTP view for stories only. Production UI receives this view from Server.
interface QuestionOption {
  label: string;
  description?: string;
}

export interface Question {
  id: string;
  allowCustom: boolean;
  isBlocking: boolean;
  /** The question's text. The answer reaches claude under it. */
  question: string;
  /** A short tag claude gives the question. */
  header?: string;
  multiSelect: boolean;
  options: QuestionOption[];
}

/**
 * The questions of an AskUserQuestion input, or undefined when the input does not have the shape
 * the card knows: the request is then shown read-only, as it came. Questions of the extended
 * format (with `kind`) count as unknown. Fields the card does not show (an option's `preview`)
 * are left out.
 */
export function readQuestions(input: Record<string, unknown>): Question[] | undefined {
  const { questions: raw } = input;
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const questions = raw.map(readQuestion);
  if (!questions.every((question) => question !== undefined)) return undefined;
  // The answers reach claude keyed by the question's text.
  if (hasDuplicates(questions.map((question) => question.question))) return undefined;
  return questions;
}

function readQuestion(raw: unknown, index: number): Question | undefined {
  if (!isRecord(raw) || 'kind' in raw) return undefined;
  const { question, header, multiSelect, options: rawOptions } = raw;
  if (typeof question !== 'string' || question === '') return undefined;
  if (header !== undefined && typeof header !== 'string') return undefined;
  if (multiSelect !== undefined && typeof multiSelect !== 'boolean') return undefined;
  if (!Array.isArray(rawOptions) || rawOptions.length === 0) return undefined;
  const options = rawOptions.map(readOption);
  if (!options.every((option) => option !== undefined)) return undefined;
  if (hasDuplicates(options.map((option) => option.label))) return undefined;
  return { id: String(index), allowCustom: true, isBlocking: true, question, header, multiSelect: multiSelect === true, options };
}

function readOption(raw: unknown): QuestionOption | undefined {
  if (!isRecord(raw)) return undefined;
  const { label, description } = raw;
  if (typeof label !== 'string' || label === '') return undefined;
  if (description === undefined) return { label };
  return typeof description === 'string' ? { label, description } : undefined;
}


function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value); }
function hasDuplicates(values: string[]): boolean { return new Set(values).size !== values.length; }

export function fixtureRequest(name: string, input: Record<string, unknown>): import('../lib/api/types.ts').RequestBody {
  if (name === 'AskUserQuestion') {
    const questions = readQuestions(input);
    return { kind: 'question', native: true, questions, ...(!questions ? { previewQuestions: previewQuestions(input) } : {}) };
  }
  if (name === 'ExitPlanMode') return { kind: 'plan', native: true, ...(typeof input.plan === 'string' ? { plan: { plan: input.plan, ...(typeof input.planFilePath === 'string' ? { planFilePath: input.planFilePath } : {}) } } : {}) };
  // As the server reads claude's requests: any other tool asks for permission.
  return { kind: 'permission', native: true };
}

/** Read-only parts of unfamiliar native questions; never used to encode answers. */
function previewQuestions(input: Record<string, unknown>) {
  if (!Array.isArray(input.questions)) return [];
  return input.questions.filter(isRecord).map(question => ({
    question: typeof question.question === 'string' ? question.question : '',
    multiSelect: question.multiSelect === true,
    options: Array.isArray(question.options) ? question.options.filter(isRecord).map(option => ({
      label: typeof option.label === 'string' ? option.label : '',
      ...(typeof option.description === 'string' ? { description: option.description } : {}),
    })) : [],
  }));
}
