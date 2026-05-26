import { RealtimeAgent, tool } from '@openai/agents/realtime';
import { z } from 'zod';

// A mock tool, mirroring the official realtime-demo. Because the RealtimeSession
// runs on the server, this `execute` also runs on the server — a real
// implementation could safely use secrets, a database, or an internal API here.
const getWeather = tool({
  name: 'get_weather',
  description: 'Get the current weather for a given city.',
  parameters: z.object({
    city: z.string().describe('The city to get the weather for.'),
  }),
  execute: async ({ city }) => {
    return `The weather in ${city} is sunny and 22°C.`;
  },
});

/**
 * Builds the agent graph: a Greeter that hands off to a Weather Agent, and a
 * Weather Agent that hands back — the same bidirectional handoff shown in the
 * official `realtime-demo` example. A fresh graph is created per connection so
 * agent state is never shared between browser sessions.
 */
export function createRootAgent(): RealtimeAgent {
  const weatherAgent = new RealtimeAgent({
    name: 'Weather Agent',
    handoffDescription: 'Specialist that answers weather questions.',
    instructions:
      'You are a weather specialist. Use the get_weather tool to answer the ' +
      "user's weather question, tell them the result, then hand back to the " +
      'Greeter for anything unrelated to weather.',
    tools: [getWeather],
  });

  const greeter = new RealtimeAgent({
    name: 'Greeter',
    instructions:
      'You are a warm, concise greeter. Make small talk and answer general ' +
      'questions. As soon as the user asks about the weather, hand off to the ' +
      'Weather Agent.',
    handoffs: [weatherAgent],
  });

  // Make the handoff bidirectional so the Weather Agent can return control.
  weatherAgent.handoffs.push(greeter);

  return greeter;
}
