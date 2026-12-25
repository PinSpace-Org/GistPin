'use client';
import { useEffect, useState } from 'react';
import { topics, type Topic } from '../map/data';
import { pushpin } from '../map/pushpin';
import styles from '../../app/home.module.css';

const examples: [Topic, number, number, string][] = [
  ['Transit', 48, 56, 'The bus now stops by the bakery while the bridge is closed.'],
  ['Food', 77, 44, 'Hot suya is back at the corner stall until 9 tonight.'],
  ['Community', 23, 45, 'Which café nearby has power and a quiet table for a call?'],
  ['Events', 72, 76, 'Outdoor film at the park at 7. Bring a mat!'],
  ['Safety', 28, 76, 'The footpath is flooded. Use the crossing by the school.'],
];
export default function Neighborhood() {
  const [selected, select] = useState(0);
  useEffect(() => {
    const query = new URLSearchParams(location.search);
    if (query.has('pin') || query.has('preview'))
      location.replace('/map' + location.search + location.hash);
  }, []);
  const [topic, , , message] = examples[selected];
  const { Icon, color, bg } = topics[topic];
  return (
    <div className={styles.demo} role="group" aria-label="Interactive sample neighborhood">
      <div className={styles.bubble} aria-live="polite">
        <div style={{ color }}>
          <Icon size={18} />
          {topic}
          <span>Example</span>
        </div>
        {message}
      </div>
      {examples.map(([name, x, y], index) => (
        <button
          key={name}
          aria-label={'Preview ' + name}
          aria-pressed={selected === index}
          onClick={() => select(index)}
          style={{
            left: x + '%',
            top: y + '%',
            backgroundImage: 'url("' + pushpin(topics[name].color, 'nearby-' + name) + '")',
            borderColor: selected === index ? color : 'transparent',
            backgroundColor: selected === index ? bg : 'transparent',
          }}
        />
      ))}
      <span className={styles.hint}>Tap a pin to preview</span>
    </div>
  );
}
