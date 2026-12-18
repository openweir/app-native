import { computed } from "nsh";
import type * as Api from "../api/types";
import { sampleSetSize } from "../fixtures/rules";
import { watched } from "../live";
import { samples } from "../samples";

const loaded = watched<Api.RuleSetSize[]>(api => api.Routing?.ruleSets?.() ?? Promise.resolve(() => []), []);
const sizes = computed(() => new Map(loaded().map(set => [set.name, set.count])));

/** How many rules the rule set of this name held when the kernel last loaded it, when known. */
export const ruleSetSize = (name: string): number | undefined => samples ? sampleSetSize(name) : sizes().get(name);
