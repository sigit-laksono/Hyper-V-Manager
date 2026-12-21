import { memo, useEffect, useState } from 'react';
import { Text } from '@astryxdesign/core/Text';
import { fmtDateTime, fmtRelative } from '../format.js';

// Satu interval bersama untuk semua teks waktu relatif. Tiap komponen tetap
// menyimpan `now` lokal sehingga tick hanya merender komponen waktu ini.
const TICK_MS = 30000;
const listeners = new Set();
let timer = null;

function subscribe(fn) {
  listeners.add(fn);
  if (!timer) {
    timer = setInterval(() => {
      for (const listener of [...listeners]) listener();
    }, TICK_MS);
  }
  return () => {
    listeners.delete(fn);
    if (!listeners.size && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

export default memo(function RelativeTime({ value, className = 'activity-time' }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => subscribe(() => setNow(Date.now())), []);

  return (
    <Text
      as="span"
      type="supporting"
      title={fmtDateTime(value)}
      className={className}
    >
      {fmtRelative(value, now)}
    </Text>
  );
});
