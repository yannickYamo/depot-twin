// The chain a vehicle goes through, station by station, with the vehicles at each one named.
// And one vehicle followed: where it is now and what its latest visit looked like.

import { PLACE, vehicleName, type Step } from "../trace";
import { clock } from "./canvas";
import { caption, updateArt, vehicleArt, type Shown } from "./vehicle";

const STATIONS: { name: string; places: number[] }[] = [
  { name: "Driving in", places: [PLACE.inbound] },
  { name: "Waiting for a charger", places: [PLACE.queued] },
  { name: "Waiting for staff to plug in", places: [PLACE.pluggingIn] },
  { name: "Charging", places: [PLACE.charging] },
  { name: "Unplugging and cleaning", places: [PLACE.afterCharging, PLACE.cleaning] },
  { name: "Driving out", places: [PLACE.outbound] },
];
const SHOWN = 6;

const EVENT: Record<number, string> = {
  0: "back on the road",
  [PLACE.inbound]: "called in",
  [PLACE.queued]: "reached the depot",
  [PLACE.pluggingIn]: "given a charger",
  [PLACE.charging]: "started charging",
  [PLACE.afterCharging]: "finished charging",
  [PLACE.cleaning]: "into a cleaning bay",
  [PLACE.outbound]: "left the depot",
};

/** Where a vehicle is at a step, and its charge there. Place 0 is the road, where charge is not recorded. */
export function whereabouts(step: Step, vehicle: number): { place: number; soc: number | null } {
  for (let k = 0; k < step.chain.length; k += 3) {
    if (step.chain[k] === vehicle) return { place: step.chain[k + 1], soc: step.chain[k + 2] };
  }
  return { place: 0, soc: null };
}

export interface Leg {
  minute: number;
  place: number;
  soc: number | null;
}

/** The changes of place a vehicle went through over the steps given, oldest first. */
export function journey(steps: Step[], vehicle: number): Leg[] {
  const legs: Leg[] = [];
  let last = -1;
  for (const step of steps) {
    const now = whereabouts(step, vehicle);
    if (now.place !== last) legs.push({ minute: step.minute, ...now });
    last = now.place;
  }
  // The first entry is only where the vehicle was when the record begins, not something that happened then.
  return legs.slice(1);
}

function chip(vehicle: number, soc: number, followed: number | null): string {
  const pressed = vehicle === followed ? ' aria-pressed="true"' : "";
  return `<button type="button" class="chip" data-vehicle="${vehicle}"${pressed}>${vehicleName(vehicle)}<span>${soc}%</span></button>`;
}

/** What each list last showed, so that it is rewritten only when it changes. */
const shownChain = new WeakMap<HTMLElement, string>();

/** Draw the chain: for each station, how many vehicles are there and which ones. */
export function renderChain(root: HTMLElement, step: Step, followed: number | null): void {
  if (step.chain.length === 0) {
    root.innerHTML = `<p class="quiet">This recording does not name its vehicles.</p>`;
    shownChain.delete(root);
    return;
  }
  const html = STATIONS.map((station) => {
    const here: [number, number][] = [];
    for (let k = 0; k < step.chain.length; k += 3) {
      if (station.places.includes(step.chain[k + 1])) here.push([step.chain[k], step.chain[k + 2]]);
    }
    // The followed vehicle is always among those shown at its station.
    here.sort((a, b) => Number(b[0] === followed) - Number(a[0] === followed));
    const chips = here.slice(0, SHOWN).map(([vehicle, soc]) => chip(vehicle, soc, followed)).join("");
    const more = here.length > SHOWN ? `<span class="more">and ${here.length - SHOWN} more</span>` : "";
    return `<li><h3>${station.name}<b>${here.length}</b></h3><div class="chips">${chips}${more}</div></li>`;
  });
  const list = `<ol>${html.join("")}</ol>`;
  // Written only when it changes, and focus is put back on the same vehicle: the list is redrawn as the depot
  // runs, and a keyboard visitor should not lose their place in it.
  if (shownChain.get(root) === list) return;
  const held = root.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.vehicle : undefined;
  root.innerHTML = list;
  shownChain.set(root, list);
  if (held !== undefined) (root.querySelector<HTMLElement>(`[data-vehicle="${held}"]`) ?? root.querySelector<HTMLElement>("button"))?.focus();
}

/** Describe one vehicle: the drawing of what it is doing, one line in the depot's words, and its latest visits.
 *  `chosen` says the visitor picked it; otherwise it is the vehicle the page is showing on its own. The panel is
 *  built once and then brought up to date part by part, so the drawing keeps moving from one step to the next. */
export function renderFollowed(root: HTMLElement, steps: Step[], vehicle: number | null, stall: number | null, kw: number | null, chosen = true): void {
  if (vehicle === null || steps.length === 0) {
    root.innerHTML = `<p class="quiet">Pick a vehicle on the floor to follow it through the depot.</p>`;
    return;
  }
  const last = steps[steps.length - 1];
  const now = whereabouts(last, vehicle);
  let ahead = 0;
  if (now.place === PLACE.queued) {
    for (let k = 0; k < last.chain.length; k += 3) {
      if (last.chain[k] === vehicle) break;
      if (last.chain[k + 1] === PLACE.queued) ahead += 1;
    }
  }
  const shown: Shown = { place: now.place, soc: now.soc === null ? null : now.soc / 100, kw, stall, ahead };
  const legs = journey(steps, vehicle).slice(-7);
  const rows = legs.map((leg) => `<li><time>${clock(leg.minute)}</time>${EVENT[leg.place]}${leg.soc === null ? "" : ` at ${leg.soc}%`}</li>`);
  const log = rows.length > 0 ? `<ol class="legs">${rows.join("")}</ol>` : `<p class="quiet">It has stayed on the road for as long as this record runs.</p>`;

  let art = root.querySelector(".car-scene");
  if (!art) {
    root.innerHTML =
      `<h3></h3>${vehicleArt(shown)}<p class="caption"></p>` +
      `<details class="fold small legs-fold"><summary>Its last visits</summary><div class="legs-body"></div></details>`;
    art = root.querySelector(".car-scene")!;
  }
  updateArt(art, shown);
  const head = chosen
    ? `${vehicleName(vehicle)}<button type="button" id="unfollow">Stop following</button>`
    : `${vehicleName(vehicle)}<span class="tour">Click any vehicle to follow it</span>`;
  const held = root.contains(document.activeElement) && document.activeElement?.id === "unfollow";
  put(root.querySelector<HTMLElement>("h3")!, head);
  put(root.querySelector<HTMLElement>(".caption")!, caption(shown));
  put(root.querySelector<HTMLElement>(".legs-body")!, log);
  if (held) root.querySelector<HTMLElement>("#unfollow")?.focus();
}

/** Write a part of the panel only when it has changed, so nothing is rebuilt under the pointer. */
function put(part: HTMLElement, html: string): void {
  if (shownChain.get(part) === html) return;
  part.innerHTML = html;
  shownChain.set(part, html);
}
