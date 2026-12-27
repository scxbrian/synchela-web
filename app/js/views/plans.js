// Goals › Plan With Me (#plans, 27 Dec 2026): the group plans page. It is the challenges view in
// its plans mode, so plans and challenges share their detail page, sheets and code joining.
import { render as renderChallenges } from "./challenges.js";

export const render = (outlet, args) => renderChallenges(outlet, { ...args, plans: true });
