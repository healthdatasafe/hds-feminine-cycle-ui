import type {
  CellInput,
  HdsEventLike,
  MappingRuleFragment,
  Representation
} from './types.ts';
import { chartedStampOf, withStamp } from './chartStamp.ts';
import { fragmentOf, isPeakOption, mucusOptionOf, readNativeMucus, ruleKeyOf } from './mucusOption.ts';

/**
 * Optional behaviours for `composeCellInput`.
 *
 * `closestOption` is the host-supplied bridge to the data-model converter graph
 * (`hds-lib-js`'s `EuclidianDistanceEngine.fromVector(methodId, vector)`).
 * When present, mucus events whose `source.key` doesn't match the representation's
 * bound method are force-converted to the closest matching option in the bound
 * method — same engine bridges already use on ingest. Without it, or when it
 * finds none, an event of another method draws nothing.
 */
export interface ComposeOptions {
  closestOption?: (methodId: string, vector: any) => string | null | undefined;
  /**
   * Per-day context, set by the host from `peakNotation` (or the older
   * `detectFertilityWindow`). `isPeak` applies the spec's `peakMarker` config
   * (FEMM: dark-blue fill + center dot; Billings: 'X'; Creighton: 'P');
   * `peakCount` writes the count after the peak (1, 2, 3) as the cell's letter.
   * `isFertile` (a small center dot on FEMM-style cells) is not for
   * patient-facing views: HDS charts notation, not fertile days.
   * `inPeriod` (the host's period days, e.g. from hds-lib `cyclePhaseAt`): any
   * bleeding during the period is bleeding, so a spotting-band flow (0.08, 0.2)
   * reads as light there. Unset or false: spotting, as after the period.
   */
  dayContext?: {
    isPeak?: boolean;
    peakCount?: number;
    isFertile?: boolean;
    inPeriod?: boolean;
  };
}

/**
 * Reduce the HDS events on a given date to a single normalized CellInput.
 * Pure aside from the optional `closestOption` callback (which itself wraps a
 * pure engine call). A stamp charted on the day wins over the one drawn from its
 * observations, also with the peak mark or the count on it.
 */
export function composeCellInput (
  events: HdsEventLike[],
  rep: Representation,
  opts?: ComposeOptions
): CellInput {
  const observed = composeObservations(events, rep, opts);
  const charted = chartedStampOf(events, rep);
  if (!charted) return withDayContext(observed, rep, opts);
  return withStamp(withDayContext(withStamp(observed, charted, rep), rep, opts), charted, rep);
}

/** The peak mark, the count after it, or the fertile dot of the day, on a cell that draws something. */
function withDayContext (input: CellInput, rep: Representation, opts?: ComposeOptions): CellInput {
  if (input.empty) return input;
  if (opts?.dayContext?.isPeak) {
    return applyPeakMarker(input, rep);
  }
  if (opts?.dayContext?.peakCount != null) {
    return { ...input, letter: String(opts.dayContext.peakCount) };
  }
  if (opts?.dayContext?.isFertile) {
    return applyFertileMarker(input, rep);
  }
  return input;
}

/** The cell the day's observations draw by the method's rules, without the day's context. */
function composeObservations (
  events: HdsEventLike[],
  rep: Representation,
  opts?: ComposeOptions
): CellInput {
  if (events.length === 0) return { empty: true };

  const rolesByItem = new Map<string, string>();
  for (const c of rep.spec.consumes) rolesByItem.set(c.itemKey, c.role);

  const roleEvents = new Map<string, HdsEventLike[]>();
  for (const ev of events) {
    for (const sid of ev.streamIds) {
      const role = rolesByItem.get(sid);
      if (!role) continue;
      if (!roleEvents.has(role)) roleEvents.set(role, []);
      roleEvents.get(role)!.push(ev);
    }
  }

  if (roleEvents.size === 0) return { empty: true };

  const roleFragments = new Map<string, MappingRuleFragment>();
  let frequency: string | undefined;
  for (const [role, list] of roleEvents) {
    const rules = rep.spec.mappingRules[role];
    if (!rules) continue;
    const optionKey = pickOptionKey(role, list, rep, opts);
    const fragment = optionKey != null ? roleFragmentOf(rep, role, optionKey) : undefined;
    if (fragment) roleFragments.set(role, fragment);
    if (fragment && role === 'mucus') frequency = frequencyOf(list, rep, optionKey!);
  }

  if (roleFragments.size === 0) return { empty: true };

  const ordered = rep.spec.precedence.filter((r) => roleFragments.has(r));
  if (ordered.length === 0) return { empty: true };

  const result: CellInput = {};
  for (const role of ordered) {
    const frag = roleFragments.get(role)!;
    Object.assign(result, fragmentToInput(frag, rep));
    if (frag.baby === false) delete result.baby;
  }

  applyHalfSplit(result, ordered, roleFragments, rep);
  if (frequency && result.code != null && result.code === roleFragments.get('mucus')?.code) result.frequency = frequency;

  return result;
}

