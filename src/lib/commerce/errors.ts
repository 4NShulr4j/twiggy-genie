/** A refusal with a reason that is safe to show to the user or the model. */
export class CommerceError extends Error {
  constructor(
    readonly code: "NOT_FOUND" | "NOT_ALLOWED" | "CONFLICT" | "INVALID",
    message: string,
  ) {
    super(message);
    this.name = "CommerceError";
  }
}

export const refuse = (code: CommerceError["code"], message: string): never => {
  throw new CommerceError(code, message);
};
