// Vercel adds the visitor's approximate area to each request, so no outside lookup is needed.
// These headers are only trustworthy behind Vercel. Nothing is stored.
function area(headers) {
  const [lat, lon] = ['latitude', 'longitude'].map((k) =>
    Number.parseFloat(headers['x-vercel-ip-' + k]),
  );
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 85 || Math.abs(lon) > 180)
    return { missing: true };
  return { lat, lon };
}
module.exports = area;
