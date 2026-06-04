import 'dotenv/config';
import Fastify from 'fastify';
import fastifyWebsocket from '@fastify/websocket';
import { RealtimeSession } from '@openai/agents/realtime';
import { createRootAgent } from './agents.js';

const PORT = Number(process.env.PORT ?? 3001);
const OPENAI_API_KEY = process.env.OPENAI_API_KEY;

if (!OPENAI_API_KEY) {
  console.error(
    'Missing OPENAI_API_KEY. Copy .env.example to .env and set your key.',
  );
  process.exit(1);
}

const fastify = Fastify({ logger: true });
await fastify.register(fastifyWebsocket);

// One browser WebSocket <-> one server-side RealtimeSession <-> OpenAI.
// The session, its tools, and handoffs all run here on the server; the real
// API key never reaches the browser, so there is no ephemeral-token dance.
fastify.get('/ws', { websocket: true }, (socket) => {
  const log = fastify.log.child({ scope: 'session' });

  const session = new RealtimeSession(createRootAgent(), {
    transport: 'websocket',
    model: 'gpt-realtime-2',
    config: {
      outputModalities: ['audio'],
      reasoning: {
        effort: 'low',
      },
      parallelToolCalls: true,
      audio: {
        input: {
          format: 'pcm16',
          transcription: {
            model: 'gpt-4o-mini-transcribe',
          },
        },
        output: {
          format: 'pcm16',
        },
      },
    },
  });

  const sendJSON = (payload: unknown) => {
    if (socket.readyState === socket.OPEN) {
      socket.send(JSON.stringify(payload));
    }
  };

  // --- OpenAI -> browser ---
  // Agent audio is forwarded as raw binary PCM16 (24 kHz mono) frames.
  session.on('audio', (event) => {
    if (socket.readyState === socket.OPEN) {
      socket.send(Buffer.from(event.data));
    }
  });
  // The user spoke over the agent: tell the browser to stop local playback.
  session.on('audio_interrupted', () => sendJSON({ type: 'audio_interrupted' }));
  // Mirror the demo's event log + conversation history into the UI.
  session.on('transport_event', (event) =>
    sendJSON({ type: 'transport_event', event }),
  );
  session.on('history_updated', (history) =>
    sendJSON({ type: 'history', history }),
  );
  session.on('error', (err) => {
    log.error({ err }, 'realtime session error');
    sendJSON({ type: 'error', message: 'Realtime session error' });
  });

  // --- browser -> OpenAI ---
  let audioFrames = 0;
  let audioBytes = 0;
  socket.on('message', (data: Buffer, isBinary: boolean) => {
    if (isBinary) {
      // Forward mic audio straight into the session.
      const audio = data.buffer.slice(
        data.byteOffset,
        data.byteOffset + data.byteLength,
      ) as ArrayBuffer;
      session.sendAudio(audio);
      audioFrames++;
      audioBytes += data.byteLength;
      if (audioFrames === 1 || audioFrames % 25 === 0) {
        log.info(`received ${audioFrames} audio frames (${audioBytes} bytes total)`);
      }
      return;
    }
    log.warn(
      { bytes: data.byteLength, preview: data.toString('utf8').slice(0, 80) },
      'received NON-binary frame (expected binary audio)',
    );
    // JSON control frames. Note: muting is handled on the browser side because
    // the WebSocket transport does not implement session.mute() (it throws).
    try {
      const msg = JSON.parse(data.toString());
      if (msg.type === 'text' && typeof msg.text === 'string') {
        session.sendMessage(msg.text);
      }
    } catch {
      log.warn('ignoring malformed control frame');
    }
  });

  socket.on('close', () => {
    session.close();
  });

  session
    .connect({ apiKey: OPENAI_API_KEY })
    .then(() => {
      log.info('connected to OpenAI Realtime API');
      sendJSON({ type: 'connected' });
    })
    .catch((err) => {
      log.error({ err }, 'failed to connect to OpenAI Realtime API');
      sendJSON({ type: 'error', message: 'Failed to connect to OpenAI' });
      socket.close();
    });
});

fastify.listen({ port: PORT, host: '0.0.0.0' }).catch((err) => {
  fastify.log.error(err);
  process.exit(1);
});
