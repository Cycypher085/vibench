export interface Logger {
  info(message: string, fields?: Record<string, unknown>): void;
  warn(message: string, fields?: Record<string, unknown>): void;
  error(message: string, fields?: Record<string, unknown>): void;
}

export const consoleLogger: Logger = {
  info: (message, fields) => console.log(format('info', message, fields)),
  warn: (message, fields) => console.warn(format('warn', message, fields)),
  error: (message, fields) => console.error(format('error', message, fields)),
};

export const stderrLogger: Logger = {
  ...consoleLogger,
  info: (message, fields) => console.error(format('info', message, fields)),
};

function format(level: string, message: string, fields: Record<string, unknown> = {}): string {
  return JSON.stringify({ ts: new Date().toISOString(), level, message, ...fields });
}
