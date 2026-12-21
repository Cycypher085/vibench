import { useState } from 'react';
import type { AgentEntry, CoordinatorMeta } from '@/lib/api/types.ts';
import { commandFailure } from '@/lib/coordinator-error.ts';
import {
  coordinatorModel,
  legacySettings,
  midwayChanges,
  overrideMark,
  readingHint,
  reloadedWords,
} from '@/lib/running-preference.ts';
import type { CoordinatorSession } from '@/lib/session-facts.ts';
import {
  ITEM_NAMES,
  modelRow,
  MESSAGES_OPTIONS,
  NOTIFY_OPTIONS,
  optionWords,
  READ_OPTIONS,
  startSource,
  type TwoOptions,
} from '@/lib/start-preference.ts';
import {
  ConfigNote,
  COORDINATOR_ABOUT,
  CoordinatorNote,
  Faults,
  FilePath,
  Group,
  Guidelines,
  GuidelinesNote,
  Hint,
  Line,
  ReadModel,
  Row,
  useNote,
  WorkerGroup,
  WorkerNote,
} from './preference.tsx';

/**
 * The settings a Coordinator runs on, read only: the same groups as the start options, with what differs from
 * the file in blue and since when. `session`: the one at work, to say what it does not follow yet; null
 * after an End.
 */
export function PreferenceSection({
  meta,
  switchRequested,
  session,
  entries,
  reload,
}: {
  meta: CoordinatorMeta;
  switchRequested?: boolean;
  session: CoordinatorSession | null;
  entries: AgentEntry[] | undefined;
  /** Reads the files again; gives the settings it took back. Not after an End. */
  reload?: () => Promise<string[]>;
}) {
  const { preference, routerMode, features } = meta;
  // Opened before there were config files: no settings of a file, or such settings with changes made on the way.
  const legacy = !preference?.files.length;
  const source = legacy ? null : startSource(preference, true);
  const overrides = preference?.overrides ?? [];
  const settings = preference ?? legacySettings(meta);
  const changes = midwayChanges(overrides, legacy);
  const mark = (path: string) => overrideMark(overrides, path);
  const about = useNote(
    '配置文件',
    <ConfigNote why={source?.why ?? ''}>
      改了文件，点「重新读取」才用上。Coordinator 的模型和读项目从它的下一条会话起生效，Worker
      的只影响之后新开的。开工时选的和你用「换个模型」选的会保留，中途改的会取消。
    </ConfigNote>,
  );
  const [result, setResult] = useState<{ text: string; failed: boolean } | null>(null);
  const [pending, setPending] = useState(false);
  const read = () => {
    setPending(true);
    setResult(null);
    reload!()
      .then(
        (dropped) =>
          setResult({
            text:
              legacy && !dropped.length
                ? '已改用配置文件'
                : reloadedWords(dropped, overrides, meta.defaults.router.model ?? ''),
            failed: false,
          }),
        (error: unknown) => setResult({ text: commandFailure('reload', error), failed: true }),
      )
      .finally(() => setPending(false));
  };
  const model = coordinatorModel(modelRow(settings.router.models), {
    session,
    switchRequested,
    mode: routerMode,
    mark: mark('router.models'),
    entries,
  });
  return (
    <section aria-label="配置">
      <Line
        acts={
          reload && (
            <button type="button" className="pf-link" disabled={pending} onClick={read}>
              {pending ? '正在读…' : legacy ? '改用配置文件' : '重新读取'}
            </button>
          )
        }
      >
        {source ? (
          <>
            {source.line} <FilePath path={source.path}>{about.button}</FilePath>
          </>
        ) : (
          '这是有配置文件之前开的，用的是当时的设置'
        )}
      </Line>
      {source && about.note}
      {result && (
        <p className={result.failed ? 'pf-say red' : 'pf-say'} role={result.failed ? 'alert' : 'status'}>
          {result.text}
        </p>
      )}
      {source && <Faults faults={source.faults} />}
      {changes && (
        <div className="pf-bar">
          <span>{changes}</span>
        </div>
      )}
      <Group
        name="Coordinator"
        about={COORDINATOR_ABOUT}
        note={<CoordinatorNote>想改的话，直接告诉 Coordinator。</CoordinatorNote>}
      >
        <Row name="模型">
          <ReadModel row={model.row} entries={entries} own={!!mark('router.models')} />
          <Hint words={[model.hint]} />
        </Row>
        <Setting
          name={ITEM_NAMES.read}
          options={READ_OPTIONS}
          value={routerMode === 'in-project'}
          own={!!mark('router.readProject')}
          hint={readingHint(routerMode, session, mark('router.readProject'))}
        />
        <Setting
          name={ITEM_NAMES.notify}
          options={NOTIFY_OPTIONS}
          value={features.notify_router}
          own={!!mark('router.notify')}
          hint={mark('router.notify')}
        />
        <Setting
          name={ITEM_NAMES.messages}
          options={MESSAGES_OPTIONS}
          value={features.worker_messages}
          own={!!mark('router.workerMessages')}
          hint={mark('router.workerMessages')}
        />
        {preference && (!legacy || preference.guidelines) && (
          <Guidelines
            text={preference.guidelines}
            mark={mark('guidelines')}
            note={
              <GuidelinesNote>想改的话，直接告诉 Coordinator：可以只改这一次，也可以让它写回配置文件。</GuidelinesNote>
            }
          />
        )}
      </Group>
      <WorkerGroup
        preference={settings}
        entries={entries}
        mark={mark}
        note={<WorkerNote>想换的话，直接告诉 Coordinator。只影响之后新开的 Worker，正在跑的不变。</WorkerNote>}
      />
    </section>
  );
}

function Setting({
  name,
  options,
  value,
  own,
  hint,
}: {
  name: string;
  options: TwoOptions;
  value: boolean;
  own: boolean;
  hint: string | undefined;
}) {
  return (
    <Row name={name}>
      <span className={own ? 'pf-own' : 'pf-value'}>{optionWords(options, value)}</span>
      <Hint words={[hint]} />
    </Row>
  );
}
