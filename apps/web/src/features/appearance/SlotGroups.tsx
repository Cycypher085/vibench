import { Lamp } from '@/components/signals.tsx';
import { WorkflowPlate } from '@/components/workflow-state.tsx';
import { VerdictTag } from '@/features/submissions/verdict.tsx';
import type { AppearanceSettings } from '@/lib/api/types.ts';
import { LAMP_NOTE, SLOT_NAME, slotChanged } from '@/lib/appearance-page.ts';
import { LAMP_SLOTS, resolveScheme, type SignalSlot, VERDICT_SLOT, WORKFLOW_SLOT } from '@/lib/signal-scheme.ts';
import { type WorkflowType, workflowStateByType } from '@/lib/workflow-state.ts';
import { ColorButton, Row, RowsCard, Section } from './parts.tsx';

// The groups of the page that are one row per slot: the Agent's lamps, the workflow states and the
// verdicts. Each row's sample is the real thing (a lamp, a plate, a tag), in the page's colours, so
// it changes the moment a colour is picked.

interface GroupProps {
  settings: AppearanceSettings;
  onPick: (slot: SignalSlot) => void;
}

function Color({ settings, slot, onPick }: GroupProps & { slot: SignalSlot }) {
  return (
    <ColorButton
      slot={slot}
      hue={resolveScheme(settings).scheme[slot]}
      changed={slotChanged(settings, slot)}
      onPress={() => onPick(slot)}
    />
  );
}

/**
 * Agent 的灯: working, waiting on you, done, a fault; idle and off cannot be changed. An issue that
 * waits on you is lit in its category (待你处理的分类), not here: the hint says so.
 */
export function LampGroup(props: GroupProps) {
  return (
    <Section title="Agent 的灯" hint="会话列表、Issue、时间线和 herdr 的圆灯都跟着变。Issue 在等你时，它和主会话的灯用所属分类的颜色，见「待你处理的分类」。">
      <RowsCard label="Agent 的灯">
        {LAMP_SLOTS.map((slot) => (
          <Row key={slot}>
            <Lamp tone={slot} breathe={slot === 'work'} label={SLOT_NAME[slot]} />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-bold">{SLOT_NAME[slot]}</div>
              <div className="text-xs leading-snug text-muted-foreground">{LAMP_NOTE[slot]}</div>
            </div>
            <Color {...props} slot={slot} />
          </Row>
        ))}
        <Row className="min-h-11 gap-1.5">
          <Lamp tone="idle" size="sm" />
          <Lamp tone="off" size="sm" />
          <span className="ml-1 text-[0.8125rem] text-muted-foreground">草稿和空闲（白灯）、已停止（熄灭）不能改</span>
        </Row>
      </RowsCard>
    </Section>
  );
}

const WORKFLOW_TYPES = Object.keys(WORKFLOW_SLOT) as WorkflowType[];

/** 工作流状态: the seven, by type, each its plate as a sample. */
export function WorkflowGroup(props: GroupProps) {
  return (
    <Section title="工作流状态" hint="牌子前的方形色标和看板列头的色带。">
      <RowsCard label="工作流状态">
        {WORKFLOW_TYPES.map((type) => (
          <Row key={type}>
            <WorkflowPlate state={workflowStateByType(type)} />
            <Color {...props} slot={WORKFLOW_SLOT[type]} />
          </Row>
        ))}
      </RowsCard>
    </Section>
  );
}

const VERDICTS = Object.keys(VERDICT_SLOT) as (keyof typeof VERDICT_SLOT)[];

/** 验证结论: passed, did not pass, waiting on you, each its tag as a sample. */
export function VerdictGroup(props: GroupProps) {
  return (
    <Section title="验证结论">
      <RowsCard label="验证结论">
        {VERDICTS.map((verdict) => (
          <Row key={verdict}>
            <VerdictTag verdict={verdict} />
            <Color {...props} slot={VERDICT_SLOT[verdict]} />
          </Row>
        ))}
      </RowsCard>
    </Section>
  );
}
