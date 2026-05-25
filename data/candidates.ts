import type { Candidate } from "@/lib/types"

export const CANDIDATES: Candidate[] = [
  {
    name: "Zhang San", score: 92, medal: "🥇",
    skills: [
      { name: "Python", score: 95 },
      { name: "System Design", score: 88 },
      { name: "Distributed Systems", score: 90 },
      { name: "Communication", score: 82 },
      { name: "Teamwork", score: 78 },
    ],
    strengths: "6 years of Python experience. Led architecture for a distributed system handling 10M+ daily requests — a strong match for the JD. Awarded Best Engineer at his previous company.",
    weakness: "Resume lacks cross-department leadership examples. Recommend probing team management depth in the interview.",
    questions: [
      "Describe the most complex distributed system you've designed. What consistency challenges did you face and how did you resolve them?",
      "Walk me through a performance optimization you led on a large-scale system.",
      "If you were tasked with building a new system from scratch with a 5-person team, how would you plan the first three months?",
    ],
  },
  {
    name: "Li Si", score: 84, medal: "🥈",
    skills: [
      { name: "Python", score: 80 },
      { name: "System Design", score: 85 },
      { name: "Distributed Systems", score: 78 },
      { name: "Communication", score: 90 },
      { name: "Teamwork", score: 88 },
    ],
    strengths: "Exceptional communicator with strong cross-team collaboration experience. Led an 8-person team through a core system migration project.",
    weakness: "Python depth is slightly below JD requirements. Distributed systems experience is mostly at small-to-medium scale.",
    questions: [
      "How did you ensure zero downtime during your system migration? What unexpected issues arose?",
      "Share an experience where you coordinated multiple teams to resolve a complex technical problem.",
      "How do you decide between Python and other languages for backend development?",
    ],
  },
  {
    name: "Wang Wu", score: 71, medal: "🥉",
    skills: [
      { name: "Python", score: 75 },
      { name: "System Design", score: 68 },
      { name: "Distributed Systems", score: 65 },
      { name: "Communication", score: 72 },
      { name: "Teamwork", score: 80 },
    ],
    strengths: "Fast learner with diverse project experience and strong engineering habits — clean code and good documentation practices.",
    weakness: "3 years of experience falls short of the 5+ years required. Distributed systems exposure is limited to smaller projects.",
    questions: [
      "How do you quickly get up to speed on a large, unfamiliar codebase?",
      "Explain CAP theorem and describe a real situation where you had to make a trade-off.",
      "Tell me about a time you proactively identified and fixed a potential system risk.",
    ],
  },
]
