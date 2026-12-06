// The Microsoft Edge engine: the Sec-MS-GEC token (against values from the
// edge-tts Python project), the helpers, and the client against a WebSocket
// server of the test's own that answers the way the service does.
import test from 'node:test';
import assert from 'node:assert';
import * as crypto from 'node:crypto';
import * as http from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { secMsGec } from '../src/edge-token.ts';
import {
  EdgeClient, chooseEdgeVoice, edgeVoiceForLanguage, edgeVoiceName, localeOfVoice, prosodyRate, ssmlMessage, trimEnd,
  cleanText,
  BUILT_IN_VOICES,
} from '../src/edge-client.ts';

const timers = {
  setTimeout: (f: () => void, ms: number) => setTimeout(f, ms) as unknown as number,
  clearTimeout: (id: number | undefined) => clearTimeout(id),
};

test('the Sec-MS-GEC token is the one edge-tts 7.4.2 makes', () => {
  // python: from edge_tts.drm import generate_sec_ms_gec_v2; generate_sec_ms_gec_v2(t)
  const expected: [number, string][] = [
    [0, '52BC7A17B50DFEC9-28C4394775C8751CD2F6859C030C06DB1489ACAB3B3A7651831FC26895177ED6'],
    [1700000000, '2CD23A2CA0B2595A-F3C846C370E05F9CC83ACC5F995C5F5D87A4D0F14CE8936A0F902E64099E38A2'],
    [1764930000.7, 'A9E405F00D2F64C6-BDE6F0E569D924E687121196D030DCC18EA38813F505FBC8E5A915FBDB3CD302'],
    [1796500000, 'D162932542C9D7D6-8C2904055E51D7B9084B658C8532B41C375E1A84E17F643FE9360E930670124D'],
    [2000000123, '498DEBEC091E9FBB-48F566F30D363EA955F305452BB7D7029DA9E2E43FF809AEEF3ACB5964B2A49B'],
  ];
  for (const [t, token] of expected) assert.strictEqual(secMsGec(t), token, String(t));
  // The same 5 minutes give the same token.
  assert.strictEqual(secMsGec(1700000000 + 1), secMsGec(1700000000));
});

test('helpers: speed, voice names, locales, clean text, SSML', () => {
  assert.strictEqual(prosodyRate(1), '+0%');
  assert.strictEqual(prosodyRate(1.25), '+25%');
  assert.strictEqual(prosodyRate(0.8), '-20%');
  assert.strictEqual(edgeVoiceName({ name: 'hu-HU-NoemiNeural', locale: 'hu-HU', gender: 'Female' }), 'Noemi');
  assert.strictEqual(edgeVoiceName({ name: 'en-US-EmmaMultilingualNeural', locale: 'en-US', gender: 'Female' }),
    'Emma multilingual');
  assert.strictEqual(localeOfVoice('hu-HU-TamasNeural'), 'hu-HU');
  assert.strictEqual(localeOfVoice('zh-CN-liaoning-XiaobeiNeural'), 'zh-CN-liaoning');
  assert.strictEqual(cleanText('a\u000Bb\tc\n'), 'a b\tc\n');
  const ssml = ssmlMessage('id1', new Date(Date.UTC(2026, 11, 5, 9, 3, 7)), 'hu-HU-NoemiNeural', 1.1, 'A < B & C');
  assert.match(ssml, /^X-RequestId:id1\r\nContent-Type:application\/ssml\+xml\r\n/);
  assert.match(ssml, /X-Timestamp:Sat Dec 05 2026 09:03:07 GMT\+0000 \(Coordinated Universal Time\)Z\r\n/);
  assert.match(ssml, /<voice name='hu-HU-NoemiNeural'><prosody pitch='\+0Hz' rate='\+10%' volume='\+0%'>A &lt; B &amp; C</);
});

test('the voice: the chosen one, else Noémi for Hungarian, else the user\'s language, else English', () => {
  const list = [...BUILT_IN_VOICES, { name: 'de-DE-KatjaNeural', locale: 'de-DE', gender: 'Female' }];
  assert.strictEqual(chooseEdgeVoice(list, 'hu-HU-TamasNeural', ['hu-HU']), 'hu-HU-TamasNeural');
  assert.strictEqual(chooseEdgeVoice(list, '', ['hu-HU', 'en-US']), 'hu-HU-NoemiNeural');
  assert.strictEqual(chooseEdgeVoice(list, '', ['hu']), 'hu-HU-NoemiNeural');
  assert.strictEqual(chooseEdgeVoice(list, '', ['de-AT', 'en']), 'de-DE-KatjaNeural');
  assert.strictEqual(chooseEdgeVoice(list, '', ['xx-YY']), 'en-US-EmmaMultilingualNeural');
});

