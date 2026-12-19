const pairs = [
  ['current brand button', '#ffffff', '#3b82f6'],
  ['current smart gradient start', '#ffffff', '#3b82f6'],
  ['current smart gradient end', '#ffffff', '#1d4ed8'],
  ['current green gradient start', '#ffffff', '#22c55e'],
  ['current green gradient end', '#ffffff', '#059669'],
  ['current Start Cleanup text', '#16a34a', '#ffffff'],
  ['current review button', '#ffffff', '#22c55e'],
  ['current confirm button', '#ffffff', '#ef4444'],
  ['candidate brand button', '#ffffff', '#2563eb'],
  ['candidate brand hover', '#ffffff', '#1d4ed8'],
  ['candidate smart gradient end', '#ffffff', '#1e40af'],
  ['candidate green button and gradient start', '#ffffff', '#15803d'],
  ['candidate green hover', '#ffffff', '#166534'],
  ['candidate green gradient end', '#ffffff', '#065f46'],
  ['candidate Start Cleanup text', '#15803d', '#ffffff'],
  ['candidate Start Cleanup hover', '#065f46', '#f5f5f5'],
  ['candidate light estimate', '#15803d', '#ffffff'],
  ['candidate dark estimate on panel', '#4ade80', '#262626'],
  ['candidate dark estimate on page', '#4ade80', '#07090e'],
  ['candidate confirm button', '#ffffff', '#dc2626'],
  ['candidate confirm hover', '#ffffff', '#b91c1c'],
];

function rgb(hex) {
  return [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16));
}
function luminance(color) {
  const parts = rgb(color).map(value => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * parts[0] + 0.7152 * parts[1] + 0.0722 * parts[2];
}
function ratio(foreground, background) {
  const a = luminance(foreground);
  const b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
function blend(foreground, background, alpha) {
  const fg = rgb(foreground);
  const bg = rgb(background);
  const mixed = fg.map((value, index) => Math.round(value * alpha + bg[index] * (1 - alpha)));
  return '#' + mixed.map(value => value.toString(16).padStart(2, '0')).join('');
}
for (const [label, foreground, background] of pairs) {
  console.log(`${label}: ${ratio(foreground, background).toFixed(2)}:1 (${foreground} on ${background})`);
}
const smartDescription = blend('#ffffff', '#2563eb', 0.9);
console.log(`candidate smart description at 0.9 opacity: ${ratio(smartDescription, '#2563eb').toFixed(2)}:1 (effective ${smartDescription} on #2563eb)`);
console.log(`candidate smart description at full opacity: ${ratio('#ffffff', '#2563eb').toFixed(2)}:1`);
