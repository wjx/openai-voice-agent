import { WavRecorder, WavStreamPlayer } from 'wavtools';

const connectBtn = document.getElementById('connect') as HTMLButtonElement;
const muteBtn = document.getElementById('mute') as HTMLButtonElement;
const disconnectBtn = document.getElementById('disconnect') as HTMLButtonElement;
const statusEl = document.getElementById('status') as HTMLSpanElement;
const logEl = document.getElementById('log') as HTMLPreElement;

// OpenAI Realtime uses 24 kHz mono PCM16 in both directions.
const SAMPLE_RATE = 24000;

let ws: WebSocket | null = null;
let recorder: WavRecorder | null = null;
let player: WavStreamPlayer | null = null;
let muted = false;
let sentFrames = 0;
// wavtools permanently latches an interrupted trackId, dropping every later
// chunk for that id. We rotate the id each barge-in so the next agent turn
// plays on a fresh, un-interrupted track.
let agentTrack = 'agent-0';
let agentTurn = 0;

function log(line: string) {
  logEl.textContent += line + '\n';
  logEl.scrollTop = logEl.scrollHeight;
}

function setStatus(text: string) {
  statusEl.textContent = text;
}

async function connect() {
  connectBtn.disabled = true;
  setStatus('connecting…');

  // Set up playback (speaker) and capture (mic) before opening the socket.
  player = new WavStreamPlayer({ sampleRate: SAMPLE_RATE });
  await player.connect();
  recorder = new WavRecorder({ sampleRate: SAMPLE_RATE });
  await recorder.begin();

  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}/ws`);
  ws.binaryType = 'arraybuffer';

  ws.onopen = async () => {
    setStatus('connected');
    muteBtn.disabled = false;
    disconnectBtn.disabled = false;
    // Stream mic PCM16 frames up to the server. While muted we simply stop
    // sending (the WebSocket transport has no server-side mute).
    await recorder!.record((data) => {
      if (ws?.readyState === WebSocket.OPEN && !muted) {
        // wavtools delivers `mono` as an ArrayBuffer of PCM16 — send it as-is.
        const pcm = data.mono as unknown as ArrayBuffer;
        ws.send(pcm);
        sentFrames++;
        if (sentFrames === 1 || sentFrames % 25 === 0) {
          log(`🎤 sent ${sentFrames} mic frames (${pcm.byteLength} bytes/frame)`);
        }
      }
    });
  };

  ws.onmessage = (event) => {
    if (event.data instanceof ArrayBuffer) {
      // Agent audio -> speaker.
      player?.add16BitPCM(event.data, agentTrack);
      return;
    }
    const msg = JSON.parse(event.data as string);
    switch (msg.type) {
      case 'connected':
        log('✅ session connected to OpenAI');
        break;
      case 'audio_interrupted':
        // User barged in: stop playing the now-stale agent audio, then move to
        // a fresh trackId so the next turn isn't blocked by the interrupt latch.
        player?.interrupt();
        agentTrack = `agent-${++agentTurn}`;
        log(`✋ interrupted (barge-in) → switching to track ${agentTrack}`);
        break;
      case 'transport_event':
        log(`▸ ${msg.event?.type ?? 'event'}`);
        break;
      case 'history':
        renderHistory(msg.history);
        break;
      case 'error':
        log(`❌ ${msg.message}`);
        break;
    }
  };

  ws.onerror = () => log('❌ websocket error');
  ws.onclose = () => {
    setStatus('disconnected');
    void cleanup();
  };
}

// Render the latest user / assistant text turns from the session history.
let lastHistoryCount = 0;
function renderHistory(history: any[]) {
  log(`📜 history event: ${Array.isArray(history) ? history.length : 'n/a'} items, lastHistoryCount=${lastHistoryCount}`);
  log(`📜 history content: ${JSON.stringify(history, null, 2)}`);
  if (!Array.isArray(history)) return;
  for (const item of history.slice(lastHistoryCount)) {
    if (item?.type !== 'message') continue;
    const text = (item.content ?? [])
      .map((c: any) => c.text ?? c.transcript ?? '')
      .join('')
      .trim();
    if (text) log(`${item.role === 'user' ? '🗣️ you' : '🤖 agent'}: ${text}`);
  }
  lastHistoryCount = history.length;
}

function toggleMute() {
  muted = !muted;
  muteBtn.textContent = muted ? 'Unmute' : 'Mute';
  log(muted ? '🔇 muted' : '🔊 unmuted');
}

function disconnect() {
  ws?.close();
}

async function cleanup() {
  muted = false;
  muteBtn.textContent = 'Mute';
  muteBtn.disabled = true;
  disconnectBtn.disabled = true;
  connectBtn.disabled = false;
  lastHistoryCount = 0;
  sentFrames = 0;
  agentTrack = 'agent-0';
  agentTurn = 0;
  try {
    if (recorder && recorder.getStatus() !== 'ended') await recorder.end();
  } catch {
    /* ignore */
  }
  try {
    await player?.interrupt();
  } catch {
    /* ignore */
  }
  recorder = null;
  player = null;
  ws = null;
}

connectBtn.onclick = () => void connect();
muteBtn.onclick = toggleMute;
disconnectBtn.onclick = disconnect;
