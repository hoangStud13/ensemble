// English dictionary, one file per area so the areas can be translated independently.
import board from "./board";
import brain from "./brain";
import core from "./core";
import office from "./office";
import preview from "./preview";

// office first: it repeats a few shared keys, the owning area's wording wins
export const EN: Record<string, string> = { ...office, ...core, ...board, ...brain, ...preview };
