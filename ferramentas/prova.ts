/**
 * Prova de determinismo (padrao de republica-nucleo): roda a mesma partida duas vezes
 * com a mesma semente e uma com outra, com comandos dos dois lados, e imprime a
 * assinatura FNV-1a a cada 300 ticks.
 */
import { gerarCidade } from '../src/nucleo/mapa.ts'
import { Simulacao, type Comando } from '../src/nucleo/sim.ts'
import { TIME_EXERCITO, TIME_ZUMBI } from '../src/nucleo/mundo.ts'

function rodar(semente: number): number[] {
  const s = new Simulacao(gerarCidade(7), { semente, populacao: 20000, jogadores: [{ time: TIME_EXERCITO, humano: true }, { time: TIME_ZUMBI, humano: true }] })
  const ps = s.m.grade.predios
  const alto = ps.reduce((a, b) => (b.andares > a.andares && b.portas.length ? b : a), ps[0])
  // predios com porta mais perto dos focos: colonias da horda (corredores e estaladores) com Expansao
  const perto = (x: number, y: number) => ps.filter((p) => p.portas.length && p.id !== alto.id).reduce((a, b) => ((b.cx - x) ** 2 + (b.cy - y) ** 2 < (a.cx - x) ** 2 + (a.cy - y) ** 2 ? b : a))
  const roteiro = new Map<number, Comando[]>([
    [1, [{ j: 0, k: 'zona', a: [500, 560, 660, 560, 660, 700, 500, 700] }, { j: 1, k: 'foco', a: [200, 200] }, { j: 1, k: 'foco', a: [1000, 850] }]],
    [2, [{ j: 0, k: 'portao', a: [580, 560] }, { j: 0, k: 'guarnicao', a: [alto.id, 1, alto.andares] }, { j: 0, k: 'barricada', a: [alto.id, -1] },
      { j: 1, k: 'colonia', a: [perto(200, 200).id, 2] }, { j: 1, k: 'colonia', a: [perto(1000, 850).id, 3] }]],
    [3, [{ j: 0, k: 'pronto', a: [] }, { j: 1, k: 'pronto', a: [] }, { j: 0, k: 'vel', a: [8] }]],
    [200, [{ j: 1, k: 'grito', a: [200, 200] }, { j: 0, k: 'heli', a: [1000, 850] }, { j: 1, k: 'frenesi', a: [1000, 850] }]],
    [400, [{ j: 0, k: 'bomba', a: [950, 850, 1050, 850] }, { j: 1, k: 'mutar', a: [1000, 850, 1] }]],
  ])
  const out: number[] = []
  for (let t = 1; t <= 1200; t++) { s.tick(roteiro.get(t) ?? []); if (t % 300 === 0) out.push(s.assinatura()) }
  console.log(`  passo ${s.m.passo}: civis ${s.m.nCivis}, zumbis ${s.m.nZumbis}, infectados ${s.m.infectados}, abatidos ${s.m.zumbisMortos}`)
  return out
}
const a = rodar(12345), b = rodar(12345), c = rodar(99999)
console.log('semente 12345 #1 :', a.join(' '))
console.log('semente 12345 #2 :', b.join(' '))
console.log('semente 99999    :', c.join(' '))
console.log('DETERMINISTICO   :', a.join() === b.join() ? 'sim' : 'NAO')
console.log('SEMENTE IMPORTA  :', a.join() !== c.join() ? 'sim' : 'NAO')
if (a.join() !== b.join()) process.exit(1)