/**
 * The frequency of the last mucus record of the day recorded in the bound method with the code the cell shows
 * (`source.annotations.frequency`, Creighton X1, X2, X3, AD). Annotations belong to the method named by
 * `source.key`, so a record from another method, or converted, has none.
 */
function frequencyOf (list: HdsEventLike[], rep: Representation, optionKey: string): string | undefined {
  let found: string | undefined;
  for (const ev of list) {
    const source = ev.content?.source;
    if (source?.key !== rep.spec.boundMethod.methodId) continue;
    const f = source.annotations?.frequency;
    const native = readNativeMucus(source.sourceData);
    if (typeof f !== 'string' || !f || native == null) continue;
    if (ruleKeyOf(rep, 'mucus', String(native)) === optionKey) found = f;
  }
  return found;
}

function applyPeakMarker (input: CellInput, rep: Representation): CellInput {
  if (input.empty) return input;
  const pm = rep.spec.peakMarker;
  if (!pm) return input;

  // Spec-defined peak rule under the mucus role (Billings: white + X). Wins.
  const peakRule = rep.spec.mappingRules?.mucus?.peak;
  if (peakRule) {
    const out: CellInput = { ...input };
    if (peakRule.fill) out.fill = rep.resolveColor(peakRule.fill);
    if (peakRule.letter) out.letter = peakRule.letter;
    if (peakRule.code) out.code = peakRule.code;
    return out;
  }

  // Fallback to peakMarker config (FEMM: dark-blue centerDot).
  const out: CellInput = { ...input };
  const peakColor = pm.color ? rep.resolveColor(pm.color) : undefined;
  if (pm.primitive === 'centerDot') {
    if (peakColor) out.fill = peakColor;
    out.centerDot = { color: '#ffffff' };
  } else if (pm.primitive === 'letter' || pm.primitive === 'X') {
    out.letter = pm.letter ?? 'X';
  }
  return out;
}

function applyFertileMarker (input: CellInput, rep: Representation): CellInput {
  if (input.empty) return input;
  // Only meaningful for primitive='centerDot' representations (FEMM).
  // For 'letter' representations (Billings X-on-peak), fertile days stay as-is —
  // Billings doesn't decorate fertile days separately from "white discharge".
  const pm = rep.spec.peakMarker;
  if (!pm || pm.primitive !== 'centerDot') return input;
  // Fertile = same fill, smaller white center dot (no fill darkening).
  if (input.centerDot) return input;
  return { ...input, centerDot: { color: '#ffffff' } };
}

/**
 * Read the option-key for an event under a given role.
 *
 * Convention (matches `bridge-cyclefeminin-net/src/converters/mucus.js`):
 *   - mucus events:   content.source.sourceData.mucus is the option-key.
 *   - bleeding events: content (string) OR content.value is the intensity label.
 *   - bleedingSubstate events: identical to bleeding.
 *
 * If multiple events of the same role on the same day, pick the highest-precedence
 * option (last entry in the rules table wins; stable but representation-defined).
 * Mucus of a spec with `mucusRule` (codes drawn by rule, no ranked table): the
 * code `mucusRank` ranks highest; without it the peak-type code; ties: the last read.
 */
