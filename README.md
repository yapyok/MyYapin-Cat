# My Yapin' Cat

A small, independent Yapin voice bot with three commands: `/say`, `/leave`, and `/help`.

## What it does

- `/say text:` finds the voice channel the command user is currently in and speaks the supplied text as written.
- Uses Microsoft's online Edge TTS service through the community `node-edge-tts` package.
- Defaults to the Japanese `ja-JP-NanamiNeural` voice with pitch adjustment.
- Publishes generated audio to Yapin using the supplied Yapin SDK.
- Disconnects after speech finishes.
- `/leave` disconnects the bot from voice; `/help` lists the commands.
- Limits speech to 240 characters and applies a per-user cooldown.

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

## Commands

- `/say text: Hello everyone!` — speaks the supplied text.
- `/leave` — disconnects from the voice channel.
- `/help` — displays the command list.

## Notes

- This project is separate from TokOS.
- The speech provider is Microsoft's online Edge TTS endpoint through the community `node-edge-tts` package. It is not a guaranteed or official production API; availability, rate limits, or service behaviour can change.
- The default voice is a Japanese neural TTS voice with pitch adjustment. English text may carry a Japanese accent; change `TTS_VOICE` and `TTS_LANGUAGE` together if you prefer another voice. It is not a dedicated anime character voice.
- The current Yapin SDK voice interface is transmit-only: this bot does not listen to or record other people in voice.
- Voice playback uses the SDK's documented 48 kHz stereo, signed 16-bit PCM frame format.
- The bot makes no background voice connection; it joins only for a `/say` request.
