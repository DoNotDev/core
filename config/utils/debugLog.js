/**
 * @fileoverview Debug Logging Utility
 * @description Enterprise-grade logging system with multiple log levels for debugging, verbose output, info, warnings, and errors. One plain line per message through @clack/prompts (not stripped by bundler unlike console.log), without its rail.
 *
 * @version 0.0.1
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */

// config/src/utils/debugLog.js

import * as clack from '@clack/prompts';

import { PathResolver } from './PathResolver.js';

// ============================================================================
// COLOR UTILITIES (ANSI codes for explicit color support)
// ============================================================================

const colors = {
  reset: '\x1b[0m',
  green: '\x1b[32m',
  brightGreen: '\x1b[92m',
  red: '\x1b[31m',
  brightRed: '\x1b[91m',
  yellow: '\x1b[33m',
  brightYellow: '\x1b[93m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m',
  brightCyan: '\x1b[96m',
  gray: '\x1b[90m',
  white: '\x1b[37m',
};

function supportsColor() {
  if (process.env.NO_COLOR) return false;
  if (process.platform === 'win32') return true;
  return process.stdout.isTTY === true;
}

function colorize(text, color) {
  if (!supportsColor()) return text;
  return `${color}${text}${colors.reset}`;
}

/** Print a message as is: no rail, no blank line around it. */
function print(text) {
  clack.log.message(text, { withGuide: false, spacing: 0 });
}

/** Information, aligned under the lines `dn` prints. */
function printInfo(text) {
  print(text.replace(/^\n+|\s+$/g, '').replace(/^/gm, '   '));
}

/** A warning: `▲` on a terminal, `WARN` when the output is read by a program. */
function printWarning(text) {
  const mark = process.stdout.isTTY === true ? '▲' : 'WARN';
  print(colorize(`${mark} ${text.trim()}`, colors.brightYellow));
}

/** An error: `■` on a terminal, `ERROR` when the output is read by a program. */
function printError(text) {
  const mark = process.stdout.isTTY === true ? '■' : 'ERROR';
  print(colorize(`${mark} ${text.trim()}`, colors.brightRed));
}

/**
 * Creates a debug logger for a specific namespace
 *
 * Enterprise-grade logging system with 5 levels:
 * - debug (opt-in): Detailed troubleshooting - individual files, timing, internal operations
 * - verbose (opt-in, `dndev dev --verbose`): what each discovery found, configuration and search paths
 * - info (always): the startup line and build results
 * - warn (always): Potential problems
 * - error (always): Failures
 *
 * @param {string} namespace - The namespace for this logger (e.g., 'dndev-assets', 'dndev-i18n')
 * @param {boolean} debug - Enable debug logging
 * @param {boolean} verbose - Enable verbose logging
 * @param {Object} [options] - Additional options
 * @param {string} [options.logDir] - Directory to write log files to
 * @param {boolean} [options.fileLogging] - Whether to write logs to file
 * @returns {Object} Logger with debug, verbose, info, warn, error, success methods
 */
