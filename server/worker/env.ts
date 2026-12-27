import type { LedgerObject } from './ledger-object';
import type { RoomObject } from './room-object';

export interface Env {
  ROOMS: DurableObjectNamespace<RoomObject>;
  LEDGER: DurableObjectNamespace<LedgerObject>;
  /** Comma-separated; `:*` at the end stands for any port. */
  ALLOWED_ORIGINS: string;
  /** Car states a second while driving, 10 to 20. */
  STATE_RATE: number | string;
  NEW_ROOM_UNITS: number | string;
  SHUTDOWN_UNITS: number | string;
  OPEN_ROOMS: number | string;
  ROOMS_A_DAY: number | string;
}
