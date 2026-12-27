import { cursorPath } from '../hotspot/handlers';
import { CURSOR_IDS } from 'morpheus/game/cursors';
import styles from './touch-controls.module.css';

export interface TouchActions {
  cursor?: { id: number; activate?: () => void };
  carried?: { id: number; label: string };
}

export function TouchControls({ cursor, carried }: TouchActions) {
  if (!cursor && !carried) return null;
  return (
    <div className={styles.controls}>
      {carried && carried.id !== cursor?.id && (
        <img
          className={styles.item}
          alt={carried.label}
          src={cursorPath(carried.id)}
        />
      )}
      {cursor?.activate ? (
        <button
          type="button"
          className={styles.action}
          onClick={cursor.activate}
          aria-label={
            cursor.id === CURSOR_IDS.GO_BACK
              ? 'Go back'
              : 'Use selected hotspot'
          }
        >
          <img alt="" src={cursorPath(cursor.id)} />
        </button>
      ) : (
        cursor && (
          <img
            className={styles.item}
            alt={carried?.label ?? 'Current cursor'}
            src={cursorPath(cursor.id)}
          />
        )
      )}
    </div>
  );
}
