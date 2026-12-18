/** Exit codes, documented in the README and the agent skill. */
export const EXIT = {
  OK: 0,
  USAGE: 2,
  AUTH: 3,
  CREDITS: 4,
  FAILED: 5,
  NETWORK: 6,
  NOT_READY: 7,
} as const;

/** Extra fields the server may send next to an error's code and message. */
export interface ErrorDetails {
  /** Sending the same request again later may work. */
  retryable?: boolean;
  /** A safety filter refused the prompt or an image. */
  requiresPromptRevision?: boolean;
  /** A model of the same kind whose default request fits the balance. */
  suggestedModel?: string;
  /** Out of credits: what the request needs, in credits. */
  required?: number;
  /** Out of credits: what the account can spend on it now. */
  balance?: number;
  /** Out of credits or needing a plan: the pricing page to get them. */
  topupUrl?: string;
}

/**
 * The pricing page, tagged as coming from the CLI. The server sends the same
 * link with a 402; this one is for refusals the CLI makes itself, before
 * anything reaches the server, and for servers that send none.
 */
export function topupUrl(baseUrl: string): string {
  return `${baseUrl.replace(/\/$/, '')}/pricing?ref=cli&utm_source=cli&utm_medium=cli&utm_campaign=topup`;
}

export class CliError extends Error {
  readonly exitCode: number;
  readonly code: string;
  readonly details: ErrorDetails;

  constructor(
    message: string,
    exitCode: number,
    code = 'ERROR',
    details: ErrorDetails = {}
  ) {
    super(message);
    this.exitCode = exitCode;
    this.code = code;
    this.details = details;
  }
}

/** One short line on what to do next, from the server's error details. */
export function errorHint(error: CliError): string | undefined {
  const { retryable, requiresPromptRevision, suggestedModel, topupUrl } =
    error.details;
  const parts: string[] = [];
  if (requiresPromptRevision) {
    parts.push('Change the prompt or reference images before trying again.');
  } else if (retryable) {
    parts.push('Trying again later may work.');
  }
  if (suggestedModel) {
    parts.push(`\`--model ${suggestedModel}\` fits your balance.`);
  }
  if (topupUrl) {
    parts.push(`Get more credits: ${topupUrl}`);
  }
  return parts.length ? parts.join(' ') : undefined;
}

/** What the CLI writes to stderr for a failed command. */
export function formatError(error: CliError, json: boolean): string {
  if (json) {
    return JSON.stringify({
      error: { code: error.code, message: error.message, ...error.details },
    });
  }
  const hint = errorHint(error);
  return `Error: ${error.message}${hint ? `\nHint: ${hint}` : ''}`;
}

const EXIT_BY_CODE: Record<string, number> = {
  unauthorized: EXIT.AUTH,
  email_not_verified: EXIT.AUTH,
  insufficient_credits: EXIT.CREDITS,
  upgrade_required: EXIT.CREDITS,
  busy: EXIT.CREDITS,
  generation_failed: EXIT.FAILED,
  unavailable: EXIT.NETWORK,
  internal: EXIT.NETWORK,
};

/** Exit code for an API error code; other 4xx codes are input problems. */
export function exitCodeFor(code: string, status: number): number {
  return EXIT_BY_CODE[code] ?? (status >= 500 ? EXIT.NETWORK : EXIT.USAGE);
}
