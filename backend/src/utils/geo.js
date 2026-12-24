// Small map-maths helpers shared by routing, route insights and Safe Spots.
const SAMPLE_SPACING_METERS = 75;

// Great-circle distance in metres (haversine formula).
function distanceMeters(a, b) {
  const R = 6371000;
  const rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad;
  const dLng = (b.longitude - a.longitude) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// A point every ~75 m along the route line. Route points can be far apart on straight roads,
// so extra points are added in between; otherwise a small zone could be "jumped over".
function samplePoints(path, spacing = SAMPLE_SPACING_METERS) {
  if (path.length === 0) return [];
  const points = [path[0]];
  for (let i = 1; i < path.length; i++) {
    const from = path[i - 1];
    const to = path[i];
    const steps = Math.floor(distanceMeters(from, to) / spacing);
    for (let s = 1; s <= steps; s++) {
      const t = (s * spacing) / distanceMeters(from, to);
      points.push({ latitude: from.latitude + (to.latitude - from.latitude) * t, longitude: from.longitude + (to.longitude - from.longitude) * t });
    }
    points.push(to);
  }
  return points;
}

module.exports = { distanceMeters, samplePoints };
