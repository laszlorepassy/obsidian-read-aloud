import * as crypto from 'crypto';
import * as http from 'http';
import * as https from 'https';
import * as zlib from 'zlib';
import type { Socket as NetSocket } from 'net';
import { secMsGec, TRUSTED_CLIENT_TOKEN } from './edge-token.ts';
import type { Timers, ErrorInfo } from './piper-client.ts';

/**
 * Speaks with Microsoft Edge's online neural voices, through the service
 * Edge's own "Read aloud" uses. This is not an official, documented
 * interface: it is spoken as the edge-tts Python project (version 7.4)
 * does, and may stop working whenever Microsoft changes it. The text of
 * each sentence is sent to Microsoft's servers.
 *
 * Every sentence gets a WebSocket connection of its own: a speech.config
 * message, then the sentence as SSML; the service answers with MP3 audio in
 * binary messages and ends with "turn.end". The MP3 is decoded by `decode`
 * (the AudioContext's decodeAudioData in Obsidian), and handed to `onAudio`
 * as one piece, the way the Piper client hands over its last piece.
 *
 * The browser's WebSocket cannot send the headers the service checks, so
 * the connection is a small WebSocket client on Node's https (RFC 6455:
 * the upgrade, masked client frames, fragments, ping, close).
 */

const BASE_URL = 'speech.platform.bing.com/consumer/speech/synthesize/readaloud';
export const WSS_URL = `wss://${BASE_URL}/edge/v1?TrustedClientToken=${TRUSTED_CLIENT_TOKEN}`;
export const VOICE_LIST_URL = `https://${BASE_URL}/voices/list?trustedclienttoken=${TRUSTED_CLIENT_TOKEN}`;

const CHROMIUM_FULL_VERSION = '143.0.3650.75';
const CHROMIUM_MAJOR_VERSION = CHROMIUM_FULL_VERSION.split('.')[0];
export const SEC_MS_GEC_VERSION = `2-${CHROMIUM_FULL_VERSION}`;

const BASE_HEADERS: Record<string, string> = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
    + ` (KHTML, like Gecko) Chrome/${CHROMIUM_MAJOR_VERSION}.0.0.0 Safari/537.36`
    + ` Edg/${CHROMIUM_MAJOR_VERSION}.0.0.0`,
  'Accept-Encoding': 'gzip, deflate, br',
  'Accept-Language': 'en-US,en;q=0.9',
};
const WSS_HEADERS: Record<string, string> = {
  'Pragma': 'no-cache',
  'Cache-Control': 'no-cache',
  'Origin': 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
  ...BASE_HEADERS,
};
const VOICE_HEADERS: Record<string, string> = {
  'Authority': 'speech.platform.bing.com',
  'Sec-CH-UA': `" Not;A Brand";v="99", "Microsoft Edge";v="${CHROMIUM_MAJOR_VERSION}",`
    + ` "Chromium";v="${CHROMIUM_MAJOR_VERSION}"`,
  'Sec-CH-UA-Mobile': '?0',
  'Accept': '*/*',
  'Sec-Fetch-Site': 'none',
  'Sec-Fetch-Mode': 'cors',
  'Sec-Fetch-Dest': 'empty',
  ...BASE_HEADERS,
};

/** The voice for Hungarian notes, and for anyone whose language has no voice. */
export const HUNGARIAN_VOICE = 'hu-HU-NoemiNeural';
export const FALLBACK_VOICE = 'en-US-EmmaMultilingualNeural';

/** A voice of the service, as its voice list describes it. */
export interface EdgeVoice {
  name: string;     // "hu-HU-NoemiNeural", what the SSML asks for
  locale: string;   // "hu-HU"
  gender: string;   // "Female"
}

/**
 * The voices offered when the list cannot be loaded: Hungarian and a few
 * English ones (the service has some 300, in about 75 languages).
 */