export function createLogger(namespace, debug, verbose, options = {}) {
  const { logDir = '.dndev-logs', fileLogging = false } = options;
  const pathResolver = PathResolver.getInstance();

  let logFilePath = null;

  if (fileLogging) {
    // Ensure log directory exists
    const logDirPath = pathResolver.resolveAppPath(logDir);
    if (!pathResolver.pathExists(logDirPath)) {
      pathResolver.mkdir(logDirPath);
    }

    logFilePath = pathResolver.resolveAppPath(
      `${logDir}/${namespace.replace(/[^a-zA-Z0-9]/g, '-')}.log`
    );

    // Write header to log file
    const header = `=== ${namespace} Log Started at ${new Date().toISOString()} ===\n`;
    pathResolver.writeSync(logFilePath, header);
  }

  const writeToFile = (level, message, args) => {
    if (logFilePath) {
      const timestamp = new Date().toISOString();
      const argsStr =
        args.length > 0
          ? ' ' +
            args
              .map((arg) =>
                typeof arg === 'object'
                  ? JSON.stringify(arg, null, 2)
                  : String(arg)
              )
              .join(' ')
          : '';
      // Messages are smart enough to identify themselves - no namespace spam
      const logEntry = `${timestamp} [${level}] ${message}${argsStr}\n`;
      pathResolver.appendFile(logFilePath, logEntry);
    }
  };

  /**
   * Format message with args for clack output
   */
  const formatMsg = (msg, args) => {
    if (args.length === 0) return msg;
    const argsStr = args
      .map((arg) =>
        typeof arg === 'object' ? JSON.stringify(arg, null, 2) : String(arg)
      )
      .join(' ');
    return `${msg} ${argsStr}`;
  };

  return {
    /**
     * Debug-only logging - only shows when debug is true
     */
    debug: (msg, ...args) => {
      if (debug) {
        if (fileLogging) {
          writeToFile('DEBUG', msg, args);
        } else {
          printInfo(colorize(formatMsg(msg, args), colors.gray));
        }
      }
    },

    /**
     * Verbose logging - only shows when verbose is true (opt-out)
     * Used for configuration paths, search directories, PathResolver values
     */
    verbose: (msg, ...args) => {
      if (verbose) {
        if (fileLogging) {
          writeToFile('VERBOSE', msg, args);
        } else {
          printInfo(formatMsg(msg, args));
        }
      }
    },

    /**
     * Info logging - always shows (high-level operations, discoveries)
     */
    info: (msg, ...args) => {
      if (fileLogging) {
        writeToFile('INFO', msg, args);
      } else {
        printInfo(formatMsg(msg, args));
      }
    },

    /**
     * Warning logging - always shows
     */
    warn: (msg, ...args) => {
      if (debug && fileLogging) {
        writeToFile('WARN', msg, args);
      } else {
        printWarning(formatMsg(msg, args));
      }
    },

    /**
     * Error logging - always shows
     */
    error: (msg, ...args) => {
      if (debug && fileLogging) {
        writeToFile('ERROR', msg, args);
      } else {
        printError(formatMsg(msg, args));
      }
    },

    /**
     * Success logging - always shows
     */
    success: (msg, ...args) => {
      if (debug && fileLogging) {
        writeToFile('SUCCESS', msg, args);
      } else {
        printInfo(colorize(formatMsg(msg, args), colors.brightGreen));
      }
    },

    /**
     * Conditional logging - only shows when condition is true
     */
    when:
      (condition, level = 'debug') =>
      (msg, ...args) => {
        if (condition) {
          const formatted = formatMsg(msg, args);
          switch (level) {
            case 'verbose':
              if (verbose) {
                printInfo(formatted);
                writeToFile('VERBOSE', msg, args);
              }
              break;
            case 'info':
              printInfo(formatted);
              writeToFile('INFO', msg, args);
              break;
            case 'warn':
              printWarning(formatted);
              writeToFile('WARN', msg, args);
              break;
            case 'error':
              printError(formatted);
              writeToFile('ERROR', msg, args);
              break;
            case 'success':
              printInfo(colorize(formatted, colors.brightGreen));
              writeToFile('SUCCESS', msg, args);
              break;
            default:
              if (debug) {
                printInfo(colorize(formatted, colors.gray));
                writeToFile('DEBUG', msg, args);
              }
          }
        }
      },

    /**
     * Get the log file path
     */
    getLogFilePath: () => logFilePath,
  };
}

/**
 * Creates a step-by-step progress logger
 *
 * @param {string} namespace - The namespace for this logger
 * @param {boolean} debug - Enable debug logging
 * @param {boolean} verbose - Enable verbose logging
 * @param {Object} [options] - Additional options (passed to createLogger)
 * @returns {Object} Logger with step tracking
 */
export function createStepLogger(namespace, debug, verbose, options = {}) {
  const logger = createLogger(namespace, debug, verbose, options);
  let stepCount = 0;

  return {
    ...logger,

    /**
     * Log a step in a process
     */
    step: (msg, ...args) => {
      stepCount++;
      if (debug) {
        const argsStr = args.length > 0 ? ' ' + args.join(' ') : '';
        printInfo(
          colorize(`${namespace} [${stepCount}] ${msg}${argsStr}`, colors.gray)
        );
      }
    },

    /**
     * Reset step counter
     */
    resetSteps: () => {
      stepCount = 0;
    },
  };
}

/**
 * Creates a grouped logger for related operations
 * Note: clack doesn't support console.group, using indented messages instead
 *
 * @param {string} namespace - The namespace for this logger
 * @param {boolean} debug - Enable debug logging
 * @param {boolean} verbose - Enable verbose logging
 * @param {Object} [options] - Additional options (passed to createLogger)
 * @returns {Object} Logger with grouping capabilities
 */
export function createGroupLogger(namespace, debug, verbose, options = {}) {
  const logger = createLogger(namespace, debug, verbose, options);
  let groupDepth = 0;

  return {
    ...logger,

    /**
     * Start a group (logs header message)
     */
    group: (title, ...args) => {
      if (debug) {
        const indent = '  '.repeat(groupDepth);
        const argsStr = args.length > 0 ? ' ' + args.join(' ') : '';
        printInfo(`${indent}▼ ${namespace} ${title}${argsStr}`);
        groupDepth++;
      }
    },

    /**
     * Start a collapsed group (same as group in clack context)
     */
    groupCollapsed: (title, ...args) => {
      if (debug) {
        const indent = '  '.repeat(groupDepth);
        const argsStr = args.length > 0 ? ' ' + args.join(' ') : '';
        printInfo(`${indent}▶ ${namespace} ${title}${argsStr}`);
        groupDepth++;
      }
    },

    /**
     * End a group
     */
    groupEnd: () => {
      if (debug && groupDepth > 0) {
        groupDepth--;
      }
    },
  };
}
