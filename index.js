import { Bot } from './yapper.js';
import * as rtc from '@livekit/rtc-node';
import { EdgeTTS } from 'node-edge-tts';
import ffmpegPath from 'ffmpeg-static';
import { spawn } from 'node:child_process';

const token = process.env.YAPPER_BOT_TOKEN;
if (!token) throw new Error('Missing YAPPER_BOT_TOKEN environment variable.');
if (!ffmpegPath) throw new Error('ffmpeg-static could not find an FFmpeg binary for this host.');

const bot = new Bot(token);
const activeServers = new Set();

const phrases = [
  'にゃあ〜！おはようございます！えへへ、元気ですか？',
  'なに〜？！ほんとうに？にゃんにゃん！',
  'すごーい！やったー！みゃみゃみゃ！',
  'えへへ〜、だいすきにゃ！今日もよろしくね！',
  'もう〜！そんなこと言われたら照れちゃうにゃ！',
  'こんにちは〜！ちいさな猫が来ましたよ、にゃ！',
  'あれれ〜？どうしたの？にゃるる、ふにゃ〜！',
  'おやすみなさい〜。むにゃむにゃ…にゃん。',
  'わああ！びっくりしたにゃ！てへへ〜！',
  'だいじょうぶ、だいじょうぶ！いっしょにがんばろうにゃ！'
];

const chatter = [
  'にゃるる〜、みゃぽぽ、ふにゃにゃ！えへへ〜！',
  'にゃんにゃん、るるる〜、ぽよぽよ、みゃおっ！',
  'ふにゃふにゃ〜！にょろりん、みゃみゃ、てへっ！',
  'ぷにゃ〜、にゃぽにゃぽ、るんるん、みゃう〜！',
  'みゃみゃみゃ！ぽよよ〜ん、にゃるるる！'
];

const englishBits = [
  'Hello, everyone!',
  'I am your tiny cat!',
  'You are all so cute!',
  'Let us have some fun!'
];

const japaneseBits = [
  'おはよう！',
  'ありがとう！',
  'だいすき！',
  'なんで？！',
  'すごいね！',
  'またね！'
];

function makeCatLine() {
  const roll = Math.random();
  if (roll < 0.60) return `${pick(chatter)} ${pick(japaneseBits)} にゃ〜！`;
  if (roll < 0.85) return `${pick(phrases)} ${pick(chatter)}`;
  return `にゃあ〜！ ${pick(englishBits)} ${pick(japaneseBits)}`;
}

function decorateCustomText(text) {
  const endings = [
    'えへへ〜、そうだにゃ！',
    'にゃんにゃん！すごいね！',
    'ふにゃ〜、ありがとう！',
    'みゃおっ！'
  ];
  return `にゃあ〜！ ${text}。 ${pick(endings)}`;
}

const pick = (items) => items[Math.floor(Math.random() * items.length)];

async function makeSpeech(text) {
  const tts = new EdgeTTS({
    voice: process.env.TTS_VOICE || 'ja-JP-NanamiNeural',
    lang: process.env.TTS_LANGUAGE || 'ja-JP',
    outputFormat: 'audio-24khz-96kbitrate-mono-mp3',
    pitch: process.env.TTS_PITCH || '+25%',
    rate: process.env.TTS_RATE || '+0%',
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
    const ffmpeg = spawn(ffmpegPath, [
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

bot.command(
  'say',
  'Let My Yapin\' Cat speak in your voice channel.',
  async (msg) => {
    await msg.ack();

    if (!msg.server_id) {
      await bot.send(msg.channel_id, '🐾 Nyaa~ Use me inside a server, please!');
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
        await bot.send(msg.channel_id, '🐾 Nyaa? Join a voice channel first, then try /say!');
        return;
      }

      const suppliedText = String(msg.options?.text || '').trim();
      if (suppliedText.length > 240) {
        await bot.send(msg.channel_id, '🐾 That is a little too much for my tiny voice! Please keep it under 240 characters.');
        return;
      }

      const spokenText = suppliedText ? decorateCustomText(suppliedText) : makeCatLine();
      const mp3 = await makeSpeech(spokenText);
      const pcm = await decodeMp3(mp3);

      call = await bot.connectVoice(rtc, msg.server_id, currentChannel.channel_id, {
        sampleRate: 48000,
        channels: 2
      });

      await playPcm(call, pcm);
      await call.source.waitForPlayout();
      await bot.send(msg.channel_id, '🐾 Nyaa~! I said it! Ehehe~');
    } catch (error) {
      console.error('[My Yapin Cat] /say failed:', error);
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
  },
  {
    options: [
      {
        name: 'text',
        description: 'Optional text for the cat to say (up to 240 characters).',
        required: false
      }
    ],
    cooldown: 10
  }
);

bot.on('ready', () => console.log('[My Yapin Cat] Online and ready to say nyaa~!'));
bot.start();
