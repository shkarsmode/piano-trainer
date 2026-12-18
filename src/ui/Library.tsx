import { useRef, useState } from 'react';
import { app } from '../app/app';
import { formatMinutes, formatPct, plural } from '../app/format';
import { dayKey, dayStreak, type SongProgress } from '../app/progress';
import { autoChunks, chunkRanges, normalize } from '../core/chunks';
import { measureCount, type Level, type Song } from '../core/types';
import { useStore } from '../engine/store';
import { DevicePill } from './DevicePill';
import { Icon } from './Icon';

export const LEVEL_LABEL: Record<Level, string> = { easy: 'Легко', medium: 'Средне', hard: 'Сложно' };

const GROUPS: [Level, string, string][] = [
  ['easy', 'Лёгкие', 'Мелодия одной рукой'],
  ['medium', 'Средние', 'Мелодия и простой бас'],
  ['hard', 'Сложные', 'Полная фактура двумя руками'],
];

function hands(song: Song) {
  const r = song.notes.some((n) => n.part === 'R');
  const l = song.notes.some((n) => n.part === 'L');
  return r && l ? 'две руки' : l ? 'левая рука' : 'правая рука';
}

interface Summary {
  chunks: boolean[];
  whole: boolean;
  started: boolean;
  bestTempo: number;
  bestAccuracy: number;
}

function summarize(song: Song, p: SongProgress | undefined, chunkSize: Parameters<typeof autoChunks>[1]): Summary {
  const total = measureCount(song);
  const boundaries = p?.boundaries?.length ? normalize(p.boundaries, total) : autoChunks(song, chunkSize);
  const ranges = chunkRanges(boundaries, total);
  const units = p?.units ?? {};
  const chunks = ranges.map(([a, b]) => !!units[`chunk:${a}-${b}`]?.learned);
  const whole = ['chunk', 'glue', 'whole'].some((k) => units[`${k}:0-${total}`]?.learned);
  return {
    chunks,
    whole,
    started: !!p && (p.lastPlayed > 0 || Object.keys(units).length > 0),
    bestTempo: p?.bestTempo ?? 0,
    bestAccuracy: p?.bestAccuracy ?? 0,
  };
}

function SongCard({ song, progress }: { song: Song; progress: SongProgress | undefined }) {
  const settings = useStore(app.settings);
  const [confirm, setConfirm] = useState(false);
  const s = summarize(song, progress, settings.chunkSize);
  const learned = s.chunks.filter(Boolean).length;
  const n = measureCount(song);
  return (
    <div className={`card-wrap ${song.builtin ? '' : 'user'}`}>
      <button className="card" onClick={() => void app.openSong(song.id)}>
        <div className="card-top">
          <span className={`badge ${song.level}`}>{LEVEL_LABEL[song.level]}</span>
          {s.whole && (
            <span className="done-mark">
              <Icon name="check" size={14} />
              Выучена
            </span>
          )}
        </div>
        <div className="card-title">{song.title}</div>
        <div className="card-sub">{song.composer || 'Свой файл'}</div>
        <div className="card-meta">
          {n} {plural(n, 'такт', 'такта', 'тактов')} · {hands(song)}
        </div>
        <div className="card-progress">
          <div className="mini-bar">
            {s.chunks.map((on, i) => (
              <i key={i} className={on ? 'on' : ''} />
            ))}
          </div>
          <div className="card-stats">
            {s.started ? (
              <>
                <span>
                  {s.whole ? 'Вся песня' : `${learned} из ${s.chunks.length} ${plural(s.chunks.length, 'куска', 'кусков', 'кусков')}`}
                </span>
                {s.bestTempo > 0 && <span>темп {formatPct(s.bestTempo)}</span>}
                {s.bestAccuracy > 0 && <span>точность {formatPct(s.bestAccuracy)}</span>}
              </>
            ) : (
              <span className="faint">Ещё не начата</span>
            )}
          </div>
        </div>
      </button>
      {!song.builtin && (
        <button
          className={`card-delete ${confirm ? 'confirm' : ''}`}
          onClick={() => {
            if (confirm) void app.deleteUserSong(song.id);
            else {
              setConfirm(true);
              setTimeout(() => setConfirm(false), 3000);
            }
          }}
          title="Удалить песню и её прогресс"
        >
          <Icon name="trash" size={15} />
          {confirm && 'Удалить?'}
        </button>
      )}
    </div>
  );
}

function TodayLine() {
  const { days } = useStore(app.records);
  const today = days[dayKey()] ?? 0;
  const streak = dayStreak(days);
  return (
    <div className="today">
      <div className="today-cell">
        <span className="label">Сегодня</span>
        <span className="value">{formatMinutes(today / 1000)}</span>
      </div>
      <div className="today-cell">
        <span className="label">Подряд</span>
        <span className="value">
          {streak} {plural(streak, 'день', 'дня', 'дней')}
        </span>
      </div>
    </div>
  );
}

export function Library() {
  const { songs } = useStore(app.library);
  const { songs: progress } = useStore(app.records);
  const fileRef = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const mine = songs.filter((s) => !s.builtin);

  const onFiles = (files: FileList | null) => {
    const f = files?.[0];
    if (f) void app.importFile(f);
  };

  return (
    <div
      className={`library ${drag ? 'dragging' : ''}`}
      onDragOver={(e) => {
        if (![...e.dataTransfer.types].includes('Files')) return;
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrag(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        onFiles(e.dataTransfer.files);
      }}
    >
      <header className="lib-head">
        <div>
          <h1>Пианино-тренажёр</h1>
          <div className="sub">Выберите мелодию или перетащите сюда свой MIDI-файл</div>
        </div>
        <TodayLine />
        <div className="top-actions">
          <button className="btn" onClick={() => fileRef.current?.click()} title="Загрузить MIDI-файл">
            <Icon name="upload" size={16} />
            <span className="text">Загрузить MIDI</span>
          </button>
          <input ref={fileRef} type="file" accept=".mid,.midi,.kar,audio/midi,audio/x-midi" hidden onChange={(e) => (onFiles(e.target.files), (e.target.value = ''))} />
          <DevicePill />
          <button className="btn ghost icon" onClick={() => app.openPanel('settings')} title="Настройки">
            <Icon name="settings" size={20} />
          </button>
        </div>
      </header>
      <div className="lib-body">
        {mine.length > 0 && (
          <section className="lib-section">
            <h2>
              Мои <small>Загруженные файлы</small>
            </h2>
            <div className="cards">
              {mine.map((s) => (
                <SongCard key={s.id} song={s} progress={progress[s.id]} />
              ))}
            </div>
          </section>
        )}
        {GROUPS.map(([level, name, hint]) => {
          const list = songs.filter((s) => s.builtin && s.level === level);
          if (!list.length) return null;
          return (
            <section key={level} className="lib-section">
              <h2>
                {name} <small>{hint}</small>
              </h2>
              <div className="cards">
                {list.map((s) => (
                  <SongCard key={s.id} song={s} progress={progress[s.id]} />
                ))}
              </div>
            </section>
          );
        })}
        <footer className="lib-foot">
          Встроенные мелодии: произведения в общественном достоянии, источники нот указаны в файлах песен. Звук рояля: Salamander Grand Piano, Alexander Holm, CC BY 3.0.
        </footer>
      </div>
      {drag && (
        <div className="drop-hint">
          <Icon name="upload" size={28} />
          Отпустите файл, чтобы добавить песню
        </div>
      )}
    </div>
  );
}
