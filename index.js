import 'dotenv/config';
import { Bot } from './yapper.js';
import * as rtc from '@livekit/rtc-node';
import { EdgeTTS } from 'node-edge-tts';
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const token = process.env.YAPPER_BOT_TOKEN;
if (!token) throw new Error('Missing YAPPER_BOT_TOKEN environment variable.');
const uploadedFfmpegPath = resolve(process.cwd(), 'ffmpeg');
const bundledFfmpegPath = ffmpegInstaller?.path;
const ffmpegExecutable = existsSync(uploadedFfmpegPath)
  ? uploadedFfmpegPath
  : bundledFfmpegPath;

if (!ffmpegExecutable || !existsSync(ffmpegExecutable)) {
  throw new Error(
    'FFmpeg is missing. The bundled @ffmpeg-installer/ffmpeg binary was not installed. ' +
    'Reinstall project dependencies so the Linux FFmpeg package is included.'
  );
}

const bot = new Bot(token);
const activeServers = new Set();

function addCatVocalizations(text) {
  // Preserve the user's words, mixing English cat sounds with Japanese cat speech.
  const withMeows = text.replace(/([.!?。！？]+)(?=\s|$)/g, '$1 meow~ にゃ~');
  return `Meow~! ${withMeows} Nyaa~! Mew~!`;
}

async function makeSpeech(text) {
  const tts = new EdgeTTS({
    voice: process.env.TTS_VOICE || 'ja-JP-NanamiNeural',
    lang: process.env.TTS_LANGUAGE || 'ja-JP',
    outputFormat: 'audio-24khz-96kbitrate-mono-mp3',
    pitch: process.env.TTS_PITCH || '+60%',
    rate: process.env.TTS_RATE || '+3%',
    timeout: 20000
  });

  const chunks = [];
  for await (const chunk of tts.streamAudio(text)) {
    if (Buffer.isBuffer(chunk)) chunks.push(chunk);
  }
  if (!chunks.length) throw new Error('The speech service returned no audio.');
  return Buffer.concat(chunks);
}

function decodeMp3(mp3) {
  return new Promise((resolve, reject) => {
    const ffmpeg = spawn(ffmpegExecutable, [
      '-hide_banner', '-loglevel', 'error',
      '-i', 'pipe:0',
      '-f', 's16le', '-acodec', 'pcm_s16le',
      '-ar', '48000', '-ac', '2',
      'pipe:1'
    ], { stdio: ['pipe', 'pipe', 'pipe'] });

    const output = [];
    const errors = [];
    let outputBytes = 0;

    ffmpeg.stdout.on('data', (chunk) => {
      outputBytes += chunk.length;
      if (outputBytes > 18 * 1024 * 1024) {
        ffmpeg.kill('SIGKILL');
        reject(new Error('Generated audio exceeded the safety limit.'));
        return;
      }
      output.push(chunk);
    });
    ffmpeg.stderr.on('data', (chunk) => errors.push(chunk));
    ffmpeg.on('error', reject);
    ffmpeg.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(Buffer.concat(errors).toString() || `FFmpeg exited with code ${code}`));
      } else {
        resolve(Buffer.concat(output));
      }
    });
    ffmpeg.stdin.on('error', reject);
    ffmpeg.stdin.end(mp3);
  });
}

async function playPcm(call, pcm) {
  // Yapin's SDK publishes 48 kHz stereo, signed 16-bit PCM in 10 ms frames.
  const frameBytes = 480 * 2 * 2;
  const completeBytes = pcm.length - (pcm.length % 2);

  for (let offset = 0; offset < completeBytes; offset += frameBytes) {
    const remaining = Math.min(frameBytes, completeBytes - offset);
    const frameBuffer = Buffer.alloc(frameBytes);
    pcm.copy(frameBuffer, 0, offset, offset + remaining);
    const samples = new Int16Array(
      frameBuffer.buffer,
      frameBuffer.byteOffset,
      frameBytes / 2
    );
    await call.source.captureFrame(new rtc.AudioFrame(samples, 48000, 2, 480));
  }
}