export const BUILT_IN_VOICES: EdgeVoice[] = [
  { name: 'hu-HU-NoemiNeural', locale: 'hu-HU', gender: 'Female' },
  { name: 'hu-HU-TamasNeural', locale: 'hu-HU', gender: 'Male' },
  { name: 'en-US-EmmaMultilingualNeural', locale: 'en-US', gender: 'Female' },
  { name: 'en-US-AndrewMultilingualNeural', locale: 'en-US', gender: 'Male' },
  { name: 'en-GB-SoniaNeural', locale: 'en-GB', gender: 'Female' },
];

/** The voice that suits a language best, where the plain first one is not the best. */
const PREFERRED: Record<string, string> = {
  hu: HUNGARIAN_VOICE,
  en: FALLBACK_VOICE,
};

/** "hu-HU-NoemiNeural" → "Noemi", "en-US-EmmaMultilingualNeural" → "Emma multilingual". */
export function edgeVoiceName(v: EdgeVoice): string {
  let name = v.name.startsWith(v.locale + '-') ? v.name.slice(v.locale.length + 1) : v.name;
  name = name.replace(/Neural$/, '');
  const words = name.split(/(?<=[a-z])(?=[A-Z])/);
  return [words[0], ...words.slice(1).map((w) => w.toLowerCase())].join(' ');
}

/**
 * The voice to read with: the chosen one, else the preferred or first voice
 * of the user's language (Noémi for Hungarian), else an English one.
 */
export function chooseEdgeVoice(list: EdgeVoice[], chosen: string, locales: string[]): string {
  if (chosen) return chosen;
  for (const locale of locales) {
    const [language, country] = locale.split(/[-_]/);
    const preferred = PREFERRED[language.toLowerCase()];
    if (preferred) return preferred;
    const exact = country && list.find((v) => v.locale.toLowerCase() === `${language}-${country}`.toLowerCase());
    if (exact) return exact.name;
    const same = list.find((v) => v.locale.split('-')[0].toLowerCase() === language.toLowerCase());
    if (same) return same.name;
  }
  return FALLBACK_VOICE;
}

/**
 * The voice for a note in the language `lang` (e.g. 'de' or 'de-AT'): the
 * voice `current` if it speaks that language, else the voice of that
 * language and country, else the preferred or first voice of the language;
 * null if the list has none.
 */
export function edgeVoiceForLanguage(list: EdgeVoice[], current: string, lang: string): string | null {
  const [language, country] = lang.toLowerCase().split(/[-_]/);
  const locale = (list.find((v) => v.name === current)?.locale ?? localeOfVoice(current)).toLowerCase();
  if (current && locale.split('-')[0] === language) return current;
  const exact = country && list.find((v) => v.locale.toLowerCase() === `${language}-${country}`);
  if (exact) return exact.name;
  const preferred = PREFERRED[language];
  if (preferred) return preferred;
  return list.find((v) => v.locale.split('-')[0].toLowerCase() === language)?.name ?? null;
}

/** The voice's locale from its name, for one that is not in the list: "hu-HU-NoemiNeural" → "hu-HU". */
export function localeOfVoice(name: string): string {
  const m = /^([a-z]{2,3}-[A-Za-z]{2,4}(?:-[A-Za-z]+)?)-[A-Z]/.exec(name);
  return m ? m[1] : '';
}

/** Characters the service does not accept (vertical tab and other controls) become spaces. */
export function cleanText(text: string): string {
  // eslint-disable-next-line no-control-regex -- these control characters are what is removed
  return text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ');
}

function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** The speed as the SSML prosody rate: 1.25 → "+25%", 0.8 → "-20%". */
export function prosodyRate(speed: number): string {
  const percent = Math.round((speed - 1) * 100);
  return (percent < 0 ? '-' : '+') + Math.abs(percent) + '%';
}

/** The date as the service wants it (JavaScript's own format, in UTC). */
function dateString(date: Date): string {
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const two = (n: number) => String(n).padStart(2, '0');
  return `${days[date.getUTCDay()]} ${months[date.getUTCMonth()]} ${two(date.getUTCDate())} ${date.getUTCFullYear()} `
    + `${two(date.getUTCHours())}:${two(date.getUTCMinutes())}:${two(date.getUTCSeconds())} `
    + 'GMT+0000 (Coordinated Universal Time)';
}

