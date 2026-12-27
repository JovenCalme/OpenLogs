import { useEffect, useState } from 'react';
import { classIcon, classTokenFor, spellIcon } from '../../icons';
import { GameIcon, MonogramTile } from '../GameIcon';
import { classColor } from '../overview/players';
import { api } from '../../api/client';
import type { RaidBuffEvidence } from '../../api/types';
import { formatDuration, formatPercent } from '../../i18n/format';
import { isChinese as zh, localizeChinese, t } from '../../i18n/i18n';
import { foreverBuffAlternatives, foreverBuffRules, type BuffRule } from './foreverBuffRules';
import { retailBuffRules } from './retailBuffRules';
import { analyzeBuffs, type BuffAnalysis, type BuffRow } from './raidBuffCoverage';

const buffText = (chinese: string, english: string) => zh ? localizeChinese(chinese) : english;
const classes = () => zh
  ? ['', '战士', '圣骑士', '猎人', '潜行者', '牧师', '死亡骑士', '萨满祭司', '法师', '术士', '武僧', '德鲁伊', '恶魔猎手', '唤魔师']
  : ['', 'Warrior', 'Paladin', 'Hunter', 'Rogue', 'Priest', 'Death Knight', 'Shaman', 'Mage', 'Warlock', 'Monk', 'Druid', 'Demon Hunter', 'Evoker'];
const label = (rule: BuffRule) => zh ? localizeChinese(rule.zh) : rule.en;
const pct = (ratio: number | null) => ratio == null ? '—' : formatPercent(Math.round(ratio * 1000) / 10);
function Identity({ name, id }: { name: string; id?: number | null }) {
  return <span className="buff-identity" style={{ color: id ? classColor(classTokenFor(id)) : undefined }}>
    {id ? <GameIcon icon={classIcon(id)} size={16} name={name} /> : <MonogramTile name={name} size={16} />}
    {name}
  </span>;
}

function members(data: BuffAnalysis, list: string[], limit = list.length) {
  if (!list.length) return null;
  return list.slice(0, limit).map(name => <Identity key={name} name={name} id={data.playerClasses.get(name)} />);
}

function providers(rule: BuffRule) {
  return rule.providers.map(id => <Identity key={id} id={id} name={localizeChinese(classes()[id])} />);
}

function spellTip({ rule, spellId }: BuffRow) {
  return { 'data-spell-id': spellId, 'data-spell-name': label(rule), 'data-spell-context': rule.weaponImbue ? (buffText('武器强化', 'Weapon imbue')) : localizeChinese(scope()[rule.scope]) };
}

function EffectIcon({ row: { rule, spellId }, size = 30 }: { row: BuffRow; size?: number }) {
  return <GameIcon icon={spellIcon(spellId)} name={label(rule)} size={size}
    fallbackIcon={rule.castIds?.length ? spellIcon(rule.ids[0]) : classIcon(rule.providers[0])} />;
}
const scope = () => zh ? { party: '小队增益', raid: '团队增益', boss: '首领减益' }
  : { party: 'Party buff', raid: 'Raid buff', boss: 'Boss debuff' };

