import { useEffect, useState } from 'react';

/**
 * Delays showing skeleton loading UI until loading lasts longer than delayMs (default 300 ms).
 * @param {boolean} isLoading
 * @param {number} [delayMs]
 * @returns {boolean}
 */
export function useDelayedLoading(isLoading, delayMs = 300) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!isLoading) {
      setVisible(false);
      return;
    }
    const timer = setTimeout(() => setVisible(true), delayMs);
    return () => clearTimeout(timer);
  }, [isLoading, delayMs]);

  return isLoading && visible;
}
