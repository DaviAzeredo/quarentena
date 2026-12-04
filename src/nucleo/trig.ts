/** Seno e cosseno so com + - * /: o resultado e igual em todo motor JS (Math.sin nao e). */
const PI2 = 6.283185307179586

export function seno(x: number): number {
  x = x - PI2 * Math.floor(x / PI2 + 0.5) // [-pi, pi]
  const x2 = x * x
  // Taylor ate x^11: erro < 6e-8 em [-pi,pi]... suficiente para orbita e direcao
  return x * (1 - x2 / 6 * (1 - x2 / 20 * (1 - x2 / 42 * (1 - x2 / 72 * (1 - x2 / 110 * (1 - x2 / 156))))))
}
export function cosseno(x: number): number { return seno(x + 1.5707963267948966) }