function advice(row: BuffRow, data: BuffAnalysis) {
  const { rule, sources, candidates, ratio, targets, share, partyPair, absent } = row;
  const who = members(data, sources.length ? sources : candidates, 1);
  const target = targets.find(t => t.covered < t.eligible * .9)?.name;
  if (rule.weaponImbue && ratio == null) {
    if (row.observed) return buffText('有使用记录，无法计算覆盖率。', 'Use recorded. Uptime unknown.');
    const other = data.rows.find(r => r !== row && row.altKeys.includes(r.rule.key) && r.observed);
    if (other) return zh ? localizeChinese(`已记录${label(other.rule)}，无需重复补。`) : `${label(other.rule)} recorded. No duplicate needed.`;
    return buffText('没有持续光环记录，不判断缺失。', 'No aura evidence. No gap inferred.');
  }
  if (rule.castOnly) return row.observed
    ? (zh ? <>{localizeChinese('建议让 ')}{who}{localizeChinese(' 和治疗同队。')}</> : <>Group {who} with healers.</>)
    : (buffText('没看到施放记录。', 'No cast recorded.'));
  if (ratio == null) return row.observed
    ? (buffText('放过技能，无法确认谁吃到了。', 'Cast seen, recipients unknown.'))
    : (buffText('记录不足，无法计算。', 'Insufficient evidence.'));
  if (row.substitute != null && row.substitute >= .9)
    return buffText('已有同类效果，不用重复补。', 'Covered by an alternative.');
  if (row.stackEvidence && rule.maxStacks && ratio > .8 && row.maxed < row.covered * .7)
    return zh ? localizeChinese(`开场尽快叠满 ${rule.maxStacks} 层，转火后记得补。`) : `Build ${rule.maxStacks} stacks at pull and after swaps.`;
  if (ratio >= .95 && !target) return buffText('保持即可。', 'Keep this assignment.');
  if (share != null && share < .1 && rule.scope === 'boss')
    return buffText('受益的伤害占比小，不用为此换人。', 'Low damage share. No swap needed.');
  if (rule.optional && rule.schools?.length && rule.benefit === 'defense')
    return buffText('对应属性伤害高时再补。', 'Use for heavy damage of this school.');
  if (data.plans.singlePaladin && ['wisdom', 'might', 'judgementCrusader'].includes(rule.key))
    return buffText('只有一名骑士，先保王者和智慧审判。', 'Prioritize Kings and Judgement of Wisdom.');
  if (data.plans.singleShaman && ['grace', 'flametongue', 'windfury'].includes(rule.key))
    return data.plans.needsWindfury ? (buffText('只有一名萨满，近战优先风怒。', 'Prioritize Windfury for melee.'))
      : (buffText('可搭配风之优雅和火舌。', 'Pair Grace of Air with Flametongue.'));
  if (data.plans.curse && ['recklessness','elements'].includes(rule.key))
    return data.plans.curse === 'recklessness' ? (buffText('物理伤害多，缺破甲时可换鲁莽诅咒。', 'Physical-heavy raid. Consider Recklessness if armor reduction is missing.'))
      : (buffText('只有一名术士，优先元素诅咒。', 'Prioritize Curse of the Elements.'));
  if (row.altKeys.length && !ratio) {
    const options = data.rows.filter(r => row.altKeys.includes(r.rule.key)).map(r => label(r.rule)).join(zh ? '、' : ' / ');
    return zh ? localizeChinese(`${options}，补一种就行。`) : `Choose one of ${options}.`;
  }
  if (absent === data.pulls) return zh ? <>{localizeChinese('队里没看到')}{providers(rule)}，{rule.optional ? localizeChinese('按需补位') : localizeChinese('可考虑补一名')}。</> :
    <>No {providers(rule)} seen. {rule.optional ? 'Optional.' : 'Consider adding one.'}</>;
  if (absent) return zh ? localizeChinese(`${absent} 场缺人，换人时记得交接。`) : `Check assignments after substitutions in ${absent} pulls.`;
  if (partyPair && row.covered) return zh ? <>{localizeChinese('确认 ')}{members(data, [partyPair[0]])}{localizeChinese(' 和 ')}{members(data, [partyPair[1]])}{localizeChinese(' 同队并靠近。')}</> :
    <>Check group and range for {members(data, partyPair)}.</>;
  if (!ratio && rule.key === 'bloodpact') return zh ? <>{localizeChinese('请 ')}{who}{localizeChinese(' 带小鬼，优先和坦克同队。')}</> :
    <>Ask {who} to use an imp and group with tanks.</>;
  if (!ratio && sources.length) return zh ? <>{who}{localizeChinese(' 放过技能，请检查目标。')}</> : <>Check the target of {who}’s cast.</>;
  if (rule.optional && ratio < .9 && rule.scope === 'boss') return buffText('需要时再补。', 'Refresh only if needed.');
  if (!ratio && rule.optional) return buffText('按需选择，不必强求。', 'Use if needed.');
  if (rule.scope === 'boss') return zh ? <>{who || providers(rule)}{localizeChinese(' 记得给 ')}{target || localizeChinese('首领')}{localizeChinese(' 补减益。')}</> :
    <>{who || providers(rule)} should refresh on {target || 'the boss'}.</>;
  if (rule.scope === 'party') return buffText('把需要这个增益的人放在同一队。', 'Group recipients with the provider.');
  if (!ratio) return zh ? <>{localizeChinese('请 ')}{who || providers(rule)}{localizeChinese(' 开打前补齐。')}</> : <>Ask {who || providers(rule)} to buff before the pull.</>;
  return zh ? <>{localizeChinese('请 ')}{who || providers(rule)}{localizeChinese(' 给 ')}{target ? members(data, [target]) : localizeChinese('队友')}{localizeChinese(' 补上。')}</> :
    <>Ask {who || providers(rule)} to rebuff {target ? members(data, [target]) : 'the raid'}.</>;
}

