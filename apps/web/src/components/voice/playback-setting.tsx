"use client";

// Ses ayarları kutusunda çalma ayarları: cihaz tonu (filtre + hafif yankı), ses seviyesi,
// kendiliğinden kapanma süresi (son konuşmadan sonra mod kapanır) ve takip penceresi (asistanın
// sesinden sonra her sözün cevaplandığı süre).
import { SILENCE_OPTIONS_SECONDS, FOLLOW_UP_OPTIONS_SECONDS } from "./silence";
import { percent } from "@/lib/language";
import { voiceText } from "@/lib/strings-extra";
import type { SpeechMode } from "./use-speech-mode";

const durationText = (seconds: number) =>
  seconds >= 60 && seconds % 60 === 0 ? voiceText.durationMinutes(seconds / 60) : voiceText.durationSeconds(seconds);

/** Kayıtlı sürenin en yakın seçeneği. */
function optionOrder(
  seconds: number,
  options: readonly number[] = SILENCE_OPTIONS_SECONDS,
): number {
  let en = 0;
  options.forEach((s, i) => {
    if (Math.abs(s - seconds) < Math.abs(options[en]! - seconds)) en = i;
  });
  return en;
}

export function PlaybackSettings({ ses: voice }: { ses: SpeechMode }) {
  return (
    <div className="flex flex-col gap-3">
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={voice.playback.filtre}
          onChange={(e) => voice.changePlayback({ filtre: e.target.checked })}
          className="accent-[var(--ring)]"
        />
        <span className="font-medium">{voiceText.deviceTone}</span>
        <span className="text-muted-foreground text-xs">{voiceText.deviceToneDescription}</span>
      </label>
      <label className="flex flex-col gap-1">
        <span className="flex justify-between text-xs">
          <span>{voiceText.voiceLevel}</span>
          <span className="tabular-nums">{percent(Math.round(voice.playback.seviye * 100))}</span>
        </span>
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={voice.playback.seviye}
          onChange={(e) => voice.changePlayback({ seviye: Number(e.target.value) })}
          aria-label={voiceText.voiceLevel}
          className="accent-[var(--ring)]"
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="flex justify-between text-xs">
          <span>{voiceText.closingDuration}</span>
          <span className="tabular-nums">{durationText(voice.silenceSeconds)}</span>
        </span>
        <input
          type="range"
          min={0}
          max={SILENCE_OPTIONS_SECONDS.length - 1}
          step={1}
          value={optionOrder(voice.silenceSeconds)}
          onChange={(e) => voice.changeSilence(SILENCE_OPTIONS_SECONDS[Number(e.target.value)]!)}
          aria-label={voiceText.closingDurationLabel}
          aria-valuetext={durationText(voice.silenceSeconds)}
          className="accent-[var(--ring)]"
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="flex justify-between text-xs">
          <span>{voiceText.afterAnswer}</span>
          <span className="tabular-nums">{durationText(voice.followUpSeconds)}</span>
        </span>
        <input
          type="range"
          min={0}
          max={FOLLOW_UP_OPTIONS_SECONDS.length - 1}
          step={1}
          value={optionOrder(voice.followUpSeconds, FOLLOW_UP_OPTIONS_SECONDS)}
          onChange={(e) => voice.changeFollowUp(FOLLOW_UP_OPTIONS_SECONDS[Number(e.target.value)]!)}
          aria-label={voiceText.afterAnswerLabel}
          aria-valuetext={durationText(voice.followUpSeconds)}
          className="accent-[var(--ring)]"
        />
        <span className="text-muted-foreground text-xs">
          {voiceText.afterAnswerNote}
        </span>
      </label>
    </div>
  );
}
