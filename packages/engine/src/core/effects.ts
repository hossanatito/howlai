import { gateEffect } from "./gate/gate-effect";
import { createRegistry } from "./module";
import { pitchEffect } from "./pitch/pitch-effect";

/** Every effect HowlsAI ships with. Voice effects run in this order. */
export const effects = createRegistry([gateEffect, pitchEffect]);
