import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { anel, disco } from './estruturas.ts'
import { Pontos } from './pontos.ts'

/*
 * Etapa 1 (60 q/s no celular): o que roda a cada quadro ou a cada versao das estruturas nao cria
 * geometria, material nem lista nova. Medido no celular emulado: o refazer dos aneis gerava
 * ~50 KB/s e o uniform em lista JS ~54 KB/s de lixo.
 */
describe('render sem alocar a toa', () => {
  it('anel: mesma geometria por lados e mesmo material por cor e opacidade; o raio vai na escala', () => {
    const a = anel(14, 0xf59e0b, 1), b = anel(10, 0xf59e0b, 1)
    expect(a.geometry).toBe(b.geometry)
    expect(a.material).toBe(b.material)
    expect(a.scale.x).toBe(14); expect(b.scale.z).toBe(10); expect(a.scale.y).toBe(1)
    expect(a.userData.raio).toBe(14)
    const c = anel(14, 0xf59e0b, 0.5)
    expect(c.material).not.toBe(a.material)
    expect(anel(14, 0xf59e0b, 1, 6).geometry).not.toBe(a.geometry)
  })

  it('disco: geometria deitada de raio 1 compartilhada, transparente e sem escrever profundidade', () => {
    const a = disco(12, 28, 0x7a4a05, 0.5), b = disco(4, 28, 0x7a4a05, 0.5)
    expect(a.geometry).toBe(b.geometry)
    expect(a.material).toBe(b.material)
    const mat = a.material as THREE.MeshBasicMaterial
    expect(mat.transparent).toBe(true); expect(mat.depthWrite).toBe(false)
    a.geometry.computeBoundingBox()
    const bb = a.geometry.boundingBox!
    expect(bb.max.y - bb.min.y).toBeCloseTo(0) // deitado no plano do chao
    expect(bb.max.x).toBeCloseTo(1)
    expect(a.scale.x).toBe(12)
  })

  it('pontos: tamanhos da paleta em Float32Array (lista JS no uniform1fv aloca a cada quadro)', () => {
    const p = new Pontos()
    const u = (p as unknown as { mat: THREE.ShaderMaterial }).mat.uniforms
    expect(u.uTam.value).toBeInstanceOf(Float32Array)
    expect(u.uMin.value).toBeInstanceOf(Float32Array)
    expect(u.uTam.value.length).toBe(40)
    p.destacarEspeciais(true)
    expect(u.uTam.value).toBeInstanceOf(Float32Array)
  })
})
