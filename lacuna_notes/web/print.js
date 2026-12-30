// Farben aus data-style setzen (die Richtlinie der Seite erlaubt kein style-Attribut)
for (const el of document.querySelectorAll('[data-style]')) {
  for (const m of el.dataset.style.matchAll(/(color|background):(#[0-9a-f]{6});/gi)) el.style[m[1] === 'color' ? 'color' : 'backgroundColor'] = m[2];
}
document.getElementById("print").onclick = () => window.print();