test('a note with a lang property: the current voice if it speaks it, else one in that language', () => {
  const list = [...BUILT_IN_VOICES, { name: 'de-DE-KatjaNeural', locale: 'de-DE', gender: 'Female' },
    { name: 'de-AT-IngridNeural', locale: 'de-AT', gender: 'Female' }];
  assert.strictEqual(edgeVoiceForLanguage(list, 'hu-HU-TamasNeural', 'hu'), 'hu-HU-TamasNeural');
  assert.strictEqual(edgeVoiceForLanguage(list, 'hu-HU-NoemiNeural', 'de'), 'de-DE-KatjaNeural');
  assert.strictEqual(edgeVoiceForLanguage(list, 'hu-HU-NoemiNeural', 'de-AT'), 'de-AT-IngridNeural');
  assert.strictEqual(edgeVoiceForLanguage(list, 'de-DE-KatjaNeural', 'de-at'), 'de-DE-KatjaNeural');
  assert.strictEqual(edgeVoiceForLanguage(list, 'de-DE-KatjaNeural', 'en'), 'en-US-EmmaMultilingualNeural');
  assert.strictEqual(edgeVoiceForLanguage(list, 'de-DE-KatjaNeural', 'en-GB'), 'en-GB-SoniaNeural');
  assert.strictEqual(edgeVoiceForLanguage(list, 'de-DE-KatjaNeural', 'HU'), 'hu-HU-NoemiNeural');
  assert.strictEqual(edgeVoiceForLanguage(list, 'fr-FR-DeniseNeural', 'fr'), 'fr-FR-DeniseNeural', 'a voice not in the list');
  assert.strictEqual(edgeVoiceForLanguage(BUILT_IN_VOICES, 'hu-HU-NoemiNeural', 'de'), null);
});

test('silence after the last sound is cut to 0.3 seconds', () => {
  const rate = 1000;
  const samples = new Float32Array(2000);
  samples.fill(0.5, 0, 500);
  assert.strictEqual(trimEnd(samples, rate).length, 800);
  assert.strictEqual(trimEnd(samples.subarray(0, 600), rate).length, 600);   // less silence than that: kept
  assert.strictEqual(trimEnd(new Float32Array(10), rate).length, 10);        // all silence: left alone
});

// ------------------------------------------------------------ a stand-in service

/** A server frame: unmasked, `fin` as given. */
function serverFrame(opcode: number, payload: Buffer, fin = true): Buffer {
  const n = payload.length;
  const head = n < 126 ? Buffer.from([0, n]) : Buffer.from([0, 126, n >> 8, n & 255]);
  head[0] = (fin ? 0x80 : 0) | opcode;
  return Buffer.concat([head, payload]);
}

/** The text messages of masked client frames in `data`. */
function clientTexts(data: Buffer): string[] {
  const out: string[] = [];
  let at = 0;
  while (at + 2 <= data.length) {
    let len = data[at + 1] & 0x7f;
    let off = at + 2;
    if (len === 126) { len = data.readUInt16BE(off); off += 2; }
    const mask = data.subarray(off, off + 4);
    off += 4;
    if (off + len > data.length) break;
    const payload = Buffer.from(data.subarray(off, off + len));
    for (let i = 0; i < len; i++) payload[i] ^= mask[i & 3];
    if ((data[at] & 0x0f) === 1) out.push(payload.toString('utf8'));
    at = off + len;
  }
  return out;
}

function audioMessage(bytes: Buffer): Buffer {
  const header = Buffer.from('X-RequestId:x\r\nContent-Type:audio/mpeg\r\nX-StreamId:1\r\nPath:audio\r\n');
  const length = Buffer.alloc(2);
  length.writeUInt16BE(header.length);
  return Buffer.concat([length, header, bytes]);
}

type Behaviour = 'answer' | 'hang-up' | 'refuse';