function pickOptionKey (
  role: string,
  list: HdsEventLike[],
  rep: Representation,
  opts?: ComposeOptions
): string | null {
  const rules = rep.spec.mappingRules[role];
  if (!rules) return null;
  if (role === 'mucus' && rep.spec.mucusRule) {
    const rank = rep.spec.mucusRank ?? ((key: string) => isPeakOption(rep, key) ? 1 : 0);
    let best: string | null = null;
    let bestRank = -Infinity;
    for (const ev of list) {
      for (const candidate of readOptionCandidates(role, ev, rep, opts)) {
        const key = ruleKeyOf(rep, role, candidate);
        if (!fragmentOf(rep, role, key)) continue;
        const r = rank(key);
        if (r >= bestRank) { best = key; bestRank = r; }
      }
    }
    return best;
  }
  const orderedOptions = Object.keys(rules);
  // Bleeding of unstated amount draws even when the spec has no rule for it, below every stated band of the day.
  if (role === 'bleeding' && !(BLEEDING_UNSPECIFIED_BAND in rules)) orderedOptions.unshift(BLEEDING_UNSPECIFIED_BAND);
  // Bleeding: the strongest grade of the day wins, whatever order the spec lists its bands in (B-2026-11-28-15);
  // the rules order only breaks a tie between two keys of the same grade.
  const rankOf = (idx: number): number => role === 'bleeding'
    ? (BLEEDING_GRADE[orderedOptions[idx]] ?? 0) * orderedOptions.length + idx
    : idx;

  let bestIndex = -1;
  for (const ev of list) {
    const candidates = readOptionCandidates(role, ev, rep, opts);
    for (const candidate of candidates) {
      const idx = orderedOptions.indexOf(ruleKeyOf(rep, role, candidate));
      if (idx >= 0 && (bestIndex < 0 || rankOf(idx) > rankOf(bestIndex))) bestIndex = idx;
    }
  }
  if (bestIndex < 0) return null;
  return orderedOptions[bestIndex];
}

/**
 * The options of the `body-vulva-bleeding` scale (data-model `definitions/items/body-vulva.yaml`): each is an anchor
 * on the 0-1 flow, read as one of the bands representations draw. Very light (0.2) is spotting: model-cervical-fluid
 * `method-rules.json` counts it as spotting after the period, as the Creighton book counts VL; during the period any
 * bleeding is bleeding, so with `dayContext.inPeriod` the spotting band reads as light.
 */
const BLEEDING_ANCHORS: ReadonlyArray<[number, string]> = [
  [0.08, 'spotting'], // Spotting
  [0.2, 'spotting'], // Very light
  [0.35, 'light'], // Light
  [0.55, 'medium'], // Moderate
  [0.75, 'heavy'], // Heavy
  [0.95, 'heavy'] // Very heavy
];

/**
 * The `body-vulva-bleeding` option marked `unspecified: true` (data-model 4.58.0): "Bleeding (amount not stated)",
 * written by importers whose source says bleeding without an amount. It is not a grade on the scale: never a nearest
 * anchor, and read only as itself.
 */
export const BLEEDING_UNSPECIFIED_VALUE = 0.5;
/**
 * Its band. A spec may give it a rule in `mappingRules.bleeding`; without one it draws the Moderate band's fragment
 * without its letter or code (bleeding at period level, no grade shown), below any stated band of the same day.
 */
export const BLEEDING_UNSPECIFIED_BAND = 'unspecified';

/**
 * How strong a bleeding band is, to pick one when a day holds several bleeding records (both `body-vulva-bleeding`
 * and the legacy `body-vagina-bleeding`, or a duplicate): the unstated amount lowest, then brown, spotting, light,
 * moderate, heavy. A band a spec adds and this table does not know ranks with the unstated amount.
 */
const BLEEDING_GRADE: Readonly<Record<string, number>> = {
  [BLEEDING_UNSPECIFIED_BAND]: 0,
  brown: 1,
  spotting: 2,
  light: 3,
  medium: 4,
  heavy: 5
};

/**
 * The band of a flow above 0: that of its nearest anchor, so a device's value between two anchors reads as the
 * nearer one (as hds-lib `eventToShortText` labels it and `cyclePhaseAt` thresholds it). On the midpoint, the lower.
 * Exactly `BLEEDING_UNSPECIFIED_VALUE` is `BLEEDING_UNSPECIFIED_BAND`; a value near it reads as the nearest grade.
 * Pickers read a stored flow back as a bleeding letter through it (`bleedingNotation[].band`).
 */
export function bleedingBandOf (value: number, inPeriod?: boolean): string {
  if (value === BLEEDING_UNSPECIFIED_VALUE) return BLEEDING_UNSPECIFIED_BAND;
  return nearestBleedingBand(value, inPeriod);
}

