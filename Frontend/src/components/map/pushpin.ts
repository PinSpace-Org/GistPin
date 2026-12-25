// Isolate the SVG in a data URL so each marker has its own gradient IDs.
export function pushpin(color: string, id: string) {
  // Keep the tilt stable through filtering, hovering and feed refreshes.
  const angles = [-12, 7, 14, -6, -10, 13, -15, 5, 11, -8, 6, -14, 9, -5, 15, -9];
  let hash = 0;
  for (const char of id) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0;
  const tilt = angles[hash % angles.length];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="-40 -69 80 80">
  <defs>
    <linearGradient id="resin">
      <stop stop-color="#000" stop-opacity=".28"/>
      <stop offset=".18" stop-color="#fff" stop-opacity=".08"/>
      <stop offset=".31" stop-color="#fff" stop-opacity=".46"/>
      <stop offset=".48" stop-color="#fff" stop-opacity="0"/>
      <stop offset=".78" stop-color="#000" stop-opacity=".13"/>
      <stop offset=".94" stop-color="#000" stop-opacity=".42"/>
      <stop offset="1" stop-color="#000" stop-opacity=".2"/>
    </linearGradient>
    <linearGradient id="metal">
      <stop stop-color="#263842"/><stop offset=".38" stop-color="white"/>
      <stop offset=".63" stop-color="#a3b4bf"/><stop offset="1" stop-color="#243541"/>
    </linearGradient>
    <path id="base" d="M-12-32Q-22-25-22-17C-22-10 22-10 22-17Q22-25 12-32Z"/>
    <rect id="cap" x="-19" y="-61" width="38" height="11" rx="5"/>
  </defs>
  <ellipse cx="10" cy="6" rx="14" ry="3" fill="#172e32" opacity=".22"/>
  <ellipse cy="6" rx="4" ry="1.6" fill="#142c2c" opacity=".55"/>
  <g transform="rotate(${tilt} 0 6)">
  <path d="M-3-15V0L0 6 3 0V-15" fill="url(#metal)" stroke="#263842" stroke-width="1"/>
  <path d="M-19-60Q-19-65 0-65T19-60V-55Q19-51 12-50V-32Q22-25 22-17C22-10-22-10-22-17Q-22-25-12-32V-50Q-19-51-19-55Z" fill="${color}" stroke="white" stroke-width="3" paint-order="stroke"/>
  <rect x="-12" y="-52" width="24" height="21" fill="url(#resin)"/>
  <path d="M-12-51H12V-41Q4-46-12-46Z" opacity=".25"/>
  <use href="#base" fill="url(#resin)"/>
  <path d="M-22-18Q0-12 22-18V-17C22-10-22-10-22-17Z" opacity=".35"/>
  <path d="M-16-21Q-14-26-9-29" stroke="white" stroke-width="3" stroke-linecap="round" opacity=".52" fill="none"/>
  <use href="#cap" fill="url(#resin)"/>
  <ellipse cy="-60" rx="18.6" ry="5" fill="${color}"/>
  <ellipse cy="-60" rx="18.6" ry="5" fill="white" opacity=".26"/>
  <path d="M-15-60Q-10-63 1-62" stroke="white" opacity=".85" stroke-width="2" stroke-linecap="round" fill="none"/>
  </g>
</svg>`;
  return 'data:image/svg+xml,' + encodeURIComponent(svg);
}
