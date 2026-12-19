import { useEffect } from 'react';
import { app } from '../app/app';
import { CAL_COUNT } from '../app/calibration';
import { formatPct } from '../app/format';
import { autoChunks, chunkIndexAt, chunkRanges, mergeWithNext, moveBoundary, splitChunk, toggleBoundary, type ChunkSize } from '../core/chunks';
import { noteName, pitchLabel, type NameStyle } from '../core/music';
import type { Strictness } from '../core/scoring';
import { measureLabel } from '../core/types';
import { useStore } from '../engine/store';
import { Drawer, Modal, Row, Seg, Slider, Switch } from './controls';
import { deviceSummary } from './DevicePill';
import { ImportDialog } from './ImportDialog';
import { PhoneMenu } from './PhoneMenu';

const close = () => app.ui.set({ panel: null });

function MenuPanel() {
  const ui = useStore(app.ui);
  const { compact } = useStore(app.screen);
  if (compact && ui.screen === 'player') return <PhoneMenu onClose={close} />;
  return (
    <Modal onClose={close} className="menu">
      <div className="menu-list">
        <button className="btn primary" onClick={close}>
          Продолжить
          <kbd>Esc</kbd>
        </button>
        {ui.screen === 'player' && (
          <button className="btn" onClick={() => app.closeSong()}>
            Библиотека
          </button>
        )}
        <button className="btn" onClick={() => app.openPanel('settings')}>
          Настройки
        </button>
        <button className="btn" onClick={() => app.openPanel('device')}>
          Пианино и звук
        </button>
      </div>
    </Modal>
  );
}

