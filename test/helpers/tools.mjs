export const addTool = {
  name: 'add',
  description: 'Add two numbers.',
  parameters: {
    type: 'object',
    properties: { a: { type: 'number' }, b: { type: 'number' } },
    required: ['a', 'b'],
  },
  execute: async ({ a, b }) => a + b,
};

export const failingTool = {
  name: 'fail',
  description: 'Always fails.',
  parameters: { type: 'object', properties: {} },
  execute() {
    throw new Error('boom');
  },
};
