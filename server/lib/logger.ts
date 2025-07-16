interface LogLevel {
  ERROR: 0;
  WARN: 1;
  INFO: 2;
  DEBUG: 3;
}

const LOG_LEVELS: LogLevel = {
  ERROR: 0,
  WARN: 1,
  INFO: 2,
  DEBUG: 3,
};

const currentLogLevel =
  process.env.NODE_ENV === "production" ? LOG_LEVELS.ERROR : LOG_LEVELS.DEBUG;

function formatMessage(level: string, message: string, meta?: never): string {
  const timestamp = new Date().toISOString();
  const metaStr = meta ? ` ${JSON.stringify(meta)}` : "";
  return `[${timestamp}] ${level}: ${message}${metaStr}`;
}

function shouldLog(level: keyof LogLevel): boolean {
  return LOG_LEVELS[level] <= currentLogLevel;
}

export const logger = {
  error: (message: string, meta?: never) => {
    if (shouldLog("ERROR")) {
      console.error(formatMessage("ERROR", message, meta));
    }
  },

  warn: (message: string, meta?: never) => {
    if (shouldLog("WARN")) {
      console.warn(formatMessage("WARN", message, meta));
    }
  },

  info: (message: string, meta?: never) => {
    if (shouldLog("INFO")) {
      console.info(formatMessage("INFO", message, meta));
    }
  },

  debug: (message: string, meta?: never) => {
    if (shouldLog("DEBUG")) {
      console.log(formatMessage("DEBUG", message, meta));
    }
  },
};

export function sanitizeError(error: Error): {
  message: string;
  code?: string;
} {
  // Only return safe error details
  if (error.name === "ValidationError" || error.name === "ZodError") {
    return { message: "Invalid input data", code: "VALIDATION_ERROR" };
  }

  if (
    error.message.includes("ECONNREFUSED") ||
    error.message.includes("database")
  ) {
    return {
      message: "Service temporarily unavailable",
      code: "SERVICE_ERROR",
    };
  }

  // Generic error for anything else
  return { message: "An unexpected error occurred", code: "INTERNAL_ERROR" };
}
