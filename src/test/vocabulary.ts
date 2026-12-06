import { PROBLEM_TYPES, SOLUTION_TECHNIQUES } from '../curriculum/olympic'

/*
 * O Atlas Lite não traz vocabulário de classificação: ele vinha com o banco de
 * problemas, que não faz parte deste app. Os testes do validador (schema v2)
 * usam este vocabulário de exemplo; o app em si continua com os dois vazios.
 */
Object.assign(PROBLEM_TYPES, {
  'contagem-com-restricao': 'Contagem com restrição',
  'contagem-de-configuracoes': 'Contagem de configurações',
  divisibilidade: 'Divisibilidade',
  'equacao-diofantina': 'Equação diofantina',
  'geometria-plana': 'Geometria plana',
  logica: 'Lógica',
})

Object.assign(SOLUTION_TECHNIQUES, {
  casos: 'Divisão em casos',
  bijecao: 'Bijeção',
  paridade: 'Paridade',
  simetria: 'Simetria',
  'graus-de-liberdade': 'Graus de liberdade',
  'dupla-contagem': 'Dupla contagem',
  equacionar: 'Equacionar (escolher incógnitas)',
})
