import styles from './loading-indicator.module.css';

export function LoadingIndicator() {
  return (
    <div className={styles.indicator} role="progressbar" aria-label="Loading" />
  );
}
