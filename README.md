# My Yapin' Cat

A small, independent Yapin voice bot. The first MVP supports `/say` with optional custom text or a random preset cat phrase.

## What it does

- Finds the voice channel the command user is currently in.
- Mixes real Japanese greetings and reactions with playful invented neko syllables, meows, and occasional English.
- Adds a short cat-style Japanese sign-off to custom `/say` text.
- Generates speech with the Edge online text-to-speech service.
- Publishes the generated audio to Yapin using the supplied Yapin SDK.
- Disconnects after the phrase finishes.
- Limits custom speech to 240 characters and applies a per-user command cooldown.

## Requirements

- Node.js 20+
- A separate Yapin bot token in `YAPPER_BOT_TOKEN`
- Voice permissions for the bot in the target server
- A host that supports the native `@livekit/rtc-node` package

## Run

1. Install dependencies with `npm install`.
2. Set `YAPPER_BOT_TOKEN` in the host's environment variables.
3. Optionally set the TTS variables shown in `.env.example`.
4. Start with `npm start`.

## Command

- `/say` — speaks a random preset phrase.
- `/say text: Hello everyone!` — speaks the supplied text.

## Notes

- This project is separate from TokOS.
- The speech provider is Microsoft's online Edge TTS endpoint through the community `node-edge-tts` package. It is not a guaranteed or official production API; availability, rate limits, or service behaviour can change.
- The default voice is a Japanese neural TTS voice with pitch adjustment. English text may carry a Japanese accent; change `TTS_VOICE` and `TTS_LANGUAGE` together if you prefer another voice. It is not a dedicated anime character voice.
- The current Yapin SDK voice interface is transmit-only: this MVP does not listen to or record other people in voice.
- Voice playback uses the SDK's documented 48 kHz stereo, signed 16-bit PCM frame format.
- The bot makes no background voice connection; it joins only for a `/say` request.
