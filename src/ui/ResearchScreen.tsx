import { useMemo, useState } from 'react';
import {
  AIRBASE_COST,
  AIRBASE_HP,
  AIRCRAFT_CAPACITY,
  AIRCRAFT_COST,
  FRAMES,
  MAX_UPGRADE_LEVEL,
  MODIFIERS,
  TRAP_DEFS,
  TRAP_ORDER,
  UPGRADE_INFO,
  WALL_COST,
  WALL_HP,
  WEAPONS,
} from '../sim/content';
import { formatCredits, formatNumber } from '../format';
import { IconArrowLeft, IconCheck, IconChevronRight, IconLock, IconResearch } from './icons';

interface ResearchStat {
  label: string;
  value: string;
}

interface ResearchEntry {
  id: string;
  name: string;
  kicker: string;
  summary: string;
  description: string;
  cost?: string;
  status: string;
  tags: string[];
  stats: ResearchStat[];
}

interface ResearchCategory {
  id: 'weapons' | 'upgrades' | 'payloads' | 'defences';
  name: string;
  blurb: string;
  entries: ResearchEntry[];
}

function pct(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function buildCatalog(): ResearchCategory[] {
  const weapons = Object.values(WEAPONS)
    .filter((w) => Boolean(w))
    .slice()
    .sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name))
    .map<ResearchEntry>((w) => {
      const innate = w.innateModifier ? MODIFIERS[w.innateModifier] : undefined;
      const tags: string[] = [];
      tags.push(w.canHitAir ? 'Air & ground' : 'Ground only');
      if (!w.requiresLos) tags.push('Arcs over walls');
      if (w.armorPen >= 0.3) tags.push(`${pct(w.armorPen)} armour pierce`);
      if (w.splash > 0) tags.push('Area blast');
      if (innate) tags.push(`Built-in ${innate.name}`);
      if (w.airSpecialist) tags.push('Aircraft system');
      const stats: ResearchStat[] = [
        { label: 'Damage', value: formatNumber(w.damage) },
        { label: 'Fire rate', value: `${w.fireRate}/s` },
        { label: 'Range', value: `${w.range}` },
        { label: 'Armour pierce', value: pct(w.armorPen) },
      ];
      if (w.splash > 0) stats.push({ label: 'Blast radius', value: `${w.splash}` });
      if (w.critChance > 0) stats.push({ label: 'Crit chance', value: pct(w.critChance) });
      return {
        id: `weapon-${w.id}`,
        name: w.name,
        kicker: w.techBand,
        summary: w.description,
        description: w.description,
        cost: formatCredits(w.cost),
        status: w.airSpecialist ? 'Requires the optional aircraft system' : 'Available for field research during a deployment',
        tags,
        stats,
      };
    });

  const upgradeEntries: ResearchEntry[] = (['damage', 'rate', 'range'] as const).map((key) => {
    const info = UPGRADE_INFO[key];
    return {
      id: `upgrade-${key}`,
      name: info.name,
      kicker: 'Turret field upgrade',
      summary: info.effect,
      description: `${info.effect}. Each turret can be upgraded up to ${MAX_UPGRADE_LEVEL} times in this discipline. Every level costs a larger share of that turret's total construction cost and applies to that turret alone.`,
      cost: 'Scales with turret cost',
      status: 'Purchased on an individual turret during a deployment',
      tags: [`+${Math.round(info.perLevel * 100)}% per level`, `Max level ${MAX_UPGRADE_LEVEL}`],
      stats: [
        { label: 'Bonus per level', value: `+${Math.round(info.perLevel * 100)}%` },
        { label: 'Maximum level', value: String(MAX_UPGRADE_LEVEL) },
        { label: 'Applies to', value: 'One turret' },
      ],
    };
  });

  const frameEntries: ResearchEntry[] = Object.values(FRAMES)
    .filter((f) => Boolean(f))
    .map((f) => ({
      id: `frame-${f.id}`,
      name: f.name,
      kicker: 'Turret chassis',
      summary: f.description,
      description: f.description,
      cost: formatCredits(f.cost),
      status: 'Chosen in the Turret Workshop or from a preset loadout',
      tags: ['Chassis', `Damage ×${f.damageMult.toFixed(2)}`, `Range ×${f.rangeMult.toFixed(2)}`],
      stats: [
        { label: 'Durability', value: `${formatNumber(f.hp)} HP` },
        { label: 'Damage', value: `×${f.damageMult.toFixed(2)}` },
        { label: 'Fire rate', value: `×${f.rateMult.toFixed(2)}` },
        { label: 'Range', value: `×${f.rangeMult.toFixed(2)}` },
        { label: 'Tracking', value: `${f.turnRate}/s` },
      ],
    }));

  const payloadEntries: ResearchEntry[] = Object.values(MODIFIERS)
    .filter((m) => Boolean(m))
    .sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name))
    .map((m) => {
      const tags: string[] = [];
      if (m.damageMult !== 1) tags.push(`${m.damageMult > 1 ? '+' : '−'}${Math.abs(Math.round((m.damageMult - 1) * 100))}% impact damage`);
      if (m.burnDps > 0) tags.push('Burn over time');
      if (m.slowFactor < 1) tags.push('Slows targets');
      if (tags.length === 0) tags.push('No elemental effect');
      const stats: ResearchStat[] = [{ label: 'Impact damage', value: `×${m.damageMult.toFixed(2)}` }];
      if (m.burnDps > 0) stats.push({ label: 'Burn', value: `${m.burnDps}/s for ${m.burnDuration}s` });
      if (m.slowFactor < 1) stats.push({ label: 'Slow', value: `${pct(m.slowFactor)} speed for ${m.slowDuration}s` });
      return {
        id: `payload-${m.id}`,
        name: m.name,
        kicker: 'Turret payload',
        summary: m.description,
        description: `${m.description} Payloads are fitted to a turret in the Turret Workshop. Weapons with a built-in payload always use that payload instead.`,
        cost: m.cost === 0 ? 'Included' : formatCredits(m.cost),
        status: 'Available in the Turret Workshop',
        tags,
        stats,
      };
    });

  const defenceEntries: ResearchEntry[] = [
    {
      id: 'defence-wall',
      name: 'Wall',
      kicker: 'Grid barrier',
      summary: 'A cheap barrier that shapes enemy routes and buys time for your turrets.',
      description:
        'Walls are aligned to grid cells and channel enemy movement. Only Null Saboteurs and, when the aircraft system is enabled, enemy bombers can damage them. Permanent construction must always leave at least one route from the frontier to the base.',
      cost: formatCredits(WALL_COST),
      status: 'Available in Build → Walls',
      tags: ['Channels routes', 'Grid aligned', 'Leaves a route open'],
      stats: [
        { label: 'Cost', value: formatCredits(WALL_COST) },
        { label: 'Durability', value: `${formatNumber(WALL_HP)} HP` },
        { label: 'Footprint', value: '1 × 1 cell' },
      ],
    },
    ...TRAP_ORDER.map((id) => TRAP_DEFS[id])
      .filter(Boolean)
      .map<ResearchEntry>((trap) => ({
        id: `defence-${trap.id}`,
        name: trap.name,
        kicker: 'Drivable trap',
        summary: trap.short,
        description: trap.description,
        cost: formatCredits(trap.cost),
        status: 'Available in Build → Traps',
        tags: trap.tags ?? [],
        stats: [
          { label: 'Cost', value: formatCredits(trap.cost) },
          { label: 'Durability', value: `${formatNumber(trap.hp)} HP` },
          { label: 'Upgradeable', value: trap.upgradeable ? 'Yes' : 'No' },
        ],
      })),
    {
      id: 'defence-airbase',
      name: 'Airbase',
      kicker: 'Aircraft installation',
      summary: 'Launches autonomous interceptors to defend the base and engage enemy bombers.',
      description:
        'The Airbase is an optional 4 × 3 installation that launches up to three autonomous interceptors. It is only available when the aircraft system is enabled in the deployment rules, and it also introduces enemy Vulture Bombers.',
      cost: formatCredits(AIRBASE_COST),
      status: 'Requires the optional aircraft system',
      tags: ['Aircraft system', `Up to ${AIRCRAFT_CAPACITY} interceptors`, 'Enables enemy bombers'],
      stats: [
        { label: 'Cost', value: formatCredits(AIRBASE_COST) },
        { label: 'Durability', value: `${formatNumber(AIRBASE_HP)} HP` },
        { label: 'Footprint', value: '4 × 3 cells' },
        { label: 'Interceptor', value: formatCredits(AIRCRAFT_COST) },
      ],
    },
  ];

  return [
    {
      id: 'weapons',
      name: 'Weapon systems',
      blurb: 'Turrets, chassis, payloads and defences that can be fielded on the frontier.',
      entries: weapons,
    },
    {
      id: 'upgrades',
      name: 'Field upgrades',
      blurb: 'Chassis options and the three per-turret upgrade lines.',
      entries: [...upgradeEntries, ...frameEntries],
    },
    {
      id: 'payloads',
      name: 'Payloads',
      blurb: 'Elemental loads fitted in the Turret Workshop.',
      entries: payloadEntries,
    },
    {
      id: 'defences',
      name: 'Defences',
      blurb: 'Walls, traps and the optional Airbase.',
      entries: defenceEntries,
    },
  ];
}