export function configMessage(date: Date): string {
  return `X-Timestamp:${dateString(date)}\r\n`
    + 'Content-Type:application/json; charset=utf-8\r\n'
    + 'Path:speech.config\r\n\r\n'
    + '{"context":{"synthesis":{"audio":{"metadataoptions":{'
    + '"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"false"},'
    + '"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}\r\n';
}

export function ssmlMessage(requestId: string, date: Date, voice: string, speed: number, text: string): string {
  return `X-RequestId:${requestId}\r\n`
    + 'Content-Type:application/ssml+xml\r\n'
    + `X-Timestamp:${dateString(date)}Z\r\n`   // the Z is Edge's own quirk
    + 'Path:ssml\r\n\r\n'
    + '<speak version=\'1.0\' xmlns=\'http://www.w3.org/2001/10/synthesis\' xml:lang=\'en-US\'>'
    + `<voice name='${escapeXml(voice)}'>`
    + `<prosody pitch='+0Hz' rate='${prosodyRate(speed)}' volume='+0%'>`
    + escapeXml(cleanText(text))
    + '</prosody></voice></speak>';
}

/** The "Name:value" header lines of a message. */
function parseHeaders(text: string): Map<string, string> {
  const headers = new Map<string, string>();
  for (const line of text.split('\r\n')) {
    const colon = line.indexOf(':');
    if (colon > 0) headers.set(line.slice(0, colon), line.slice(colon + 1));
  }
  return headers;
}

/** A failed connection, with what the server answered. */
export class ServiceError extends Error {
  status?: number;
  date?: string;
  constructor(message: string, status?: number, date?: string) {
    super(message);
    this.status = status;
    this.date = date;
  }
}

// ------------------------------------------------------------ WebSocket

interface SocketHandlers {
  onOpen(): void;
  onText(text: string): void;
  onBinary(data: Buffer): void;
  /** The connection ended; `err` if it failed. Called once. */
  onEnd(err?: ServiceError): void;
}

export interface MiniSocket {
  send(text: string): void;
  close(): void;
}

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

/** A client WebSocket frame: FIN set, masked as clients must. */
function frame(opcode: number, payload: Buffer): Buffer {
  const mask = crypto.randomBytes(4);
  const n = payload.length;
  const head = n < 126 ? 2 : n < 65536 ? 4 : 10;
  const out = Buffer.alloc(head + 4 + n);
  out[0] = 0x80 | opcode;
  if (n < 126) {
    out[1] = 0x80 | n;
  } else if (n < 65536) {
    out[1] = 0x80 | 126;
    out.writeUInt16BE(n, 2);
  } else {
    out[1] = 0x80 | 127;
    out.writeBigUInt64BE(BigInt(n), 2);
  }
  mask.copy(out, head);
  for (let i = 0; i < n; i++) out[head + 4 + i] = payload[i] ^ mask[i & 3];
  return out;
}

