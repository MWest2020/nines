// Release flags: things Mark wants to see in a release before he decides to keep or drop them.
//
// wildEncounters (Mark, 30 Nov 2026, on issue #46: "Yeah, I think that's what we want in some
// cases. See it like that, a release flag. if we like it, keep, otherwise drop it"). A scoped
// exception to AGENTS.md rule 1: a handful of battles open with an "A wild ... appeared!" line
// instead of their own. The lines live only in content/wild-encounters.yaml, which the content
// validator accepts only while this flag is on (tools/content/load.ts); every other line in content
// is still refused when it says "A wild". With the flag off every battle opens as before.
//
// To drop it: delete content/wild-encounters.yaml, schemas/wild.schema.json, the flag below and the
// code that names it (grep wildEncounters / WILD_), and the exception in AGENTS.md and DESIGN.md.

import flags from './flags.json';

/** Do the flagged battles open with their "A wild ... appeared!" line in this build? */
export const WILD_ENCOUNTERS: boolean = flags.wildEncounters === true;