function nearestBleedingBand (value: number, inPeriod?: boolean): string {
  for (let i = 0; i < BLEEDING_ANCHORS.length - 1; i++) {
    const [anchor, band] = BLEEDING_ANCHORS[i];
    if (value <= (anchor + BLEEDING_ANCHORS[i + 1][0]) / 2) return inPeriod && band === 'spotting' ? 'light' : band;
  }
  return BLEEDING_ANCHORS[BLEEDING_ANCHORS.length - 1][1];
}

/** `fragmentOf`, and the default fragment of bleeding of unstated amount (`BLEEDING_UNSPECIFIED_BAND`). */
function roleFragmentOf (rep: Representation, role: string, key: string): MappingRuleFragment | undefined {
  const fragment = fragmentOf(rep, role, key);
  if (fragment || role !== 'bleeding' || key !== BLEEDING_UNSPECIFIED_BAND) return fragment;
  const graded = fragmentOf(rep, role, nearestBleedingBand(BLEEDING_UNSPECIFIED_VALUE));
  if (!graded) return undefined;
  const { letter: _letter, code: _code, ...ungraded } = graded;
  return ungraded;
}

function readOptionCandidates (
  role: string,
  ev: HdsEventLike,
  rep: Representation,
  opts?: ComposeOptions
): string[] {
  const c = ev.content;
  if (c == null) {
    // Presence-only events: e.g. brown-dark coloration is an `activity/plain`
    // event with null content — the event's existence IS the signal. The
    // consumes entry may name the option its presence selects (Creighton,
    // Billings: `presenceOption: 'brown'` among five bleeding options); else,
    // when the role's mapping table has a single unambiguous option, presence
    // selects it (FEMM/Mira `bleedingSubstate: { brown: … }`). Mucus and other
    // multi-option roles still require explicit content.
    if (role === 'mucus') return [];
    const named = rep.spec.consumes.find(e => e.role === role && e.presenceOption && ev.streamIds.includes(e.itemKey));
    if (named?.presenceOption) return [named.presenceOption];
    const rules = rep.spec.mappingRules[role];
    const keys = rules ? Object.keys(rules) : [];
    if (keys.length === 1) return [keys[0]];
    return [];
  }
  if (role === 'mucus') {
    const option = mucusOptionOf(ev, rep, opts);
    return option != null ? [option] : [];
  }
  if (role === 'bleeding') {
    // The canonical HDS bleeding event is `ratio/proportion` (0..1).
    // Bucket numeric values into the categorical labels representations expect.
    let num: number | null = null;
    if (typeof c === 'number') num = c;
    else if (typeof c?.value === 'number') num = c.value;
    if (num != null) {
      if (num <= 0) return [];
      return [bleedingBandOf(num, opts?.dayContext?.inPeriod)];
    }
    if (typeof c === 'string') return [c];
    if (typeof c?.value === 'string') return [c.value];
    return [];
  }
  if (typeof c === 'string') return [c];
  if (typeof c === 'number') return [String(c)];
  if (typeof c?.value === 'string') return [c.value];
  return [];
}

/**
 * A stable key of what makes a cell's sticker: its fill, baby and half fill, without the code or letter written on
 * it. Two records with the same key draw the same sticker; pickers group choices by it.
 */
export function stickerOf (input: CellInput): string {
  if (input.empty) return 'empty';
  return [input.fill ?? '', input.baby ? 'baby' : '', input.halfFill?.color ?? ''].join('|');
}

function fragmentToInput (frag: MappingRuleFragment, rep: Representation): CellInput {
  const out: CellInput = {};
  if (frag.fill) out.fill = rep.resolveColor(frag.fill);
  if (frag.letter) out.letter = frag.letter;
  if (frag.code) out.code = frag.code;
  if (frag.centerDot) out.centerDot = { color: rep.resolveColor(frag.centerDot.color) };
  if (frag.baby) out.baby = true;
  return out;
}

function applyHalfSplit (
  result: CellInput,
  ordered: string[],
  fragments: Map<string, MappingRuleFragment>,
  rep: Representation
): void {
  const halfSplit = rep.spec.halfSplit;
  if (!halfSplit?.enabled || ordered.length < 2) return;

  const winner = ordered[ordered.length - 1];
  const loser = ordered[ordered.length - 2];
  const matches = halfSplit.pairs.some(([a, b]) =>
    (a === winner && b === loser) || (a === loser && b === winner));
  if (!matches) return;

  const loserFrag = fragments.get(loser);
  if (loserFrag?.fill) {
    result.halfFill = { color: rep.resolveColor(loserFrag.fill) };
  }
}