/** Opens a WebSocket (wss: or, for the tests, ws:) with the given headers. */
export function openSocket(url: string, headers: Record<string, string>, h: SocketHandlers): MiniSocket {
  const u = new URL(url);
  const secure = u.protocol === 'wss:';
  const key = crypto.randomBytes(16).toString('base64');
  let socket: NetSocket | null = null;
  let ended = false;
  const end = (err?: ServiceError) => {
    if (ended) return;
    ended = true;
    if (socket) socket.destroy();
    h.onEnd(err);
  };
  const options: http.RequestOptions = {
    hostname: u.hostname,
    port: u.port || (secure ? 443 : 80),
    path: u.pathname + u.search,
    method: 'GET',
    headers: {
      ...headers,
      'Connection': 'Upgrade',
      'Upgrade': 'websocket',
      'Sec-WebSocket-Key': key,
      'Sec-WebSocket-Version': '13',
    },
  };
  const req = secure ? https.request(options) : http.request(options);
  req.on('error', (err: Error) => end(new ServiceError(err.message)));
  req.on('response', (res: http.IncomingMessage) => {
    res.resume();
    const date = typeof res.headers.date === 'string' ? res.headers.date : undefined;
    end(new ServiceError(`The speech service refused the connection (HTTP ${res.statusCode}).`, res.statusCode, date));
  });
  req.on('upgrade', (res: http.IncomingMessage, sock: NetSocket, head: Buffer) => {
    socket = sock;
    const expected = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
    if (res.headers['sec-websocket-accept'] !== expected) {
      end(new ServiceError('The speech service answered with an invalid WebSocket handshake.'));
      return;
    }
    sock.setNoDelay(true);
    let buffer: Buffer = head.length ? Buffer.from(head) : Buffer.alloc(0);
    let fragments: Buffer[] = [];
    let fragmentOpcode = 0;
    const parse = () => {
      for (;;) {
        if (buffer.length < 2) return;
        const fin = (buffer[0] & 0x80) !== 0;
        const opcode = buffer[0] & 0x0f;
        const masked = (buffer[1] & 0x80) !== 0;
        let length = buffer[1] & 0x7f;
        let offset = 2;
        if (length === 126) {
          if (buffer.length < 4) return;
          length = buffer.readUInt16BE(2);
          offset = 4;
        } else if (length === 127) {
          if (buffer.length < 10) return;
          length = Number(buffer.readBigUInt64BE(2));
          offset = 10;
        }
        const maskAt = offset;
        if (masked) offset += 4;
        if (buffer.length < offset + length) return;
        let payload = buffer.subarray(offset, offset + length);
        if (masked) {
          payload = Buffer.from(payload);
          for (let i = 0; i < payload.length; i++) payload[i] ^= buffer[maskAt + (i & 3)];
        }
        buffer = buffer.subarray(offset + length);
        if (opcode === 0x8) {          // close
          end();
          return;
        } else if (opcode === 0x9) {   // ping
          if (!ended) sock.write(frame(0xa, payload));
        } else if (opcode === 0x0 || opcode === 0x1 || opcode === 0x2) {
          if (opcode !== 0x0) {
            fragmentOpcode = opcode;
            fragments = [];
          }
          fragments.push(payload);
          if (fin) {
            const data = fragments.length === 1 ? fragments[0] : Buffer.concat(fragments);
            fragments = [];
            if (fragmentOpcode === 0x1) h.onText(data.toString('utf8'));
            else h.onBinary(Buffer.from(data));
            if (ended) return;
          }
        }
      }
    };
    sock.on('data', (data: Buffer) => {
      buffer = buffer.length ? Buffer.concat([buffer, data]) : data;
      parse();
    });
    sock.on('error', (err: Error) => end(new ServiceError(err.message)));
    sock.on('close', () => end());
    h.onOpen();
    if (buffer.length) parse();
  });
  req.end();
  return {
    send(text: string) {
      if (socket && !ended) socket.write(frame(0x1, Buffer.from(text, 'utf8')));
    },
    close() {
      if (ended) return;
      if (socket) {
        try { socket.write(frame(0x8, Buffer.from([0x03, 0xe8]))); } catch { /* already gone */ }
      } else {
        req.destroy();
      }
      end();
    },
  };
}

// ------------------------------------------------------------ the client

/** Decoded audio: mono samples in [-1, 1] and their rate. */
export interface Decoded {
  samples: Float32Array;
  rate: number;
}

export interface EdgeClientOptions {
  /** Decodes a whole MP3 (in Obsidian: AudioContext.decodeAudioData). */
  decode: (mp3: ArrayBuffer) => Promise<Decoded>;
  onAudio: (id: number, samples: Float32Array, rate: number, last: boolean) => void;
  onError: (err: Error, info?: ErrorInfo) => void;
  timers?: Timers;
  /** Seconds to wait for a sentence's audio before giving up. */
  timeoutSeconds?: number;
  /** The service's address; the tests point it at a server of their own. */
  url?: string;
}

interface Job {
  id: number;
  socket: MiniSocket | null;
  timer: number | undefined;
  done: boolean;
}

/**
 * The service ends every sentence with some 0.7 seconds of silence; read
 * one after the other, sentences would drag. Silence after the last sound
 * is cut to `keep` seconds, about the pause Piper makes between sentences.
 */
