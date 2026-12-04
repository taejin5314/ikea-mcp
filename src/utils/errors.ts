import { ZodError, type ZodIssue } from "zod";

/** A tool result that tells the model what went wrong, instead of a protocol error the client may hide. */
export interface ToolErrorResult {
  [key: string]: unknown;
  isError: true;
  content: { type: "text"; text: string }[];
}

function describeIssues(err: ZodError): string {
  return err.issues
    .map((issue) => {
      const where = issue.path.length ? issue.path.join(".") : "input";
      return `${where}: ${issue.message}`;
    })
    .join("; ");
}

export type UpstreamKind = "search" | "stock";

function describeShapeIssue(issue: ZodIssue | undefined): string {
  if (!issue) {
    return "response does not match the expected shape";
  }
  const where = issue.path.length ? issue.path.join(".") : "response";
  if (issue.code === "invalid_type" && issue.received === "undefined") {
    return `${where} is missing`;
  }
  return `${where}: ${issue.message}`;
}

/** IKEA answered, but not in the shape this server reads. */
export class UpstreamShapeError extends Error {
  constructor(kind: UpstreamKind, cause: ZodError) {
    super(`IKEA ${kind} response changed: ${describeShapeIssue(cause.issues[0])}`, { cause });
    this.name = "UpstreamShapeError";
  }
}

/** The search API has no site for this country and language: the caller passed a code IKEA does not use. */
export class NoSiteError extends Error {
  constructor(countryCode: string, langCode: string) {
    super(
      `IKEA has no site for countryCode "${countryCode}" and langCode "${langCode}". ` +
        `Use the code of an IKEA market and a language of that site` +
        (countryCode === "UK" ? ` (the United Kingdom is "GB").` : ".")
    );
    this.name = "NoSiteError";
  }
}

/** The country's search has no item with this number: item numbers differ by country. */
export class NoItemError extends Error {
  constructor(itemNo: string, countryCode: string) {
    super(
      `IKEA has no item ${itemNo} for countryCode "${countryCode}". ` +
        `Item numbers differ by country: find the item with search_products and this countryCode.`
    );
    this.name = "NoItemError";
  }
}

/**
 * Turns anything a tool handler threw into a tool result with isError set.
 * Invalid input names the field so the model can correct the call; anything else is reported as an upstream failure.
 * A changed IKEA response is also an upstream failure, one that needs a server update.
 */
export function toToolError(toolName: string, err: unknown): ToolErrorResult {
  let text: string;
  if (err instanceof ZodError) {
    text = `Invalid input for ${toolName}: ${describeIssues(err)}. Fix the arguments and call the tool again.`;
  } else if (err instanceof UpstreamShapeError) {
    text = `${toolName} failed: ${err.message}. This server needs an update.`;
  } else if (err instanceof NoSiteError || err instanceof NoItemError) {
    text = `${toolName} failed: ${err.message}`;
  } else if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) {
    text = `${toolName} failed: the IKEA API did not answer in time. Try again shortly.`;
  } else {
    const message = err instanceof Error ? err.message : String(err);
    text = `${toolName} failed: ${message}. The IKEA API may be unavailable or may have changed; try again shortly.`;
  }
  return { isError: true, content: [{ type: "text", text }] };
}
