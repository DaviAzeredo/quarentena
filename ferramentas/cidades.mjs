/**
 * Recortes reais (sul, oeste, norte, leste). A area jogavel tem grade de 3 m e precisa caber no
 * celular; `contexto` e a cidade em volta, so desenhada (cinza, sem simulacao).
 */
export const CIDADES = [
  { id: 'zonasul', nome: 'Zona Sul: Leme, Copacabana, Ipanema e Lagoa, Rio de Janeiro', bbox: [-22.993, -43.214, -22.959, -43.169], contexto: [-23.012, -43.252, -22.935, -43.137] },
  { id: 'copacabana', nome: 'Copacabana, Rio de Janeiro', bbox: [-22.984, -43.195, -22.963, -43.173] },
  { id: 'fundao', nome: 'Ilha do Fundão e pontes, Rio de Janeiro', bbox: [-22.870, -43.242, -22.848, -43.216] },
  // ~61 km2 (3,5x a Zona Sul): Mare, Fundao, Linha Vermelha, Galeao e o sul da Ilha do Governador, ligados so por pontes
  { id: 'ilhas', nome: 'Ilhas do Fundão e do Governador, Rio de Janeiro', bbox: [-22.872, -43.252, -22.800, -43.178] },
]
