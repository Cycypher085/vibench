// Plain line logger. Everything goes to stderr; stdout stays unused.
const LEVELS = ['debug', 'info', 'warn', 'error'] as const;
export type LogLevel = (typeof LEVELS)[number];

export type Logger = Record<LogLevel, (message: string, fields?: Record<string, unknown>) => void>;

export function isLogLevel(value: string | undefined): value is LogLevel {
  return LEVELS.includes(value as LogLevel);
}

export function createLogger(
  level: LogLevel,
  write: (line: string) => void = (line) => process.stderr.write(line),
): Logger {
  const threshold = LEVELS.indexOf(level);
  const entry = (name: LogLevel) => (message: string, fields?: Record<string, unknown>) => {
    if (LEVELS.indexOf(name) < threshold) return;
    const suffix = fields ? ` ${JSON.stringify(fields)}` : '';
    write(`${new Date().toISOString()} ${name.toUpperCase()} ${message}${suffix}\n`);
  };
  return { debug: entry('debug'), info: entry('info'), warn: entry('warn'), error: entry('error') };
}