function status(row: BuffRow) {
  const { rule, ratio, share, substitute, partyPair } = row;
  if (rule.weaponImbue && ratio == null) return row.observed ? ['group', buffText('已使用', 'Used')] : ['neutral', buffText('不计覆盖', 'Unrated')];
  if (ratio == null) return ['neutral', buffText('数据不足', 'Unknown')];
  if (substitute != null && substitute >= .9) return ['ok', buffText('已有替代', 'Alternative')];
  if (ratio >= .95 && row.targets.every(t => t.covered >= t.eligible * .9)) return ['ok', buffText('覆盖稳定', 'Stable')];
  if (partyPair && row.covered) return ['group', buffText('检查分组', 'Grouping')];
  if (share != null && share < .1 && rule.scope === 'boss') return ['neutral', buffText('可暂缓', 'Defer')];
  if (rule.optional) return ['neutral', buffText('可选', 'Optional')];
  if (row.absent && !row.candidates.length) return ['urgent', buffText('缺少职业', 'Missing class')];
  if (!ratio) return ['urgent', buffText('未见覆盖', 'Unobserved')];
  return ['check', buffText('检查覆盖', 'Check uptime')];
}

function Coverage({ row, data }: { row: BuffRow; data: BuffAnalysis }) {
  const { rule, ratio, eligible, targets, sources, candidates, share } = row;
  const [tone, state] = status(row);
  return <details className="buff-line" data-tone={tone}>
    <summary>
      <span className="buff-effect" {...spellTip(row)}><EffectIcon row={row} />
        <span><strong>{label(rule)}</strong><small>{rule.weaponImbue ? (buffText('武器强化', 'Weapon imbue')) : localizeChinese(scope()[rule.scope])}{rule.optional && tone !== 'neutral' && (buffText(' · 可选', ' · Optional'))}</small></span>
      </span>
      <span className="buff-badge">{state}</span>
      <span className="buff-uptime">
        <span className="buff-meter"><span style={{ width: (ratio ?? 0) * 100 + '%' }} /></span>
        <b className="num">{row.estimated && '≈'}{pct(ratio)}</b>
      </span>
      <span className="buff-advice">{advice(row, data)}</span>
    </summary>
    <div className="buff-extra">
      <div className="buff-detail">
        <span><small>{buffText('提供职业', 'Class')}</small>{providers(rule)}</span>
        <span><small>{buffText('实际来源', 'Observed sources')}</small>{members(data, sources) ?? '—'}</span>
        {!!candidates.length && <span><small>{buffText('可提供成员', 'Candidates')}</small>{members(data, candidates)}</span>}
        {share != null && <span><small>{buffText('相关伤害', 'Relevant damage')}</small><b>{pct(share)}</b></span>}
        {row.stackEvidence && rule.maxStacks && eligible > 0 && <span><small>{rule.maxStacks}{buffText(' 层覆盖', ' stacks')}</small>{pct(row.maxed / eligible)}</span>}
      </div>
      {ratio != null && <div className="buff-targets">{targets.map(t => {
        const value = t.covered / t.eligible;
        return <div key={t.name} data-tone={value >= .95 ? 'ok' : value === 0 ? 'urgent' : 'check'}>
          {rule.scope === 'boss' ? <strong>{t.name}</strong> : members(data, [t.name])}
          <b className="num">{t.estimated && '≈'}{pct(value)}</b>
          <small>{formatDuration(t.covered)} / {formatDuration(t.eligible)}</small>
        </div>;
      })}</div>}
    </div>
  </details>;
}

