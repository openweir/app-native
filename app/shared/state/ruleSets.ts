import { computed } from "nsh";
import type * as Api from "../api/types";
import { sampleSetSize } from "../fixtures/rules";
import { watched } from "../live";
import { samples } from "../samples";

const loaded = watched<Api.RuleSetSize[]>(api => api.Routing.ruleSets(), []);
const sizes = computed(() => new Map(loaded().map(set => [set.name, set.count])));

export const ruleSetSize = (name: string): number | undefined => samples ? sampleSetSize(name) : sizes().get(name);
