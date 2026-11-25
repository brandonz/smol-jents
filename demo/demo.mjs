// Runs each kind of agent against a local Ollama model.
import { ChatAgent, CodeAgent, OllamaModel, ToolAgent } from '../src/index.mjs';

const model = new OllamaModel({
  model: process.argv[2] ?? 'qwen2.5:7b',
  options: { temperature: 0 },
});

const temperatures = { paris: 14, tokyo: 22, cairo: 31 };
const getTemperature = {
  name: 'get_temperature',
  description: 'Get the current temperature of a city, as a number in degrees Celsius.',
  parameters: {
    type: 'object',
    properties: { city: { type: 'string', description: 'City name, e.g. "Paris"' } },
    required: ['city'],
  },
  execute({ city }) {
    const temperature = temperatures[city.toLowerCase()];
    if (temperature === undefined) {
      throw new Error(`No temperature known for ${city}.`);
    }
    return temperature;
  },
};

async function show(title, agent, task) {
  console.log(`\n=== ${title} ===`);
  const { output, messages } = await agent.run(task);
  for (const { role, content, toolCalls } of messages) {
    if (role === 'system') {
      continue;
    }
    if (content) {
      console.log(`\n[${role}]\n${content}`);
    }
    for (const call of toolCalls ?? []) {
      console.log(`\n[${role} calls ${call.name}]\n${JSON.stringify(call.arguments)}`);
    }
  }
  console.log('\n--> output:', output);
}

try {
  console.log(`Using Ollama model ${model.model}`);

  await show(
    'ChatAgent',
    new ChatAgent({ model, instructions: 'Answer in one sentence.' }),
    'What is an AI agent?',
  );

  await show(
    'ToolAgent',
    new ToolAgent({ model, tools: [getTemperature] }),
    'Which is warmer right now, Paris or Tokyo, and by how many degrees?',
  );

  await show(
    'CodeAgent',
    new CodeAgent({ model, tools: [getTemperature] }),
    'What is the average temperature of Paris, Tokyo, and Cairo in Fahrenheit, to one decimal?',
  );
} catch (error) {
  console.error(`\nDemo failed: ${error.message}`);
  process.exitCode = 1;
}
