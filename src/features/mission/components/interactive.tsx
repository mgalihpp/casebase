"use client";

import { useState } from "react";
import type { CaseExample } from "@/features/course/schemas";
import { splitTemplate } from "@/features/mission/fill";

type Tone = { border: string; bg: string; text: string };

const PAIR_TONES: Tone[] = [
  { border: "#4F46E5", bg: "#EEEDFD", text: "#3730A3" },
  { border: "#0E7490", bg: "#E6F6FA", text: "#0E7490" },
  { border: "#F59E0B", bg: "#FEF3C7", text: "#78350F" },
  { border: "#E11D48", bg: "#FFF1F4", text: "#BE123C" },
  { border: "#7C3AED", bg: "#F3EEFF", text: "#5B21B6" },
  { border: "#13AA52", bg: "#E8F8EE", text: "#0B6B33" },
];

const chipBase =
  "min-h-11 rounded-xl border-[1.5px] border-b-[3px] px-3 font-mono text-[15px] font-bold transition active:translate-y-0.5";

type TebakProps = {
  columns: string[];
  rows: (string | number)[][];
  disabled: boolean;
  onChange: (rows: number[] | null) => void;
};

// Ketuk baris yang lolos syarat. Jawaban kosong sah, karena bisa saja tidak ada baris yang lolos.
export function TebakRows({ columns, rows, disabled, onChange }: TebakProps) {
  const [picked, setPicked] = useState<number[]>([]);

  function toggle(position: number) {
    const next = picked.includes(position)
      ? picked.filter((item) => item !== position)
      : [...picked, position];
    setPicked(next);
    onChange(next.length > 0 ? next : null);
  }

  const template = { gridTemplateColumns: `repeat(${columns.length}, 1fr)` };

  return (
    <div className="flex flex-col gap-2">
      <div
        className="grid gap-2 px-4 font-mono text-xs font-bold text-ink-soft"
        style={template}
      >
        {columns.map((column) => (
          <span key={column}>{column}</span>
        ))}
      </div>
      {rows.map((row, position) => {
        const selected = picked.includes(position);
        return (
          <button
            // biome-ignore lint/suspicious/noArrayIndexKey: baris soal tidak punya id dan urutannya tetap
            key={position}
            type="button"
            aria-pressed={selected}
            disabled={disabled}
            onClick={() => toggle(position)}
            className={`grid min-h-12 items-center gap-2 rounded-2xl border-2 border-b-4 px-4 py-2.5 text-left font-mono text-[15px] font-semibold transition active:translate-y-0.5 ${selected ? "border-ind bg-ind-soft text-ind-7 anim-tap-bounce" : "border-line bg-white text-ink"}`}
            style={template}
          >
            {row.map((cell, cellIndex) => (
              <span
                // biome-ignore lint/suspicious/noArrayIndexKey: sel soal tidak punya id
                key={cellIndex}
                className="break-words"
              >
                {String(cell)}
              </span>
            ))}
          </button>
        );
      })}
      <p className="text-[13px] text-ink-soft">
        Ketuk semua baris yang lolos. Ketuk lagi untuk melepas.
      </p>
    </div>
  );
}

type SalahProps = {
  tokens: string[];
  options: string[];
  disabled: boolean;
  onChange: (answer: { token: number; fix: number } | null) => void;
};

// Dua langkah: temukan bagian yang keliru, lalu pilih perbaikannya.
export function SalahToken({
  tokens,
  options,
  disabled,
  onChange,
}: SalahProps) {
  const [token, setToken] = useState<number | null>(null);
  const [fix, setFix] = useState<number | null>(null);

  function pickToken(position: number) {
    setToken(position);
    setFix(null);
    onChange(null);
  }

  function pickFix(position: number) {
    setFix(position);
    if (token !== null) onChange({ token, fix: position });
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="mb-2 text-[13px] font-semibold text-ink-soft">
          1. Ketuk bagian yang keliru
        </p>
        <div className="flex flex-wrap gap-2 rounded-2xl border-2 border-b-4 border-line bg-[#FCFCFF] p-3">
          {tokens.map((text, position) => {
            const selected = token === position;
            return (
              <button
                // biome-ignore lint/suspicious/noArrayIndexKey: posisi token adalah identitasnya dalam query
                key={`${text}-${position}`}
                type="button"
                aria-pressed={selected}
                disabled={disabled}
                onClick={() => pickToken(position)}
                className={`${chipBase} ${selected ? "border-[#F59E0B] bg-[#FEF3C7] text-[#78350F] anim-tap-bounce" : "border-line bg-white text-ink"}`}
              >
                {text}
              </button>
            );
          })}
        </div>
      </div>
      {token !== null ? (
        <fieldset className="m-0 flex flex-col gap-2.5 border-0 p-0 anim-slide-up">
          <legend className="mb-2 p-0 text-[13px] font-semibold text-ink-soft">
            2. Ganti “{tokens[token]}” dengan
          </legend>
          {options.map((option, position) => {
            const selected = fix === position;
            return (
              <button
                key={option}
                type="button"
                aria-pressed={selected}
                disabled={disabled}
                onClick={() => pickFix(position)}
                className={`min-h-14 rounded-2xl border-2 border-b-4 px-4 py-3 text-left font-mono text-[15px] font-bold transition active:translate-y-0.5 ${selected ? "border-ind bg-ind-soft text-ind-7 anim-tap-bounce" : "border-line bg-white text-ink"}`}
              >
                {option}
              </button>
            );
          })}
        </fieldset>
      ) : null}
    </div>
  );
}

