'use strict';

const chalk = require('chalk');

const LEVELS = {
  debug:   { color: chalk.gray,    label: 'DEBUG' },
  info:    { color: chalk.blue,    label: 'INFO ' },
  success: { color: chalk.green,   label: 'OK   ' },
  warn:    { color: chalk.yellow,  label: 'WARN ' },
  error:   { color: chalk.red,     label: 'ERROR' },
  trade:   { color: chalk.magenta, label: 'TRADE' },
  price:   { color: chalk.cyan,    label: 'PRICE' },
};

let currentLogLevel = 'info';

const LEVEL_ORDER = ['debug', 'info', 'success', 'warn', 'error', 'trade', 'price'];

function shouldLog(level) {
  const current = LEVEL_ORDER.indexOf(currentLogLevel);
  const target  = LEVEL_ORDER.indexOf(level);
  // trade and price always show regardless of level
  if (level === 'trade' || level === 'price') return true;
  return target >= current;
}

function format(level, tag, message, data) {
  const { color, label } = LEVELS[level] || LEVELS.info;
  const ts  = new Date().toISOString().replace('T', ' ').replace('Z', '');
  const hdr = `${chalk.gray(ts)} ${color(`[${label}]`)} ${chalk.bold(`[${tag}]`)}`;
  const line = `${hdr} ${message}`;
  return data !== undefined ? `${line} ${chalk.gray(JSON.stringify(data))}` : line;
}

function createLogger(tag) {
  const logger = {};
  for (const level of Object.keys(LEVELS)) {
    logger[level] = (message, data) => {
      if (!shouldLog(level)) return;
      console.log(format(level, tag, message, data));
    };
  }
  return logger;
}

function setLogLevel(level) {
  if (LEVEL_ORDER.includes(level)) {
    currentLogLevel = level;
  }
}

module.exports = { createLogger, setLogLevel };