function Summary({ data }: { data: BuffAnalysis }) {
  const { damage, total, rows } = data;
  const priority = rows.filter(r => r.priority > .05 && !(r.rule.key === 'elements' && data.plans.curse === 'recklessness') && !r.rule.optional && r.substitute == null && r.rule.scope !== 'party');
  const focus = priority.find(r => r.share != null && r.share >= .1 && status(r)[0] !== 'ok');
  const pair = rows.find(r => r.partyPair && r.covered > 0 && r.absent === 0);
  const low = rows.find(r => !r.substitute && r.share != null && r.share < .1 && r.ratio != null && r.ratio < .9 && !r.rule.optional && r.rule.scope === 'boss');
  // Surface different assignments first, keeping each raw effect available below.
  const featured: BuffRow[] = [];
  for (const row of rows) {
    if (featured.length === 4) break;
    if (!featured.some(item => row.altKeys.includes(item.rule.key))) featured.push(row);
  }
  const remaining = rows.filter(r => !featured.includes(r));
  return <>
    <div className="buff-overview">
      <div className="buff-mix">
        <span>{zh ? localizeChinese(`共 ${data.pulls} 场`) : `Pulls ${data.pulls}`}</span>
        {([['physical', buffText('物理', 'Physical')], ['spell', buffText('法术', 'Magic')], ['other', buffText('混合或未知', 'Mixed or unknown')]] as const)
          .map(([key, title]) => <span key={key} className={key}>{title} <strong>{pct(total ? damage[key] / total : null)}</strong></span>)}
      </div>
      <details className="buff-method">
        <summary>{buffText('统计说明', 'Method')}</summary>
    <p className="muted">{zh ? localizeChinese('按成员存活或首领在场的时间统计，重叠只算一次。0% 表示日志没记录到。小队增益按全团统计，组号需自行确认。相关伤害不足 10% 时可暂缓补减益。') :
      'Weighted by eligible alive time or damaged boss presence, merging overlaps across pulls. Party effects show raid reach. Missing initial auras may understate coverage. 0% means unobserved. Below 10% relevant damage, consider deprioritizing the related debuff. Damage mix is not performance.'}</p>
    {rows.some(r => r.estimated) && <p className="muted">{zh ? localizeChinese('≈ 表示按战前记录估算，死亡或移除时截止。') :
      '≈ Includes carryover estimated from a pre-pull application or refresh, capped at expiry, death or removal.'}</p>}
      </details>
    </div>
    <div className="buff-highlights">
      {focus && <div data-tone="urgent" {...spellTip(focus)} tabIndex={0}>
        <EffectIcon row={focus} size={36} />
        <div><span className="buff-badge">{buffText('优先检查', 'Priority')}</span> <strong>{label(focus.rule)}</strong>
          <p>{buffText('覆盖率 ', 'Uptime ')}<b>{focus.estimated && '≈'}{pct(focus.ratio)}</b> · {buffText('相关伤害 ', 'Relevant damage ')}{pct(focus.share)}</p>
        </div>
      </div>}
      {pair && <div data-tone="group" {...spellTip(pair)} tabIndex={0}>
        <EffectIcon row={pair} size={36} />
        <div><span className="buff-badge">{buffText('核对分组', 'Grouping')}</span> <strong>{label(pair.rule)}</strong>
          <p>{members(data, pair.partyPair!)} {buffText('确认是否同队', 'Check group and range')}</p>
        </div>
      </div>}
      {low && <div data-tone="neutral" {...spellTip(low)} tabIndex={0}>
        <EffectIcon row={low} size={36} />
        <div><span className="buff-badge">{buffText('可暂缓', 'Defer')}</span> <strong>{label(low.rule)}</strong>
          <p>{buffText('相关伤害仅占 ', 'Relevant damage only ')}<b>{pct(low.share)}</b>{buffText('，不用换人', '')}</p>
        </div>
      </div>}
    </div>
    <div className="buff-columns" aria-hidden="true">
      {(zh ? [localizeChinese('技能与范围'),localizeChinese('诊断'),localizeChinese('覆盖率'),localizeChinese('调整建议')] : ['Effect & scope','Status','Uptime','Recommendation']).map(h => <span key={h}>{h}</span>)}
    </div>
    {featured.map(row => <Coverage key={row.rule.key} row={row} data={data} />)}
    {remaining.length > 0 && <details className="diagnosis-disclosure buff-more">
      <summary>{buffText('查看其余增益与减益', 'Show remaining buffs and debuffs')} ({remaining.length})</summary>
      {remaining.map(row => <Coverage key={row.rule.key} row={row} data={data} />)}
    </details>}
  </>;
}

export function RaidBuffPanel({ logId, indices, game }: { logId: string; indices: string; game: 'forever' | 'retail' }) {
  const [data, setData] = useState<BuffAnalysis | null>();
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    async function load() {
      const rules = game === 'forever' ? foreverBuffRules : retailBuffRules;
      const spellIds = [...new Set(rules.flatMap(r => [...r.ids, ...(r.castIds ?? [])]))];
      const pulls: RaidBuffEvidence[] = [];
      for (const index of indices.split(',')) {
        if (!active) return;
        pulls.push(await api.raidBuffEvidence(logId, Number(index), spellIds));
      }
      if (active) setData(analyzeBuffs(pulls, rules, game === 'forever' ? foreverBuffAlternatives : []));
    }
    void load().catch(() => { if (active) setData(null); });
    return () => { active = false; };
  }, [logId, indices, game, retry]);
  return <section className="panel panel-pad raid-buffs" aria-labelledby="raid-buffs-title">
    <h3 className="h2" id="raid-buffs-title">{buffText('团队增益与减益', 'Raid buffs and debuffs')}</h3>
    {data === undefined ? <p role="status">{t('diagnosis.loadingGroupDamage')}</p> :
      data ? <Summary data={data} /> : <p role="status">{buffText('无法读取光环记录。', 'Aura evidence unavailable.')}
        <button type="button" className="btn" onClick={() => { setData(undefined); setRetry(retry + 1); }}>{t('diagnosis.retry')}</button></p>}
  </section>;
}