type PasangProps = {
  kiri: string[];
  kanan: string[];
  disabled: boolean;
  onChange: (pairs: number[] | null) => void;
};

// Ketuk satu kartu kiri, lalu kartu kanan pasangannya. Pasangan berbagi warna dan nomor.
export function PasangKunci({ kiri, kanan, disabled, onChange }: PasangProps) {
  const [pairs, setPairs] = useState<(number | null)[]>(() =>
    kiri.map(() => null),
  );
  const [left, setLeft] = useState<number | null>(null);

  function publish(next: (number | null)[]) {
    setPairs(next);
    onChange(next.every((item) => item !== null) ? (next as number[]) : null);
  }

  function tapLeft(position: number) {
    if (pairs[position] !== null) {
      publish(pairs.map((item, i) => (i === position ? null : item)));
      setLeft(null);
      return;
    }
    setLeft(position);
  }

  function tapRight(position: number) {
    const owner = pairs.indexOf(position);
    if (owner !== -1) {
      publish(pairs.map((item, i) => (i === owner ? null : item)));
      return;
    }
    if (left === null) return;
    publish(pairs.map((item, i) => (i === left ? position : item)));
    setLeft(null);
  }

  const toneOf = (leftPosition: number) =>
    PAIR_TONES[leftPosition % PAIR_TONES.length];

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
        <p className="text-[13px] font-semibold text-ink-soft">Ketuk dulu</p>
        <p className="text-[13px] font-semibold text-ink-soft">
          Lalu pasangannya
        </p>
        {kiri.map((text, position) => {
          const paired = pairs[position] !== null;
          const active = left === position;
          const tone = toneOf(position);
          return (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: posisi baris adalah identitas pasangan
              key={position}
              className="contents"
            >
              <button
                type="button"
                aria-pressed={paired || active}
                disabled={disabled}
                onClick={() => tapLeft(position)}
                className="min-h-14 rounded-2xl border-2 border-b-4 px-3 py-2.5 text-left font-mono text-[14px] font-bold leading-snug transition active:translate-y-0.5"
                style={
                  paired || active
                    ? {
                        borderColor: active ? "#4F46E5" : tone.border,
                        background: active ? "#EEEDFD" : tone.bg,
                        color: active ? "#3730A3" : tone.text,
                      }
                    : { borderColor: "#E4E1F0", background: "#fff" }
                }
              >
                {paired ? `${position + 1}. ` : ""}
                {text}
              </button>
              <PasangRight
                position={position}
                text={kanan[position] ?? ""}
                pairs={pairs}
                tones={toneOf}
                disabled={disabled}
                canPick={left !== null}
                onTap={tapRight}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

function PasangRight({
  position,
  text,
  pairs,
  tones,
  disabled,
  canPick,
  onTap,
}: {
  position: number;
  text: string;
  pairs: (number | null)[];
  tones: (leftPosition: number) => Tone;
  disabled: boolean;
  canPick: boolean;
  onTap: (position: number) => void;
}) {
  const owner = pairs.indexOf(position);
  const tone = owner === -1 ? null : tones(owner);
  return (
    <button
      type="button"
      aria-pressed={owner !== -1}
      disabled={disabled || (owner === -1 && !canPick)}
      onClick={() => onTap(position)}
      className="min-h-14 rounded-2xl border-2 border-b-4 px-3 py-2.5 text-left font-mono text-[14px] font-bold leading-snug transition active:translate-y-0.5 disabled:opacity-60"
      style={
        tone
          ? { borderColor: tone.border, background: tone.bg, color: tone.text }
          : { borderColor: "#E4E1F0", background: "#fff" }
      }
    >
      {owner !== -1 ? `${owner + 1}. ` : ""}
      {text}
    </button>
  );
}

type LengkapiProps = {
  template: string;
  bank: string[];
  disabled: boolean;
  onChange: (fill: number[] | null) => void;
};

// Ketuk kata di bank untuk mengisi celah yang aktif. Ketuk celah yang terisi untuk mengosongkannya.
export function LengkapiQuery({
  template,
  bank,
  disabled,
  onChange,
}: LengkapiProps) {
  const segments = splitTemplate(template);
  const [fill, setFill] = useState<(number | null)[]>(() =>
    segments.slice(1).map(() => null),
  );
  const [active, setActive] = useState(0);

  function publish(next: (number | null)[]) {
    setFill(next);
    onChange(next.every((item) => item !== null) ? (next as number[]) : null);
  }

  function tapBlank(blank: number) {
    setActive(blank);
    if (fill[blank] !== null) {
      publish(fill.map((item, i) => (i === blank ? null : item)));
    }
  }

  function tapWord(word: number) {
    const next = fill.map((item, i) => (i === active ? word : item));
    publish(next);
    const empty = next.indexOf(null);
    if (empty !== -1) setActive(empty);
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="rounded-2xl border-2 border-b-4 border-line bg-[#FCFCFF] p-3 font-mono text-[15px] font-semibold leading-[2.4] text-ink">
        {segments.map((segment, position) => {
          const word = fill[position];
          return (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: posisi potongan adalah identitasnya dalam template
              key={position}
            >
              {segment}
              {position < segments.length - 1 ? (
                <button
                  type="button"
                  aria-label={`Celah ${position + 1}`}
                  aria-pressed={active === position}
                  disabled={disabled}
                  onClick={() => tapBlank(position)}
                  className={`mx-0.5 inline-block min-h-10 min-w-16 rounded-lg border-2 border-b-[3px] px-2 align-middle font-bold leading-8 ${word != null ? "border-ind bg-ind-soft text-ind-7" : active === position ? "border-dashed border-[#F59E0B] bg-[#FEF3C7] text-[#78350F]" : "border-dashed border-line bg-white text-ink-soft"}`}
                >
                  {word != null ? bank[word] : "?"}
                </button>
              ) : null}
            </span>
          );
        })}
      </p>
      <div>
        <p className="mb-2 text-[13px] font-semibold text-ink-soft">
          Ketuk kata untuk celah {active + 1}
        </p>
        <div className="flex flex-wrap gap-2">
          {bank.map((word, position) => (
            <button
              key={word}
              type="button"
              disabled={disabled}
              onClick={() => tapWord(position)}
              className={`${chipBase} border-line bg-white text-ink`}
            >
              {word}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

// Query contoh dipecah per bagian. Warna bagian di query sama dengan warna penjelasannya.
export function ContohQuery({ contoh }: { contoh: CaseExample }) {
  const toneAt = (position: number) =>
    PAIR_TONES[position % PAIR_TONES.length] ?? PAIR_TONES[0];
  return (
    <div className="flex flex-col gap-3">
      <p className="rounded-2xl border-2 border-line bg-[#FCFCFF] p-3 font-mono text-[14px] font-semibold leading-[1.9]">
        {contoh.bagian.map((part, position) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: urutan bagian tetap
            key={position}
          >
            {position > 0 ? " " : null}
            <span
              className="rounded-md px-1 py-0.5 [box-decoration-break:clone]"
              style={{
                background: toneAt(position)?.bg,
                color: toneAt(position)?.text,
              }}
            >
              {part.kode}
            </span>
          </span>
        ))}
      </p>
      <ol className="grid gap-2">
        {contoh.bagian.map((part, position) => (
          <li
            // biome-ignore lint/suspicious/noArrayIndexKey: urutan bagian tetap
            key={position}
            className="flex flex-col items-start gap-1.5 rounded-[14px] border-[1.5px] border-line bg-white px-3 py-2.5"
          >
            <code
              className="rounded-lg px-2 py-0.5 font-mono text-sm font-bold"
              style={{
                background: toneAt(position)?.bg,
                color: toneAt(position)?.text,
              }}
            >
              {part.kode}
            </code>
            <span className="text-[15px] leading-snug text-ink">
              {part.arti}
            </span>
          </li>
        ))}
      </ol>
      {contoh.hasil ? (
        <div>
          <p className="mb-1.5 text-[13px] font-semibold text-ink-soft">
            Hasilnya
          </p>
          <div className="overflow-x-auto rounded-xl border-[1.5px] border-line">
            <table className="w-full font-mono text-[13px]">
              <thead className="bg-[#F6F5FC] text-left text-ink-soft">
                <tr>
                  {contoh.hasil.columns.map((column) => (
                    <th key={column} className="px-3 py-1.5 font-bold">
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {contoh.hasil.rows.map((row, rowIndex) => (
                  <tr
                    // biome-ignore lint/suspicious/noArrayIndexKey: baris contoh tidak punya id
                    key={rowIndex}
                    className="border-t border-line"
                  >
                    {row.map((cell, cellIndex) => (
                      <td
                        // biome-ignore lint/suspicious/noArrayIndexKey: sel contoh tidak punya id
                        key={cellIndex}
                        className="px-3 py-1.5"
                      >
                        {cell === null ? "NULL" : String(cell)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
}
