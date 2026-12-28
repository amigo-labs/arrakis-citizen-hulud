/**
 * Works out the models in a thread of its own, so that no frame has to wait for them: first the simple versions of
 * everything, then the fine ones. Built as a separate file, `/smith.js`; `hire()` in kit.ts starts it.
 */
import { CLASSES, type ClassId } from "../../shared/config.ts";
import type { DeviceKind, UnitKind } from "../../shared/protocol.ts";
import { parcel, sink, work } from "./kit.ts";
import { Machine, buildDevice } from "./models.ts";
import { Soldier } from "./soldier.ts";
import { WormMesh } from "./worm.ts";

const port = self as unknown as { postMessage(m: unknown, transfer?: ArrayBuffer[]): void };
sink.send = (key, geometry) => { const p = parcel(key, geometry); port.postMessage(p, p.parts.map((a) => a.array.buffer as ArrayBuffer)); };

// The last order is worked on first, and the worm is what everybody meets.
for (const cls of Object.keys(CLASSES) as ClassId[]) if (cls !== "worm") new Soldier(cls, CLASSES[cls].faction);
for (const kind of ["harvester", "turret", "outpost", "ornithopter", "generator"] as UnitKind[]) new Machine(kind);
for (const kind of ["thumper", "tripwire", "charge", "quicksand", "veil", "vortex", "smoke", "satchel"] as DeviceKind[]) buildDevice(kind);
new WormMesh();
while (work(1000));
port.postMessage(null);