export function trimEnd(samples: Float32Array, rate: number, keep = 0.3, threshold = 0.01): Float32Array {
  let last = samples.length - 1;
  while (last >= 0 && Math.abs(samples[last]) < threshold) last--;
  if (last < 0) return samples;
  const end = Math.min(samples.length, last + 1 + Math.round(keep * rate));
  return end < samples.length ? samples.subarray(0, end) : samples;
}

/** The difference between the service's clock and this computer's, in seconds. */
let clockSkew = 0;

function muidCookie(): string {
  return `muid=${crypto.randomBytes(16).toString('hex').toUpperCase()};`;
}

function now(): number {
  return Date.now() / 1000 + clockSkew;
}

/**
 * The service turns down a token made with a clock that is off by minutes;
 * its answer says what time it is, so the next token can be right.
 */
function adjustClock(err: ServiceError): boolean {
  if (err.status !== 403 || !err.date) return false;
  const server = Date.parse(err.date);
  if (Number.isNaN(server)) return false;
  clockSkew += server / 1000 - now();
  return true;
}

class EdgeClient {
  decode: EdgeClientOptions['decode'];
  onAudio: EdgeClientOptions['onAudio'];
  onError: EdgeClientOptions['onError'];
  timers: Timers;
  timeoutMs: number;
  url: string;
  voice = HUNGARIAN_VOICE;
  speed = 1;
  jobs = new Map<number, Job>();

  constructor({ decode, onAudio, onError, timers = window, timeoutSeconds = 15, url = WSS_URL }: EdgeClientOptions) {
    this.decode = decode;
    this.onAudio = onAudio;
    this.onError = onError;
    this.timers = timers;
    this.timeoutMs = timeoutSeconds * 1000;
    this.url = url;
  }

  /** The voice and speed of the sentences asked for from now on. */
  setVoice(voice: string, speed: number): void {
    this.voice = voice;
    this.speed = speed;
  }

  /** Asks for a sentence; its audio comes to `onAudio`, a failure to `onError` with { id }. */
  speak(id: number, text: string): void {
    const job: Job = { id, socket: null, timer: undefined, done: false };
    this.jobs.set(id, job);
    job.timer = this.timers.setTimeout(() => {
      this.fail(job, new Error(`Microsoft's speech service did not answer in ${this.timeoutMs / 1000} seconds.`));
    }, this.timeoutMs);
    this.connect(job, text, this.voice, this.speed, false);
  }

  connect(job: Job, text: string, voice: string, speed: number, retried: boolean): void {
    const audio: Buffer[] = [];
    let finished = false;
    const url = `${this.url}&ConnectionId=${crypto.randomUUID().replace(/-/g, '')}`
      + `&Sec-MS-GEC=${secMsGec(now())}&Sec-MS-GEC-Version=${SEC_MS_GEC_VERSION}`;
    job.socket = openSocket(url, { ...WSS_HEADERS, Cookie: muidCookie() }, {
      onOpen: () => {
        const date = new Date(now() * 1000);
        job.socket?.send(configMessage(date));
        job.socket?.send(ssmlMessage(crypto.randomUUID().replace(/-/g, ''), date, voice, speed, text));
      },
      onText: (message) => {
        const split = message.indexOf('\r\n\r\n');
        const path = parseHeaders(split === -1 ? message : message.slice(0, split)).get('Path');
        if (path !== 'turn.end') return;   // turn.start, response, audio.metadata
        finished = true;
        job.socket?.close();
        void this.deliver(job, audio);
      },
      onBinary: (data) => {
        if (data.length < 2) return;
        const headerLength = data.readUInt16BE(0);
        if (headerLength + 2 > data.length) return;
        const headers = parseHeaders(data.subarray(2, 2 + headerLength).toString('utf8'));
        if (headers.get('Path') !== 'audio' || headers.get('Content-Type') !== 'audio/mpeg') return;
        const body = data.subarray(2 + headerLength);
        if (body.length) audio.push(body);
      },
      onEnd: (err) => {
        if (finished || job.done) return;
        if (err && !retried && adjustClock(err)) {
          this.connect(job, text, voice, speed, true);
          return;
        }
        this.fail(job, new Error(err
          ? `Could not reach Microsoft's speech service: ${err.message}`
          : 'Microsoft\'s speech service closed the connection before the sentence was finished.'));
      },
    });
  }

