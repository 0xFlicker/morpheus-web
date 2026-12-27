import { resolveAssetPath } from '../assets'

const cursorFrom = (fileName: string) =>
  resolveAssetPath(`image/cursors/${fileName}`)

export const CURSOR_IDS = {
  BIG_ARROW: 10001,
  CARD: 10011,
  OPEN: 10008,
  CLOSED: 10009,
  WHEEL: 10000,
  HAND: 10002,
  TELE: 10003,
  GO_BACK: 10005,
  DOWN: 10007,
  TAPESTRY: 10010,
  MICRO: 10004,
  RED_POTION: 10012,
  MAGNIFYING_GLASS: 10013,
  ROSE: 10014,
  FEATHER: 10015,
  FLAME: 10016,
  RED_PIN: 10017,
  PURPLE_PIN: 10018,
  YELLOW_PIN: 10019,
  BLUE_PIN: 10020,
  GREEN_PIN: 10021,
  PICKAXE: 10022,
  MONKEY: 10023,
  KEY: 10024,
}

export const CURSOR_NAMES: Record<number, string> = Object.fromEntries(
  Object.entries(CURSOR_IDS).map(([name, id]) => [id, name])
)

export const CURSOR_FILES: Readonly<Record<number, string>> = {
  10001: 'Bigarrow.png',
  10011: 'Card.png',
  10008: 'Open.png',
  10009: 'Closed.png',
  10000: 'Wheel.png',
  10002: 'Hand.png',
  10003: 'Tele.png',
  10005: 'Goback.png',
  10007: 'Down.png',
  10010: 'Tapest.png',
  10004: 'Micro.png',
  10012: 'Cur10012.png',
  10013: 'Cur10013.png',
  10014: 'Cur10014.png',
  10015: 'Cur10015.png',
  10016: 'Cur10016.png',
  10017: 'cur10017.png',
  10018: 'cur10018.png',
  10019: 'cur10019.png',
  10020: 'cur10020.png',
  10021: 'cur10021.png',
  10022: 'cur10022.png',
  10023: 'cur10023.png',
  10024: 'cur10024.png',
}

export const MORPHEUS_TO_CURSOR: Record<number, string> = Object.fromEntries(
  Object.entries(CURSOR_FILES).map(([id, file]) => [id, cursorFrom(file)])
)
