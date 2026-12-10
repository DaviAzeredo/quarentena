import { describe, expect, it } from 'vitest'
import { conviteDaUrl, linkDaSala, modoDaSala, nomeLimpo } from './convite.ts'
import { Host, type Conexao, type MsgRede, type Transporte } from './sala.ts'

describe('link de convite', () => {
  it('leva so o codigo da sala, sem a busca nem o hash da pagina', () => {
    expect(linkDaSala('https://exemplo.github.io/quarentena/?auto=x&dev=1#a', 'AB2CD')).toBe('https://exemplo.github.io/quarentena/?sala=AB2CD')
    expect(linkDaSala('http://localhost:5191/', 'AB2CD', true)).toBe('http://localhost:5191/?sala=AB2CD&tr=local')
  })
  it('a URL do convite volta para o codigo; lixo nao vira sala', () => {
    expect(conviteDaUrl('?sala=ab2cd')).toEqual({ codigo: 'AB2CD', local: false })
    expect(conviteDaUrl('?sala=AB2CD&tr=local')).toEqual({ codigo: 'AB2CD', local: true })
    expect(conviteDaUrl('?sala=AB2C')).toBeNull()
    expect(conviteDaUrl('?sala=<b>x</b>')).toBeNull()
    expect(conviteDaUrl('')).toBeNull()
    const ida = conviteDaUrl(new URL(linkDaSala('https://x.y/q/', 'ZZ9ZZ')).search)
    expect(ida?.codigo).toBe('ZZ9ZZ')
  })
})

describe('modo da sala', () => {
  it('mesmo lado = juntos contra a IA; lados opostos = contra', () => {
    expect(modoDaSala([{ id: 0, time: 0, nome: 'a' }])).toEqual({ modo: 'sozinho', iaTime: 1 })
    expect(modoDaSala([{ id: 0, time: 0, nome: 'a' }, { id: 1, time: 0, nome: 'b' }])).toEqual({ modo: 'juntos', iaTime: 1 })
    expect(modoDaSala([{ id: 0, time: 1, nome: 'a' }, { id: 1, time: 1, nome: 'b' }])).toEqual({ modo: 'juntos', iaTime: 0 })
    expect(modoDaSala([{ id: 0, time: 0, nome: 'a' }, { id: 1, time: 1, nome: 'b' }]).modo).toBe('contra')
  })
})

describe('nome na sala', () => {
  it('sem tag nem aspas, curto, com reserva', () => {
    expect(nomeLimpo('<img src=x onerror=alert(1)>', 'J')).not.toMatch(/[<>"']/)
    expect(nomeLimpo('  Ana   Souza  ', 'J')).toBe('Ana Souza')
    expect(nomeLimpo('x'.repeat(40), 'J')).toHaveLength(16)
    expect(nomeLimpo('', 'Jogador 2')).toBe('Jogador 2')
    expect(nomeLimpo(undefined, 'J')).toBe('J')
  })
})

/** transporte de mentira: guarda o que o host manda e deixa o teste falar como o amigo */
function falso() {
  const enviados: MsgRede[] = []
  let falar: (m: MsgRede) => void = () => {}
  const t: Transporte = {
    async hospedar(_c, aoEntrar) {
      const c: Conexao = { enviar: (m) => enviados.push(m), fechar: () => {} }
      aoEntrar(c, (f) => { falar = f }, () => {})
    },
    async entrar() { throw new Error('nao usado') },
    fechar() {},
  }
  return { t, enviados, falar: (m: MsgRede) => falar(m) }
}

describe('sala do host', () => {
  it('amigo entra com nome limpo, troca o nome no lobby e o lado respeita 2 por time', async () => {
    const f = falso()
    const host = new Host(f.t, 'AB2CD', 0, { mapa: 'fundao', populacao: 10000, semente: 4242, nivel: 1 })
    await host.abrir()
    f.falar({ t: 'oi', nome: '<script>x</script>', time: 0 })
    expect(host.membros).toHaveLength(2)
    expect(host.membros[1].nome).not.toMatch(/[<>]/)
    expect(f.enviados[0]).toEqual({ t: 'boasvindas', id: 1 })
    f.falar({ t: 'nome', nome: 'Bia' })
    expect(host.membros[1].nome).toBe('Bia')
    const ultimo = f.enviados[f.enviados.length - 1]
    expect(ultimo.t === 'lobby' && ultimo.membros[1].nome).toBe('Bia')
    host.trocarNome('Rafa')
    expect(host.membros[0].nome).toBe('Rafa')
    f.falar({ t: 'time', time: 1 })
    expect(host.membros[1].time).toBe(1)
    host.comecar()
    f.falar({ t: 'nome', nome: 'Depois' })
    expect(host.membros[1].nome).toBe('Bia')
  })
})
