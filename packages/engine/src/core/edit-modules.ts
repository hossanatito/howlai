import { effects } from "./effects";
import { resolveParams, sameValues, type ParamValue } from "./params";
import type { PresetModule } from "./preset";

/** A chain of effects, in processing order. */
export type Modules = readonly PresetModule[];

/*
 * Changes to a chain, one for everything that can be done to it by hand. They return a new chain, or the
 * same one if nothing changes. The result is always a valid preset: the voice effects come first, in
 * their fixed order, and no effect is there twice.
 */

/** Changes one value. A voice effect that is not there yet comes in switched off. */
export function withParam(
  modules: Modules,
  type: string,
  name: string,
  value: ParamValue,
): Modules {
  return changed(withVoiceEffect(modules, type), type, (module) => ({
    ...module,
    params: { ...module.params, [name]: value },
  }));
}

/** Switches an effect on or off. A voice effect does not have to be there yet. */
export function withSwitch(modules: Modules, type: string, isOn: boolean): Modules {
  return changed(withVoiceEffect(modules, type), type, (module) => ({ ...module, bypass: !isOn }));
}

/** Adds a sound effect at the end. */
export function withEffect(modules: Modules, type: string): Modules {
  if (effects.get(type)?.stage !== "sound" || modules.some((module) => module.type === type)) {
    return modules;
  }
  return [...modules, { type, bypass: false, params: {} }];
}

export function withoutEffect(modules: Modules, type: string): Modules {
  const others = modules.filter((module) => module.type !== type);
  return others.length === modules.length ? modules : others;
}

/** Moves a sound effect to the place before or after. */
export function withEffectMoved(modules: Modules, type: string, by: -1 | 1): Modules {
  const from = modules.findIndex((module) => module.type === type);
  const isSound = (index: number) =>
    index in modules && effects.get(modules[index].type)?.stage === "sound";
  if (!isSound(from) || !isSound(from + by)) return modules;
  const moved = [...modules];
  [moved[from], moved[from + by]] = [moved[from + by], moved[from]];
  return moved;
}

/** Whether two chains are the same in every value, also in those that they leave open. */
export function sameSound(a: Modules, b: Modules): boolean {
  const [one, other] = [complete(a), complete(b)];
  return (
    one.length === other.length &&
    one.every(
      ({ type, bypass, params }, i) =>
        type === other[i].type && bypass === other[i].bypass && sameValues(params, other[i].params),
    )
  );
}

/** With every voice effect and every value. */
function complete(modules: Modules): Modules {
  return [...effects.values()]
    .filter(({ stage }) => stage === "voice")
    .reduce((all, { type }) => withVoiceEffect(all, type), modules)
    .map((module) => {
      const definition = effects.get(module.type);
      return definition
        ? { ...module, params: resolveParams(definition.params, module.params) }
        : module;
    });
}

/** With this voice effect at its place, switched off if it was not there. */
function withVoiceEffect(modules: Modules, type: string): Modules {
  if (effects.get(type)?.stage !== "voice" || modules.some((module) => module.type === type)) {
    return modules;
  }
  const order = [...effects.keys()];
  const comesLater = (other: PresetModule) => order.indexOf(other.type) > order.indexOf(type);
  const next = modules.findIndex(comesLater);
  const at = next < 0 ? modules.length : next;
  return [...modules.slice(0, at), { type, bypass: true, params: {} }, ...modules.slice(at)];
}

function changed(
  modules: Modules,
  type: string,
  change: (module: PresetModule) => PresetModule,
): Modules {
  if (!modules.some((module) => module.type === type)) return modules;
  return modules.map((module) => (module.type === type ? change(module) : module));
}
