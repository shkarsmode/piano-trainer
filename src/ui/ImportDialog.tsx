import { useMemo, useState } from 'react';
import { app } from '../app/app';
import { plural } from '../app/format';
import type { buildSong, MidiAnalysis, TrackRole } from '../core/midiImport';
import { pitchLabel } from '../core/music';
import type { Level, Song } from '../core/types';
import { useStore } from '../engine/store';
import { Modal, Row, Seg } from './controls';
import { LEVEL_LABEL } from './Library';

const ROLE_LABEL: Record<TrackRole, string> = {
  R: 'Правая рука',
  L: 'Левая рука',
  split: 'Обе руки (разделить)',
  bg: 'Фон',
  off: 'Выключить',
};

export function ImportDialog() {
  const { analysis, build } = useStore(app.importing);
  if (!analysis || !build) return null;
  return <ImportForm key={`${analysis.fileName}:${analysis.duration}:${analysis.tracks.length}`} analysis={analysis} build={build} />;
}

function ImportForm({ analysis, build }: { analysis: MidiAnalysis; build: typeof buildSong }) {
  const [roles, setRoles] = useState<TrackRole[]>(analysis.roles);
  const [split, setSplit] = useState(analysis.split);
  const [title, setTitle] = useState(analysis.title);
  const [composer, setComposer] = useState('');
  const [level, setLevel] = useState<Level | 'auto'>('auto');
  const [busy, setBusy] = useState(false);

  const preview = useMemo((): { song: Song | null; error: string } => {
    try {
      return { song: build(analysis, roles, split, { id: 'preview', title: title || analysis.title }), error: '' };
    } catch (e) {
      return { song: null, error: (e as Error).message };
    }
  }, [analysis, build, roles, split, title]);

  const close = () => {
    app.ui.set({ panel: null });
    app.importing.set({ analysis: null, build: null });
  };
  const hasSplit = roles.includes('split');
  const counts = preview.song
    ? (['R', 'L', 'bg'] as const).map((p) => preview.song!.notes.filter((n) => n.part === p).length)
    : [0, 0, 0];
  const measures = preview.song ? preview.song.measures.length - 1 : 0;

  const save = async () => {
    if (!preview.song || busy) return;
    setBusy(true);
    const id = `user-${Date.now().toString(36)}`;
    const song = build(analysis, roles, split, { id, title: title || analysis.title, composer, level: level === 'auto' ? undefined : level });
    await app.addUserSong(song);
    close();
    void app.openSong(id, 'learn');
  };

  return (
    <Modal title="Новая песня из MIDI" onClose={close} className="import-modal">
      <div className="body">
        <div className="section">
          <Row name="Название">
            <input className="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={analysis.title} />
          </Row>
          <Row name="Автор">
            <input className="text" value={composer} onChange={(e) => setComposer(e.target.value)} placeholder="Необязательно" />
          </Row>
        </div>
        <div className="section">
          <h3>Дорожки</h3>
          {analysis.tracks.map((t) =>
            t.notes === 0 ? null : (
              <Row
                key={t.index}
                name={t.name}
                hint={`${t.instrument ? `${t.instrument} · ` : ''}${t.notes} ${plural(t.notes, 'нота', 'ноты', 'нот')} · ${pitchLabel(t.low)}-${pitchLabel(t.high)}`}
              >
                <select value={roles[t.index]} onChange={(e) => setRoles(roles.map((r, i) => (i === t.index ? (e.target.value as TrackRole) : r)))}>
                  {(Object.keys(ROLE_LABEL) as TrackRole[]).map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABEL[r]}
                    </option>
                  ))}
                </select>
              </Row>
            ),
          )}
          {hasSplit && (
            <Row name="Граница рук" hint="Ноты от этой и выше играет правая рука">
              <div className="tempo-ctl">
                <button onClick={() => setSplit(Math.max(36, split - 1))} aria-label="Ниже">
                  −
                </button>
                <span>{pitchLabel(split)}</span>
                <button onClick={() => setSplit(Math.min(84, split + 1))} aria-label="Выше">
                  +
                </button>
              </div>
            </Row>
          )}
        </div>
        <div className="section">
          <Row name="Сложность" hint={preview.song ? `Автоматически: ${LEVEL_LABEL[preview.song.level].toLowerCase()}` : undefined}>
            <Seg<Level | 'auto'>
              value={level}
              options={[
                ['auto', 'Авто'],
                ['easy', LEVEL_LABEL.easy],
                ['medium', LEVEL_LABEL.medium],
                ['hard', LEVEL_LABEL.hard],
              ]}
              onChange={setLevel}
            />
          </Row>
          {preview.song ? (
            <div className="note-box">
              {measures} {plural(measures, 'такт', 'такта', 'тактов')} · правая рука {counts[0]} · левая {counts[1]}
              {counts[2] ? ` · фон ${counts[2]}` : ''} · темп {analysis.bpm} уд/мин · размер {analysis.meter[0]}/{analysis.meter[1]}
            </div>
          ) : (
            <div className="note-box err">{preview.error || 'Выберите хотя бы одну дорожку для рук'}</div>
          )}
        </div>
        <div className="modal-actions">
          <button className="btn" onClick={close}>
            Отмена
          </button>
          <button className="btn primary" disabled={!preview.song || busy} onClick={() => void save()}>
            Добавить в библиотеку
          </button>
        </div>
      </div>
    </Modal>
  );
}
