/** Used by Linear routes and services to preserve an HTTP status and optional machine code. */
export class LinearError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
  ) {
    super(message);
    this.name = "LinearError";
  }
}
