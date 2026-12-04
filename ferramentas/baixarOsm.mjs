/**
 * Baixa os recortes do OpenStreetMap pela Overpass API (dados © OpenStreetMap contributors, ODbL).
 * Saida bruta em fontes/osm-bruto/ (fora do git). Uso: node ferramentas/baixarOsm.mjs [id]
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { CIDADES } from './cidades.mjs'

const URL = 'https://overpass-api.de/api/interpreter'
/** a Overpass publica lota: tenta de novo com espera dobrando (15 s, 30 s, 60 s...) */
async function pedir(q) {
  for (let t = 0, espera = 15000; t < 6; t++, espera *= 2) {
    const r = await fetch(URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'quarentena-mapas/0.1' }, body: 'data=' + encodeURIComponent(q) })
    if (r.ok) return r
    console.error('tentativa', t + 1, 'falhou', r.status, '- espera', espera / 1000, 's')
    await new Promise((ok) => setTimeout(ok, espera))
  }
  console.error('desisti'); process.exit(1)
}
const so = process.argv[2]
mkdirSync('fontes/osm-bruto', { recursive: true })
for (const c of CIDADES) {
  if (so && c.id !== so) continue
  const [s, w, n, e] = c.bbox
  const b = `(${s},${w},${n},${e})`
  const q = `[out:json][timeout:120];(way["building"]${b};relation["building"]${b};way["highway"]${b};way["natural"="water"]${b};relation["natural"="water"]${b};way["natural"="coastline"]${b};way["waterway"~"river|canal|stream|riverbank"]${b};way["leisure"~"park|garden|pitch|playground"]${b};relation["leisure"="park"]${b};way["landuse"~"grass|recreation_ground|forest|meadow"]${b};way["natural"~"wood|scrub|beach|sand|grassland"]${b};relation["natural"~"wood|beach"]${b};);out geom;`
  console.log('baixando', c.id, '...')
  const r = await pedir(q)
  const txt = await r.text()
  writeFileSync(`fontes/osm-bruto/${c.id}.json`, txt)
  console.log(c.id, (txt.length / 1e6).toFixed(2), 'MB')
  if (!c.contexto) continue
  // cidade em volta: so predio, litoral, agua e avenida (desenho cinza, sem simulacao)
  const [cs, cw, cn, ce] = c.contexto
  const k = `(${cs},${cw},${cn},${ce})`
  const qc = `[out:json][timeout:180];(way["building"]${k};way["natural"="coastline"]${k};way["natural"="water"]${k};relation["natural"="water"]${k};way["highway"~"motorway|trunk|primary|secondary"]${k};way["natural"~"wood|beach"]${k};relation["natural"~"wood|beach"]${k};way["leisure"="park"]${k};);out geom;`
  await new Promise((ok) => setTimeout(ok, 8000))
  console.log('baixando contexto', c.id, '...')
  const rc = await pedir(qc)
  const tc = await rc.text()
  writeFileSync(`fontes/osm-bruto/${c.id}-contexto.json`, tc)
  console.log(c.id + '-contexto', (tc.length / 1e6).toFixed(2), 'MB')
}
