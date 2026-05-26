# Server-side Realtime Voice Agent

A minimal voice-agent demo where the agent runs **on the server**, not in the
browser.

```
Browser  ──(WebSocket, PCM16 audio)──►  Fastify server  ──(WebSocket)──►  OpenAI Realtime API
  mic capture + speaker playback only      RealtimeSession + RealtimeAgent + tools live here
```

Unlike the official `realtime-demo` / `realtime-next` examples (where the
`RealtimeSession` runs in the browser over WebRTC), here the session, its tools,
and its handoffs all run on the Fastify server. The browser is just an audio
pipe. Because the session is server-side, your real `OPENAI_API_KEY` never
reaches the browser and there is **no ephemeral-token step**.

## What the agent does

Mirrors the official demo: a **Greeter** agent that hands off to a **Weather
Agent** (and back) and a mock `get_weather` tool — all executing on the server.

## Setup

```bash
npm install
cp .env.example .env      # then put your real OPENAI_API_KEY in .env
npm run dev               # starts the Vite client (:3000) + Fastify backend (:3001)
```

Open <http://localhost:3000>, click **Connect**, allow the microphone, and talk.
Ask *"what's the weather in Tokyo?"* to trigger a handoff + tool call — watch the
event log update as it happens.

## How it works

- **`server/agents.ts`** — defines the `Greeter` + `Weather Agent` (bidirectional
  handoff) and the `get_weather` tool.
- **`server/index.ts`** — a Fastify route at `/ws`. Each browser connection gets
  its own `RealtimeSession({ transport: 'websocket', model: 'gpt-realtime' })`.
  Mic audio from the browser is fed in via `session.sendAudio(...)`; the agent's
  `audio` event is streamed back as binary PCM16 frames. Control/log info
  (`audio_interrupted`, `transport_event`, `history_updated`, `error`) goes back
  as JSON.
- **`client/main.ts`** — uses [`wavtools`](https://www.npmjs.com/package/wavtools)
  to capture mic audio (24 kHz mono PCM16) and play back agent audio. It talks
  only to our Fastify server over a single WebSocket.

### Note on muting

The WebSocket transport does **not** support `session.mute()` (it throws), so
the **Mute** button simply stops sending mic frames from the browser — the
recommended pattern for WebSocket sessions.
