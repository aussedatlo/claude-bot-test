import chalk from 'chalk';
import type { LogLevel, Logger } from '../types';

interface LevelConfig {
  color: chalk.Chalk;
  label: string;
}

const LEVELS: Record<LogLevel, LevelConfig> = {
  debug:   { color: chalk.gray,    label: 'DEBUG' },
  info:    { color: chalk.blue,    label: 'INFO ' },
  success: { color: chalk.green,   label: 'OK   ' },
  warn:    { color: chalk.yellow,  label: 'WARN ' },
  error:   { color: chalk.red,     label: 'ERROR' },
  trade:   { color: chalk.magenta, label: 'TRADE' },
  price:   { color: chalk.cyan,    label: 'PRICE' },
};

let currentLogLevel: LogLevel = 'info';

const LEVEL_ORDER: LogLevel[] = ['debug', 'info', 'success', 'warn', 'error', 'trade', 'price'];

function shouldLog(level: LogLevel): boolean {
  const current = LEVEL_ORDER.indexOf(currentLogLevel);
  const target  = LEVEL_ORDER.indexOf(level);
  if (level === 'trade' || level === 'price') return true;
  return target >= current;
}

function format(level: LogLevel, tag: string, message: string, data?: unknown): string {
  const { color, label } = LEVELS[level] ?? LEVELS.info;
  const ts  = new Date().toISOString().replace('T', ' ').replace('Z', '');
  const hdr = `${chalk.gray(ts)} ${color(`[${label}]`)} ${chalk.bold(`[${tag}]`)}`;
  const line = `${hdr} ${message}`;
  return data !== undefined ? `${line} ${chalk.gray(JSON.stringify(data))}` : line;
}

export function createLogger(tag: string): Logger {
  const logger = {} as Logger;
  for (const level of Object.keys(LEVELS) as LogLevel[]) {
    logger[level] = (message: string, data?: unknown) => {
      if (!shouldLog(level)) return;
      console.log(format(level, tag, message, data));
    };
  }
  return logger;
}

export function setLogLevel(level: string): void {
  if ((LEVEL_ORDER as string[]).includes(level)) {
    currentLogLevel = level as LogLevel;
  }
}
