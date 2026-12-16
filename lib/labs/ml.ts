/**
 * Small, exact machine-learning tools for the AI labs (G01–G03, G09, E10):
 * scaling fitted on the training part only, k nearest neighbours with a
 * stated tie rule, the confusion matrix with its ratios, least squares and
 * a logistic model. No randomness: every result depends on the data alone.
 */

export interface Scaler {
  mean: number[]
  sd: number[]
  /** Features that do not change in the training part (sd = 0): they get scale 1 and add nothing to distances. */
  constant: boolean[]
}

/** Mean and standard deviation of every feature, from the training rows only. */
export function fitScaler(rows: number[][]): Scaler {
  const d = rows[0]?.length ?? 0
  const mean = new Array(d).fill(0)
  const sd = new Array(d).fill(0)
  for (const r of rows) for (let j = 0; j < d; j++) mean[j] += r[j] / rows.length
  for (const r of rows) for (let j = 0; j < d; j++) sd[j] += (r[j] - mean[j]) ** 2 / rows.length
  const constant = sd.map((v) => v < 1e-12)
  return { mean, sd: sd.map((v, j) => (constant[j] ? 1 : Math.sqrt(v))), constant }
}

export function scale(s: Scaler, row: number[]): number[] {
  return row.map((v, j) => (s.constant[j] ? 0 : (v - s.mean[j]) / s.sd[j]))
}

export const identityScaler = (d: number): Scaler => ({ mean: new Array(d).fill(0), sd: new Array(d).fill(1), constant: new Array(d).fill(false) })

export interface Neighbor {
  index: number
  dist: number
  label: string
}

export interface KnnResult {
  label: string
  neighbors: Neighbor[]
  votes: Record<string, number>
  /** True when two classes had the same number of votes (resolved by the nearest neighbour among them). */
  tie: boolean
  /** k actually used: never more than the training rows. */
  k: number
}

/**
 * k nearest neighbours (Euclidean distance on scaled features). k is limited to the training size.
 * Ties of distance: the earlier training row first. Ties of votes: the class whose
 * nearest member is closest wins (the same rule the lessons describe).
 */
export function knn(train: { x: number[]; y: string }[], query: number[], k: number, scaler?: Scaler): KnnResult {
  const s = scaler ?? identityScaler(query.length)
  const q = scale(s, query)
  const all = train.map((r, index) => {
    const x = scale(s, r.x)
    let d = 0
    for (let j = 0; j < q.length; j++) d += (x[j] - q[j]) ** 2
    return { index, dist: Math.sqrt(d), label: r.y }
  })
  all.sort((a, b) => a.dist - b.dist || a.index - b.index)
  const kk = Math.max(1, Math.min(Math.round(k), train.length))
  const neighbors = all.slice(0, kk)
  const votes: Record<string, number> = {}
  for (const n of neighbors) votes[n.label] = (votes[n.label] ?? 0) + 1
  const best = Math.max(...Object.values(votes))
  const top = Object.keys(votes).filter((c) => votes[c] === best)
  const label = top.length === 1 ? top[0] : neighbors.find((n) => top.includes(n.label))!.label
  return { label, neighbors, votes, tie: top.length > 1, k: kk }
}

export interface Confusion {
  tp: number
  fp: number
  fn: number
  tn: number
}

export function confusion(truth: boolean[], pred: boolean[]): Confusion {
  const c = { tp: 0, fp: 0, fn: 0, tn: 0 }
  truth.forEach((t, i) => {
    const p = pred[i]
    if (t && p) c.tp++
    else if (!t && p) c.fp++
    else if (t && !p) c.fn++
    else c.tn++
  })
  return c
}

/** precision = TP/(TP+FP), recall = TP/(TP+FN), accuracy = (TP+TN)/N; null where the denominator is 0. */
export function ratios(c: Confusion): { precision: number | null; recall: number | null; accuracy: number | null } {
  const n = c.tp + c.fp + c.fn + c.tn
  return {
    precision: c.tp + c.fp ? c.tp / (c.tp + c.fp) : null,
    recall: c.tp + c.fn ? c.tp / (c.tp + c.fn) : null,
    accuracy: n ? (c.tp + c.tn) / n : null,
  }
}

/** Least squares y ≈ X·w (X already holds a column of ones for the intercept). Null when the system is degenerate. */
export function leastSquares(X: number[][], y: number[], ridge = 0): number[] | null {
  const d = X[0]?.length ?? 0
  if (!d || X.length < d) return null
  const A = Array.from({ length: d }, () => new Array(d).fill(0))
  const b = new Array(d).fill(0)
  X.forEach((row, i) => {
    for (let p = 0; p < d; p++) {
      b[p] += row[p] * y[i]
      for (let q = 0; q < d; q++) A[p][q] += row[p] * row[q]
    }
  })
  for (let p = 1; p < d; p++) A[p][p] += ridge
  return solve(A, b)
}

/** Gaussian elimination with partial pivoting; null for a singular matrix. */
export function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length
  const M = A.map((r, i) => [...r, b[i]])
  for (let c = 0; c < n; c++) {
    let p = c
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r
    if (Math.abs(M[p][c]) < 1e-12) return null
    ;[M[c], M[p]] = [M[p], M[c]]
    for (let r = 0; r < n; r++) {
      if (r === c) continue
      const f = M[r][c] / M[c][c]
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]
    }
  }
  return M.map((r, i) => r[n] / r[i])
}

export const mae = (a: number[], b: number[]) => (a.length ? a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length : 0)

/** Logistic regression by plain gradient descent (fixed steps, deterministic). Returns weights with the bias last. */
export function logistic(X: number[][], y: number[], steps = 600, lr = 0.5): number[] {
  const d = X[0]?.length ?? 0
  const w = new Array(d + 1).fill(0)
  for (let s = 0; s < steps; s++) {
    const g = new Array(d + 1).fill(0)
    X.forEach((row, i) => {
      const p = sigmoid(row.reduce((a, v, j) => a + v * w[j], w[d]))
      const e = p - y[i]
      for (let j = 0; j < d; j++) g[j] += (e * row[j]) / X.length
      g[d] += e / X.length
    })
    for (let j = 0; j <= d; j++) w[j] -= lr * g[j]
  }
  return w
}

export const sigmoid = (z: number) => 1 / (1 + Math.exp(-Math.max(-40, Math.min(40, z))))
