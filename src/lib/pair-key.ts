export type PairChances = Record<string, { win: number; draw: number; loss: number }>

export const pairKey = (a: string, b: string) => `${a}:${b}`