async function speakInCurrentVoice(msg, spokenText, successMessage) {
  if (!msg.server_id) {
    await bot.send(msg.channel_id, '🐾 Meow~! Use me inside a server, please!');
    return;
  }

  if (activeServers.has(msg.server_id)) {
    await bot.send(msg.channel_id, '🐾 One kitty at a time! I am already speaking in this server.');
    return;
  }

  activeServers.add(msg.server_id);
  let call;

  try {
    const voiceChannels = await bot.voice(msg.server_id);
    const currentChannel = voiceChannels.find((channel) =>
      Array.isArray(channel.user_ids) && channel.user_ids.includes(msg.author_id)
    );

    if (!currentChannel) {
      await bot.send(msg.channel_id, '🐾 Meow? Join a voice channel first, then try again!');
      return;
    }

    const mp3 = await makeSpeech(spokenText);
    const pcm = await decodeMp3(mp3);

    call = await bot.connectVoice(rtc, msg.server_id, currentChannel.channel_id, {
      sampleRate: 48000,
      channels: 2
    });

    await playPcm(call, pcm);
    await call.source.waitForPlayout();
    await bot.send(msg.channel_id, successMessage);
  } catch (error) {
    console.error('[My Yapin Cat] voice speech failed:', error);
    await bot.send(msg.channel_id, '🐾 Aww… I could not speak just now. Please try again in a moment!');
  } finally {
    if (call) {
      try { await call.leave(); } catch (error) {
        console.error('[My Yapin Cat] voice disconnect failed:', error);
      }
      try { await bot.leaveVoice(msg.server_id); } catch (error) {
        console.error('[My Yapin Cat] voice leave cleanup failed:', error);
      }
    }
    activeServers.delete(msg.server_id);
  }
}

bot.command(
  'say',
  'Let My Yapin\' Cat speak with a cute anime-cat voice.',
  async (msg) => {
    await msg.ack();
    const suppliedText = String(msg.options?.text || '').trim();

    if (!suppliedText) {
      await bot.send(msg.channel_id, '🐾 Tell me what to say, meow~!');
      return;
    }
    if (suppliedText.length > 240) {
      await bot.send(msg.channel_id, '🐾 That is a little too much for my tiny voice! Please keep it under 240 characters.');
      return;
    }

    await speakInCurrentVoice(
      msg,
      addCatVocalizations(suppliedText),
      '🐾 Meow~! I said it! Nyaa~!'
    );
  },
  {
    options: [
      {
        name: 'text',
        description: 'Text for the cat to say (up to 240 characters).',
        required: true
      }
    ],
    cooldown: 10
  }
);

bot.command(
  'nya',
  'Make My Yapin\' Cat meow, purr and make cute cat sounds.',
  async (msg) => {
    await msg.ack();
    const meow = 'Meow~! Mew mew~! Nyaa~! Purr purr~... Mrrp? Meowww~!';
    await speakInCurrentVoice(msg, meow, '🐾 Meeeow~! Prrrr~!');
  },
  { cooldown: 5 }
);

bot.command(
  'leave',
  'Disconnect My Yapin\' Cat from your voice channel.',
  async (msg) => {
    await msg.ack();
    if (!msg.server_id) {
      await bot.send(msg.channel_id, '🐾 Meow~ I left the voice channel!');
      return;
    }
    try {
      await bot.leaveVoice(msg.server_id);
      activeServers.delete(msg.server_id);
      await bot.send(msg.channel_id, '🐾 Meow~ I left the voice channel!');
    } catch (error) {
      console.error('[My Yapin Cat] /leave failed:', error);
      await bot.send(msg.channel_id, '🐾 I could not leave the voice channel just now.');
    }
  },
  { cooldown: 3 }
);

bot.command(
  'help',
  'Show My Yapin\' Cat commands.',
  async (msg) => {
    await msg.ack();
    await bot.send(
      msg.channel_id,
      '**🐾 My Yapin\' Cat — Commands**\n' +
      '• **/say text:** Speak your message with meows and nya sounds.\n' +
      '• **/nya:** Meow, purr and make cute cat sounds.\n' +
      '• **/leave:** Disconnect from the voice channel.\n' +
      '• **/help:** Show this command list.\n\n' +
      'Voice: Microsoft Edge TTS · Japanese NanamiNeural'
    );
  },
  { cooldown: 3 }
);

bot.on('ready', () => console.log('[My Yapin Cat] Online and ready to meow~!'));
bot.start();
