// Cloudflare Web Analytics, on the live site only. Local previews
// (localhost, 127.0.0.1) used to be counted as visits.
if (location.hostname === "one-pointsafety.com") {
  const beacon = document.createElement("script");
  beacon.type = "module";
  beacon.src = "https://static.cloudflareinsights.com/beacon.min.js";
  beacon.dataset.cfBeacon = '{"token": "d3902bc33d3544aab51f12727f5c7ce0"}';
  document.body.append(beacon);
}
