// English dictionary, one file per area so the areas can be translated independently.
import board from "./board";
import brain from "./brain";
import core from "./core";
import customer from "./customer";
import office from "./office";
import preview from "./preview";
import voice from "./voice";

// voice and office first: it repeats a few shared keys, the owning area's wording wins
export const EN: Record<string, string> = { ...voice, ...office, ...customer, ...core, ...board, ...brain, ...preview };
