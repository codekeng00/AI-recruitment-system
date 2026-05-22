export type Step = 0 | 1 | 2 | 3 | 4

export interface Skill {
  name: string
  score: number
}

export interface Candidate {
  name: string
  score: number
  medal: string
  skills: Skill[]
  strengths: string
  weakness: string
  questions: string[]
}