/** A server answering each connection as `behaviour` says; resolves with its ws:// address. */
async function service(behaviour: Behaviour, seen: { texts: string[]; urls: string[]; headers: http.IncomingHttpHeaders[] }) {
  const server = http.createServer((req, res) => { res.writeHead(403, { Date: new Date().toUTCString() }); res.end(); });
  server.on('upgrade', (req: http.IncomingMessage, socket: Socket) => {
    seen.urls.push(req.url ?? '');
    seen.headers.push(req.headers);
    if (behaviour === 'refuse') {
      socket.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n');
      return;
    }
    const accept = crypto.createHash('sha1')
      .update(String(req.headers['sec-websocket-key']) + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    let got = Buffer.alloc(0);
    socket.on('data', (d: Buffer) => {
      got = Buffer.concat([got, d]);
      const texts = clientTexts(got);
      if (texts.length < 2) return;
      seen.texts.push(...texts);
      got = Buffer.alloc(0);
      if (behaviour === 'hang-up') { socket.destroy(); return; }
      socket.write(serverFrame(1, Buffer.from('X-RequestId:x\r\nPath:turn.start\r\n\r\n{}')));
      socket.write(serverFrame(9, Buffer.from('ping')));
      const big = audioMessage(Buffer.alloc(300, 7));          // a 16-bit length
      socket.write(serverFrame(2, big.subarray(0, 100), false)); // in two fragments
      socket.write(serverFrame(0, big.subarray(100)));
      socket.write(serverFrame(2, audioMessage(Buffer.from([1, 2, 3]))));
      socket.write(serverFrame(1, Buffer.from('X-RequestId:x\r\nPath:turn.end\r\n\r\n{}')));
    });
    socket.on('error', () => {});
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return { server, url: `ws://127.0.0.1:${port}/edge/v1?TrustedClientToken=t` };
}

function client(url: string, events: string[], decoded: number[][]) {
  return new EdgeClient({
    url, timers, timeoutSeconds: 5,
    decode: async (mp3) => {
      decoded.push([...new Uint8Array(mp3)]);
      return { samples: new Float32Array([0.5, 0.5]), rate: 24000 };
    },
    onAudio: (id, samples, rate, last) => events.push(`audio ${id} ${samples.length} ${rate} ${last}`),
    onError: (err, info) => events.push(`error ${info?.id} ${err.message}`),
  });
}

async function until(check: () => boolean, ms = 4000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > ms) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
}

test('a sentence is sent as the service wants it, and its MP3 comes back whole', async () => {
  const seen = { texts: [] as string[], urls: [] as string[], headers: [] as http.IncomingHttpHeaders[] };
  const { server, url } = await service('answer', seen);
  const events: string[] = [];
  const decoded: number[][] = [];
  const c = client(url, events, decoded);
  c.setVoice('hu-HU-NoemiNeural', 1.2);
  c.speak(7, 'Jó napot!');
  await until(() => events.length > 0);
  server.close();
  assert.deepStrictEqual(events, ['audio 7 2 24000 true']);
  assert.strictEqual(decoded[0].length, 303);
  assert.deepStrictEqual(decoded[0].slice(-4), [7, 1, 2, 3]);
  assert.match(seen.urls[0], /&ConnectionId=[0-9a-f]{32}&Sec-MS-GEC=[0-9A-F]{16}-[0-9A-F]{64}&Sec-MS-GEC-Version=2-/);
  assert.strictEqual(seen.headers[0].origin, 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold');
  assert.match(String(seen.headers[0].cookie), /^muid=[0-9A-F]{32};$/);
  assert.match(seen.texts[0], /Path:speech\.config\r\n\r\n.*audio-24khz-48kbitrate-mono-mp3/s);
  assert.match(seen.texts[1], /<voice name='hu-HU-NoemiNeural'><prosody pitch='\+0Hz' rate='\+20%' volume='\+0%'>Jó napot!</);
});

test('a cancelled sentence is not delivered', async () => {
  const seen = { texts: [] as string[], urls: [] as string[], headers: [] as http.IncomingHttpHeaders[] };
  const { server, url } = await service('answer', seen);
  const events: string[] = [];
  const c = client(url, events, []);
  c.speak(1, 'Egy.');
  c.cancel();
  c.speak(2, 'Kettő.');
  await until(() => events.length > 0);
  await new Promise((r) => setTimeout(r, 100));
  server.close();
  assert.deepStrictEqual(events, ['audio 2 2 24000 true']);
});

test('a connection that ends early, or is refused, is an error of that sentence', async () => {
  for (const behaviour of ['hang-up', 'refuse'] as const) {
    const seen = { texts: [] as string[], urls: [] as string[], headers: [] as http.IncomingHttpHeaders[] };
    const { server, url } = await service(behaviour, seen);
    const events: string[] = [];
    const c = client(url, events, []);
    c.speak(3, 'Három.');
    await until(() => events.length > 0);
    server.close();
    assert.match(events[0], /^error 3 /, behaviour);
    if (behaviour === 'refuse') assert.match(events[0], /HTTP 403/);
  }
});
