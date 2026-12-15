import {operationNames} from "../components/terminology";
import type { VehicleClass, Operation } from "../contracts";
export const vehicleClasses: VehicleClass[] = [
  "light",
  "medium",
  "heavy",
  "unknown",
];
export const operations: Operation[] = [
  "Idle",
  "Cruise",
  "Accel",
  "Decel",
  "unknown",
];
export const operationLabels: Record<Operation,string> = operationNames;
