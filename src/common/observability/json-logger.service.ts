import { LoggerService, LogLevel } from '@nestjs/common';

const LEVEL_ORDER: LogLevel[] = ['error', 'warn', 'log', 'debug', 'verbose'];

/**
 * Minimal structured (JSON-lines) logger. Emits one JSON object per line so
 * logs can be shipped to ELK/Loki/CloudWatch without a parser config.
 * Enabled with LOG_FORMAT=json (the production default); set LOG_FORMAT=text
 * to keep the human-readable Nest format.
 */
export class JsonLoggerService implements LoggerService {
  private levels: LogLevel[] = LEVEL_ORDER;

  setLogLevels(levels: LogLevel[]): void {
    this.levels = levels.length ? levels : LEVEL_ORDER;
  }

  log(message: unknown, context?: string): void {
    this.write('log', message, context);
  }

  error(message: unknown, stack?: string, context?: string): void {
    this.write('error', message, context, stack);
  }

  warn(message: unknown, context?: string): void {
    this.write('warn', message, context);
  }

  debug(message: unknown, context?: string): void {
    this.write('debug', message, context);
  }

  verbose(message: unknown, context?: string): void {
    this.write('verbose', message, context);
  }

  private write(level: LogLevel, message: unknown, context?: string, stack?: string): void {
    if (!this.levels.includes(level)) return;
    const entry: Record<string, unknown> = {
      timestamp: new Date().toISOString(),
      level,
      message: this.toString(message),
    };
    if (context) entry.context = context;
    if (stack) entry.stack = stack;
    const line = `${JSON.stringify(entry)}\n`;
    const stream = level === 'error' ? process.stderr : process.stdout;
    stream.write(line);
  }

  private toString(message: unknown): string {
    if (typeof message === 'string') return message;
    if (message instanceof Error) return message.message;
    try {
      return JSON.stringify(message);
    } catch {
      return String(message);
    }
  }
}