function DevicePanel() {
  const midi = useStore(app.midi.state);
  const test = useStore(app.midi.test);
  const settings = useStore(app.settings);
  const sound = useStore(app.audio.status);
  const { text, dot } = deviceSummary(midi.status, midi.deviceName);
  const canRetry = midi.status === 'busy' || midi.status === 'denied' || midi.status === 'error' || midi.status === 'no-device';
  const hasOut = midi.status === 'connected' && !!midi.outputId;
  return (
    <Drawer title="Пианино и звук" onClose={close}>
      <div className="section">
        <div className="device-status">
          <span className={`dot ${dot}`} />
          <b>{text}</b>
          {canRetry && (
            <button className="btn small" onClick={() => void app.midi.retry()}>
              Повторить
            </button>
          )}
        </div>
        {midi.error && <div className="note-box err">{midi.error}</div>}
        {midi.status === 'no-device' && (
          <div className="note-box">
            Подключите пианино кабелем USB (разъём USB TO HOST) и включите его. Оно появится здесь само, перезагружать страницу не нужно. Пока можно играть на клавиатуре компьютера или мышкой.
          </div>
        )}
      </div>

      {(midi.inputs.length > 0 || midi.outputs.length > 0) && (
        <div className="section">
          <h3>Устройство</h3>
          <Row name="Клавиши" hint="Откуда приходят нажатия">
            <select value={midi.inputId ?? ''} onChange={(e) => app.midi.selectInput(e.target.value)}>
              {midi.inputId === null && <option value="">Не выбрано</option>}
              {midi.inputs.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Row>
          <Row name="Звук на пианино" hint="Куда отправлять демо и вторую руку">
            <select value={midi.outputId ?? ''} onChange={(e) => app.midi.selectOutput(e.target.value || null)}>
              <option value="">Не использовать</option>
              {midi.outputs.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Row>
        </div>
      )}

      <div className="section">
        <h3>Проверка</h3>
        <div className="test-row">
          <div className="test-note">{test.last ? pitchLabel(test.last.midi) : '-'}</div>
          <div className="test-text">
            {midi.status === 'connected'
              ? test.last
                ? `Последняя клавиша: ${noteName(test.last.midi, 'solfege')}, сила ${test.last.vel}`
                : 'Нажмите любую клавишу на пианино: она появится здесь и загорится на экранной клавиатуре.'
              : 'Когда пианино подключится, нажатия будут видны здесь.'}
          </div>
        </div>
        <div className="btn-row">
          <button className="btn small" onClick={() => app.testSound('computer')}>
            Звук компьютера
          </button>
          <button className="btn small" disabled={!hasOut} onClick={() => app.testSound('piano')}>
            Звук пианино
          </button>
        </div>
      </div>

      <div className="section">
        <h3>Звук</h3>
        <Row name="Демо и вторая рука" hint="Ваши ноты всегда звучат только из пианино">
          <Seg
            label="Выход звука"
            value={settings.output}
            options={[
              ['computer', 'Компьютер'],
              ['piano', 'Пианино', !hasOut],
            ]}
            onChange={(v) => app.updateSettings({ output: v })}
          />
        </Row>
        <Row name="Метроном">
          <Seg
            label="Выход метронома"
            value={settings.clickOutput}
            options={[
              ['computer', 'Компьютер'],
              ['piano', 'Пианино', !hasOut],
            ]}
            onChange={(v) => app.updateSettings({ clickOutput: v })}
          />
        </Row>
        <Row name="Громкость">
          <Slider label="Громкость" value={settings.volume} min={0} max={1} step={0.05} format={formatPct} onChange={(v) => app.updateSettings({ volume: v })} />
        </Row>
        <Row name="Громкость метронома">
          <Slider label="Громкость метронома" value={settings.clickVolume} min={0} max={1} step={0.05} format={formatPct} onChange={(v) => app.updateSettings({ clickVolume: v })} />
        </Row>
        {sound.sound === 'loading' && <div className="note-box">Загружаю звук рояля...</div>}
        {sound.sound === 'fallback' && <div className="note-box">Звук рояля не загрузился (нет сети?), пока играет простой синтезатор.</div>}
      </div>

      <div className="section">
        <h3>Задержка</h3>
        <Calibrator />
        <Row name="Поправка" hint="Если ровная игра засчитывается как «поздно», прибавьте">
          <Slider
            label="Поправка задержки"
            value={settings.latencyMs}
            min={-60}
            max={160}
            step={5}
            format={(v) => `${v} мс`}
            onChange={(v) => app.updateSettings({ latencyMs: v })}
          />
        </Row>
      </div>
    </Drawer>
  );
}

function SettingsPanel() {
  const s = useStore(app.settings);
  const midi = useStore(app.midi.state);
  const { compact } = useStore(app.screen);
  const set = app.updateSettings.bind(app);
  return (
    <Drawer title="Настройки" onClose={close}>
      <div className="section">
        <h3>Вид</h3>
        <Row name="Тема">
          <Seg
            value={s.theme}
            options={[
              ['dark', 'Тёмная'],
              ['light', 'Светлая'],
            ]}
            onChange={(v) => set({ theme: v })}
          />
        </Row>
        <Row name="Названия нот" hint="На клавишах и на нотах">
          <Seg<NameStyle>
            value={s.names}
            options={[
              ['off', 'Нет'],
              ['latin', 'C D E'],
              ['solfege', 'До Ре Ми'],
            ]}
            onChange={(v) => set({ names: v })}
          />
        </Row>
        <Row name="Аппликатура" hint="Номера пальцев, если они есть в нотах">
          <Switch label="Аппликатура" on={s.fingers} onChange={(v) => set({ fingers: v })} />
        </Row>
        <Row name="Педаль" hint="Полоса и значок педали">
          <Switch label="Педаль" on={s.pedal} onChange={(v) => set({ pedal: v })} />
        </Row>
        <Row name="Клавиатура">
          <Seg
            value={s.fullKeyboard ? 1 : 0}
            options={[
              [0, compact ? 'Только нужные' : 'Диапазон песни'],
              [1, 'Все 88 клавиш'],
            ]}
            onChange={(v) => set({ fullKeyboard: v === 1 })}
          />
        </Row>
        <Row name="Видно вперёд" hint="Сколько секунд нот над клавиатурой">
          <Slider
            label="Видно вперёд"
            value={compact ? s.lookaheadPhone : s.lookahead}
            min={1}
            max={6}
            step={0.5}
            format={(v) => `${v} с`}
            onChange={(v) => set(compact ? { lookaheadPhone: v } : { lookahead: v })}
          />
        </Row>
      </div>

      <div className="section">
        <h3>Учёба по кускам</h3>
        <Row name="Размер куска">
          <Seg<ChunkSize>
            value={s.chunkSize}
            options={[
              [0, 'Авто'],
              [2, '2 такта'],
              [3, '3'],
              [4, '4'],
            ]}
            onChange={(v) => set({ chunkSize: v })}
          />
        </Row>
        <Row name="Чистых повторов подряд" hint="Чтобы кусок считался выученным">
          <Seg
            value={s.passes}
            options={[
              [1, '1'],
              [2, '2'],
              [3, '3'],
              [4, '4'],
              [5, '5'],
            ]}
            onChange={(v) => set({ passes: v })}
          />
        </Row>
        <Row name="Чистый проход" hint="Точность не ниже">
          <Slider label="Порог точности" value={s.threshold} min={0.75} max={1} step={0.05} format={formatPct} onChange={(v) => set({ threshold: v })} />
        </Row>
        <Row name="Стартовый темп">
          <Slider label="Стартовый темп" value={s.startTempo} min={0.4} max={1} step={0.05} format={formatPct} onChange={(v) => set({ startTempo: v })} />
        </Row>
        <Row name="Шаг автотемпа" hint="Прибавка после чистого прохода">
          <Seg
            value={s.tempoStep}
            options={[
              [0.05, '5%'],
              [0.1, '10%'],
            ]}
            onChange={(v) => set({ tempoStep: v })}
          />
        </Row>
        <Row name="Строгость ритма" hint="Окно «вовремя» в режиме «В темпе»">
          <Seg<Strictness>
            value={s.strictness}
            options={[
              ['lenient', 'Мягко ±120'],
              ['normal', 'Обычно ±80'],
              ['strict', 'Строго ±50'],
            ]}
            onChange={(v) => set({ strictness: v })}
          />
        </Row>
        <Row name="Повторы в песне" hint="Показывать, где кусок уже был и где ещё будет, отдельно по рукам">
          <Switch label="Повторы в песне" on={s.repeats} onChange={(v) => set({ repeats: v })} />
        </Row>
      </div>

      <div className="section">
        <h3>Игра</h3>
        <Row name="Вторая рука" hint="Когда учите одну руку">
          <Seg
            value={s.otherHand}
            options={[
              ['computer', 'Играет компьютер'],
              ['mute', 'Молчит'],
            ]}
            onChange={(v) => set({ otherHand: v })}
          />
        </Row>
        <Row name="Метроном">
          <Switch label="Метроном" on={s.metronome} onChange={(v) => set({ metronome: v })} />
        </Row>
        <Row name="Отсчёт" hint={compact ? 'Только у кнопок «заново» и «в начало куска»' : 'Только по клавише R. Пробел играет сразу'}>
          <Switch label="Отсчёт" on={s.countIn} onChange={(v) => set({ countIn: v })} />
        </Row>
        <Row name="Управление с пианино" hint="A0 заново, A♯0 пауза, B0 дальше, если эти клавиши не нужны в песне">
          <Switch label="Управление с пианино" on={s.pianoControl} onChange={(v) => set({ pianoControl: v })} />
        </Row>
      </div>

      <div className="section">
        <h3>Звук и задержка</h3>
        <Row name="Громкость">
          <Slider label="Громкость" value={s.volume} min={0} max={1} step={0.05} format={formatPct} onChange={(v) => set({ volume: v })} />
        </Row>
        <Row name="Демо и вторая рука">
          <Seg
            value={s.output}
            options={[
              ['computer', 'Компьютер'],
              ['piano', 'Пианино', !(midi.status === 'connected' && midi.outputId)],
            ]}
            onChange={(v) => set({ output: v })}
          />
        </Row>
        <Row name="Задержка" hint={`Поправка ${s.latencyMs} мс`}>
          <button className="btn small" onClick={() => app.openPanel('device')}>
            Пианино и звук
          </button>
        </Row>
      </div>
    </Drawer>
  );
}

function ChunkEditor() {
  const view = useStore(app.view);
  const { data } = useStore(app.progress);
  const settings = useStore(app.settings);
  const song = app.session.song;
  if (!song) return null;
  const total = song.measures.length - 1;
  const b = view.boundaries;
  const ranges = chunkRanges(b, total);
  const set = (next: number[]) => app.setBoundaries(next);
  const label = (a: number, z: number) => (z - a === 1 ? `такт ${measureLabel(song, a)}` : `такты ${measureLabel(song, a)}-${measureLabel(song, z - 1)}`);
  return (
    <Modal title="Куски" onClose={close} className="chunks-modal">
      <div className="body">
        <div className="note-box">Нажмите на такт, чтобы начать с него новый кусок или убрать границу. Прогресс кусков, у которых такты не изменились, сохранится.</div>
        <div className="measure-strip">
          {Array.from({ length: total }, (_, m) => (
            <button
              key={m}
              className={`mcell ${chunkIndexAt(b, m) % 2 ? 'alt' : ''} ${b.includes(m) ? 'start' : ''}`}
              disabled={m === 0}
              onClick={() => set(toggleBoundary(b, m, total))}
              title={b.includes(m) ? 'Убрать границу' : 'Начать здесь новый кусок'}
            >
              {measureLabel(song, m)}
            </button>
          ))}
        </div>
        <div className="section">
          {ranges.map(([a, z], i) => {
            const learned = !!data?.units[`chunk:${a}-${z}`]?.learned;
            return (
              <div className="row" key={a}>
                <div className="name">
                  <span>
                    Кусок {i + 1}
                    {learned && <span className="tag">выучен</span>}
                  </span>
                  <small>{label(a, z)}</small>
                </div>
                <div className="ctl">
                  {i > 0 && (
                    <>
                      <button className="btn small" title="Начать кусок на такт раньше" onClick={() => set(moveBoundary(b, i, -1, total))}>
                        ‹
                      </button>
                      <button className="btn small" title="Начать кусок на такт позже" onClick={() => set(moveBoundary(b, i, 1, total))}>
                        ›
                      </button>
                    </>
                  )}
                  <button className="btn small" disabled={z - a < 2} onClick={() => set(splitChunk(b, i, total))}>
                    Разделить
                  </button>
                  <button className="btn small" disabled={i === ranges.length - 1} onClick={() => set(mergeWithNext(b, i))}>
                    Слить со следующим
                  </button>
                </div>
              </div>
            );
          })}
        </div>
        <div className="section">
          <Row name="Нарезать заново" hint={data?.boundaries ? 'Сейчас границы заданы вручную' : 'Сейчас нарезка по настройкам'}>
            <Seg<number>
              value={data?.boundaries ? -1 : settings.chunkSize}
              options={[
                [0, 'Авто'],
                [2, 'По 2'],
                [3, 'По 3'],
                [4, 'По 4'],
              ]}
              onChange={(size) => set(autoChunks(song, size as ChunkSize))}
            />
            <button className="btn small" disabled={!data?.boundaries} onClick={() => app.setBoundaries(null)}>
              Сбросить
            </button>
          </Row>
        </div>
      </div>
    </Modal>
  );
}

function Calibrator() {
  const st = useStore(app.calibration.state);
  useEffect(() => () => app.calibration.reset(), []);
  const running = st.phase === 'lead' || st.phase === 'run';
  const value = st.result === null ? 0 : Math.max(-60, Math.min(160, Math.round(st.result / 5) * 5));
  return (
    <div className={`calib ${running ? 'running' : ''}`}>
      <div className="calib-beats" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => (
          <i key={i} className={running && st.beat >= 0 && st.beat % 4 === i ? (st.phase === 'lead' ? 'on lead' : 'on') : ''} />
        ))}
      </div>
      <div className="calib-text">
        {st.phase === 'idle' && 'Калибровка: компьютер щёлкает ровно. После четырёх щелчков нажимайте любую клавишу в такт, 16 раз.'}
        {st.phase === 'lead' && 'Слушайте темп...'}
        {st.phase === 'run' && `Нажимайте в такт · ${st.hits} из ${CAL_COUNT}`}
        {st.phase === 'done' &&
          (st.result === null
            ? 'Слишком мало ровных нажатий. Попробуйте ещё раз.'
            : `Вы нажимаете в среднем на ${Math.abs(st.result)} мс ${st.result >= 0 ? 'позже' : 'раньше'} щелчка, разброс ±${st.spread} мс.`)}
      </div>
      <div className="btn-row">
        {running ? (
          <button className="btn small" onClick={() => app.calibration.stop()}>
            Остановить
          </button>
        ) : (
          <>
            {st.phase === 'done' && st.result !== null && (
              <button
                className="btn small primary"
                onClick={() => {
                  app.updateSettings({ latencyMs: value });
                  app.calibration.reset();
                  app.toast(`Поправка задержки: ${value} мс`);
                }}
              >
                Применить {value} мс
              </button>
            )}
            <button className="btn small" onClick={() => app.calibration.start()}>
              {st.phase === 'done' ? 'Ещё раз' : 'Начать калибровку'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

export function Panels() {
  const { panel } = useStore(app.ui);
  if (panel === 'import') return <ImportDialog />;
  if (panel === 'chunks') return <ChunkEditor />;
  if (panel === 'menu') return <MenuPanel />;
  if (panel === 'device') return <DevicePanel />;
  if (panel === 'settings') return <SettingsPanel />;
  return null;
}