  async deliver(job: Job, audio: Buffer[]): Promise<void> {
    if (job.done) return;
    const mp3 = Buffer.concat(audio);
    let decoded: Decoded = { samples: new Float32Array(0), rate: 24000 };
    if (mp3.length) {
      try {
        const copy = mp3.buffer.slice(mp3.byteOffset, mp3.byteOffset + mp3.length);
        decoded = await this.decode(copy);
      } catch (err) {
        this.fail(job, new Error(`Could not decode the audio: ${err instanceof Error ? err.message : String(err)}`));
        return;
      }
    }
    if (job.done) return;   // cancelled while decoding
    this.finish(job);
    this.onAudio(job.id, trimEnd(decoded.samples, decoded.rate), decoded.rate, true);
  }

  finish(job: Job): void {
    job.done = true;
    this.timers.clearTimeout(job.timer);
    if (this.jobs.get(job.id) === job) this.jobs.delete(job.id);
  }

  fail(job: Job, err: Error): void {
    if (job.done) return;
    this.finish(job);
    job.socket?.close();
    this.onError(err, { id: job.id });
  }

  /** Drops every sentence asked for and not yet delivered. */
  cancel(): void {
    for (const job of [...this.jobs.values()]) {
      this.finish(job);
      job.socket?.close();
    }
  }

  stop(): void {
    this.cancel();
  }
}

/** The service's voices, from its voice list. */
export function fetchEdgeVoices(retried = false): Promise<EdgeVoice[]> {
  const url = `${VOICE_LIST_URL}&Sec-MS-GEC=${secMsGec(now())}&Sec-MS-GEC-Version=${SEC_MS_GEC_VERSION}`;
  return new Promise<EdgeVoice[]>((resolve, reject) => {
    const req = https.get(url, { headers: { ...VOICE_HEADERS, Cookie: muidCookie() } }, (res) => {
      const date = typeof res.headers.date === 'string' ? res.headers.date : undefined;
      if (res.statusCode !== 200) {
        res.resume();
        const err = new ServiceError(`The voice list could not be loaded (HTTP ${res.statusCode}).`, res.statusCode, date);
        if (!retried && adjustClock(err)) fetchEdgeVoices(true).then(resolve, reject);
        else reject(err);
        return;
      }
      const encoding = String(res.headers['content-encoding'] || '');
      const stream = encoding === 'gzip' ? res.pipe(zlib.createGunzip())
        : encoding === 'deflate' ? res.pipe(zlib.createInflate())
          : encoding === 'br' ? res.pipe(zlib.createBrotliDecompress()) : res;
      const parts: Buffer[] = [];
      stream.on('data', (d: Buffer) => parts.push(d));
      stream.on('error', (err: Error) => reject(err));
      stream.on('end', () => {
        try {
          const list = JSON.parse(Buffer.concat(parts).toString('utf8')) as unknown;
          if (!Array.isArray(list)) throw new Error('The voice list is not a list.');
          const voices: EdgeVoice[] = [];
          for (const entry of list as Record<string, unknown>[]) {
            if (typeof entry.ShortName !== 'string' || typeof entry.Locale !== 'string') continue;
            voices.push({
              name: entry.ShortName,
              locale: entry.Locale,
              gender: typeof entry.Gender === 'string' ? entry.Gender : '',
            });
          }
          if (!voices.length) throw new Error('The voice list is empty.');
          resolve(voices);
        } catch (err) {
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      });
    });
    req.on('error', (err: Error) => reject(new Error(`Could not reach Microsoft's speech service: ${err.message}`)));
    req.setTimeout(15000, () => req.destroy(new Error('no answer in 15 seconds')));
  });
}

export { EdgeClient };
