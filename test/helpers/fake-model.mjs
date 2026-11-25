/**
 * A model that plays back scripted replies. Strings become assistant messages.
 * `calls` records the messages and options of each generate() call.
 */
export function fakeModel(...replies) {
  const calls = [];
  return {
    calls,
    async generate(messages, options) {
      calls.push({ messages: structuredClone(messages), options });
      const reply = replies[calls.length - 1];
      return typeof reply === 'string' ? { role: 'assistant', content: reply } : reply;
    },
  };
}
