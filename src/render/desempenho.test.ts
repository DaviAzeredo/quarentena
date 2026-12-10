import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { Qualidade, TETO_CELULAR, TETO_PC } from './qualidade.ts'
import { COR, CORES_DONO, PALETA, Pontos } from './pontos.ts'
import { Efeitos } from './efeitos.ts'
import { OCULTO_EXERCITO } from '../nucleo/constantes.ts'

/** quadros de ms fixos (janela de 90 sem camera mexendo) */
const rodar = (q: Qualidade, ms: number, trabalho: number, janelas = 1) => { for (let k = 0; k < 90 * janelas; k++) q.registrar(ms, trabalho) }

describe('Qualidade (60 q/s no celular)', () => {
  it('teto de densidade: 1,25 no celular e 1,5 no PC, nunca acima do aparelho', () => {
    expect(new Qualidade(3, true, '').densidadeMax).toBe(TETO_CELULAR)
    expect(new Qualidade(2, true, '').densidadeAtual).toBe(1.25)
    expect(new Qualidade(2, false, '').densidadeMax).toBe(TETO_PC)
    expect(new Qualidade(1, false, '').densidadeMax).toBe(1)
    expect(new Qualidade(3, true, '?densidade=2').densidadeMax).toBe(2)
  })

  it('perdeu o vsync (media > 20 ms) desce 0,25; no piso corta o nivel', () => {
    const q = new Qualidade(3, true, '')
    rodar(q, 24, 12)
    expect(q.densidade).toBe(1)
    rodar(q, 24, 12)
    expect(q.nivel).toBe(1)
  })

  it('so sobe com folga de verdade e espera mais a cada queda (sem serrote)', () => {
    const q = new Qualidade(3, true, '')
    rodar(q, 24, 12)
    expect(q.densidade).toBe(1)
    // folga: espera 2 janelas (1 queda) e sobe
    rodar(q, 16.7, 2, 1)
    expect(q.densidade).toBe(1)
    rodar(q, 16.7, 2, 1)
    expect(q.densidade).toBe(1.25)
    // caiu de novo: agora espera 4
    rodar(q, 24, 12)
    rodar(q, 16.7, 2, 3)
    expect(q.densidade).toBe(1)
    rodar(q, 16.7, 2, 1)
    expect(q.densidade).toBe(1.25)
  })

  it('intervalo no vsync com o laco pesado nao sobe (o vsync esconde a falta de folga)', () => {
    const q = new Qualidade(3, true, '')
    rodar(q, 24, 12)
    rodar(q, 16.7, 9, 8)
    expect(q.densidade).toBe(1)
  })

  it('?nivel fixa o nivel de detalhe', () => {
    const q = new Qualidade(3, true, '?nivel=0')
    rodar(q, 16.7, 1, 6)
    expect(q.nivel).toBe(0)
  })
})

describe('paleta da UI tatica', () => {
  it('zumbi vermelho, especial ambar, soldado ciano, civil gelo', () => {
    expect(COR).toEqual({ civil: 0xe2e8f0, salvo: 0x60a5fa, zumbi: 0xef4444, especial: 0xf59e0b, soldado: 0x00e5ff })
    expect(PALETA[8][0]).toBe(0xef4444)
    for (const k of [5, 6, 7, 9, 10, 11]) expect(PALETA[k][0]).toBe(0xf59e0b)
    for (const k of [1, 2, 4]) expect(PALETA[k][0]).toBe(0xe2e8f0)
    expect(CORES_DONO[0]).toBe(0x00e5ff)
    for (let s = 0; s < 4; s++) expect(PALETA[16 + s][0]).toBe(0x00e5ff)
  })
})

describe('pontos: visao sem closure', () => {
  const pos = new Int16Array(12), cor = new Uint8Array([12, 8 | OCULTO_EXERCITO, 1, 11])
  it('exercito nao ve estalador escondido nem quem esta oculto', () => {
    const p = new Pontos()
    p.quadro(4, pos, cor, 0)
    expect([0, 1, 2, 3].map((i) => p.codigo(i))).toEqual([0, 0, 1, 11])
  })
  it('horda ve tudo; o proprio estalador escondido apagado (13)', () => {
    const p = new Pontos()
    p.quadro(4, pos, cor, 1)
    expect([0, 1, 2, 3].map((i) => p.codigo(i))).toEqual([13, 8, 1, 11])
  })
})

describe('efeitos: zero upload sem nada na tela', () => {
  it('parado nao sobe buffer; tiro novo sobe e para depois de apagar', () => {
    const e = new Efeitos()
    const geo = (e as unknown as { tiros: { geometry: { attributes: Record<string, { version: number }> } } }).tiros.geometry
    const v = () => geo.attributes.position.version + geo.attributes.color.version
    e.animar(0.016, 800); e.animar(0.016, 800)
    const parado = v()
    e.animar(0.016, 800)
    expect(v()).toBe(parado)
    e.eventos(new Float32Array([1, 0, 0, 0, 10, 10, 0]))
    e.animar(0.016, 800)
    expect(v()).toBeGreaterThan(parado)
    for (let k = 0; k < 40; k++) e.animar(0.05, 800)
    const apagado = v()
    e.animar(0.016, 800)
    expect(v()).toBe(apagado)
  })
})

describe('aCor em 1 byte', () => {
  it('o atributo de codigo sobe como Uint8 sem normalizar (o shader le 0..255)', () => {
    const p = new Pontos()
    p.quadro(3, new Int16Array(9), new Uint8Array([1, 8, 16]))
    const at = p.obj.geometry.getAttribute('aCor') as THREE.BufferAttribute
    expect(at.array).toBeInstanceOf(Uint8Array)
    expect(at.normalized).toBe(false)
    expect([p.codigo(0), p.codigo(1), p.codigo(2)]).toEqual([1, 8, 16])
  })
})
