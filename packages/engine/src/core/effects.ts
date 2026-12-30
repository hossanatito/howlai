import { breathsEffect } from "./breaths/breaths-effect";
import { cleanupEffect } from "./cleanup/cleanup-effect";
import { gateEffect } from "./gate/gate-effect";
import { createRegistry } from "./module";
import { pitchEffect } from "./pitch/pitch-effect";
import { compressorEffect } from "./sound/compressor-effect";
import { deEsserEffect } from "./sound/de-esser-effect";
import { delayEffect } from "./sound/delay-effect";
import { doublerEffect } from "./sound/doubler-effect";
import { eqEffect } from "./sound/eq-effect";
import { limiterEffect } from "./sound/limiter-effect";
import { loFiEffect } from "./sound/lo-fi-effect";
import { reverbEffect } from "./sound/reverb-effect";
import { saturationEffect } from "./sound/saturation-effect";

/** Every effect HowlsAI ships with. Voice effects run in this order. */
export const effects = createRegistry([
  cleanupEffect,
  gateEffect,
  breathsEffect,
  pitchEffect,
  eqEffect,
  compressorEffect,
  deEsserEffect,
  saturationEffect,
  doublerEffect,
  loFiEffect,
  delayEffect,
  reverbEffect,
  limiterEffect,
]);
