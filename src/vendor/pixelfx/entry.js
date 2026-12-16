// The parts of pixelfx (https://github.com/patch-gg/pixelfx, MIT, see LICENSE and NOTICE.md) that ProDraw uses.
// Copied from commit 5294518 (2026-11-12) without changes.
export { createFx, createFrame, clearFrame } from "./core/index.js";
import * as collectBurst from "./fx/pickups/collect-burst.js";
import * as confetti from "./fx/ui/confetti.js";
import * as fireworkBurst from "./fx/explosions/firework-burst.js";

export const effects = { burst: collectBurst, confetti, firework: fireworkBurst };