interface ResearchScreenProps {
  onBackToPlay: () => void;
}

export function ResearchScreen({ onBackToPlay }: ResearchScreenProps) {
  const catalog = useMemo(() => buildCatalog(), []);
  const [categoryId, setCategoryId] = useState<ResearchCategory['id']>('weapons');
  const [selectedId, setSelectedId] = useState<string>(() => catalog[0].entries[0]?.id ?? '');
  const category = catalog.find((c) => c.id === categoryId) ?? catalog[0];
  const entry = category.entries.find((e) => e.id === selectedId) ?? category.entries[0];

  const chooseCategory = (next: ResearchCategory): void => {
    setCategoryId(next.id);
    setSelectedId(next.entries[0]?.id ?? '');
  };

  return (
    <section className="scr scr-research" aria-labelledby="research-title">
      <header className="scr-head">
        <div>
          <p className="overline">Field archive</p>
          <h1 id="research-title">Research</h1>
          <p className="scr-lead">
            The frontier&apos;s weapons, field upgrades and defences. Research is purchased with credits during a deployment — use this archive to plan what to field next.
          </p>
        </div>
        <button type="button" className="scr-back" onClick={onBackToPlay}>
          <IconArrowLeft size={16} /> Return to Play
        </button>
      </header>

      <div className="research-layout">
        <div className="research-index">
          <div className="research-cats" role="group" aria-label="Research categories">
            {catalog.map((c) => {
              const active = c.id === category.id;
              return (
                <button key={c.id} type="button" className={`research-cat ${active ? 'selected' : ''}`} aria-pressed={active} onClick={() => chooseCategory(c)}>
                  <span>{c.name}</span>
                  <em>{c.entries.length}</em>
                </button>
              );
            })}
          </div>
          <p className="research-cat-blurb">{category.blurb}</p>

          <div className="research-list" role="group" aria-label={`${category.name} entries`}>
            {category.entries.map((item) => {
              const active = item.id === entry.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`research-item ${active ? 'selected' : ''}`}
                  aria-pressed={active}
                  onClick={() => setSelectedId(item.id)}
                >
                  <span className="research-item-main">
                    <b>{item.name}</b>
                    <em>{item.kicker}</em>
                  </span>
                  <span className="research-item-side">
                    {item.cost && <span>{item.cost}</span>}
                    <IconChevronRight size={15} aria-hidden="true" />
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <article className="research-detail" aria-live="polite">
          <div className="research-detail-top">
            <span className="research-glyph" aria-hidden="true">
              <IconResearch size={22} />
            </span>
            <div>
              <p className="overline">{category.name}</p>
              <h2>{entry.name}</h2>
              <p className="research-kicker">{entry.kicker}</p>
            </div>
          </div>

          <p className="research-summary">{entry.summary}</p>
          {entry.description !== entry.summary && <p className="research-description">{entry.description}</p>}

          {entry.tags.length > 0 && (
            <ul className="research-tags" aria-label="Characteristics">
              {entry.tags.map((tag) => (
                <li key={tag}>{tag}</li>
              ))}
            </ul>
          )}

          <dl className="research-stats">
            {entry.stats.map((stat) => (
              <div key={stat.label}>
                <dt>{stat.label}</dt>
                <dd>{stat.value}</dd>
              </div>
            ))}
          </dl>

          <div className="research-meta">
            {entry.cost && (
              <div>
                <span>Field cost</span>
                <b>{entry.cost}</b>
              </div>
            )}
            <div>
              <span>Availability</span>
              <b>{entry.status}</b>
            </div>
          </div>

          <div className="research-howto">
            <span className="research-howto-icon" aria-hidden="true">
              {/Requires/.test(entry.status) ? <IconLock size={16} /> : <IconCheck size={16} />}
            </span>
            <p>
              {/Requires/.test(entry.status)
                ? 'This technology is optional or unavailable under the default rules. Adjust the deployment rules in a Career briefing to enable it.'
                : 'Open Research during a deployment to spend credits on upgrades and new weapon systems, then return here whenever you want to plan your next unlock.'}
            </p>
          </div>
        </article>
      </div>
    </section>
  );
}
