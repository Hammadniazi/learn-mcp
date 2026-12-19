// A tool error is a normal result with isError: true. The model reads the
// text, so each message says what went wrong AND what to do next. We never
// throw from a tool: a thrown error gives the model nothing to act on.
export function toolError(message: string) {
  return { isError: true, content: [{ type: "text" as const, text: message }] };
}
