/**
 * One-tap starter routines for someone with an empty app. Each pack is a list of quick-add lines (see quick-add.ts), so
 * there is one parser and nothing to keep in sync. They are all OPTIONAL: they never touch the chain until the person
 * decides to make one required.
 */
export interface StarterPack {
  id: string;
  title: string;
  blurb: string;
  lines: string[];
}

export const STARTER_PACKS: StarterPack[] = [
  { id: "daily", title: "Plan & wrap up", blurb: "A morning plan and an evening review, every day", lines: ["Plan my day 8am for 15m daily optional", "Review my day 9pm for 15m daily optional"] },
  { id: "move", title: "Move your body", blurb: "Exercise three times a week", lines: ["Exercise 6pm for 45m every mon wed fri optional"] },
  { id: "money", title: "Money check-in", blurb: "A weekly look at your savings", lines: ["Check my savings every sun 6pm for 15m optional"] },
  { id: "review", title: "Weekly review", blurb: "Look back and plan the week ahead", lines: ["Weekly review every sat 5pm for 30m optional"] },
];
