import type { FixtureHandlers } from "./types";
import { handlers as profile } from "./profile";
import { handlers as jobs } from "./jobs";
import { handlers as resume } from "./resume";
import { handlers as research } from "./research";
import { handlers as tracker } from "./tracker";
import { handlers as studio } from "./studio";
import { handlers as growth } from "./growth";

export const fixtureHandlers: FixtureHandlers = { ...profile, ...jobs, ...resume, ...research, ...tracker, ...studio, ...growth };
