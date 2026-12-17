import {content,roadEnds} from "./content.ts";
import type {Trip, World} from "./world.ts";

export const SUEZ = "the Suez route";
const grid=content.map;
export const canalPosition=[(32.3-grid.lon0)/grid.cell,(grid.lat0-30.6)/grid.cell];

// Use the same cumulative path lengths as the canvas. A lane can cross
// both canals, or be labelled for a different landmark (e.g. Gibraltar).
function crossing(road:string) {
  const {path}=content.roads[road];
  if (!content.campaign || !path) return undefined;
  let length=0,nearest=Infinity,at=0;
  for (let i=1;i<path.length;i++) {
    const [x,y]=path[i-1],dx=path[i][0]-x,dy=path[i][1]-y;
    const size=Math.hypot(dx,dy);
    if (!size) continue;
    const raw=canalPosition[0]-x;
    const px=raw-Math.round(raw/grid.width)*grid.width,py=canalPosition[1]-y;
    const t=Math.max(0,Math.min(1,(px*dx+py*dy)/(size*size)));
    const distance=Math.hypot(px-t*dx,py-t*dy);
    if (distance<nearest) {nearest=distance;at=length+t*size;}
    length+=size;
  }
  // A Mediterranean approach to Port Said terminates three grid cells
  // north of the crossing and must remain open even if the lane has a toll.
  return length && nearest<1 ? at/length : undefined;
}

export const passages=Object.fromEntries(Object.keys(content.roads).map(r=>[r,crossing(r)]));
export function delay(w:World,road:string,from:string,start:number,duration:number,now:number) {
  const fraction=passages[road];
  if (fraction===undefined) return;
  const event=w.events.find(e=>e.route===SUEZ && e.until>now);
  if (!event) return;
  const at=start+duration*(roadEnds(road)[0]===from?fraction:1-fraction);
  if (at<now || at>=event.until) return;
  return {at,until:event.until};
}

export function queue(w:World,trip:Trip,now:number) {
  if (trip.hold) return;
  const hold=delay(w,trip.road,trip.from,trip.departAt,trip.arriveAt-trip.departAt,now);
  if (!hold) return;
  trip.hold=hold;
  trip.arriveAt+=hold.until-hold.at;
}
