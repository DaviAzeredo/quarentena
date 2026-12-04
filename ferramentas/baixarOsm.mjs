/**
 * Baixa os recortes do OpenStreetMap pela Overpass API (dados © OpenStreetMap contributors, ODbL).
 * Saida bruta em fontes/osm-bruto/ (fora do git). Uso: node ferramentas/baixarOsm.mjs [id]
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { CIDADES } from './cidades.mjs'

const URL = 'https://overpass-api.de/api/interpreter'
const so = process.argv[2]
mkdirSync('fontes/osm-bruto', { recursive: true })
for (const c of CIDADES) {
  if (so && c.id !== so) continue
  const [s, w, n, e] = c.bbox
  const b = `(${s},${w},${n},${e})`
  const q = `[out:json][timeout:120];(way["building"]${b};relation["building"]${b};way["highway"]${b};way["natural"="water"]${b};relation["natural"="water"]${b};way["natural"="coastline"]${b};way["waterway"~"river|canal|stream|riverbank"]${b};);out geom;`
  console.log('baixando', c.id, '...')
  const r = await fetch(URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'quarentena-mapas/0.1' }, body: 'data=' + encodeURIComponent(q) })
  if (!r.ok) { console.error('falhou', r.status, await r.text()); process.exit(1) }
  const txt = await r.text()
  writeFileSync(`fontes/osm-bruto/${c.id}.json`, txt)
  console.log(c.id, (txt.length / 1e6).toFixed(2), 'MB')
}
